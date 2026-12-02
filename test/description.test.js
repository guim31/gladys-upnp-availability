// -----------------------------------------------------------------------------
// Reading a UPnP description (src/description.js) on real documents, with the
// bounds that protect the sandbox.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_DESCRIPTION_BYTES,
  modelOf,
  parseDescription,
  readDescription,
} from '../src/description.js';
import { DESCRIPTIONS } from './helpers/world.js';

const DENON_URL = 'http://192.0.2.45:60006/upnp/desc/aios_device/aios_device.xml';
const PRINTER_URL = 'http://192.0.2.60:5200/Printer.xml';

test('the root device of real descriptions names the device', () => {
  const denon = parseDescription(DESCRIPTIONS[DENON_URL]);
  assert.deepEqual(denon, {
    friendlyName: 'Denon AVR-S650H',
    manufacturer: 'Denon',
    modelName: 'Denon AVR-S650H',
    deviceType: 'urn:schemas-denon-com:device:AiosDevice:1',
  });
  assert.equal(modelOf(denon), 'Denon AVR-S650H');
  const printer = parseDescription(DESCRIPTIONS[PRINTER_URL]);
  assert.equal(printer.friendlyName, 'Samsung C460 Series (192.0.2.60)');
  assert.equal(modelOf(printer), 'Samsung Electronics SEC02005E0000A6');
  assert.equal(modelOf({ manufacturer: 'Sony', modelName: '' }), 'Sony');
  assert.equal(modelOf({ manufacturer: '', modelName: 'X' }), 'X');
});

test('a document that is not a description is refused', () => {
  assert.throws(() => parseDescription('<html><body>hi</body></html>'), /Not a UPnP/);
  assert.throws(() => parseDescription('<root><specVersion/></root>'), /no device/);
  assert.throws(() => parseDescription(''), /Not an XML document/);
});

test('entity expansion stays inert', () => {
  const bomb =
    '<?xml version="1.0"?><!DOCTYPE r [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;">]>' +
    '<root><device><friendlyName>&b;&amp;&#65;</friendlyName></device></root>';
  assert.equal(parseDescription(bomb).friendlyName, '&b;&A');
});

test('readDescription: no redirect, an error on HTTP failure, a bounded body', async () => {
  let init;
  const ok = async (url, options) => {
    init = options;
    return { ok: true, status: 200, text: async () => DESCRIPTIONS[url] };
  };
  assert.equal((await readDescription(PRINTER_URL, ok)).manufacturer, 'Samsung Electronics');
  assert.equal(init.redirect, 'error');
  assert.ok(init.signal instanceof AbortSignal);
  await assert.rejects(
    readDescription(PRINTER_URL, async () => ({ ok: false, status: 404 })),
    /HTTP 404/,
  );
  const big = 'x'.repeat(MAX_DESCRIPTION_BYTES + 1);
  await assert.rejects(
    readDescription(PRINTER_URL, async () => ({ ok: true, status: 200, text: async () => big })),
    /too large/,
  );
  const declared = { get: () => String(MAX_DESCRIPTION_BYTES + 1) };
  await assert.rejects(
    readDescription(PRINTER_URL, async () => ({ ok: true, status: 200, headers: declared })),
    /too large/,
  );
  // A streamed body is read up to the bound.
  const stream = new Response(DESCRIPTIONS[DENON_URL]);
  assert.equal(
    (await readDescription(DENON_URL, async () => stream)).friendlyName,
    'Denon AVR-S650H',
  );
  const huge = new Response(new Blob([big]));
  await assert.rejects(
    readDescription(DENON_URL, async () => huge),
    /too large/,
  );
});

test('a forged description stays cheap: depth and size bounded, control characters stripped', () => {
  const deep = `<root>${'<a>'.repeat(30000)}${'</b>'.repeat(40000)}</root>`;
  const started = performance.now();
  assert.throws(() => parseDescription(deep), /too deep/);
  const wide = `<root><device>${'<x/>'.repeat(30000)}</device></root>`;
  assert.throws(() => parseDescription(wide), /too large/);
  assert.ok(performance.now() - started < 1000);
  const ansi = parseDescription(
    '<root><device><friendlyName>TV\u001b[2J&#27;[31mx</friendlyName></device></root>',
  );
  assert.ok([...ansi.friendlyName].every((char) => char.charCodeAt(0) >= 0x20));
});
