// -----------------------------------------------------------------------------
// The tracker (src/tracker.js) against the SDK's fake Gladys: discovery,
// presence by delay, transitions and their scene events, persistence, the
// container's own timer, and the failures of the core.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { GladysApiError } from '@gladysassistant/integration-sdk';
import { SEARCH_FAILED, SEARCH_UNAVAILABLE } from '../src/messages.js';
import { FORGET_AFTER_MS, MAX_ENTRIES, TRIGGERS } from '../src/tracker.js';
import {
  BOX,
  DENON,
  DENON_ID,
  PRINTER,
  PRINTER_ID,
  create,
  createWorld,
  featureId,
  searchAfter,
  setAnswers,
} from './helpers/world.js';

const DENON_NAME = 'Denon AVR-S650H';
const PRINTER_NAME = 'Samsung C460 Series (192.0.2.60)';

async function worldWithDenon(t, options = {}) {
  const world = await createWorld(options);
  t.after(() => world.app.stop());
  const device = await create(world, DENON_NAME);
  return { world, device, online: featureId(device, 'online') };
}

test('the Discover tab lists every root device that answered, named by its description', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const devices = world.fake.discoveredDevices;
  assert.deepEqual(
    devices.map((device) => [device.name, device.model]),
    [
      [DENON_NAME, DENON_NAME],
      [PRINTER_NAME, 'Samsung Electronics SEC02005E0000A6'],
      ['UPnP 192.0.2.1', 'Box'],
    ],
  );
  // The box answer points to another address: its description is never read.
  assert.deepEqual(world.requests.map((request) => request.url).sort(), [
    'http://192.0.2.45:60006/upnp/desc/aios_device/aios_device.xml',
    'http://192.0.2.60:5200/Printer.xml',
  ]);
  assert.equal(devices[0].should_poll, false);
  assert.equal(devices[0].poll_frequency, undefined);
  // A description is read once per address, not at every search.
  await searchAfter(world, 60);
  assert.equal(world.requests.length, 2);
  // The scan the core ran: SSDP, bounded.
  assert.equal(world.fake.scans.at(-1).type, 'ssdp');
});

test('a created device gets all its states at once, then only the changes', async (t) => {
  const { world, device } = await worldWithDenon(t);
  assert.equal(world.fake.lastState(featureId(device, 'online')), 1);
  assert.equal(world.fake.lastState(featureId(device, 'address')), '192.0.2.45');
  // 13:00 UTC is 14:00 in Paris (TZ of Gladys).
  assert.equal(world.fake.lastState(featureId(device, 'last_seen')), '2026-12-02 14:00');
  assert.ok(world.fake.widgetRefreshes.length >= 1, 'the widget is refreshed');
  const count = world.fake.states.length;
  for (let i = 0; i < 5; i += 1) {
    await searchAfter(world, 60);
  }
  assert.equal(world.fake.states.length, count, 'nothing changed, nothing published');
  // "Last answer" moves every 10 minutes while the device is on.
  for (let i = 0; i < 5; i += 1) {
    await searchAfter(world, 60);
  }
  assert.equal(world.fake.lastState(featureId(device, 'last_seen')), '2026-12-02 14:10');
});

test('off after the announced lifetime (180 s), on again at the next answer, with scene events', async (t) => {
  const { world, device, online } = await worldWithDenon(t);
  setAnswers(world, [PRINTER]);
  await searchAfter(world, 60);
  await searchAfter(world, 60);
  await searchAfter(world, 60);
  assert.equal(world.fake.lastState(online), 1, 'still on at 180 s');
  await searchAfter(world, 60);
  assert.equal(world.fake.lastState(online), 0, 'off past 180 s');
  assert.equal(world.fake.lastState(featureId(device, 'last_seen')), '2026-12-02 14:00');
  // No event at the start (the state was unknown), one at the switch-off.
  assert.deepEqual(world.fake.sceneEvents, [
    {
      key: TRIGGERS.OFF,
      data: {
        device: device.external_id,
        name: DENON_NAME,
        address: '192.0.2.45',
        previous_minutes: null,
      },
    },
  ]);
  setAnswers(world, [DENON, PRINTER]);
  await searchAfter(world, 30 * 60 - 240);
  assert.equal(world.fake.lastState(online), 1);
  assert.deepEqual(world.fake.sceneEvents.at(-1), {
    key: TRIGGERS.ON,
    data: {
      device: device.external_id,
      name: DENON_NAME,
      address: '192.0.2.45',
      previous_minutes: 26,
    },
  });
});

test('the name given in Gladys is the one of the events', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const device = world.fake.discoveredDevices[0];
  await world.fake.deviceCreated({ ...device, name: 'Living room amp' });
  setAnswers(world, []);
  await searchAfter(world, 240);
  assert.equal(world.fake.sceneEvents[0].data.name, 'Living room amp');
});

test('a fixed offline delay replaces the announced lifetime', async (t) => {
  const { world, online } = await worldWithDenon(t, { config: { offline_after: '600' } });
  setAnswers(world, []);
  await searchAfter(world, 540);
  assert.equal(world.fake.lastState(online), 1);
  await searchAfter(world, 120);
  assert.equal(world.fake.lastState(online), 0);
  await world.fake.configUpdated({ offline_after: '1800' });
  assert.equal(world.fake.lastState(online), 1, 'a longer delay brings it back at once');
});

test('the device follows a new IP address (DHCP), its description is read again', async (t) => {
  const { world, device } = await worldWithDenon(t);
  const moved = {
    ...DENON,
    source_ip: '192.0.2.46',
    headers: DENON.headers.replace('192.0.2.45', '192.0.2.46'),
  };
  setAnswers(world, [moved]);
  world.requests.length = 0;
  await searchAfter(world, 60);
  assert.equal(world.fake.lastState(featureId(device, 'address')), '192.0.2.46');
  assert.equal(world.requests.length, 1);
  assert.match(world.requests[0].url, /192\.0\.2\.46/);
});

test('ssdp:byebye switches a device off at once', async (t) => {
  const { world, online } = await worldWithDenon(t);
  setAnswers(world, [
    {
      ...DENON,
      headers: DENON.headers
        .replace('HTTP/1.1 200 OK', 'NOTIFY * HTTP/1.1')
        .replace('ST: upnp:rootdevice', 'NT: upnp:rootdevice\r\nNTS: ssdp:byebye'),
    },
  ]);
  await searchAfter(world, 30);
  assert.equal(world.fake.lastState(online), 0);
});

test('a restart keeps what was learnt: no switch-off of the devices, the last answer kept', async (t) => {
  const first = await worldWithDenon(t);
  await first.world.app.stop();
  const saved = JSON.parse(await readFile(join(first.world.dataDir, 'devices.json'), 'utf8'));
  assert.equal(saved.devices.find((entry) => entry.id === DENON_ID).friendlyName, DENON_NAME);

  // The description is not read again after a restart, the device answering.
  const again = await createWorld({ devices: [first.device], dataDir: first.world.dataDir });
  assert.equal(
    again.requests.filter((request) => /60006/.test(request.url)).length,
    0,
    'the Denon description is not read again',
  );
  await again.app.stop();

  // The Denon is off when the integration starts again, 2 minutes later.
  const world = await createWorld({
    answers: [PRINTER],
    devices: [first.device],
    dataDir: first.world.dataDir,
    connect: false,
  });
  t.after(() => world.app.stop());
  world.clock.advance(120_000);
  await world.gladys.connect();
  await world.app.ready;
  const online = featureId(first.device, 'online');
  assert.equal(world.fake.lastState(online), 1, 'answered 2 minutes ago: still on');
  // A grace of one delay after the start: a single lost answer of the first
  // search must not switch it off.
  await searchAfter(world, 120);
  assert.equal(world.fake.lastState(online), 1);
  await searchAfter(world, 120);
  assert.equal(world.fake.lastState(online), 0);
  assert.equal(world.fake.sceneEvents.length, 1);
  assert.equal(world.fake.sceneEvents[0].key, TRIGGERS.OFF);
});

test('a created device never seen since the start is off after one delay, without event', async (t) => {
  const reference = await createWorld();
  const device = reference.fake.discoveredDevices[0];
  await reference.app.stop();
  const world = await createWorld({ answers: [], devices: [device] });
  t.after(() => world.app.stop());
  const online = featureId(device, 'online');
  assert.equal(world.fake.lastState(online), undefined, 'unknown at the start');
  await searchAfter(world, 300);
  assert.equal(world.fake.lastState(online), undefined, 'unknown during one delay');
  await searchAfter(world, 360);
  assert.equal(world.fake.lastState(online), 0);
  assert.deepEqual(world.fake.sceneEvents, []);
});

test('the SSDP search refused by the core: one status, states kept, recovery', async (t) => {
  const { world, online } = await worldWithDenon(t);
  const scan = t.mock.method(world.gladys, 'scanNetwork', async () => {
    throw new GladysApiError(404, 'NOT_FOUND', 'Not Found');
  });
  for (let i = 0; i < 6; i += 1) {
    assert.equal(await searchAfter(world, 60), null);
  }
  assert.equal(world.fake.lastState(online), 1, 'not knowing is not "off"');
  assert.deepEqual(world.fake.connectionStatus, { connected: false, message: SEARCH_UNAVAILABLE });
  scan.mock.restore();
  await searchAfter(world, 60);
  assert.equal(world.fake.connectionStatus.connected, true);
});

test('searches never overlap: callers share the running one', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const before = world.fake.scans.length;
  const [a, b] = await Promise.all([world.tracker.runSearch(), world.tracker.runSearch()]);
  assert.equal(a, b);
  assert.equal(world.fake.scans.length, before + 1);
});

test('the container searches on its own timer, without any poll from Gladys', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const world = await createWorld({ connect: false, config: { search_interval: '30' } });
  world.tracker.timers = true;
  t.after(() => world.app.stop());
  await world.gladys.connect();
  await world.app.ready;
  const before = world.fake.scans.length;
  for (let i = 0; i < 3; i += 1) {
    t.mock.timers.tick(30_000);
    await world.tracker.searching;
    await new Promise(setImmediate);
  }
  assert.equal(world.fake.scans.length, before + 3);
});

test('a device without answer and a box with a forged location keep working', async (t) => {
  const world = await createWorld({ answers: [BOX] });
  t.after(() => world.app.stop());
  const box = await create(world, 'UPnP 192.0.2.1');
  assert.equal(world.fake.lastState(featureId(box, 'online')), 1);
  assert.equal(world.requests.length, 0);
});

test('the Discover tab keeps the created devices that are off', async (t) => {
  const { world } = await worldWithDenon(t);
  setAnswers(world, [PRINTER]);
  await world.fake.scanRequest();
  assert.deepEqual(
    world.fake.discoveredDevices.map((device) => device.name),
    [DENON_NAME, PRINTER_NAME],
  );
});

test('a search failing for another reason: a transient status; a 409 stays quiet', async (t) => {
  const { world } = await worldWithDenon(t);
  const scan = t.mock.method(world.gladys, 'scanNetwork', async () => {
    throw new GladysApiError(409, 'CONFLICT', 'EXTERNAL_INTEGRATION_SCAN_ALREADY_RUNNING');
  });
  await searchAfter(world, 60);
  assert.equal(world.fake.connectionStatus, null);
  scan.mock.mockImplementation(async () => {
    throw new GladysApiError(502, 'BAD_GATEWAY', 'Bad gateway');
  });
  await searchAfter(world, 60);
  assert.deepEqual(world.fake.connectionStatus, { connected: false, message: SEARCH_FAILED });
});

test('a reconnection while the search fails still publishes the states and the list', async (t) => {
  const { world, online } = await worldWithDenon(t);
  t.mock.method(world.gladys, 'scanNetwork', async () => {
    throw new Error('socket hang up');
  });
  world.gladys.forgetPublishedStates();
  const count = world.fake.states.length;
  world.fake.discoveredDevices.length = 0;
  await world.tracker.resync(world.tracker.config);
  assert.ok(world.fake.states.length > count);
  assert.equal(world.fake.lastState(online), 1);
  assert.equal(world.fake.discoveredDevices.length, 3);
});

test('remembered devices are bounded: the silent uncreated ones make room, old ones are forgotten', async (t) => {
  const { world } = await worldWithDenon(t);
  const flood = Array.from({ length: MAX_ENTRIES + 20 }, (_, i) => ({
    source_ip: `192.0.2.${(i % 200) + 1}`,
    source_port: 1900,
    headers: `HTTP/1.1 200 OK\r\nST: upnp:rootdevice\r\nUSN: uuid:flood-${i}::upnp:rootdevice\r\n\r\n`,
  }));
  setAnswers(world, flood);
  await searchAfter(world, 60);
  assert.ok(world.tracker.entries.size <= MAX_ENTRIES);
  assert.ok(world.tracker.entries.has(DENON_ID), 'a created device is never evicted');
  setAnswers(world, [PRINTER]);
  await searchAfter(world, 60);
  assert.ok(world.tracker.entries.has(PRINTER_ID), 'a new device still finds room');
  world.clock.advance(FORGET_AFTER_MS + 1);
  world.tracker.forgetStale();
  assert.deepEqual([...world.tracker.entries.keys()], [DENON_ID]);
});
