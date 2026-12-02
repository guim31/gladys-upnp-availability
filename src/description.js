// -----------------------------------------------------------------------------
// The UPnP device description (the XML document at the LOCATION of an answer):
// read once per device and address, only to name the device (friendly name,
// manufacturer, model). Nothing else is ever requested from a device.
//
// The request is bounded in time and size (a description is a few kilobytes,
// the sandbox has 256 MB), and `fetch` is injectable so the tests never touch
// the network.
// -----------------------------------------------------------------------------

import { child, childText, parseXml } from './xml.js';

export const FETCH_TIMEOUT_MS = 4000;
export const MAX_DESCRIPTION_BYTES = 256 * 1024;

const clean = (value, max = 60) =>
  String(value ?? '')
    // eslint-disable-next-line no-control-regex -- names reach the logs and the UI
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

/**
 * Parse a device description: what names the root device.
 * Throws when the document is not a UPnP description.
 */
export function parseDescription(xml) {
  const root = parseXml(xml);
  if (root.name !== 'root') {
    throw new Error('Not a UPnP device description');
  }
  const device = child(root, 'device');
  if (!device) {
    throw new Error('The description declares no device');
  }
  return {
    friendlyName: clean(childText(device, 'friendlyName')),
    manufacturer: clean(childText(device, 'manufacturer'), 40),
    modelName: clean(childText(device, 'modelName'), 40),
    deviceType: clean(childText(device, 'deviceType'), 100),
  };
}

async function readBounded(response) {
  const declared = Number(response.headers?.get?.('content-length'));
  if (Number.isFinite(declared) && declared > MAX_DESCRIPTION_BYTES) {
    throw new Error(`Description too large (${declared} bytes)`);
  }
  if (!response.body || typeof response.body.getReader !== 'function') {
    const text = await response.text();
    if (Buffer.byteLength(text) > MAX_DESCRIPTION_BYTES) {
      throw new Error('Description too large');
    }
    return text;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_DESCRIPTION_BYTES) {
      await reader.cancel().catch(() => {});
      throw new Error('Description too large');
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks).toString('utf8');
}

/**
 * Fetch and parse the description at `url` (an http URL on the address of the
 * device, see descriptionUrlOf). Redirects are refused: they could lead away
 * from the device.
 */
export async function readDescription(url, fetchImpl = globalThis.fetch) {
  const response = await fetchImpl(url, {
    redirect: 'error',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  return parseDescription(await readBounded(response));
}

/** "Denon AVR-S650H", "Samsung Electronics SEC30C…": the model shown in Gladys. */
export function modelOf(info) {
  const manufacturer = info?.manufacturer ?? '';
  const model = info?.modelName ?? '';
  if (!model) {
    return manufacturer;
  }
  return model.toLowerCase().startsWith(manufacturer.toLowerCase()) || !manufacturer
    ? model
    : `${manufacturer} ${model}`;
}
