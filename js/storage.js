// Lưu và đọc dữ liệu từ localStorage (an toàn kể cả khi trình duyệt chặn lưu trữ)
import { API, VOICE } from './config.js';
import { isNumber, isValidTimezone, validLocation } from './model.js';

const CACHE_KEY = 'weather-air:cache:v1';
const UNIT_KEY = 'weather-air:unit:v1';
const THEME_KEY = 'weather-air:theme:v1';

export function saveCache(bundle) {
  try {
    const airError = bundle.airError ? { message: bundle.airError.message } : null;
    localStorage.setItem(CACHE_KEY, JSON.stringify({ ...bundle, airError }));
    return true;
  } catch { return false; }
}

export function readCache(now = Date.now()) {
  try {
    const bundle = JSON.parse(localStorage.getItem(CACHE_KEY));
    if (!bundle || !validLocation(bundle.location) || !isNumber(bundle.fetchedAt)) return null;
    const age = now - bundle.fetchedAt;
    if (age < -60000 || age > API.maxCacheAge) return null;
    const { weather } = bundle;
    if (!isNumber(weather?.current?.time) || !isValidTimezone(weather.timezone)) return null;
    if (!Array.isArray(weather.hourly) || weather.hourly.length !== 24 || !weather.hourly.every(h => isNumber(h?.time))) return null;
    if (!Array.isArray(weather.daily) || weather.daily.length < 5 || !weather.daily.every(d => isNumber(d?.time))) return null;
    return bundle;
  } catch { return null; }
}

export function readUnit() {
  try { return localStorage.getItem(UNIT_KEY) === 'F' ? 'F' : 'C'; }
  catch { return 'C'; }
}

export function saveUnit(unit) {
  try { localStorage.setItem(UNIT_KEY, unit); } catch {}
}

// ---------------------------------------------------------------------
// LỊCH SỬ NGÀY (so sánh "so với hôm qua"): mỗi địa điểm / ngày chỉ 1 bản chụp gọn
// ---------------------------------------------------------------------
const MAX_HISTORY_ENTRIES = 8;
const historyStore = () => globalThis.localStorage;
const historyId = (locKey, date) => `${locKey}|${date}`;

export function readHistory(storage = historyStore()) {
  try {
    const data = JSON.parse(storage.getItem(VOICE.historyKey));
    return data && typeof data.snapshots === 'object' && data.snapshots ? data.snapshots : {};
  } catch { return {}; }
}

// Ghi đè bản chụp của đúng ngày đó; chỉ giữ vài bản mới nhất để không phình bộ nhớ
export function saveHistorySnapshot(snapshot, storage = historyStore()) {
  if (!snapshot?.locKey || !snapshot?.date) return false;
  try {
    const snapshots = readHistory(storage);
    snapshots[historyId(snapshot.locKey, snapshot.date)] = snapshot;
    const keep = Object.entries(snapshots)
      .sort((a, b) => String(b[1].date).localeCompare(String(a[1].date)))
      .slice(0, MAX_HISTORY_ENTRIES);
    storage.setItem(VOICE.historyKey, JSON.stringify({ version: 1, snapshots: Object.fromEntries(keep) }));
    return true;
  } catch { return false; }
}

export function findHistorySnapshot(locKey, date, storage = historyStore()) {
  return readHistory(storage)[historyId(locKey, date)] ?? null;
}

// ---------------------------------------------------------------------
// TỰ ĐỔI MÀU THEO THỜI TIẾT (công tắc giao diện); mặc định BẬT
// ---------------------------------------------------------------------
export function readAutoTheme() {
  try { return JSON.parse(localStorage.getItem(THEME_KEY))?.auto !== false; }
  catch { return true; }
}

export function saveAutoTheme(auto) {
  try { localStorage.setItem(THEME_KEY, JSON.stringify({ auto: auto !== false })); return true; }
  catch { return false; }
}
