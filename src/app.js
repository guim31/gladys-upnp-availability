// -----------------------------------------------------------------------------
// Registers every SDK handler on a GladysIntegration (or the SDK's fake Gladys)
// and returns the tracker, so index.js stays a few lines and the tests drive
// the very same wiring.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { normalizeConfig } from './config.js';
import { defaultName } from './devices.js';
import { ActionFailure, INIT_FAILED, NOTHING_FOUND, foundReport } from './messages.js';
import { SCENE_ACTIONS } from './scenes.js';
import { Store } from './store.js';
import { Tracker } from './tracker.js';
import { WIDGETS } from './widgets.js';

const logger = createLogger({ name: 'upnp-app' });

/**
 * @param {object} gladys GladysIntegration instance
 * @param {object} [options] test seams: store, fetch, timers, now, timeZone
 */
export function registerHandlers(gladys, options = {}) {
  const tracker = new Tracker({
    gladys,
    store: options.store ?? new Store(),
    fetch: options.fetch,
    timers: options.timers ?? true,
    now: options.now,
    timeZone: options.timeZone,
  });

  // Resolved once the tracker has started; every handler waits for it, so a
  // command arriving during the start is not lost.
  let resolveReady;
  const ready = new Promise((resolve) => {
    resolveReady = resolve;
  });
  let started = false;
  const whenReady =
    (fn) =>
    async (...args) => {
      await ready;
      return fn(...args);
    };

  gladys.on('connected', async () => {
    try {
      const config = normalizeConfig(await gladys.getConfig());
      if (started) {
        await tracker.resync(config);
        return;
      }
      started = true;
      await tracker.start(config);
    } catch (err) {
      logger.error('Initialization failed', err);
      tracker.noteFailure();
      await gladys.setConnectionStatus(false, INIT_FAILED).catch(() => {});
    } finally {
      resolveReady();
    }
  });

  gladys.onScanRequest(
    whenReady(async () => {
      await tracker.runSearch();
      await tracker.publishDiscovered(true);
    }),
  );

  // Devices are published with should_poll: false (the tracker's own timer);
  // this only serves a Gladys that would poll anyway.
  gladys.onPoll(whenReady(() => tracker.evaluate()));

  gladys.onDeviceCreated(whenReady((device) => tracker.onDeviceCreated(device)));
  gladys.onDeviceUpdated(whenReady(() => tracker.onDeviceChanged()));
  gladys.onDeviceDeleted(whenReady(() => tracker.onDeviceChanged()));

  gladys.onConfigUpdated(whenReady((newConfig) => tracker.reconfigure(normalizeConfig(newConfig))));

  gladys.onAction(
    'search',
    whenReady(async () => {
      const ids = await tracker.runSearch();
      if (ids === null) {
        throw new ActionFailure(tracker.searchFailureText);
      }
      await tracker.publishDiscovered(true);
      if (ids.size === 0) {
        throw new ActionFailure(NOTHING_FOUND);
      }
      logger.info(`Search requested: ${ids.size} device(s) answered`);
      return foundReport(
        [...ids]
          .map((id) => defaultName(tracker.entries.get(id)))
          .sort((a, b) => a.localeCompare(b)),
      );
    }),
  );

  for (const [key, handler] of Object.entries(SCENE_ACTIONS)) {
    gladys.onSceneAction(
      key,
      whenReady((fields) => handler(tracker, { fields })),
    );
  }

  for (const [key, widget] of Object.entries(WIDGETS)) {
    gladys.onWidgetGet(
      key,
      whenReady((request) => widget.get(tracker, request)),
    );
  }

  return { tracker, ready, stop: () => tracker.stop() };
}
