// -----------------------------------------------------------------------------
// Integration configuration: defaults (they mirror the `default` values of the
// manifest `config_schema`, see test/manifest.test.js) and normalization, so
// the rest of the code never deals with strings, blanks or `undefined`.
//
// Select values are strings in the manifest (stored by Gladys as typed); the
// normalized config holds numbers, in seconds.
// -----------------------------------------------------------------------------

export const LANGUAGES = ['en', 'fr', 'de', 'es'];

// Seconds between two searches (M-SEARCH sent by the core). Devices are
// published with should_poll: false: the container runs its own timer.
export const SEARCH_INTERVALS = ['30', '60', '120', '300'];

// Seconds without an answer before a device is shown off. `auto` follows the
// lifetime the device announces (CACHE-CONTROL max-age), bounded: see
// offlineDelayOf().
export const OFFLINE_DELAYS = ['auto', '120', '300', '600', '1800'];

// Bounds of the automatic delay: never less than three searches (a single lost
// UDP answer must not switch a TV off), never more than 10 minutes (routers and
// TVs announce 30 minutes, far too slow to tell they were switched off).
export const AUTO_MIN_SEARCHES = 3;
export const AUTO_MAX_SECONDS = 600;
// Lifetime assumed when a device announces none.
export const DEFAULT_MAX_AGE_SECONDS = 1800;

export const DEFAULT_CONFIG = {
  search_interval: '60',
  offline_after: 'auto',
  language: 'fr',
};

const pick = (value, allowed, fallback) =>
  allowed.includes(String(value)) ? String(value) : fallback;

/**
 * @param {Record<string, unknown>} raw the configuration returned by the SDK
 */
export function normalizeConfig(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const offline = pick(source.offline_after, OFFLINE_DELAYS, DEFAULT_CONFIG.offline_after);
  return {
    searchInterval: Number(
      pick(source.search_interval, SEARCH_INTERVALS, DEFAULT_CONFIG.search_interval),
    ),
    offlineAfter: offline === 'auto' ? null : Number(offline),
    language: LANGUAGES.includes(source.language) ? source.language : DEFAULT_CONFIG.language,
  };
}

/**
 * Seconds without any answer before a device is declared off.
 * @param {object} config normalized configuration
 * @param {number|null} maxAge lifetime announced by the device, in seconds
 */
export function offlineDelayOf(config, maxAge) {
  const floor = AUTO_MIN_SEARCHES * config.searchInterval;
  if (config.offlineAfter !== null) {
    // A fixed delay shorter than two searches would blink at every search.
    return Math.max(config.offlineAfter, 2 * config.searchInterval);
  }
  const announced = Number.isFinite(maxAge) && maxAge > 0 ? maxAge : DEFAULT_MAX_AGE_SECONDS;
  return Math.max(floor, Math.min(announced, AUTO_MAX_SECONDS));
}
