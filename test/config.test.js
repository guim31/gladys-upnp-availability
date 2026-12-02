import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CONFIG, normalizeConfig, offlineDelayOf } from '../src/config.js';

test('normalizeConfig: defaults, and anything unknown falls back to them', () => {
  assert.deepEqual(normalizeConfig(), { searchInterval: 60, offlineAfter: null, language: 'fr' });
  assert.deepEqual(normalizeConfig(DEFAULT_CONFIG), normalizeConfig({}));
  assert.deepEqual(
    normalizeConfig({ search_interval: '30', offline_after: '300', language: 'de' }),
    { searchInterval: 30, offlineAfter: 300, language: 'de' },
  );
  assert.deepEqual(
    normalizeConfig({ search_interval: '7', offline_after: 'never', language: 'it' }),
    normalizeConfig({}),
  );
  assert.deepEqual(normalizeConfig(null), normalizeConfig({}));
});

test('offline delay: the announced lifetime, between 3 searches and 10 minutes', () => {
  const auto = normalizeConfig({});
  assert.equal(offlineDelayOf(auto, 180), 180); // Denon / HEOS
  assert.equal(offlineDelayOf(auto, 60), 180); // printer: 3 searches at least
  assert.equal(offlineDelayOf(auto, 1800), 600); // box, TV: 10 minutes at most
  assert.equal(offlineDelayOf(auto, null), 600);
  const slow = normalizeConfig({ search_interval: '300' });
  assert.equal(offlineDelayOf(slow, 180), 900);
  const fixed = normalizeConfig({ offline_after: '120' });
  assert.equal(offlineDelayOf(fixed, 1800), 120);
  // A fixed delay never goes below two searches.
  const tight = normalizeConfig({ offline_after: '120', search_interval: '300' });
  assert.equal(offlineDelayOf(tight, 60), 600);
});
