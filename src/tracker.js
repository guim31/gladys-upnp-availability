// -----------------------------------------------------------------------------
// The tracker: searches the network at a fixed interval, remembers when each
// UPnP device last answered, and tells Gladys which devices are on.
//
// - A search is one M-SEARCH `upnp:rootdevice`, sent by the core from the host
//   network (`gladys.scanNetwork('ssdp')`): the container on its Docker bridge
//   can neither send nor hear SSDP multicast, so the `ssdp:alive` and
//   `ssdp:byebye` announcements never reach it. Presence is therefore "has
//   answered a search recently".
// - A device is off once it has not answered for the offline delay of the
//   configuration (`auto`: its announced lifetime, bounded, see config.js).
//   Nothing else is ever sent to a device: no wake-up, no command; its
//   description is read once per address, to name it.
// - Devices are published with should_poll: false (the scheduler of the core
//   cannot run a search); only the devices created in Gladys get states,
//   triggers and log lines.
// - State changes only are published (publishChangedStates), with a 12 h
//   heartbeat so that a device on for days still has a recent value.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { normalizeConfig, offlineDelayOf } from './config.js';
import { modelOf, readDescription } from './description.js';
import { buildDevice, defaultName, deviceIds, idOfExternalId } from './devices.js';
import { ActionFailure, SEARCH_FAILED, SEARCH_UNAVAILABLE, UNKNOWN_DEVICE } from './messages.js';
import { sightingsOf } from './ssdp.js';

const logger = createLogger({ name: 'upnp' });

export const WIDGET_KEY = 'devices';
export const TRIGGERS = { ON: 'device_switched_on', OFF: 'device_switched_off' };

export const SCAN_TIMEOUT_SECONDS = 5;
export const HEARTBEAT_MS = 12 * 3600 * 1000;
// "Last answer" moves at every search while a device is on: re-published at
// most this often then, and at once when the device goes off.
export const LAST_SEEN_REFRESH_MS = 10 * 60 * 1000;
// A description that could not be read is tried again after this delay.
export const DESCRIPTION_RETRY_MS = 10 * 60 * 1000;
// The file under /data is rewritten at most this often for "last seen" alone.
export const SAVE_INTERVAL_MS = 10 * 60 * 1000;
// A search younger than this is reused by a scene action or an action.
export const FRESH_SEARCH_MS = 10 * 1000;
export const WIDGET_REFRESH_MS = 10 * 1000;
// Bound of the remembered devices (a network rarely holds more than 50).
export const MAX_ENTRIES = 200;
// A device not created in Gladys and silent for this long is forgotten (some
// software draws a new UUID at every start).
export const FORGET_AFTER_MS = 7 * 24 * 3600 * 1000;

const STORED_FIELDS = [
  'id',
  'ip',
  'location',
  'maxAge',
  'server',
  'friendlyName',
  'manufacturer',
  'modelName',
  'lastSeen',
  'describedAt',
];

/** "2026-12-02 14:05", in the time zone of Gladys (TZ). */
export function formatDateTime(ms, timeZone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(new Date(ms))
      .map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

export class Tracker {
  /**
   * @param {object} options
   * @param {object} options.gladys GladysIntegration (or the SDK's fake Gladys)
   * @param {object} options.store persistence under /data (src/store.js)
   * @param {Function} [options.fetch] fetch implementation (descriptions)
   * @param {boolean} [options.timers] false in tests: searches run by hand
   * @param {Function} [options.now] clock
   * @param {string} [options.timeZone] time zone of the dates (default: TZ)
   */
  constructor({ gladys, store, fetch, timers = true, now = Date.now, timeZone }) {
    this.gladys = gladys;
    this.store = store;
    this.fetch = fetch ?? globalThis.fetch;
    this.timers = timers;
    this.now = now;
    this.timeZone = timeZone;
    this.config = normalizeConfig({});
    /** @type {Map<string, object>} what is known of each device, by platform id */
    this.entries = new Map();
    /** @type {Map<string, { online: boolean|null, since: number|null }>} */
    this.status = new Map();
    this.lastSeenPublished = new Map();
    this.lastSearch = null; // { at, ids: Set }
    this.searching = null;
    this.searchUnavailable = null;
    this.publishFailed = false;
    this.discoveredSignature = null;
    this.lastSaveAt = 0;
    this.lastRefreshAt = -Infinity;
    this.refreshTimer = null;
    this.timer = null;
    this.stopped = false;
    this.startedAt = now();
    this.statusRed = false;
    this.searchFailureText = SEARCH_FAILED;
  }

  // --- Lifecycle -----------------------------------------------------------------

  async start(config) {
    this.config = config;
    this.startedAt = this.now();
    const saved = await this.store.load();
    for (const entry of Array.isArray(saved.devices) ? saved.devices : []) {
      if (entry && typeof entry.id === 'string' && this.entries.size < MAX_ENTRIES) {
        for (const key of Object.keys(entry)) {
          if (entry[key] === null) delete entry[key];
        }
        this.entries.set(entry.id, this.withModel(entry));
      }
    }
    this.forgetStale();
    try {
      await this.runSearch();
    } finally {
      // Whatever happened to the first search, the next ones are scheduled.
      this.schedule();
    }
  }

  /** Forget the uncreated devices silent for FORGET_AFTER_MS. */
  forgetStale() {
    const created = this.createdDevices();
    const now = this.now();
    for (const [id, entry] of this.entries) {
      if (!created.has(id) && (entry.lastSeen == null || now - entry.lastSeen > FORGET_AFTER_MS)) {
        this.entries.delete(id);
        this.dirty = true;
      }
    }
  }

  /** Make room for a new device: drop the uncreated one silent the longest. */
  evictOne() {
    const created = this.createdDevices();
    let oldest = null;
    for (const [id, entry] of this.entries) {
      if (!created.has(id) && (oldest === null || (entry.lastSeen ?? 0) < (oldest.lastSeen ?? 0))) {
        oldest = entry;
      }
    }
    if (oldest) {
      this.entries.delete(oldest.id);
    }
    return oldest !== null;
  }

  /** Mark the connection status red (initialization failure, see app.js). */
  noteFailure() {
    this.statusRed = true;
  }

  /** A reconnection (Gladys restarted): publish everything again. */
  async resync(config) {
    this.config = config;
    this.gladys.forgetPublishedStates?.();
    this.lastSeenPublished.clear();
    this.discoveredSignature = null;
    if ((await this.runSearch()) === null) {
      // The search fails: publish what is known all the same.
      await this.evaluate();
      await this.publishDiscovered();
    }
    if (!this.timer) {
      this.schedule();
    }
  }

  async reconfigure(config) {
    const intervalChanged = config.searchInterval !== this.config.searchInterval;
    this.config = config;
    if (intervalChanged) {
      this.schedule();
    }
    await this.evaluate();
  }

  schedule() {
    if (!this.timers || this.stopped) {
      return;
    }
    clearTimeout(this.timer);
    this.timer = setTimeout(async () => {
      await this.runSearch().catch((err) => logger.error('Search cycle failed', err));
      this.schedule();
    }, this.config.searchInterval * 1000);
    this.timer.unref?.();
  }

  async stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    clearTimeout(this.refreshTimer);
    await this.searching?.catch(() => {});
    await this.save(true);
    await this.store.flush();
  }

  // --- Searches ------------------------------------------------------------------

  /**
   * One search: ask the core for an M-SEARCH, learn what answered, read the
   * descriptions of the new devices, publish the states. Searches never
   * overlap (the core runs one scan at a time per integration): a caller
   * arriving during a search shares it. Resolves with the ids that answered,
   * or null when the core could not search.
   */
  runSearch() {
    if (!this.searching) {
      this.searching = this.search().finally(() => {
        this.searching = null;
      });
    }
    return this.searching;
  }

  /** A search no older than FRESH_SEARCH_MS (scene actions, actions). */
  async freshSearch() {
    if (this.lastSearch && this.now() - this.lastSearch.at < FRESH_SEARCH_MS && !this.searching) {
      return this.lastSearch.ids;
    }
    return this.runSearch();
  }

  async search() {
    let results;
    try {
      results = await this.gladys.scanNetwork('ssdp', { timeoutSeconds: SCAN_TIMEOUT_SECONDS });
    } catch (err) {
      // Not knowing is not "off": the states stay as they are.
      await this.noteSearchUnavailable(err);
      return null;
    }
    await this.noteSearchAvailable();
    const at = this.now();
    const sightings = sightingsOf(results);
    const ids = new Set();
    for (const sighting of sightings.values()) {
      if (!sighting.alive) {
        // ssdp:byebye: the device said it leaves.
        const entry = this.entries.get(sighting.id);
        if (entry) {
          entry.byebye = true;
        }
        continue;
      }
      const entry = this.learn(sighting, at);
      if (entry) {
        ids.add(entry.id);
      }
    }
    this.lastSearch = { at, ids };
    await this.describe([...ids].map((id) => this.entries.get(id)));
    logger.debug(`Search: ${results?.length ?? 0} answer(s), ${ids.size} device(s)`);
    await this.evaluate();
    await this.publishDiscovered();
    await this.save();
    return ids;
  }

  learn(sighting, at) {
    let entry = this.entries.get(sighting.id);
    if (!entry) {
      if (this.entries.size >= MAX_ENTRIES && !this.evictOne()) {
        return null;
      }
      entry = { id: sighting.id, lastSeen: null };
      this.entries.set(entry.id, entry);
      this.dirty = true;
    }
    if (entry.ip !== sighting.ip || entry.location !== sighting.location) {
      this.dirty = true;
      entry.describedAt = undefined;
    }
    Object.assign(entry, {
      ip: sighting.ip,
      location: sighting.location,
      maxAge: sighting.maxAge,
      server: sighting.server,
      lastSeen: at,
      byebye: false,
    });
    return entry;
  }

  /** Read the descriptions not read yet for the current address. */
  async describe(entries) {
    const now = this.now();
    const pending = entries.filter(
      (entry) =>
        entry?.location &&
        entry.describedAt === undefined &&
        (entry.describeFailedAt === undefined ||
          now - entry.describeFailedAt >= DESCRIPTION_RETRY_MS),
    );
    await Promise.all(
      pending.map(async (entry) => {
        try {
          const info = await readDescription(entry.location, this.fetch);
          Object.assign(entry, info);
          this.withModel(entry);
          entry.describedAt = now;
          entry.describeFailedAt = undefined;
          this.dirty = true;
        } catch (err) {
          entry.describeFailedAt = now;
          logger.debug(`Cannot read the description of ${entry.ip}: ${err.message}`);
        }
      }),
    );
  }

  withModel(entry) {
    entry.model = modelOf(entry);
    return entry;
  }

  async noteSearchUnavailable(err) {
    // 403/404: a core without the mediated SSDP search; 409: a scan of this
    // integration already runs (retried at the next interval, quietly); the
    // rest (network, 5xx) is transient.
    const status = err?.status;
    this.searchFailureText = status === 403 || status === 404 ? SEARCH_UNAVAILABLE : SEARCH_FAILED;
    if (status === 409) {
      logger.debug(`SSDP search skipped: ${err.message}`);
      return;
    }
    if (this.searchUnavailable === null) {
      logger.warn(`The SSDP search of Gladys is unavailable: ${err.message}`);
      await this.gladys.setConnectionStatus(false, this.searchFailureText).catch(() => {});
      this.statusRed = true;
    } else {
      logger.debug(`The SSDP search of Gladys is still unavailable: ${err.message}`);
    }
    this.searchUnavailable = err.message;
  }

  async noteSearchAvailable() {
    if (this.searchUnavailable !== null) {
      logger.info('The SSDP search of Gladys works again');
      this.searchUnavailable = null;
    }
    if (this.statusRed) {
      this.statusRed = false;
      await this.gladys.setConnectionStatus(true).catch(() => {});
    }
  }

  // --- Presence ------------------------------------------------------------------

  /** Devices of this integration created in Gladys, by platform id. */
  createdDevices() {
    const created = new Map();
    for (const device of this.gladys.devices ?? []) {
      const id = idOfExternalId(this.gladys, device.external_id);
      if (id) {
        created.set(id, device);
      }
    }
    return created;
  }

  /** Is the device on? true, false, or null when it is too early to say. */
  presenceOf(id, at = this.now()) {
    const entry = this.entries.get(id);
    if (entry?.byebye) {
      return false;
    }
    const delayMs = offlineDelayOf(this.config, entry?.maxAge ?? null) * 1000;
    if (entry?.lastSeen != null && at - entry.lastSeen <= delayMs) {
      return true;
    }
    // Never seen since the start: say "off" only after a whole delay, so a
    // restart of the integration does not switch every device off.
    const reference = Math.max(entry?.lastSeen ?? -Infinity, this.startedAt);
    return at - reference > delayMs ? false : null;
  }

  /** Compute the presence of the created devices, publish what changed. */
  async evaluate() {
    const at = this.now();
    const created = this.createdDevices();
    const states = [];
    let changed = false;
    for (const [id, device] of created) {
      const previous = this.status.get(id);
      // "Too early to say" never erases what was known (a grace after a restart).
      const online = this.presenceOf(id, at) ?? previous?.online ?? null;
      if (!previous || previous.online !== online) {
        if (previous && previous.online !== null && online !== null) {
          this.transition(device, id, online, previous, at);
        }
        this.status.set(id, { online, since: previous && previous.online !== null ? at : null });
        changed = true;
      }
      states.push(...this.statesOf(id, online, at));
    }
    for (const id of this.status.keys()) {
      if (!created.has(id)) {
        this.status.delete(id);
        this.lastSeenPublished.delete(id);
      }
    }
    await this.publish(states);
    if (changed) {
      this.requestRefresh();
    }
  }

  statesOf(id, online, at) {
    const entry = this.entries.get(id);
    const ids = deviceIds(this.gladys, id);
    const states = [];
    if (online !== null) {
      states.push({ device_feature_external_id: ids.online, state: online ? 1 : 0 });
    }
    if (entry?.ip) {
      states.push({ device_feature_external_id: ids.address, text: entry.ip });
    }
    if (entry?.lastSeen != null) {
      const published = this.lastSeenPublished.get(id);
      const due =
        published === undefined ||
        online !== true ||
        at - published.at >= LAST_SEEN_REFRESH_MS ||
        entry.lastSeen < published.lastSeen;
      const lastSeen = due ? entry.lastSeen : published.lastSeen;
      if (due) {
        this.lastSeenPublished.set(id, { at, lastSeen });
      }
      states.push({
        device_feature_external_id: ids.lastSeen,
        text: formatDateTime(lastSeen, this.timeZone),
      });
    }
    return states;
  }

  transition(device, id, online, previous, at) {
    const entry = this.entries.get(id);
    const name = device.name ?? defaultName(entry ?? { ip: '?' });
    const minutes = previous.since === null ? null : Math.round((at - previous.since) / 60000);
    logger.info(`${name} is ${online ? 'on' : 'off'}`);
    this.gladys
      .publishSceneEvent(online ? TRIGGERS.ON : TRIGGERS.OFF, {
        device: device.external_id,
        name,
        address: entry?.ip ?? null,
        // How long the device stayed in its previous state (null after a restart).
        previous_minutes: minutes,
      })
      .catch((err) => logger.warn(`Scene event refused: ${err.message}`));
  }

  async publish(states) {
    if (states.length === 0) {
      return;
    }
    try {
      await this.gladys.publishChangedStates(states, { heartbeat: HEARTBEAT_MS });
      if (this.publishFailed) {
        this.publishFailed = false;
        logger.info('Publishing the states works again');
      }
    } catch (err) {
      if (this.publishFailed) {
        logger.debug(`Publishing the states failed again: ${err.message}`);
      } else {
        this.publishFailed = true;
        logger.warn(`Publishing the states failed: ${err.message}`);
      }
    }
  }

  // --- Discovery -----------------------------------------------------------------

  /** Devices offered in the Discover tab: what answered last, and what is created. */
  discoveredEntries() {
    const ids = new Set([...(this.lastSearch?.ids ?? []), ...this.createdDevices().keys()]);
    return [...ids]
      .map((id) => this.entries.get(id))
      .filter(Boolean)
      .sort((a, b) => defaultName(a).localeCompare(defaultName(b)));
  }

  /** Publish the Discover tab list when it changed (or when forced). */
  async publishDiscovered(force = false) {
    const devices = this.discoveredEntries().map((entry) =>
      buildDevice(this.gladys, entry, this.config.language),
    );
    const signature = JSON.stringify(devices);
    if (!force && signature === this.discoveredSignature) {
      return devices;
    }
    try {
      await this.gladys.publishDiscoveredDevices(devices);
      this.discoveredSignature = signature;
    } catch (err) {
      logger.warn(`Publishing the discovered devices failed: ${err.message}`);
    }
    return devices;
  }

  async onDeviceCreated(device) {
    const id = idOfExternalId(this.gladys, device.external_id);
    if (!id) {
      return;
    }
    // Gladys drops the states of a feature that did not exist yet: send all.
    this.lastSeenPublished.delete(id);
    this.status.delete(id);
    this.gladys.forgetPublishedStates?.(device.external_id);
    await this.evaluate();
    this.requestRefresh(true);
  }

  async onDeviceChanged() {
    await this.evaluate();
    this.requestRefresh(true);
  }

  // --- Persistence ---------------------------------------------------------------

  async save(force = false) {
    if (!force && !this.dirty && this.now() - this.lastSaveAt < SAVE_INTERVAL_MS) {
      return;
    }
    this.dirty = false;
    this.lastSaveAt = this.now();
    const devices = [...this.entries.values()].map((entry) =>
      Object.fromEntries(STORED_FIELDS.map((key) => [key, entry[key] ?? null])),
    );
    await this.store.save({ devices });
  }

  // --- Scenes, actions, widget ---------------------------------------------------

  /** The platform id of a device chosen in a scene (its external id). */
  idOfDevice(externalId) {
    const id = idOfExternalId(this.gladys, externalId);
    if (!id || !this.createdDevices().has(id)) {
      throw new ActionFailure(UNKNOWN_DEVICE);
    }
    return id;
  }

  /** What the widget and the scene action show of one created device. */
  view(id, device) {
    const entry = this.entries.get(id);
    const online = this.status.get(id)?.online ?? this.presenceOf(id);
    return {
      id,
      name: device?.name ?? defaultName(entry ?? { ip: '?' }),
      online,
      address: entry?.ip ?? null,
      lastSeen: entry?.lastSeen ?? null,
      lastSeenText: entry?.lastSeen != null ? formatDateTime(entry.lastSeen, this.timeZone) : null,
    };
  }

  requestRefresh(now = false) {
    if (this.stopped) {
      return;
    }
    const wait = this.lastRefreshAt + WIDGET_REFRESH_MS - this.now();
    if (now || wait <= 0) {
      this.lastRefreshAt = this.now();
      Promise.resolve(this.gladys.requestWidgetRefresh(WIDGET_KEY)).catch(() => {});
    } else if (this.timers && !this.refreshTimer) {
      this.refreshTimer = setTimeout(() => {
        this.refreshTimer = null;
        this.requestRefresh();
      }, wait);
      this.refreshTimer.unref?.();
    }
  }
}
