// Gọi API thời tiết, chất lượng không khí, tìm kiếm thành phố và định vị
import { API } from './config.js';
import { normalizeAir, normalizeAirHourly, normalizeWeather, validLocation } from './model.js';

export class AppError extends Error {
  constructor(code, message, retryAfter = null, status = null) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.retryAfter = retryAfter;
    this.status = status;
  }
}

function getRetryTime(header) {
  const seconds = header?.trim() ? Number(header) : NaN;
  if (Number.isFinite(seconds)) return Date.now() + Math.max(1, seconds) * 1000;
  const dateMs = Date.parse(header);
  return Number.isFinite(dateMs) ? dateMs : Date.now() + 60000;
}

function buildUrl(base, params) {
  const url = new URL(base);
  url.search = new URLSearchParams(params).toString();
  return url;
}

export async function fetchJSON(url, { signal, timeout = API.timeout } = {}) {
  const controller = new AbortController();
  let timedOut = false;
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  else signal?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(() => { timedOut = true; abort(); }, timeout);

  try {
    const res = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
    // Phân biệt rõ HTTP 429, lỗi truy cập, lỗi máy chủ 5xx và lỗi HTTP khác
    if (res.status === 429) {
      throw new AppError(
        'RATE_LIMIT',
        'Dịch vụ đang giới hạn lượt gọi (HTTP 429). Vui lòng chờ trước khi thử lại.',
        getRetryTime(res.headers.get('Retry-After')),
        429,
      );
    }
    if (res.status === 401 || res.status === 403) {
      throw new AppError(
        'ACCESS',
        `Dịch vụ từ chối truy cập (HTTP ${res.status}). Hãy kiểm tra cấu hình hoặc thử lại sau.`,
        null,
        res.status,
      );
    }
    if (res.status >= 500) {
      throw new AppError(
        'HTTP',
        `Lỗi máy chủ dữ liệu (HTTP ${res.status}). Vui lòng thử lại sau.`,
        null,
        res.status,
      );
    }
    if (!res.ok) {
      throw new AppError(
        'HTTP',
        `Dịch vụ chưa thể xử lý yêu cầu (HTTP ${res.status}). Vui lòng thử lại.`,
        null,
        res.status,
      );
    }

    let jsonParseFailed = false;
    const body = await res.json().catch(() => {
      jsonParseFailed = true;
      return null;
    });
    if (jsonParseFailed) {
      throw new AppError(
        'INVALID_DATA',
        'Lỗi dữ liệu JSON: phản hồi từ máy chủ không đúng định dạng.',
        null,
        res.status,
      );
    }
    if (!body || typeof body !== 'object' || Array.isArray(body) || body.error) {
      throw new AppError('INVALID_DATA', 'Dịch vụ trả về dữ liệu JSON không hợp lệ.', null, res.status);
    }
    return body;
  } catch (err) {
    // Không biến AbortError do người dùng hủy yêu cầu thành thông báo lỗi
    if (signal?.aborted || (err?.name === 'AbortError' && !timedOut)) {
      throw new DOMException('Request cancelled', 'AbortError');
    }
    if (timedOut) {
      throw new AppError('TIMEOUT', 'Kết nối quá thời gian chờ. Hãy thử lại khi mạng ổn định.');
    }
    if (err instanceof AppError) throw err;
    // Phân biệt mất mạng (offline) và lỗi kết nối tới máy chủ khi vẫn đang trực tuyến
    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    throw new AppError(
      'NETWORK',
      isOffline
        ? 'Mất kết nối Internet. Vui lòng kiểm tra mạng và thử lại.'
        : 'Không kết nối được tới máy chủ dữ liệu dù thiết bị đang trực tuyến. Hãy thử lại sau.',
    );
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

export async function searchCities(query, signal) {
  const name = query.trim();
  if (name.length < 2 || name.length > 100) throw new AppError('SEARCH', 'Nhập tên thành phố từ 2 đến 100 ký tự.');
  const body = await fetchJSON(buildUrl(API.geocoding, { name, count: 6, language: 'vi', format: 'json' }), { signal });
  const list = Array.isArray(body.results) ? body.results : [];
  const cities = list.map(p => ({
    name: p.name, country: p.country ?? '', admin1: p.admin1 ?? '', latitude: p.latitude, longitude: p.longitude,
  })).filter(validLocation);
  if (!cities.length) throw new AppError('NOT_FOUND', 'Không tìm thấy thành phố. Thử tên khác hoặc tên không dấu, ví dụ Hanoi.');
  return cities;
}

export async function fetchDashboard(location, signal) {
  if (!validLocation(location)) throw new AppError('LOCATION', 'Tọa độ địa điểm không hợp lệ.');
  const common = { latitude: location.latitude, longitude: location.longitude, timezone: 'auto', timeformat: 'unixtime' };
  const weatherUrl = buildUrl(API.weather, {
    ...common,
    current: 'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,surface_pressure,wind_speed_10m,wind_direction_10m,wind_gusts_10m',
    hourly: 'temperature_2m,relative_humidity_2m,apparent_temperature,precipitation_probability,weather_code,wind_speed_10m,wind_gusts_10m',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,precipitation_probability_max',
    wind_speed_unit: 'kmh', temperature_unit: 'celsius', forecast_days: 7,
  });
  const airUrl = buildUrl(API.air, { ...common, hourly: 'us_aqi,pm2_5,pm10', forecast_days: 2 });

  // Tải song song thời tiết và không khí; nếu AQI lỗi thì vẫn giữ dữ liệu thời tiết
  const [rawWeather, airRes] = await Promise.all([
    fetchJSON(weatherUrl, { signal }),
    fetchJSON(airUrl, { signal }).then(raw => ({ raw, error: null })).catch(error => {
      if (error.name === 'AbortError') throw error;
      return { raw: null, error };
    }),
  ]);

  let weather;
  try { weather = normalizeWeather(rawWeather); }
  catch { throw new AppError('INVALID_DATA', 'Dữ liệu thời tiết bị thiếu hoặc sai cấu trúc. Vui lòng thử lại.'); }

  let air = null;
  let airError = airRes.error;
  if (airRes.raw) {
    try { air = normalizeAir(airRes.raw, weather.current.time); }
    catch { airError = new AppError('AIR_DATA', 'Dữ liệu không khí chưa có cho giờ hiện tại.'); }
  }
  // AQI/PM2.5 theo từng giờ, khớp với 24 giờ thời tiết (dùng cho khung giờ vàng và quét âm thanh)
  const airHourly = normalizeAirHourly(airRes.raw, weather.hourly.map(h => h.time));
  return { location, weather, air, airHourly, airError, fetchedAt: Date.now() };
}

const GEO_ERRORS = {
  1: 'Bạn chưa cho phép định vị. Hãy cấp quyền trong trình duyệt hoặc tìm theo tên thành phố.',
  2: 'Chưa xác định được vị trí. Hãy bật dịch vụ vị trí hoặc tìm tên thành phố.',
  3: 'Định vị quá thời gian chờ. Hãy thử lại hoặc tìm tên thành phố.',
};

export function detectLocation() {
  return new Promise((resolve, reject) => {
    if (!globalThis.isSecureContext) return reject(new AppError('GEO_SECURE', 'Định vị cần HTTPS hoặc localhost. Bạn vẫn có thể tìm theo tên thành phố.'));
    if (!navigator.geolocation) return reject(new AppError('GEO_UNAVAILABLE', 'Trình duyệt không hỗ trợ định vị. Hãy tìm theo tên thành phố.'));
    navigator.geolocation.getCurrentPosition(
      pos => resolve({ name: 'Vị trí của bạn', country: '', admin1: '', latitude: pos.coords.latitude, longitude: pos.coords.longitude }),
      err => reject(new AppError('GEOLOCATION', GEO_ERRORS[err.code] ?? GEO_ERRORS[2])),
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 },
    );
  });
}
