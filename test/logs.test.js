// -----------------------------------------------------------------------------
// What the integration writes to `docker logs`: at info, only the lifecycle (a
// device switched off or on, a search asked by the user), never one line per
// search; a failure that repeats at every search is logged once, plus one line
// when it is over.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DENON,
  PRINTER,
  captureLogs,
  create,
  createWorld,
  searchAfter,
  setAnswers,
} from './helpers/world.js';

async function worldWithDenon(t) {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await create(world, 'Denon AVR-S650H');
  return world;
}

const strip = (line) => line.text.replace(/^\[[^\]]+\] /, '');

test('a normal search writes nothing at info, and one debug line', async (t) => {
  const world = await worldWithDenon(t);
  let lines = captureLogs(t, 'info');
  for (let i = 0; i < 5; i += 1) {
    await searchAfter(world, 60);
  }
  assert.deepEqual(lines, []);
  lines = captureLogs(t, 'debug');
  await searchAfter(world, 60);
  assert.equal(
    lines.filter((line) => /Search: 6 answer\(s\), 3 device\(s\)/.test(line.text)).length,
    1,
  );
});

test('a device switched off and on is one info line each', async (t) => {
  const world = await worldWithDenon(t);
  const lines = captureLogs(t, 'info');
  setAnswers(world, [PRINTER]);
  for (let i = 0; i < 5; i += 1) {
    await searchAfter(world, 60);
  }
  setAnswers(world, [DENON, PRINTER]);
  await searchAfter(world, 60);
  await searchAfter(world, 60);
  assert.deepEqual(lines.map(strip), [
    '[INFO] [upnp] Denon AVR-S650H is off',
    '[INFO] [upnp] Denon AVR-S650H is on',
  ]);
});

test('states refused at every search: one warning, then one line at recovery', async (t) => {
  const world = await worldWithDenon(t);
  const lines = captureLogs(t, 'info');
  const publish = t.mock.method(world.gladys, 'publishChangedStates', async () => {
    throw new Error('Gladys unreachable');
  });
  for (let i = 0; i < 4; i += 1) {
    await searchAfter(world, 60);
  }
  assert.ok(publish.mock.callCount() >= 4);
  assert.deepEqual(
    lines.map((line) => [line.level, strip(line)]),
    [['warn', '[WARN] [upnp] Publishing the states failed: Gladys unreachable']],
  );
  publish.mock.restore();
  await searchAfter(world, 60);
  assert.equal(lines.length, 2);
  assert.match(lines[1].text, /\[INFO\].*Publishing the states works again/);
});

test('an unavailable SSDP search is logged once, its return once', async (t) => {
  const world = await worldWithDenon(t);
  const lines = captureLogs(t, 'info');
  const scan = t.mock.method(world.gladys, 'scanNetwork', async () => {
    throw new Error('capture refused');
  });
  for (let i = 0; i < 3; i += 1) {
    await searchAfter(world, 60);
  }
  scan.mock.restore();
  await searchAfter(world, 60);
  assert.deepEqual(lines.map(strip), [
    '[WARN] [upnp] The SSDP search of Gladys is unavailable: capture refused',
    '[INFO] [upnp] The SSDP search of Gladys works again',
  ]);
});
