// -----------------------------------------------------------------------------
// The scene action and the configuration action: a real success is resolved
// (green in Gladys), every failure is thrown (red), with the four languages.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GladysApiError } from '@gladysassistant/integration-sdk';
import { PRINTER, create, createWorld, searchAfter, setAnswers } from './helpers/world.js';

const DENON_NAME = 'Denon AVR-S650H';

test('check_device: on, with its address and the age of its last answer', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const device = await create(world, DENON_NAME);
  world.clock.advance(30_000);
  const ack = await world.fake.sceneAction('check_device', { device: device.external_id });
  assert.equal(ack.success, true);
  assert.deepEqual(ack.data.outputs, {
    online: 1,
    answered_now: 1,
    address: '192.0.2.45',
    seconds_since_answer: 0,
  });
});

test('check_device: a device that stopped answering', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const device = await create(world, DENON_NAME);
  setAnswers(world, [PRINTER]);
  await searchAfter(world, 60);
  world.clock.advance(5_000);
  const scans = world.fake.scans.length;
  let ack = await world.fake.sceneAction('check_device', { device: device.external_id });
  assert.equal(world.fake.scans.length, scans, 'a search of 5 s ago is reused');
  assert.deepEqual(ack.data.outputs, {
    online: 1,
    answered_now: 0,
    address: '192.0.2.45',
    seconds_since_answer: 65,
  });
  world.clock.advance(300_000);
  ack = await world.fake.sceneAction('check_device', { device: device.external_id });
  assert.equal(world.fake.scans.length, scans + 1, 'an older search is run again');
  assert.equal(ack.data.outputs.online, 0);
});

test('check_device fails in red on an unknown device and without the SSDP search', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  let ack = await world.fake.sceneAction('check_device', { device: 'ext:other:device' });
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /n'est pas un appareil UPnP/);
  const device = await create(world, DENON_NAME);
  world.clock.advance(60_000);
  t.mock.method(world.gladys, 'scanNetwork', async () => {
    throw new GladysApiError(403, 'FORBIDDEN', 'capture not declared');
  });
  ack = await world.fake.sceneAction('check_device', { device: device.external_id });
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /mettez Gladys à jour/);
});

test('the "search" action lists what answered, and fails in red when nothing did', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  let ack = await world.fake.action('search');
  assert.equal(ack.success, true);
  assert.match(ack.data.message.fr, /^3 appareil\(s\) ont répondu : Denon AVR-S650H, Samsung C460/);
  setAnswers(world, []);
  ack = await world.fake.action('search');
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /Aucun appareil UPnP n'a répondu/);
  assert.match(ack.error.de, /Prüfe/);
  t.mock.method(world.gladys, 'scanNetwork', async () => {
    throw new GladysApiError(404, 'NOT_FOUND', 'Not Found');
  });
  ack = await world.fake.action('search');
  assert.equal(ack.success, false);
  assert.match(ack.error.en, /update Gladys/);
  // Another failure (network, 5xx) says the search will be tried again.
  t.mock.method(world.gladys, 'scanNetwork', async () => {
    throw new Error('socket hang up');
  });
  ack = await world.fake.action('search');
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /relancée au prochain intervalle/);
});
