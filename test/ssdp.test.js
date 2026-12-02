// -----------------------------------------------------------------------------
// Parsing of the SSDP answers relayed by the core (src/ssdp.js), on real
// answers of a Denon amplifier and a Samsung printer (anonymized) and on the
// edge cases a LAN produces.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  descriptionUrlOf,
  parseMaxAge,
  parseSsdpMessage,
  platformIdOfUsn,
  sightingsOf,
} from '../src/ssdp.js';
import { DENON_ID, PRINTER_ID, SSDP_RESULTS } from './helpers/world.js';

const NOTIFY = JSON.parse(
  await readFile(new URL('./fixtures/ssdp-notify-real.json', import.meta.url), 'utf8'),
);

test('an M-SEARCH answer: headers lowercased, first value kept', () => {
  const message = parseSsdpMessage(SSDP_RESULTS[2].headers);
  assert.equal(message.kind, 'response');
  assert.equal(message.headers.st, 'upnp:rootdevice');
  assert.equal(message.headers['cache-control'], 'max-age=1800');
  assert.equal(parseSsdpMessage('M-SEARCH * HTTP/1.1\r\nST: ssdp:all\r\n\r\n'), null);
  assert.equal(parseSsdpMessage('garbage'), null);
  assert.equal(parseSsdpMessage(undefined), null);
});

test('max-age, USN and description URL', () => {
  assert.equal(parseMaxAge('max-age=180'), 180);
  assert.equal(parseMaxAge('no-cache="Ext", max-age = 1800'), 1800);
  assert.equal(parseMaxAge('max-age=0'), null);
  assert.equal(parseMaxAge(undefined), null);
  assert.equal(platformIdOfUsn(`uuid:${DENON_ID.toUpperCase()}::upnp:rootdevice`), DENON_ID);
  assert.equal(platformIdOfUsn('uuid:RINCON_000E58::urn:x'), 'rincon_000e58');
  assert.equal(platformIdOfUsn('upnp:rootdevice'), null);
  assert.equal(platformIdOfUsn('uuid:::'), null);
  assert.equal(
    descriptionUrlOf('http://192.0.2.60:5200/Printer.xml', '192.0.2.60'),
    'http://192.0.2.60:5200/Printer.xml',
  );
  // An answer pointing elsewhere is never fetched (forged or relayed answer).
  assert.equal(descriptionUrlOf('http://198.51.100.7/RootDevice.xml', '192.0.2.1'), null);
  assert.equal(descriptionUrlOf('file:///etc/passwd', '192.0.2.1'), null);
  assert.equal(descriptionUrlOf('http://user:pw@192.0.2.1/', '192.0.2.1'), null);
  assert.equal(descriptionUrlOf('not a url', '192.0.2.1'), null);
});

test('one sighting per root device; IPv6, garbage and other targets are ignored', () => {
  const sightings = sightingsOf(SSDP_RESULTS);
  assert.deepEqual([...sightings.keys()].sort(), [
    '00000000-0000-0000-0000-020000000001',
    PRINTER_ID,
    DENON_ID,
  ]);
  assert.deepEqual(sightings.get(DENON_ID), {
    id: DENON_ID,
    ip: '192.0.2.45',
    location: 'http://192.0.2.45:60006/upnp/desc/aios_device/aios_device.xml',
    maxAge: 180,
    server: 'LINUX UPnP/1.0 Denon-Heos/0000000000000000000000000000000000000000',
    alive: true,
  });
  assert.equal(sightings.get(PRINTER_ID).maxAge, 60);
  assert.equal(sightings.get('00000000-0000-0000-0000-020000000001').location, null);
  assert.equal(sightingsOf(null).size, 0);
  assert.equal(sightingsOf([{ headers: 'HTTP/1.1 200 OK' }]).size, 0);
});

test('real ssdp:alive announcements give the same devices; ssdp:byebye says goodbye', () => {
  const sightings = sightingsOf(NOTIFY);
  assert.deepEqual([...sightings.keys()].sort(), [PRINTER_ID, DENON_ID]);
  assert.equal(sightings.get(DENON_ID).alive, true);
  const byebye = NOTIFY.find((n) => n.source_ip === '192.0.2.60' && /rootdevice/.test(n.headers));
  const bye = sightingsOf([
    { ...byebye, headers: byebye.headers.replace('ssdp:alive', 'ssdp:byebye') },
  ]);
  assert.equal(bye.get(PRINTER_ID).alive, false);
});
