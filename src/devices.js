// -----------------------------------------------------------------------------
// One Gladys device per UPnP root device (TV, console, NAS, box, speaker...).
//
// Features (couples checked against the Gladys front, see
// test/gladys-rules.test.js):
//   - online     presence-sensor/binary, read only: the green "presence
//                detected" / red "no presence" badge, a Yes/No condition in
//                scenes, kept in history;
//   - address    text/text: the IP address of the last answer (it follows
//                DHCP changes, the device being known by its UUID);
//   - last_seen  text/text: local date and time of the last answer.
//
// Published with should_poll: false: the searches run on the container's own
// timer (src/tracker.js), at the interval of the configuration.
// -----------------------------------------------------------------------------

import { DEVICE_FEATURE_CATEGORIES, DEVICE_FEATURE_TYPES } from '@gladysassistant/integration-sdk';

export const DEVICE_TYPE = 'upnp';
export const FEATURE_KEYS = { ONLINE: 'online', ADDRESS: 'address', LAST_SEEN: 'last_seen' };

// Feature names, frozen at creation in Gladys (language of the configuration).
export const NAMES = {
  en: { online: 'Switched on', address: 'IP address', last_seen: 'Last answer' },
  fr: { online: 'Allumé', address: 'Adresse IP', last_seen: 'Dernière réponse' },
  de: { online: 'Eingeschaltet', address: 'IP-Adresse', last_seen: 'Letzte Antwort' },
  es: { online: 'Encendido', address: 'Dirección IP', last_seen: 'Última respuesta' },
};

/** External ids of a device and of its features. */
export function deviceIds(gladys, id) {
  const ids = gladys.externalIds(DEVICE_TYPE, id);
  return {
    device: ids.device,
    online: ids.feature(FEATURE_KEYS.ONLINE),
    address: ids.feature(FEATURE_KEYS.ADDRESS),
    lastSeen: ids.feature(FEATURE_KEYS.LAST_SEEN),
  };
}

/** The platform id of a device, from its external id (null if not ours). */
export function idOfExternalId(gladys, externalId) {
  const prefix = gladys.externalIds(DEVICE_TYPE, '').device;
  if (typeof externalId !== 'string' || !externalId.startsWith(prefix)) {
    return null;
  }
  return externalId.slice(prefix.length).split(':')[0] || null;
}

/** The name proposed in the Discovery tab (the user may rename the device). */
export function defaultName(entry) {
  return entry.friendlyName || `UPnP ${entry.ip}`;
}

/**
 * The product of a SERVER header ("Linux/2.0 UPnP/1.0 Box/1.0" → "Box"), the
 * model of a device whose description could not be read.
 */
export function productOf(server) {
  const tokens = String(server ?? '').split(/\s+/);
  const upnp = tokens.findIndex((token) => /^UPnP\//i.test(token));
  const product = upnp === -1 ? '' : (tokens[upnp + 1] ?? '');
  return product.split('/')[0].slice(0, 40);
}

/**
 * The discovery payload of a device.
 * @param {object} gladys
 * @param {object} entry what the tracker knows of the device (src/tracker.js)
 * @param {string} language language of the feature names
 */
export function buildDevice(gladys, entry, language = 'en') {
  const ids = deviceIds(gladys, entry.id);
  const names = NAMES[language] ?? NAMES.en;
  const text = (name, externalId) => ({
    name,
    external_id: externalId,
    category: DEVICE_FEATURE_CATEGORIES.TEXT,
    type: DEVICE_FEATURE_TYPES.TEXT.TEXT,
    read_only: true,
    has_feedback: false,
    keep_history: false,
    min: 0,
    max: 0,
  });
  return {
    name: defaultName(entry).slice(0, 60),
    external_id: ids.device,
    model: (entry.model || productOf(entry.server) || 'UPnP').slice(0, 60),
    should_poll: false,
    params: [{ name: 'UDN', value: `uuid:${entry.id}` }],
    features: [
      {
        name: names.online,
        external_id: ids.online,
        category: DEVICE_FEATURE_CATEGORIES.PRESENCE_SENSOR,
        type: DEVICE_FEATURE_TYPES.SENSOR.BINARY,
        read_only: true,
        has_feedback: false,
        keep_history: true,
        min: 0,
        max: 1,
      },
      text(names.address, ids.address),
      text(names.last_seen, ids.lastSeen),
    ],
  };
}
