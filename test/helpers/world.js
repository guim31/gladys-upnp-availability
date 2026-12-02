// -----------------------------------------------------------------------------
// A complete test world: the SDK's fake Gladys (its SSDP scan returns
// `world.answers`), the UPnP descriptions served by the simulated devices, a
// manual clock, a temporary /data, and the integration wired on top through
// registerHandlers. Nothing touches the network.
// -----------------------------------------------------------------------------

import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { registerHandlers } from '../../src/app.js';
import { Store } from '../../src/store.js';

process.env.LOG_LEVEL ??= 'silent';

const fixture = (name) => readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'utf8');

/** Raw answers of the core to an SSDP scan (anonymized). */
export const SSDP_RESULTS = JSON.parse(fixture('ssdp-results.json'));
export const DENON = SSDP_RESULTS[0];
export const PRINTER = SSDP_RESULTS[1];
export const BOX = SSDP_RESULTS[2];
export const DENON_ID = 'f4036b66-0000-1137-0080-02005e0000fa';
export const PRINTER_ID = '16a65700-007c-1000-bb49-02005e0000a6';

/** UPnP descriptions served by the simulated devices, by URL. */
export const DESCRIPTIONS = {
  'http://192.0.2.45:60006/upnp/desc/aios_device/aios_device.xml': fixture(
    'upnp/denon-avr-description.xml',
  ),
  'http://192.0.2.60:5200/Printer.xml': fixture('upnp/samsung-printer-description.xml'),
};

/** A manual clock. */
export function createClock(start = Date.UTC(2026, 11, 2, 13, 0, 0)) {
  const clock = {
    time: start,
    now: () => clock.time,
    advance(ms) {
      clock.time += ms;
    },
  };
  return clock;
}

/**
 * @param {object} [options]
 * @param {object} [options.config] raw integration config
 * @param {Array} [options.answers] raw SSDP answers of the next scans
 * @param {Array} [options.devices] devices already created in Gladys
 * @param {object} [options.saved] content of /data/devices.json before the start
 * @param {boolean} [options.connect]
 */
export async function createWorld({
  config = {},
  answers = SSDP_RESULTS,
  devices = [],
  saved,
  connect = true,
  dataDir = mkdtempSync(join(tmpdir(), 'gladys-upnp-')),
} = {}) {
  const gladys = createFakeGladys({ config, devices, scanResults: { ssdp: answers } });
  const store = new Store(dataDir);
  if (saved) {
    await store.save(saved);
    await store.flush();
  }
  const clock = createClock();
  const requests = [];
  const world = { gladys, fake: gladys.fake, clock, store, dataDir, requests };
  world.fetch = async (url, init) => {
    requests.push({ url, init });
    const body = DESCRIPTIONS[url];
    return body === undefined
      ? { ok: false, status: 404, text: async () => '' }
      : { ok: true, status: 200, text: async () => body };
  };
  const app = registerHandlers(gladys, {
    store,
    fetch: (...args) => world.fetch(...args),
    timers: false,
    now: clock.now,
    timeZone: 'Europe/Paris',
  });
  Object.assign(world, { app, tracker: app.tracker });
  if (connect) {
    await gladys.connect();
    await app.ready;
  }
  return world;
}

/** Change what the next scans return. */
export function setAnswers(world, answers) {
  world.fake.scanResults.ssdp = answers;
}

/** The device published for a name, from the last discovery list. */
export const discovered = (world, name) =>
  world.fake.discoveredDevices.find((device) => device.name === name);

/** Create a discovered device in Gladys, as the user would. */
export async function create(world, name) {
  const device = discovered(world, name);
  if (!device) {
    throw new Error(`${name} is not in the discovered devices`);
  }
  await world.fake.deviceCreated(device);
  return device;
}

/** External id of one feature of a device. */
export const featureId = (device, key) =>
  device.features.find((feature) => feature.external_id.endsWith(`:${key}`))?.external_id;

/** Advance the clock by `seconds`, then run one search. */
export async function searchAfter(world, seconds) {
  world.clock.advance(seconds * 1000);
  return world.tracker.runSearch();
}

/**
 * Capture the integration's log lines at `level` and above (LOG_LEVEL is read
 * at every call). Returns the lines as `{ level, text }`.
 */
export function captureLogs(t, level = 'info') {
  const previous = process.env.LOG_LEVEL;
  process.env.LOG_LEVEL = level;
  const lines = [];
  const record = (...args) => {
    const text = args.map((arg) => (arg instanceof Error ? arg.message : String(arg))).join(' ');
    const match = /^\[[^\]]+\] \[(\w+)\]/.exec(text);
    lines.push({ level: match ? match[1].toLowerCase() : 'raw', text });
  };
  t.mock.method(console, 'log', record);
  t.mock.method(console, 'error', record);
  t.mock.method(console, 'warn', record);
  t.after(() => {
    process.env.LOG_LEVEL = previous;
  });
  return lines;
}
