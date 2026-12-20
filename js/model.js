// Các hàm tính toán và chuẩn hóa dữ liệu (không dùng DOM hay mạng để dễ test)
export const isNumber = val => typeof val === 'number' && Number.isFinite(val);
export const toFahrenheit = c => (isNumber(c) ? (c * 9) / 5 + 32 : null);
export const temperature = (c, unit) => (unit === 'F' ? toFahrenheit(c) : c);

export function validLocation(loc) {
  if (!loc || typeof loc.name !== 'string' || !loc.name.trim()) return false;
  return isNumber(loc.latitude) && Math.abs(loc.latitude) <= 90 && isNumber(loc.longitude) && Math.abs(loc.longitude) <= 180;
}

export function isValidTimezone(tz) {
  if (typeof tz !== 'string' || !tz.trim()) return false;
  try { new Intl.DateTimeFormat('vi-VN', { timeZone: tz }); return true; }
  catch { return false; }
}

const WEATHER_TEXT = {
  0: 'Trời quang', 1: 'Ít mây', 2: 'Mây rải rác', 3: 'Nhiều mây', 45: 'Sương mù', 48: 'Sương mù đóng băng',
  51: 'Mưa phùn nhẹ', 53: 'Mưa phùn', 55: 'Mưa phùn dày', 56: 'Mưa phùn băng nhẹ', 57: 'Mưa phùn băng',
  61: 'Mưa nhẹ', 63: 'Mưa vừa', 65: 'Mưa to', 66: 'Mưa băng nhẹ', 67: 'Mưa băng to',
  71: 'Tuyết nhẹ', 73: 'Tuyết rơi', 75: 'Tuyết dày', 77: 'Tuyết hạt',
  80: 'Mưa rào nhẹ', 81: 'Mưa rào', 82: 'Mưa rào to', 85: 'Mưa tuyết nhẹ', 86: 'Mưa tuyết to',
  95: 'Dông', 96: 'Dông kèm mưa đá', 97: 'Dông mạnh', 99: 'Dông kèm mưa đá to',
};
const THEME_BY_ICON = { sun: 'sunny', 'sun-cloud': 'sunny', snow: 'snowy', rain: 'rainy', storm: 'rainy' };

function getIconKind(code, isNight) {
  if (code === 0 || code === 1) return isNight ? 'moon' : 'sun';
  if (code === 2) return isNight ? 'moon-cloud' : 'sun-cloud';
  if (code === 45 || code === 48) return 'fog';
  if ([71, 73, 75, 77, 85, 86].includes(code)) return 'snow';
  if ([95, 96, 97, 99].includes(code)) return 'storm';
  if ([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return 'rain';
  return 'cloud';
}

export function weatherAppearance(code, isDay = 1) {
  const isNight = isDay === 0;
  const kind = getIconKind(code, isNight);
  const theme = isNight ? 'night' : (THEME_BY_ICON[kind] ?? 'cloudy');
  return { kind, theme, description: WEATHER_TEXT[code] ?? 'Chưa xác định điều kiện' };
}

export function aqiCategory(value) {
  if (!isNumber(value) || value < 0) return { label: 'Chưa có dữ liệu', color: '#687384', level: 'unknown' };
  if (value <= 50) return { label: 'Tốt', color: '#16845b', level: 'good' };
  if (value <= 100) return { label: 'Trung bình', color: '#946800', level: 'moderate' };
  if (value <= 150) return { label: 'Kém với nhóm nhạy cảm', color: '#b85114', level: 'sensitive' };
  if (value <= 200) return { label: 'Không lành mạnh', color: '#c02e3d', level: 'unhealthy' };
  if (value <= 300) return { label: 'Rất không lành mạnh', color: '#89424e', level: 'very-unhealthy' };
  return { label: 'Nguy hại', color: '#7e2536', level: 'hazardous' };
}

const dateFormatters = new Map();
export function localTime(epoch, timezone, options = {}) {
  if (!isNumber(epoch)) return '—';
  const key = JSON.stringify({ timezone, ...options });
  if (!dateFormatters.has(key)) dateFormatters.set(key, new Intl.DateTimeFormat('vi-VN', { timeZone: timezone, ...options }));
  return dateFormatters.get(key).format(epoch * 1000);
}

const DIRECTIONS = ['Bắc', 'Đông Bắc', 'Đông', 'Đông Nam', 'Nam', 'Tây Nam', 'Tây', 'Tây Bắc'];
export const windDirection = deg => (isNumber(deg) ? DIRECTIONS[((Math.round(deg / 45) % 8) + 8) % 8] : '—');

export function next24Hours(hourly, now) {
  const start = Array.isArray(hourly?.time) ? hourly.time.findIndex(t => isNumber(t) && t >= now) : -1;
  const times = start >= 0 ? hourly.time.slice(start, start + 24) : [];
  if (times.length < 24 || !times.every(isNumber)) throw new Error('INVALID_HOURLY');
  const pick = (list, i) => (isNumber(list?.[i]) ? list[i] : null);
  return times.map((time, i) => ({
    time,
    temperature: pick(hourly.temperature_2m, start + i),
    humidity: pick(hourly.relative_humidity_2m, start + i),
    // Các trường dưới đây phục vụ giọng đọc; thiếu thì là null (bản cache cũ không có)
    apparent: pick(hourly.apparent_temperature, start + i),
    rainProb: pick(hourly.precipitation_probability, start + i),
    code: pick(hourly.weather_code, start + i),
    wind: pick(hourly.wind_speed_10m, start + i),
    gust: pick(hourly.wind_gusts_10m, start + i),
  }));
}

export function normalizeWeather(raw) {
  const daily = raw?.daily;
  const hasDaily = Array.isArray(daily?.time) && daily.time.length >= 5 && daily.time.every(isNumber);
  if (!isNumber(raw?.current?.time) || !hasDaily || !isValidTimezone(raw.timezone)) throw new Error('INVALID_WEATHER');
  return {
    timezone: raw.timezone,
    current: raw.current,
    hourly: next24Hours(raw.hourly, raw.current.time),
    daily: daily.time.slice(0, 7).map((time, i) => ({
      time, code: daily.weather_code?.[i],
      high: daily.temperature_2m_max?.[i] ?? null, low: daily.temperature_2m_min?.[i] ?? null,
      rain: daily.precipitation_probability_max?.[i] ?? null,
      sunrise: daily.sunrise?.[i] ?? null, sunset: daily.sunset?.[i] ?? null,
    })),
  };
}

export function normalizeAir(raw, now) {
  const times = raw?.hourly?.time;
  const i = Array.isArray(times) ? times.findLastIndex(t => isNumber(t) && t <= now) : -1;
  if (i < 0 || now - times[i] > 3 * 3600) throw new Error('INVALID_AIR');
  const pick = list => (isNumber(list?.[i]) && list[i] >= 0 ? list[i] : null);
  return { time: times[i], aqi: pick(raw.hourly.us_aqi), pm25: pick(raw.hourly.pm2_5), pm10: pick(raw.hourly.pm10) };
}

// AQI và PM2.5 theo từng giờ, xếp thẳng hàng với mảng giờ thời tiết; giờ nào thiếu thì là null
export function normalizeAirHourly(raw, times) {
  const airTimes = raw?.hourly?.time;
  const index = new Map(Array.isArray(airTimes) ? airTimes.map((t, i) => [t, i]) : []);
  const pick = (list, i) => (i !== undefined && isNumber(list?.[i]) && list[i] >= 0 ? list[i] : null);
  return times.map(time => {
    const i = index.get(time);
    return { aqi: pick(raw?.hourly?.us_aqi, i), pm25: pick(raw?.hourly?.pm2_5, i) };
  });
}

// ---------------------------------------------------------------------
// BỐI CẢNH MÀU: khung giờ trong ngày (data-time) và dải màu theo nhiệt độ
// ---------------------------------------------------------------------
export const TIME_BUCKETS = Object.freeze(['day', 'dusk', 'night']);
const DUSK_MARGIN_MINUTES = 60;                  // hoàng hôn/bình minh: ±1 giờ quanh mốc mặt trời
const FALLBACK_DAY = [7 * 60, 17 * 60];          // 07:00-16:59 ban ngày
const FALLBACK_DUSK = [[5 * 60, 7 * 60], [17 * 60, 19 * 60]]; // 05:00-06:59 và 17:00-18:59

const clockFormatters = new Map();
function minutesOfDay(epoch, timezone) {
  if (!isNumber(epoch) || !isValidTimezone(timezone)) return null;
  if (!clockFormatters.has(timezone)) {
    clockFormatters.set(timezone, new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }));
  }
  const parts = Object.fromEntries(clockFormatters.get(timezone).formatToParts(epoch * 1000).map(p => [p.type, p.value]));
  return Number(parts.hour) * 60 + Number(parts.minute);
}

/**
 * Khung giờ theo GIỜ ĐỊA PHƯƠNG của thành phố: 'day' | 'dusk' | 'night'.
 * Có sunrise/sunset thì lấy mặt trời làm mốc (so theo phút trong ngày nên bản cache cũ vẫn đúng);
 * thiếu hoặc vô lý (cực địa) thì dùng mốc giờ mặc định. Dữ liệu hỏng trả 'day' (nền trung tính).
 */
export function timeOfDay(epoch, timezone, sunrise = null, sunset = null) {
  const now = minutesOfDay(epoch, timezone);
  if (now === null) return 'day';
  const rise = minutesOfDay(sunrise, timezone), set = minutesOfDay(sunset, timezone);
  if (rise !== null && set !== null && set > rise) {
    const near = mark => now >= mark - DUSK_MARGIN_MINUTES && now < mark + DUSK_MARGIN_MINUTES;
    if (near(rise) || near(set)) return 'dusk';
    return now >= rise && now < set ? 'day' : 'night';
  }
  if (now >= FALLBACK_DAY[0] && now < FALLBACK_DAY[1]) return 'day';
  return FALLBACK_DUSK.some(([from, to]) => now >= from && now < to) ? 'dusk' : 'night';
}

// Dải màu nhiệt: xanh lam -> xanh ngọc -> hổ phách -> cam. Có bản sáng hơn cho nền tối (đủ 3:1 với đồ họa)
const HEAT_STOPS = Object.freeze({
  light: [[5, '#2563eb'], [20, '#0d9488'], [33, '#d97706'], [40, '#c2410c']],
  dark: [[5, '#60a5fa'], [20, '#2dd4bf'], [33, '#fbbf24'], [40, '#fb923c']],
});
const NEUTRAL_HEAT = '#64748b';
const toRgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const toHex = rgb => `#${rgb.map(v => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

export function temperatureColor(celsius, dark = false) {
  if (!isNumber(celsius)) return NEUTRAL_HEAT;
  const stops = HEAT_STOPS[dark ? 'dark' : 'light'];
  if (celsius <= stops[0][0]) return stops[0][1];
  if (celsius >= stops.at(-1)[0]) return stops.at(-1)[1];
  const i = stops.findIndex(([t]) => celsius < t);
  const [t0, c0] = stops[i - 1], [t1, c1] = stops[i];
  const ratio = (celsius - t0) / (t1 - t0);
  const a = toRgb(c0), b = toRgb(c1);
  return toHex(a.map((v, k) => v + (b[k] - v) * ratio));
}
