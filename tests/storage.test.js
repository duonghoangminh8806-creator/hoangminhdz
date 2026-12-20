import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { findHistorySnapshot, readCache, readHistory, readUnit, saveCache, saveHistorySnapshot } from '../js/storage.js';
import { normalizeWeather } from '../js/model.js';
import { location, weatherFixture } from './fixtures.js';

const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
afterEach(() => { if (original) Object.defineProperty(globalThis, 'localStorage', original); else delete globalThis.localStorage; });
function storage(value = null) {
  const map = new Map();
  if (value !== null) map.set('weather-air:cache:v1', value);
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: key => map.get(key) ?? null, setItem: (key, data) => map.set(key, data) } });
}
const bundle = () => ({ location, weather: normalizeWeather(weatherFixture()), air: null, airError: null, fetchedAt: Date.now() });
test('valid cache survives serialization and old cache expires', () => {
  storage();
  const data = bundle();
  assert.equal(saveCache(data), true);
  assert.equal(readCache().location.name, location.name);
  assert.equal(readCache(Date.now() + 25 * 3600000), null);
});
test('corrupt JSON and malformed cache are ignored safely', () => {
  storage('{broken'); assert.equal(readCache(), null);
  storage(JSON.stringify({ location })); assert.equal(readCache(), null);
  const data = bundle(); data.weather.hourly[0] = null;
  storage(JSON.stringify(data)); assert.equal(readCache(), null);
});
test('blocked browser storage does not crash loading or unit controls', () => {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('Denied'); } });
  assert.equal(readCache(), null);
  assert.equal(readUnit(), 'C');
  assert.equal(saveCache(bundle()), false);
});

const memoryStore = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };
const snap = (date, locKey = '21.03,105.85') => ({ locKey, date, high: 30, low: 22, aqi: 60, pm25: 15 });
test('history keeps one snapshot per location and day, under its own key', () => {
  const store = memoryStore();
  assert.equal(saveHistorySnapshot(snap('2026-11-08'), store), true);
  assert.equal(saveHistorySnapshot({ ...snap('2026-11-08'), high: 31 }, store), true);
  assert.equal(Object.keys(readHistory(store)).length, 1);
  assert.equal(findHistorySnapshot('21.03,105.85', '2026-11-08', store).high, 31);
  assert.equal(findHistorySnapshot('21.03,105.85', '2026-11-07', store), null);
  assert.ok(store.getItem('weather-air:history:v1'));
  assert.equal(store.getItem('weather-air:cache:v1'), null);
});
test('history is pruned to a few newest entries and rejects malformed input', () => {
  const store = memoryStore();
  for (let d = 1; d <= 12; d += 1) saveHistorySnapshot(snap(`2026-11-${String(d).padStart(2, '0')}`), store);
  const keys = Object.keys(readHistory(store));
  assert.equal(keys.length, 8);
  assert.ok(keys.some(k => k.endsWith('2026-11-12')) && !keys.some(k => k.endsWith('2026-11-01')));
  assert.equal(saveHistorySnapshot(null, store), false);
  assert.equal(saveHistorySnapshot({ date: '2026-11-01' }, store), false);
});
test('corrupt or blocked history storage is handled safely', () => {
  assert.deepEqual(readHistory({ getItem: () => '{broken' }), {});
  const blocked = { getItem() { throw new Error('Denied'); }, setItem() { throw new Error('Denied'); } };
  assert.deepEqual(readHistory(blocked), {});
  assert.equal(saveHistorySnapshot(snap('2026-11-08'), blocked), false);
});

import { readAutoTheme, saveAutoTheme } from '../js/storage.js';
test('auto theme defaults to ON, persists OFF and survives corrupt or blocked storage', () => {
  storage();
  assert.equal(readAutoTheme(), true);
  assert.equal(saveAutoTheme(false), true);
  assert.equal(readAutoTheme(), false);
  assert.equal(saveAutoTheme(true), true);
  assert.equal(readAutoTheme(), true);
  const map = new Map([['weather-air:theme:v1', '{broken']]);
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, v) } });
  assert.equal(readAutoTheme(), true);
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('Denied'); } });
  assert.equal(readAutoTheme(), true);
  assert.equal(saveAutoTheme(false), false);
});
