// -----------------------------------------------------------------------------
// The `devices` widget: valid content for the core, names given in Gladys,
// optional details, a text when nothing is created.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { PRINTER, create, createWorld, searchAfter, setAnswers } from './helpers/world.js';

async function get(world, settings = {}, language = 'fr') {
  const ack = await world.fake.widgetGet('devices', { settings, language });
  assert.equal(ack.success, true);
  const content = ack.data.content;
  validateWidgetContent(content);
  return content;
}

test('no device yet: a text says where to add one', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const content = await get(world, {}, 'de');
  assert.equal(content.components.length, 1);
  assert.match(content.components[0].text, /Entdecken/);
});

test('one line per device: on with its address, off with its last answer', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const denon = world.fake.discoveredDevices[0];
  await world.fake.deviceCreated({ ...denon, name: 'Ampli salon' });
  await create(world, 'Samsung C460 Series (192.0.2.60)');
  setAnswers(world, [PRINTER]);
  await searchAfter(world, 240);
  const content = await get(world);
  assert.deepEqual(content.components[0].items, [
    { label: 'Ampli salon', value: 'Éteint · vu 2026-12-02 14:00', color: 'danger' },
    {
      label: 'Samsung C460 Series (192.0.2.60)',
      value: 'Allumé · 192.0.2.60',
      color: 'success',
    },
  ]);
  const plain = await get(world, { show_details: false }, 'en');
  assert.deepEqual(
    plain.components[0].items.map((item) => item.value),
    ['Off', 'On'],
  );
  const chosen = await get(world, { devices: [denon.external_id, 'ext:gone'] });
  assert.equal(chosen.components[0].items.length, 1);
});

test('a device whose state is not known yet waits', async (t) => {
  const reference = await createWorld();
  const device = reference.fake.discoveredDevices[0];
  await reference.app.stop();
  const world = await createWorld({ answers: [], devices: [device] });
  t.after(() => world.app.stop());
  const content = await get(world, {}, 'es');
  assert.deepEqual(content.components[0].items, [
    { label: 'Denon AVR-S650H', value: 'En espera', color: 'neutral' },
  ]);
});
