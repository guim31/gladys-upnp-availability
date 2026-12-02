// -----------------------------------------------------------------------------
// Dashboard widget (manifest `widgets`, Gladys 5.1+): `devices`.
//
// The device box shows one device. The widget shows several at a glance: one
// status line per device, "On" in green or "Off" in red, followed by the IP
// address (on) or the time of the last answer (off); the details can be hidden.
// Budget (8 components): one status list of 10 devices at most, and a text when
// there is nothing to show. The names are the ones given in Gladys.
// -----------------------------------------------------------------------------

import { WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { WIDGET_KEY } from './tracker.js';

export const MAX_STATUS_ITEMS = 10;
export const TTL_SECONDS = 30;
const MAX_VALUE = 40;

export const TEXT = {
  empty: {
    en: 'No UPnP device yet: add one in the Discover tab of the UPnP Presence integration.',
    fr: "Aucun appareil UPnP pour l'instant : ajoutez-en un dans l'onglet Découverte de l'intégration Présence UPnP.",
    de: 'Noch kein UPnP-Gerät: Füge eines im Tab „Entdecken“ der Integration UPnP-Präsenz hinzu.',
    es: 'Aún no hay dispositivos UPnP: añada uno en la pestaña Descubrir de la integración Presencia UPnP.',
  },
  on: { en: 'On', fr: 'Allumé', de: 'An', es: 'Encendido' },
  off: { en: 'Off', fr: 'Éteint', de: 'Aus', es: 'Apagado' },
  unknown: { en: 'Waiting', fr: 'En attente', de: 'Wartet', es: 'En espera' },
  seen: { en: 'seen', fr: 'vu', de: 'gesehen', es: 'visto' },
};

const t = (text, language) => text[language] ?? text.en;

/** Status value of one device, e.g. "On · 192.0.2.5" (40 characters at most). */
export function statusValue(view, language, details = true) {
  let value;
  let color;
  let detail = null;
  if (view.online === true) {
    value = t(TEXT.on, language);
    color = WIDGET_COLORS.SUCCESS;
    detail = view.address;
  } else if (view.online === false) {
    value = t(TEXT.off, language);
    color = WIDGET_COLORS.DANGER;
    detail = view.lastSeenText ? `${t(TEXT.seen, language)} ${view.lastSeenText}` : null;
  } else {
    value = t(TEXT.unknown, language);
    color = WIDGET_COLORS.NEUTRAL;
  }
  if (details && detail) {
    value = `${value} · ${detail}`;
  }
  return { value: value.slice(0, MAX_VALUE), color };
}

/** The devices a widget instance shows: the chosen ones, else every created one. */
function selectedViews(tracker, settings) {
  const created = [...tracker.createdDevices()].map(([id, device]) => ({ id, device }));
  const chosen = Array.isArray(settings?.devices) ? settings.devices : [];
  const list =
    chosen.length === 0
      ? created.sort((a, b) => String(a.device.name).localeCompare(String(b.device.name)))
      : chosen
          .map((externalId) => created.find(({ device }) => device.external_id === externalId))
          .filter(Boolean);
  return list.slice(0, MAX_STATUS_ITEMS).map(({ id, device }) => tracker.view(id, device));
}

export const WIDGETS = {
  [WIDGET_KEY]: {
    async get(tracker, { settings, language = 'en' }) {
      const views = selectedViews(tracker, settings);
      if (views.length === 0) {
        return {
          ttl_seconds: TTL_SECONDS,
          components: [{ type: 'text', variant: 'body', text: t(TEXT.empty, language) }],
        };
      }
      const details = settings?.show_details !== false;
      return {
        ttl_seconds: TTL_SECONDS,
        components: [
          {
            type: 'status',
            items: views.map((view) => ({
              label: String(view.name).slice(0, 40),
              ...statusValue(view, language, details),
            })),
          },
        ],
      };
    },
  },
};
