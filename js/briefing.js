// =====================================================================
//  js/briefing.js — LOGIC THUẦN CỦA GIỌNG ĐỌC DỰ BÁO (không dùng DOM)
// =====================================================================
//  - Đánh giá "có nên ra ngoài" theo 4 trục: lạnh, nóng, không khí, mưa/gió
//  - Dựng câu đọc theo kiểu Inverted Pyramid (kết luận trước, chi tiết sau)
//  - Khung giờ vàng, so với hôm qua, lời dặn gửi người thân
//  - Bộ đọc Web Speech (createSpeaker) và nhắc đọc khi đang mở trang
//  Mọi phép so ngưỡng chạy trên °C GỐC; chỉ đổi sang °F khi tạo chuỗi hiển thị.
import { DEFAULT_PROFILE, PROFILES, PROFILE_AGE_LIMITS, THRESHOLDS, VOICE } from './config.js';
import { isNumber, temperature, weatherAppearance } from './model.js';

/* ---------------------------------------------------------------------
 * 1. CÀI ĐẶT GIỌNG ĐỌC (weather-air:voice-settings:v1)
 * ------------------------------------------------------------------- */

// Tự đọc khi mở app MẶC ĐỊNH TẮT để không đè lên trình đọc màn hình (NVDA/VoiceOver/TalkBack)
export const DEFAULT_VOICE_SETTINGS = Object.freeze({
  autoSpeak: false, profile: DEFAULT_PROFILE, sensitive: false, concise: false,
  reminderEnabled: false, reminderTime: '07:00',
});

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export function sanitizeVoiceSettings(raw) {
  const d = DEFAULT_VOICE_SETTINGS;
  const o = raw && typeof raw === 'object' ? raw : {};
  return {
    autoSpeak: o.autoSpeak === true,
    profile: Object.hasOwn(PROFILES, o.profile) ? o.profile : d.profile,
    sensitive: o.sensitive === true,
    concise: o.concise === true,
    reminderEnabled: o.reminderEnabled === true,
    reminderTime: typeof o.reminderTime === 'string' && TIME_PATTERN.test(o.reminderTime) ? o.reminderTime : d.reminderTime,
  };
}

export function readVoiceSettings(storage = globalThis.localStorage) {
  try { return sanitizeVoiceSettings(JSON.parse(storage.getItem(VOICE.settingsKey))); }
  catch { return sanitizeVoiceSettings(null); }
}

export function saveVoiceSettings(settings, storage = globalThis.localStorage) {
  try { storage.setItem(VOICE.settingsKey, JSON.stringify(sanitizeVoiceSettings(settings))); return true; }
  catch { return false; }
}

// Mốc tuổi kín: <12 trẻ nhỏ; 12..59 người lớn; >=60 người cao tuổi
export function profileForAge(age) {
  if (!isNumber(age) || age < 0) return DEFAULT_PROFILE;
  if (age < PROFILE_AGE_LIMITS.childBelow) return 'child';
  return age >= PROFILE_AGE_LIMITS.seniorFrom ? 'senior' : 'adult';
}

/* ---------------------------------------------------------------------
 * 2. NGÀY GIỜ THEO MÚI GIỜ CỦA ĐỊA ĐIỂM
 * ------------------------------------------------------------------- */

const WEEKDAYS = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
const partFormatters = new Map();

function zonedParts(epoch, timezone) {
  if (!partFormatters.has(timezone)) {
    partFormatters.set(timezone, new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }));
  }
  const p = Object.fromEntries(partFormatters.get(timezone).formatToParts(epoch * 1000).map(x => [x.type, x.value]));
  const [year, month, day, hour, minute] = [p.year, p.month, p.day, p.hour, p.minute].map(Number);
  return { year, month, day, hour, minute, weekday: new Date(Date.UTC(year, month - 1, day)).getUTCDay() };
}

export const localHour = (epoch, timezone) => zonedParts(epoch, timezone).hour;
export const localDateKey = (epoch, timezone) => {
  const p = zonedParts(epoch, timezone);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
};

// Giọng đọc: "Thứ Sáu, ngày 19 tháng 12" (bỏ năm); văn bản hiển thị: "Thứ Sáu, 19/12/2026"
export function dateLabel(epoch, timezone, full = false) {
  const p = zonedParts(epoch, timezone);
  return full
    ? `${WEEKDAYS[p.weekday]}, ${p.day}/${p.month}/${p.year}`
    : `${WEEKDAYS[p.weekday]}, ngày ${p.day} tháng ${p.month}`;
}

export function ageText(seconds) {
  const minutes = Math.max(0, Math.round(seconds / 60));
  if (minutes < 60) return `${Math.max(minutes, 1)} phút`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `${hours} giờ` : `${Math.round(hours / 24)} ngày`;
}

// Lời nhắc mặc định khi không có lý do nào cần cảnh báo
const DEFAULT_TIPS = Object.freeze({
  child: 'Nhớ cho bé uống đủ nước khi chơi ngoài trời.',
  adult: 'Chúc bạn một ngày thuận lợi.',
  senior: 'Bác nhớ giữ ấm cổ và tránh gió lùa nhé.',
});
const placeName = loc => (!loc?.name || loc.name === 'Vị trí của bạn' ? 'vị trí của bạn' : loc.name);
const spokenTemp = (c, unit) => (isNumber(c) ? `${Math.round(temperature(c, unit))} độ ${unit === 'F' ? 'F' : 'C'}` : null);

/* ---------------------------------------------------------------------
 * 3. ĐÁNH GIÁ ĐA TRỤC: mỗi trục trả { level, reason, tip }
 * ------------------------------------------------------------------- */

const SEVERITY = { good: 0, unknown: 1, caution: 2, bad: 3 };
const WORSE = (a, b) => (SEVERITY[b] > SEVERITY[a] ? b : a);
const isStrict = (profile, sensitive) => sensitive === true || PROFILES[profile]?.strict === true;
const MISSING_NAMES = {
  aqi: 'chỉ số chất lượng không khí', pm25: 'số liệu bụi mịn', apparent_temperature: 'nhiệt độ cảm giác',
  weather_code: 'tình trạng mưa nắng', wind: 'tốc độ gió',
};
const axis = (name, level, reason = '', tip = '', rank = 9, missing = []) => ({ axis: name, level, reason, tip, rank, missing });

// Lấy gói số liệu gọn cho một thời điểm (hiện tại hoặc một giờ trong mảng 24 giờ)
export function snapshotFromBundle(bundle) {
  const c = bundle?.weather?.current ?? {};
  const h0 = bundle?.weather?.hourly?.[0] ?? {};
  const num = v => (isNumber(v) ? v : null);
  return {
    temperature: num(c.temperature_2m), apparent: num(c.apparent_temperature), humidity: num(c.relative_humidity_2m),
    code: num(c.weather_code), wind: num(c.wind_speed_10m), gust: num(c.wind_gusts_10m),
    rainProb: num(h0.rainProb), aqi: num(bundle?.air?.aqi), pm25: num(bundle?.air?.pm25),
  };
}

function hourSnapshot(hour, air) {
  const num = v => (isNumber(v) ? v : null);
  return {
    temperature: num(hour?.temperature), apparent: num(hour?.apparent), humidity: num(hour?.humidity), code: num(hour?.code),
    wind: num(hour?.wind), gust: num(hour?.gust), rainProb: num(hour?.rainProb), aqi: num(air?.aqi), pm25: num(air?.pm25),
  };
}

function coldAxis(s, strict, profile) {
  if (s.apparent === null) return axis('cold', 'unknown', '', '', 3, ['apparent_temperature']);
  const t = THRESHOLDS.cold;
  const careful = strict || profile !== 'adult';
  if (s.apparent <= t.severe) {
    return strict
      ? axis('cold', 'bad', 'trời rét đậm', 'Không nên ra ngoài nếu không cần thiết, nhất là sáng sớm và tối', 3)
      : axis('cold', 'caution', 'trời rét đậm', 'Mặc đủ ấm và chắn gió', 4);
  }
  if (s.apparent <= t.chilly) {
    return strict
      ? axis('cold', 'caution', 'trời rét', 'Mặc nhiều lớp áo ấm, hạn chế đứng lâu ngoài gió', 4)
      : axis('cold', 'good', '', 'Nên mặc nhiều lớp áo ấm', 9);
  }
  if (s.apparent <= t.cool) {
    return axis('cold', 'good', '', careful ? 'Mang áo khoác mỏng và giữ ấm cổ' : 'Nên mang áo khoác mỏng', 9);
  }
  return axis('cold', 'good');
}

function heatAxis(s, strict) {
  if (s.apparent === null) return axis('heat', 'unknown', '', '', 3, ['apparent_temperature']);
  const t = strict ? THRESHOLDS.heat.strict : THRESHOLDS.heat.adult;
  if (s.apparent >= t.bad) return axis('heat', 'bad', 'trời nắng nóng gắt', 'Tránh ra ngoài giữa trưa và uống đủ nước', 3);
  if (s.apparent >= t.caution) return axis('heat', 'caution', 'trời nóng', 'Đội mũ, mang theo nước và tránh nắng giữa trưa', 4);
  return axis('heat', 'good');
}

export function aqiWord(aqi) {
  if (!isNumber(aqi)) return null;
  if (aqi <= 50) return 'tốt';
  if (aqi <= 100) return 'trung bình';
  return aqi <= 150 ? 'kém' : 'xấu';
}

function airAxis(s, strict) {
  const missing = [];
  if (s.aqi === null) missing.push('aqi');
  if (s.pm25 === null) missing.push('pm25');
  if (s.aqi === null) return axis('air', 'unknown', '', '', 2, missing);
  const t = strict ? THRESHOLDS.air.strict : THRESHOLDS.air.adult;
  const mask = 'Đeo khẩu trang lọc bụi mịn';
  if (s.aqi > t.bad) return axis('air', 'bad', `không khí ${aqiWord(s.aqi)}`, mask, 2, missing);
  if (t.caution !== null && s.aqi > t.caution) return axis('air', 'caution', `không khí ${aqiWord(s.aqi)}`, mask, 4, missing);
  return axis('air', 'good', '', '', 9, missing);
}

function precipWindAxis(s, strict) {
  const t = THRESHOLDS;
  const missing = [];
  if (s.code === null) missing.push('weather_code');
  if (s.wind === null && s.gust === null) missing.push('wind');
  const gustMax = Math.max(s.wind ?? 0, s.gust ?? 0);
  const limit = strict ? t.wind.strict : t.wind.adult;
  const rainLimit = strict ? t.rainProb.strict : t.rainProb.adult;
  let found = null;
  if (t.stormCodes.includes(s.code)) found = axis('precipWind', 'bad', 'có dông', 'Ở trong nhà, tránh cây cao và khu đất trống', 1);
  else if ([71, 73, 75, 77, 85, 86].includes(s.code)) found = axis('precipWind', 'bad', 'có tuyết', 'Hạn chế ra đường vì trơn trượt', 1);
  else if (t.badCodes.includes(s.code)) found = axis('precipWind', 'bad', 'mưa lớn', 'Hoãn việc ra ngoài nếu có thể', 1);
  else if (gustMax >= limit.bad) found = axis('precipWind', 'bad', 'gió rất mạnh', 'Tránh đứng gần cây và biển quảng cáo', 4);
  else if (t.cautionCodes.includes(s.code)) found = axis('precipWind', 'caution', 'có mưa', 'Mang theo áo mưa hoặc ô', 4);
  else if (gustMax >= limit.caution) found = axis('precipWind', 'caution', 'gió khá mạnh', 'Cẩn thận khi đi xe và tránh gió lùa', 4);
  else if (s.rainProb !== null && s.rainProb >= rainLimit) found = axis('precipWind', 'caution', 'khả năng mưa cao', 'Mang theo ô', 4);
  if (found) return { ...found, missing };
  return axis('precipWind', missing.includes('weather_code') ? 'unknown' : 'good', '', '', 9, missing);
}

/**
 * Đánh giá tổng hợp. Không bỏ qua giá trị null: thiếu dữ liệu quan trọng => 'unknown',
 * tuyệt đối không kết luận "an toàn". Mức chung = trục nặng nhất.
 */
export function outdoorAdvice(snapshot, { profile = DEFAULT_PROFILE, sensitive = false } = {}) {
  const key = Object.hasOwn(PROFILES, profile) ? profile : DEFAULT_PROFILE;
  const strict = isStrict(key, sensitive);
  const axes = {
    cold: coldAxis(snapshot, strict, key), heat: heatAxis(snapshot, strict),
    air: airAxis(snapshot, strict), precipWind: precipWindAxis(snapshot, strict),
  };
  const list = Object.values(axes);
  const level = list.reduce((acc, a) => WORSE(acc, a.level), 'good');
  const missingFields = [...new Set(list.flatMap(a => a.missing))];
  // Thứ tự an toàn: dông/nguy hiểm > không khí rất xấu > nhiệt độ cực đoan > gió/mưa nhẹ
  const reasons = list.filter(a => a.reason)
    .sort((a, b) => a.rank - b.rank || SEVERITY[b.level] - SEVERITY[a.level])
    .slice(0, VOICE.maxReasons);
  const tip = reasons[0]?.tip || list.find(a => a.tip)?.tip || '';
  return { level, axes, reasons, missingFields, tip, strict, profile: key };
}

/* ---------------------------------------------------------------------
 * 4. CÁC CÂU THÀNH PHẦN CỦA CÂU ĐỌC
 * ------------------------------------------------------------------- */

export function humidityLabel(h) {
  const t = THRESHOLDS.humidity;
  if (!isNumber(h)) return '';
  if (h >= t.veryHumid) return 'rất nồm ẩm';
  if (h >= t.humid) return 'khá nồm ẩm';
  if (h <= t.veryDry) return 'rất hanh khô';
  return h <= t.dry ? 'hơi hanh khô' : 'dễ chịu';
}

function conclusionSentence(advice) {
  const p = advice.profile;
  if (advice.level === 'unknown') return 'Chưa đủ số liệu để kết luận có nên ra ngoài hay không.';
  const text = {
    good: { child: 'Có thể cho bé ra ngoài chơi.', adult: 'Thích hợp để ra ngoài.', senior: 'Bác có thể ra ngoài bình thường.' },
    caution: { child: 'Nên hạn chế cho bé ra ngoài lâu.', adult: 'Ra ngoài được nhưng cần lưu ý.', senior: 'Bác nên cân nhắc, ra ngoài thì cần lưu ý.' },
    bad: { child: 'Không nên cho bé ra ngoài lúc này.', adult: 'Không khuyến khích ra ngoài lúc này.', senior: 'Bác không nên ra ngoài lúc này.' },
  };
  return text[advice.level][p];
}

function missingSentence(advice) {
  if (!advice.missingFields.length) return '';
  const names = advice.missingFields.map(f => MISSING_NAMES[f]).filter(Boolean).join(', ');
  const base = `Đang thiếu ${names}.`;
  return advice.level === 'good' || advice.level === 'unknown' ? `${base} Hãy kiểm tra thêm trước khi ra ngoài.` : base;
}

function temperatureSentence(s, unit) {
  const t = spokenTemp(s.temperature, unit);
  if (!t) return 'Chưa có số liệu nhiệt độ.';
  const feel = spokenTemp(s.apparent, unit);
  const humidity = isNumber(s.humidity) ? `độ ẩm ${Math.round(s.humidity)} phần trăm, ${humidityLabel(s.humidity)}` : '';
  return [`Nhiệt độ ${t}`, feel ? `cảm giác như ${feel}` : '', humidity].filter(Boolean).join(', ') + '.';
}

function airSentence(s, concise) {
  if (s.aqi === null) return 'Chưa có số liệu chất lượng không khí.';
  const word = `Không khí lúc này ${aqiWord(s.aqi)}`;
  if (s.pm25 === null) return `${word}, nhưng chưa có số liệu bụi mịn.`;
  if (concise) return `${word}.`;
  const amount = `${Math.round(s.pm25)} microgam trên mét khối`;
  return s.aqi > 100 ? `${word}, có nhiều bụi mịn (khoảng ${amount}).` : `${word}, bụi mịn khoảng ${amount}.`;
}

function trendSentences(bundle, unit) {
  const { hourly = [], timezone } = bundle.weather;
  const next = hourly.slice(0, 12);
  const out = [];
  const temps = next.map(h => h?.temperature).filter(isNumber);
  if (temps.length) {
    const lo = Math.round(temperature(Math.min(...temps), unit)), hi = Math.round(temperature(Math.max(...temps), unit));
    out.push(lo === hi ? `Trong 12 giờ tới nhiệt độ quanh ${lo} độ ${unit}.` : `Trong 12 giờ tới nhiệt độ từ ${lo} đến ${hi} độ ${unit}.`);
  }
  const rainy = next.filter(h => isNumber(h?.rainProb) && h.rainProb >= THRESHOLDS.trendRainProb);
  if (rainy.length) out.push(`Dễ có mưa khoảng từ ${localHour(rainy[0].time, timezone)} giờ đến ${localHour(rainy.at(-1).time, timezone) + 1} giờ.`);
  else if (next.some(h => isNumber(h?.rainProb))) out.push('Ít khả năng mưa trong 12 giờ tới.');
  const airs = next.map((_, i) => bundle.airHourly?.[i]?.aqi).filter(isNumber);
  if (airs.length && Math.max(...airs) > 100) {
    const idx = next.findIndex((_, i) => bundle.airHourly?.[i]?.aqi === Math.max(...airs));
    out.push(`Không khí kém nhất vào khoảng ${localHour(next[idx].time, timezone)} giờ.`);
  }
  return out;
}

/* ---------------------------------------------------------------------
 * 5. KHUNG GIỜ VÀNG (cửa sổ trượt trên mảng 24 giờ)
 * ------------------------------------------------------------------- */

const PENALTY = { good: 0, unknown: 1, caution: 2, bad: 6 };

export function findBestWindow(bundle, { profile = DEFAULT_PROFILE, sensitive = false, length = VOICE.bestWindowHours } = {}) {
  const hourly = bundle?.weather?.hourly, tz = bundle?.weather?.timezone;
  if (!Array.isArray(hourly) || !tz || length < 1) return null;
  const scored = hourly.map((h, i) => {
    if (!isNumber(h?.time)) return null;
    const advice = outdoorAdvice(hourSnapshot(h, bundle.airHourly?.[i]), { profile, sensitive });
    const penalty = Object.values(advice.axes).reduce((sum, a) => sum + PENALTY[a.level], 0);
    return { time: h.time, hour: localHour(h.time, tz), level: advice.level, penalty };
  });
  let best = null;
  for (let i = 0; i + length <= scored.length; i += 1) {
    const win = scored.slice(i, i + length);
    const contiguous = win.every((w, k) => w && (k === 0 || w.time - win[k - 1].time === 3600));
    if (!contiguous) continue;
    const startHour = win[0].hour;
    if (startHour < VOICE.bestWindowFrom || startHour + length > VOICE.bestWindowTo) continue;
    const score = win.reduce((sum, w) => sum + w.penalty, 0);
    if (!best || score < best.score) {
      best = { startTime: win[0].time, startHour, endHour: startHour + length, score, level: win.reduce((l, w) => WORSE(l, w.level), 'good') };
    }
  }
  return best;
}

function bestWindowSentence(bundle, advice, opts) {
  const win = findBestWindow(bundle, opts);
  if (!win) return '';
  if (win.level === 'bad') return 'Hôm nay chưa có khung giờ nào thật sự thuận lợi để ra ngoài.';
  const tz = bundle.weather.timezone;
  const nextDay = localDateKey(win.startTime, tz) !== localDateKey(bundle.weather.current.time, tz);
  const range = `${nextDay ? 'ngày mai, ' : ''}${win.startHour} giờ đến ${win.endHour} giờ`;
  const caveat = win.level === 'unknown' ? ' (còn thiếu một số số liệu)' : '';
  const lead = advice.level !== 'good' && advice.reasons[0] ? `Lúc này ${advice.reasons[0].reason}, nhưng ` : '';
  return `${lead}${range} là khung giờ đẹp nhất để ra ngoài${caveat}.`;
}

/* ---------------------------------------------------------------------
 * 6. SO VỚI HÔM QUA
 * ------------------------------------------------------------------- */

export function makeSnapshot(bundle) {
  const w = bundle?.weather;
  if (!w || !isNumber(w.current?.time) || !w.timezone || !bundle.location) return null;
  const today = w.daily?.[0] ?? {};
  return {
    locKey: `${bundle.location.latitude.toFixed(2)},${bundle.location.longitude.toFixed(2)}`,
    date: localDateKey(w.current.time, w.timezone),
    high: isNumber(today.high) ? today.high : null, low: isNumber(today.low) ? today.low : null,
    aqi: isNumber(bundle.air?.aqi) ? bundle.air.aqi : null, pm25: isNumber(bundle.air?.pm25) ? bundle.air.pm25 : null,
  };
}

export function yesterdayKey(date) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
}

export function compareWithYesterday(today, yesterday, unit = 'C') {
  if (!today || !yesterday) return '';
  const parts = [];
  if (isNumber(today.high) && isNumber(yesterday.high)) {
    const diff = (today.high - yesterday.high) * (unit === 'F' ? 9 / 5 : 1);
    if (Math.abs(diff) >= 2) parts.push(`Hôm nay ${diff < 0 ? 'lạnh hơn' : 'ấm hơn'} hôm qua khoảng ${Math.round(Math.abs(diff))} độ`);
  }
  if (isNumber(today.pm25) && isNumber(yesterday.pm25)) {
    const d = today.pm25 - yesterday.pm25;
    const rel = Math.abs(d) / Math.max(yesterday.pm25, 1);
    if (Math.abs(d) >= 5 && rel >= 0.2) parts.push(`bụi mịn ${d < 0 ? 'giảm' : 'tăng'} ${rel < 0.5 ? 'nhẹ' : 'rõ rệt'}`);
  }
  return parts.length ? `${parts.join(', ')}.` : '';
}

/* ---------------------------------------------------------------------
 * 7. DỰNG CÂU ĐỌC (Inverted Pyramid) VÀ CÁC LÁT CẮT 1-4
 * ------------------------------------------------------------------- */

function context(bundle, o) {
  const unit = o.unit === 'F' ? 'F' : 'C';
  const profile = Object.hasOwn(PROFILES, o.profile) ? o.profile : DEFAULT_PROFILE;
  const sensitive = o.sensitive === true;
  const snapshot = snapshotFromBundle(bundle);
  const advice = outdoorAdvice(snapshot, { profile, sensitive });
  return { unit, profile, sensitive, snapshot, advice, concise: o.concise === true, bundle };
}

const finish = sentences => { const list = sentences.filter(Boolean); return { sentences: list, text: list.join(' ') }; };

/**
 * Thứ tự: (1) trạng thái dữ liệu + ngày + nơi, (2) kết luận + tối đa 2 lý do,
 * (3) số liệu then chốt, (4) diễn biến, khung giờ vàng, lời nhắc, so với hôm qua.
 * opts: { unit, profile, sensitive, concise, isCached, geoFallback, fullDate, now(ms), yesterday }
 */
export function buildBriefing(bundle, opts = {}) {
  if (!bundle?.weather?.current) return finish(['Chưa có dữ liệu thời tiết để đọc.']);
  const c = context(bundle, opts);
  const { weather, location } = bundle;
  const place = placeName(location);
  const nowSec = (opts.now ?? Date.now()) / 1000;
  const sentences = [];

  // 1. Cảnh báo dữ liệu cũ / fallback vị trí lên ĐẦU câu, rồi đến ngày và nơi
  if (opts.isCached) {
    const when = `lúc ${String(localHour(weather.current.time, weather.timezone)).padStart(2, '0')} giờ`;
    sentences.push(`Đây là bản lưu từ ${ageText(nowSec - weather.current.time)} trước (${when}) tại ${place}, chưa được cập nhật.`);
  }
  if (opts.geoFallback) sentences.push(`Không lấy được vị trí hiện tại, đọc tạm dữ liệu tại ${place}.`);
  sentences.push(`${dateLabel(weather.current.time, weather.timezone, opts.fullDate)}, tại ${place}.`);

  // 2. Kết luận chốt ngay
  const reasons = c.advice.reasons.filter(r => r.level !== 'good').map(r => r.reason);
  sentences.push(conclusionSentence(c.advice));
  if (c.advice.level !== 'good' && c.advice.level !== 'unknown' && reasons.length) sentences.push(`Vì ${reasons.join(' và ')}.`);
  sentences.push(missingSentence(c.advice));

  // 3. Số liệu then chốt
  sentences.push(temperatureSentence(c.snapshot, c.unit), airSentence(c.snapshot, c.concise));

  // 4. Diễn biến, khung giờ vàng, lời nhắc cụ thể, so với hôm qua
  if (!c.concise) sentences.push(...trendSentences(bundle, c.unit));
  sentences.push(bestWindowSentence(bundle, c.advice, c));
  sentences.push(c.advice.tip ? `Lời nhắc: ${c.advice.tip.charAt(0).toLowerCase()}${c.advice.tip.slice(1)}.` : DEFAULT_TIPS[c.profile]);
  sentences.push(compareWithYesterday(makeSnapshot(bundle), opts.yesterday, c.unit));
  return finish(sentences);
}

// Phím tắt 1-4: nghe nhanh từng lát cắt
export function buildSlice(n, bundle, opts = {}) {
  if (!bundle?.weather?.current) return finish(['Chưa có dữ liệu thời tiết để đọc.']);
  const c = context(bundle, opts);
  if (n === 1) return finish([temperatureSentence(c.snapshot, c.unit)]);
  if (n === 2) return finish([airSentence(c.snapshot, c.concise), c.advice.tip && c.advice.axes.air.level !== 'good' ? `${c.advice.axes.air.tip}.` : '']);
  if (n === 3) return finish(trendSentences(bundle, c.unit).length ? trendSentences(bundle, c.unit) : ['Chưa có số liệu diễn biến 12 giờ tới.']);
  if (n === 4) return finish([bestWindowSentence(bundle, c.advice, c) || 'Chưa tìm được khung giờ phù hợp trong ngày.']);
  return finish([]);
}

// Nút "Chép lời dặn gửi người thân": 2-3 dòng, theo hồ sơ đang chọn
export function buildShareText(bundle, opts = {}) {
  if (!bundle?.weather?.current) return '';
  const c = context(bundle, opts);
  const { weather, location } = bundle;
  const intro = { child: 'Nhắc cho bé:', adult: 'Nhắc nhanh:', senior: 'Nhắc ông bà, bố mẹ nhé:' }[c.profile];
  const look = weatherAppearance(weather.current.weather_code, weather.current.is_day).description;
  const feel = spokenTemp(c.snapshot.apparent, c.unit);
  const line1 = `${intro} hôm nay ở ${placeName(location)} ${look.toLowerCase()}, ${spokenTemp(c.snapshot.temperature, c.unit) ?? 'chưa rõ nhiệt độ'}${feel ? ` (cảm giác ${feel})` : ''}.`;
  const reasons = c.advice.reasons.filter(r => r.level !== 'good').map(r => r.reason);
  const line2 = `${conclusionSentence(c.advice)}${reasons.length && c.advice.level !== 'unknown' ? ` Vì ${reasons.join(' và ')}.` : ''}`;
  const line3 = c.advice.tip ? `${c.advice.tip}.` : '';
  return [line1, line2, line3, missingSentence(c.advice)].filter(Boolean).join('\n');
}

// Tách chuỗi dài thành các câu ngắn đọc nối tiếp (tránh Chromium ngắt ngang)
export function splitSentences(text, maxLength = 140) {
  const pieces = String(text ?? '').split(/(?<=[.!?])\s+|\n+/).map(s => s.trim()).filter(Boolean);
  return pieces.flatMap(p => {
    if (p.length <= maxLength) return [p];
    const out = []; let cur = '';
    for (const part of p.split(/(?<=,)\s+/)) {
      if (cur && (cur + ' ' + part).length > maxLength) { out.push(cur); cur = part; }
      else cur = cur ? `${cur} ${part}` : part;
    }
    if (cur) out.push(cur);
    return out;
  });
}

/* ---------------------------------------------------------------------
 * 8. BỘ ĐỌC WEB SPEECH (có thể truyền synth giả để test)
 * ------------------------------------------------------------------- */

export function createSpeaker({ synth = globalThis.speechSynthesis, Utterance = globalThis.SpeechSynthesisUtterance, lang = VOICE.lang, onState = () => {} } = {}) {
  let generation = 0;
  let speaking = false;
  const supported = () => Boolean(synth && typeof Utterance === 'function');
  const setState = (state) => { speaking = state === 'speaking'; onState(state); };

  // 'ok' | 'missing' (không có giọng vi-VN) | 'unknown' (trình duyệt chưa nạp danh sách giọng) | 'unsupported'
  function voiceStatus() {
    if (!supported()) return 'unsupported';
    const voices = synth.getVoices?.() ?? [];
    if (!voices.length) return 'unknown';
    return voices.some(v => String(v.lang).toLowerCase().replace('_', '-').startsWith('vi')) ? 'ok' : 'missing';
  }

  function speak(input) {
    if (!supported()) return { started: false, reason: 'unsupported' };
    const sentences = (Array.isArray(input) ? input : [input]).flatMap(t => splitSentences(t));
    if (!sentences.length) return { started: false, reason: 'empty' };
    synth.cancel(); // chỉ gọi khi NGƯỜI DÙNG chủ động đọc; làm mới nền không bao giờ gọi hàm này
    generation += 1;
    const mine = generation;
    const voice = (synth.getVoices?.() ?? []).find(v => String(v.lang).toLowerCase().replace('_', '-').startsWith('vi'));
    sentences.forEach((text, i) => {
      const u = new Utterance(text);
      u.lang = lang; u.rate = 0.95;
      if (voice) u.voice = voice;
      if (i === 0) u.onstart = () => { if (mine === generation) setState('speaking'); };
      u.onend = () => { if (mine === generation && i === sentences.length - 1) setState('idle'); };
      u.onerror = e => { if (mine === generation && !['interrupted', 'canceled'].includes(e?.error)) setState('error'); };
      synth.speak(u);
    });
    speaking = true; // coi là đang đọc ngay khi xếp hàng, để Esc/Space dừng được cả trước khi sự kiện start tới
    return { started: true, count: sentences.length };
  }

  function stop() {
    generation += 1;
    if (supported()) synth.cancel();
    setState('idle');
  }

  return { speak, stop, voiceStatus, isSupported: supported, isSpeaking: () => speaking };
}

/* ---------------------------------------------------------------------
 * 9. NHẮC ĐỌC KHI ĐANG MỞ TRANG (không phải báo thức nền)
 * ------------------------------------------------------------------- */

export const deviceDateKey = (now = new Date()) =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

// Tới giờ hẹn (trong cửa sổ vài phút phòng tab bị throttle) và hôm nay chưa nhắc
export function isReminderDue({ time, now = new Date(), lastFiredDate = '', windowMinutes = VOICE.reminderWindowMinutes } = {}) {
  if (typeof time !== 'string' || !TIME_PATTERN.test(time)) return false;
  if (lastFiredDate === deviceDateKey(now)) return false;
  const [h, m] = time.split(':').map(Number);
  const diff = now.getHours() * 60 + now.getMinutes() - (h * 60 + m);
  return diff >= 0 && diff <= windowMinutes;
}
