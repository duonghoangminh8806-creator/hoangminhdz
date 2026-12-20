// Cập nhật giao diện DOM dựa trên dữ liệu đã xử lý
import { aqiCategory, isNumber, localTime, temperature, temperatureColor, timeOfDay, weatherAppearance, windDirection } from './model.js';
import { getNoticeConfig } from './notifications.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const THEMES = ['sunny', 'rainy', 'night', 'snowy', 'cloudy'];
const TIME_FMT = { hour: '2-digit', minute: '2-digit' };
const DATE_TIME_FMT = { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' };
const DAY_KEY_FMT = { year: 'numeric', month: '2-digit', day: '2-digit' };
const formatters = {
  0: new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 }),
  1: new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 }),
};

const byId = id => document.getElementById(id);
const setText = (id, val) => { byId(id).textContent = val; };
const formatNum = (val, digits = 0) => (isNumber(val) ? formatters[digits].format(val) : '—');
const formatTemp = (val, unit) => (isNumber(val) ? `${formatNum(temperature(val, unit))}°${unit}` : '—');

function makeEl(tag, className = '', text = '', ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== '') node.textContent = text;
  if (children.length) node.append(...children);
  return node;
}

function makeButton(className, text, dataKey, dataVal, ...children) {
  const btn = makeEl('button', className, text, ...children);
  btn.type = 'button';
  btn.dataset[dataKey] = String(dataVal);
  return btn;
}

function makeIcon(href, className = '') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  if (className) svg.setAttribute('class', className);
  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', href);
  svg.append(use);
  return svg;
}

const setPressed = (sel, key, val) => document.querySelectorAll(sel).forEach(b => b.setAttribute('aria-pressed', String(b.dataset[key] === val)));
export const updateUnitButtons = unit => setPressed('[data-unit]', 'unit', unit);
export const updateMetricButtons = metric => setPressed('[data-metric]', 'metric', metric);

export function setLoading(loading) {
  byId('dashboard').setAttribute('aria-busy', String(loading));
  byId('dashboard').classList.toggle('is-loading', loading);
  byId('refresh-button').disabled = loading;
}

const CONNECTION_STATES = {
  online: { label: 'Trực tuyến', icon: 'wifi' },
  offline: { label: 'Ngoại tuyến', icon: 'wifi-off' },
  reconnecting: { label: 'Đang cập nhật…', icon: 'refresh' },
  error: { label: 'Lỗi kết nối', icon: 'alert' },
};

function setIcon(id, iconName) {
  const iconEl = byId(id);
  const useEl = iconEl?.querySelector('use');
  if (useEl) useEl.setAttribute('href', `assets/ui-icons.svg#${iconName}`);
}

/**
 * Hiển thị thanh thông báo theo cấu hình ưu tiên NOTICE_CONFIG.
 * Tham số thứ ba tương thích ngược: boolean (canRetry) hoặc object tùy chọn.
 */
export function showNotice(type, message, options = false) {
  const notice = byId('notice');
  const config = getNoticeConfig(type);
  const opts = typeof options === 'boolean' ? { canRetry: options } : (options ?? {});
  const text = message ?? '';
  const hasMessage = Boolean(text);
  const labelText = opts.label
    ? `${config.label} · ${opts.label}`
    : config.label;
  const iconName = opts.icon || config.icon;

  // Luôn gán đầy đủ thuộc tính ưu tiên & ARIA trước khi cập nhật nội dung
  notice.dataset.type = config.visualLevel;
  notice.dataset.priority = config.priority;
  notice.setAttribute('role', config.role);
  notice.setAttribute('aria-live', config.ariaLive);
  notice.setAttribute('aria-atomic', 'true');

  setIcon('notice-icon', iconName);
  setText('notice-label', labelText);

  const retryBtn = byId('retry-button');
  retryBtn.hidden = !hasMessage || !opts.canRetry;
  if (opts.retryLabel) {
    retryBtn.textContent = opts.retryLabel;
    retryBtn.setAttribute('aria-label', `${opts.retryLabel} tải dữ liệu thời tiết`);
  } else {
    retryBtn.textContent = 'Thử lại';
    retryBtn.setAttribute('aria-label', 'Thử lại tải dữ liệu thời tiết');
  }

  // Cập nhật textContent để trình đọc màn hình đọc chính xác và tránh XSS
  notice.hidden = !hasMessage;
  setText('notice-text', text);
}

// Cập nhật nhãn trạng thái kết nối bằng cả biểu tượng, chữ và màu sắc
export function updateConnectionStatus(state, customLabel = '') {
  const badge = byId('connection-status');
  if (!badge) return;
  const info = CONNECTION_STATES[state] ?? CONNECTION_STATES.reconnecting;
  badge.dataset.state = CONNECTION_STATES[state] ? state : 'reconnecting';
  const useEl = badge.querySelector('use');
  if (useEl) useEl.setAttribute('href', `assets/ui-icons.svg#${info.icon}`);
  setText('connection-status-text', customLabel || info.label);

  const dot = document.querySelector('.status-dot');
  if (dot) dot.classList.toggle('connected', state === 'online');
}

// Cập nhật hiển thị trạng thái cài đặt âm thanh và phản hồi thao tác
export function updateSoundSettings({ enabled, supported = true, feedback = undefined, isError = false } = {}) {
  const toggle = byId('sound-toggle');
  if (typeof enabled === 'boolean' && toggle) {
    toggle.checked = enabled;
    toggle.setAttribute('aria-checked', String(enabled));
  }

  const stateBadge = byId('sound-state-label');
  if (stateBadge && typeof enabled === 'boolean') {
    stateBadge.dataset.state = enabled ? 'on' : 'off';
    const useEl = stateBadge.querySelector('use');
    if (useEl) useEl.setAttribute('href', `assets/ui-icons.svg#${enabled ? 'volume' : 'volume-off'}`);
    setText('sound-state-text', enabled ? 'Đang bật' : 'Đang tắt');
  }

  const testButton = byId('test-sound-button');
  if (testButton && !supported) {
    testButton.setAttribute('aria-describedby', 'sound-feedback');
  }

  const feedbackEl = byId('sound-feedback');
  if (feedbackEl && feedback !== undefined) {
    feedbackEl.textContent = feedback;
    feedbackEl.classList.toggle('is-error', Boolean(isError));
  }
}

export function searchFeedback(message = '', searching = false) {
  setText('search-feedback', message);
  byId('search-feedback').classList.toggle('searching', searching);
  byId('city-input').setAttribute('aria-invalid', String(Boolean(message && !searching)));
  byId('search-button').disabled = searching;
}

export function closeResults() {
  byId('search-results').hidden = true;
  byId('search-results').replaceChildren();
}

export function renderSearchResults(locations) {
  const items = locations.map((loc, i) => {
    const region = [loc.admin1, loc.country].filter(Boolean).join(' · ');
    return makeEl('li', '', '', makeButton('', loc.name, 'result', i, makeEl('span', '', region)));
  });
  byId('search-results').replaceChildren(makeEl('p', '', 'Chọn đúng thành phố và quốc gia'), makeEl('ul', '', '', ...items));
  byId('search-results').hidden = false;
}

export function renderQuickCities(locations) {
  byId('quick-cities').replaceChildren(...locations.map((loc, i) => makeButton('city-link', loc.name, 'city', i)));
}

export function updateClock(timezone) {
  setText('city-clock', `${localTime(Date.now() / 1000, timezone, TIME_FMT)} · Giờ địa phương`);
}

export function updateDataStatus(bundle, isCached) {
  // Mốc thời gian gốc do API trả về (không phải giờ máy lúc fetch xong)
  const time = localTime(bundle.weather.current.time, bundle.weather.timezone, DATE_TIME_FMT);
  const cacheBadge = byId('cache-badge');
  if (cacheBadge) cacheBadge.hidden = !isCached;
  setText('data-status', `${isCached ? 'Lưu lúc' : 'Dữ liệu lúc'} ${time} · ${bundle.location.name}`);
  const dot = document.querySelector('.status-dot');
  if (dot) dot.classList.toggle('connected', !isCached && navigator.onLine);
}

export function clearDataStatus(message = 'Chưa có dữ liệu đã lưu') {
  const cacheBadge = byId('cache-badge');
  if (cacheBadge) cacheBadge.hidden = true;
  setText('data-status', message);
}

function renderAir(air, airError, timezone) {
  const category = aqiCategory(air?.aqi);
  const hasAqi = isNumber(air?.aqi) && air.aqi >= 0;
  const ratio = hasAqi ? Math.min(air.aqi, 500) / 500 : 0;
  const angle = Math.PI * (1 - ratio);

  document.querySelector('.air-card').style.setProperty('--aqi-color', category.color);
  setText('aqi-number', formatNum(air?.aqi, 1));
  setText('aqi-category', category.label);
  setText('pm25', formatNum(air?.pm25, 1));
  setText('pm10', formatNum(air?.pm10, 1));
  setText('aqi-gauge-title', hasAqi ? `US AQI ${formatNum(air.aqi, 1)}, ${category.label}. Thang 0 đến 500.` : 'Chưa có chỉ số AQI');

  byId('aqi-arc').style.strokeDasharray = `${ratio * 100} 100`;
  const marker = byId('aqi-marker');
  marker.setAttribute('cx', String(120 + 92 * Math.cos(angle)));
  marker.setAttribute('cy', String(120 - 92 * Math.sin(angle)));
  marker.style.display = hasAqi ? '' : 'none';

  let note = 'Chưa có dữ liệu không khí cho vị trí này.';
  if (airError?.message) note = airError.message;
  else if (air) note = `Giờ dữ liệu ${localTime(air.time, timezone, TIME_FMT)} · Mô hình CAMS qua Open-Meteo.`;
  setText('air-note', note);
}

function renderForecast(weather, unit) {
  const today = localTime(weather.current.time, weather.timezone, DAY_KEY_FMT);
  const cards = weather.daily.map(day => {
    const info = weatherAppearance(day.code);
    const isToday = localTime(day.time, weather.timezone, DAY_KEY_FMT) === today;
    const temps = makeEl('p', 'forecast-temperatures', '',
      makeEl('strong', '', `${formatNum(temperature(day.high, unit))}°`),
      makeEl('span', '', `${formatNum(temperature(day.low, unit))}°`),
    );
    temps.setAttribute('aria-label', `Cao nhất ${formatTemp(day.high, unit)}, thấp nhất ${formatTemp(day.low, unit)}`);
    const rain = makeEl('p', 'forecast-rain', '', makeIcon('assets/ui-icons.svg#drop'), makeEl('span', '', `${formatNum(day.rain)}%`));
    rain.setAttribute('aria-label', `Xác suất mưa cao nhất ${formatNum(day.rain)} phần trăm`);

    return makeEl('article', isToday ? 'forecast-card today' : 'forecast-card', '',
      makeEl('h3', '', isToday ? 'Hôm nay' : localTime(day.time, weather.timezone, { weekday: 'long' })),
      makeEl('p', 'forecast-date', localTime(day.time, weather.timezone, { day: '2-digit', month: '2-digit' })),
      makeIcon(`assets/weather.svg#${info.kind}`, 'forecast-icon'),
      makeEl('p', 'forecast-condition', info.description),
      temps, rain,
    );
  });
  byId('forecast-rail').replaceChildren(...cards);
  setText('forecast-heading', `Dự báo ${weather.daily.length} ngày`);
}

function renderHourlyTable(weather, unit) {
  setText('table-temperature-unit', `Nhiệt độ (°${unit})`);
  setText('hourly-caption', `Nhiệt độ và độ ẩm theo múi giờ ${weather.timezone}`);
  const rows = weather.hourly.map(hour => {
    const th = makeEl('th', '', localTime(hour.time, weather.timezone, DATE_TIME_FMT));
    th.scope = 'row';
    return makeEl('tr', '', '', th, makeEl('td', '', formatNum(temperature(hour.temperature, unit), 1)), makeEl('td', '', formatNum(hour.humidity)));
  });
  byId('hourly-table-body').replaceChildren(...rows);
}

// ---------------------------------------------------------------------
// THEME THÍCH ỨNG: data-time (giờ địa phương) tách bạch với data-weather (5 theme có sẵn)
// ---------------------------------------------------------------------
let lastTempColor = '';

// Bật/tắt "Tự đổi màu theo thời tiết"; tắt thì CSS quay về nền trung tính tương phản cao
export function setAutoTheme(enabled) {
  document.documentElement.dataset.autotheme = enabled ? 'on' : 'off';
}

// Chỉ ghi DOM khi giá trị thực sự đổi để không kích hoạt repaint thừa mỗi chu kỳ làm mới
export function applyTheme(bundle, now = Date.now() / 1000) {
  const root = document.documentElement;
  const { timezone, daily, current } = bundle.weather;
  const time = timeOfDay(now, timezone, daily?.[0]?.sunrise, daily?.[0]?.sunset);
  if (root.dataset.time !== time) root.dataset.time = time;

  // Màu nhiệt độ chỉ dùng cho gạch chân số nhiệt và đường biểu đồ, không nhuộm nền trang
  const dark = time === 'night' && root.dataset.autotheme === 'on';
  const heat = temperatureColor(current.temperature_2m, dark);
  if (heat !== lastTempColor) {
    lastTempColor = heat;
    root.style?.setProperty('--temp-color', heat);
  }
  // Thanh trình duyệt di động theo màu nền hiện tại
  if (typeof globalThis.getComputedStyle === 'function') {
    const background = globalThis.getComputedStyle(root).getPropertyValue('--p-bg').trim();
    if (background) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', background);
  }
}

export function renderBundle(bundle, unit, isCached = false) {
  const { weather, location, air, airError } = bundle;
  const { current } = weather;
  const info = weatherAppearance(current.weather_code, current.is_day);

  THEMES.forEach(t => document.documentElement.classList.toggle(`theme-${t}`, t === info.theme));
  document.documentElement.dataset.weather = info.theme;
  applyTheme(bundle);

  const region = location.admin1 !== location.name ? location.admin1 : '';
  setText('local-date', localTime(current.time, weather.timezone, { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' }));
  setText('current-heading', location.name);
  setText('location-subtitle', [region, location.country].filter(Boolean).join(' · ') || 'Theo tọa độ thiết bị của bạn');
  setText('weather-tag', current.is_day === 0 ? 'Ban đêm' : 'Ban ngày');
  setText('current-temperature', formatNum(temperature(current.temperature_2m, unit)));
  setText('current-unit', `°${unit}`);
  setText('weather-description', info.description);
  setText('feels-like', formatTemp(current.apparent_temperature, unit));
  byId('current-icon').querySelector('use').setAttribute('href', `assets/weather.svg#${info.kind}`);
  byId('current-icon').setAttribute('aria-label', info.description);

  setText('humidity', formatNum(current.relative_humidity_2m));
  setText('wind-speed', formatNum(current.wind_speed_10m, 1));
  setText('wind-direction', `Hướng ${windDirection(current.wind_direction_10m)}`);
  setText('pressure', formatNum(current.surface_pressure));

  const today = weather.daily[0];
  setText('sunrise', localTime(today.sunrise, weather.timezone, TIME_FMT));
  setText('sunset', localTime(today.sunset, weather.timezone, TIME_FMT));
  setText('high-low', `Cao ${formatTemp(today.high, unit)} / Thấp ${formatTemp(today.low, unit)}`);
  setText('temperature-legend', `Nhiệt độ (°${unit})`);
  setText('chart-timezone', weather.timezone);
  setText('hourly-range', `${localTime(weather.hourly[0].time, weather.timezone, DATE_TIME_FMT)} → ${localTime(weather.hourly.at(-1).time, weather.timezone, DATE_TIME_FMT)}`);

  renderAir(air, airError, weather.timezone);
  renderForecast(weather, unit);
  renderHourlyTable(weather, unit);
  updateUnitButtons(unit);
  updateClock(weather.timezone);
  updateDataStatus(bundle, isCached);
}
