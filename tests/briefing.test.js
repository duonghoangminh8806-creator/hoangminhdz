import test from 'node:test';
import assert from 'node:assert/strict';
import { PROFILES, THRESHOLDS } from '../js/config.js';
import {
  ageText, aqiWord, buildBriefing, buildShareText, buildSlice, compareWithYesterday, createSpeaker, dateLabel,
  DEFAULT_VOICE_SETTINGS, findBestWindow, humidityLabel, isReminderDue, makeSnapshot, outdoorAdvice, profileForAge,
  readVoiceSettings, saveVoiceSettings, splitSentences, yesterdayKey,
} from '../js/briefing.js';
import { normalizeAir, normalizeAirHourly, normalizeWeather } from '../js/model.js';
import { airDayFixture, location, reference, weatherFixture } from './fixtures.js';

const NOW = (reference + 600) * 1000;
const clear = (over = {}) => ({
  temperature: 26, apparent: 27, humidity: 70, code: 2, wind: 10, gust: 18, rainProb: 10, aqi: 40, pm25: 10, ...over,
});
function bundle({ aqiAt = () => 40, noAir = false, mutate } = {}) {
  const raw = weatherFixture();
  mutate?.(raw);
  const weather = normalizeWeather(raw);
  const airRaw = airDayFixture(aqiAt);
  return {
    location, weather, fetchedAt: NOW,
    air: noAir ? null : normalizeAir(airRaw, reference),
    airHourly: noAir ? weather.hourly.map(() => ({ aqi: null, pm25: null })) : normalizeAirHourly(airRaw, weather.hourly.map(h => h.time)),
  };
}
const memoryStorage = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };

/* ---------- Cài đặt ---------- */
test('auto-speak is OFF by default and only persists when the user enables it (FIX-01)', () => {
  assert.equal(DEFAULT_VOICE_SETTINGS.autoSpeak, false);
  const storage = memoryStorage();
  assert.equal(readVoiceSettings(storage).autoSpeak, false);
  assert.equal(saveVoiceSettings({ ...DEFAULT_VOICE_SETTINGS, autoSpeak: true }, storage), true);
  assert.equal(readVoiceSettings(storage).autoSpeak, true);
});
test('malformed or blocked voice settings fall back to safe defaults', () => {
  const bad = { getItem: () => '{"autoSpeak":"yes","profile":"alien","reminderTime":"25:99","sensitive":1}', setItem() {} };
  assert.deepEqual(readVoiceSettings(bad), { ...DEFAULT_VOICE_SETTINGS });
  const blocked = { getItem() { throw new Error('Denied'); }, setItem() { throw new Error('Denied'); } };
  assert.deepEqual(readVoiceSettings(blocked), { ...DEFAULT_VOICE_SETTINGS });
  assert.equal(saveVoiceSettings(DEFAULT_VOICE_SETTINGS, blocked), false);
});
test('age profile boundaries are closed: 11/12 and 59/60', () => {
  assert.deepEqual([0, 11, 12, 59, 60, 95].map(profileForAge), ['child', 'child', 'adult', 'adult', 'senior', 'senior']);
  assert.equal(profileForAge(null), 'adult');
  assert.equal(profileForAge(-3), 'adult');
});

/* ---------- Đánh giá đa trục ---------- */
test('clear mild weather is good for adults', () => {
  const advice = outdoorAdvice(clear());
  assert.equal(advice.level, 'good');
  assert.deepEqual(advice.missingFields, []);
  assert.equal(advice.reasons.length, 0);
});
test('null AQI and PM2.5 never produce a false "safe" verdict (FIX-03)', () => {
  const advice = outdoorAdvice(clear({ aqi: null, pm25: null }));
  assert.equal(advice.level, 'unknown');
  assert.deepEqual(advice.missingFields, ['aqi', 'pm25']);
  const text = buildBriefing({ ...bundle({ noAir: true }) }, {}).text;
  assert.match(text, /Chưa đủ số liệu/);
  assert.match(text, /kiểm tra thêm/);
  assert.doesNotMatch(text, /Thích hợp để ra ngoài/);
});
test('missing PM2.5 alone keeps the AQI verdict but is reported', () => {
  const advice = outdoorAdvice(clear({ pm25: null }));
  assert.equal(advice.level, 'good');
  assert.deepEqual(advice.missingFields, ['pm25']);
});
test('a real caution outranks an unknown axis (max severity)', () => {
  const advice = outdoorAdvice(clear({ aqi: null, pm25: null, code: 61 }));
  assert.equal(advice.level, 'caution');
  assert.ok(advice.missingFields.includes('aqi'));
});
test('cold tiers use apparent temperature with closed boundaries', () => {
  const t = THRESHOLDS.cold;
  const lvl = (apparent, opts) => outdoorAdvice(clear({ apparent }), opts).axes.cold.level;
  assert.equal(lvl(t.cool + 0.1), 'good');
  assert.equal(lvl(t.chilly, { profile: 'senior' }), 'caution');   // rét: nhóm khắt khe
  assert.equal(lvl(t.chilly, { profile: 'adult' }), 'good');
  assert.equal(lvl(t.severe, { profile: 'adult' }), 'caution');    // rét đậm: adult vẫn đi được
  assert.equal(lvl(t.severe, { profile: 'child' }), 'bad');
  assert.equal(lvl(t.severe + 0.5, { profile: 'child' }), 'caution');
});
test('heat thresholds differ between adult and sensitive groups', () => {
  const lvl = (apparent, opts) => outdoorAdvice(clear({ apparent }), opts).axes.heat.level;
  assert.equal(lvl(37.9), 'caution');
  assert.equal(lvl(38), 'bad');
  assert.equal(lvl(35, { profile: 'senior' }), 'bad');
  assert.equal(lvl(35, { sensitive: true }), 'bad');
});
test('sensitive flag tightens air thresholds regardless of age profile', () => {
  assert.equal(outdoorAdvice(clear({ aqi: 120 }), { profile: 'adult' }).axes.air.level, 'caution');
  assert.equal(outdoorAdvice(clear({ aqi: 120 }), { profile: 'adult', sensitive: true }).axes.air.level, 'bad');
  assert.equal(outdoorAdvice(clear({ aqi: 151 }), { profile: 'adult' }).axes.air.level, 'bad');
  assert.equal(outdoorAdvice(clear({ aqi: 100 }), { profile: 'child' }).axes.air.level, 'good');
});
test('thunderstorm, heavy rain and snow are bad for every profile', () => {
  for (const profile of Object.keys(PROFILES)) {
    for (const code of [95, 65, 75]) assert.equal(outdoorAdvice(clear({ code }), { profile }).level, 'bad');
  }
});
test('at most two reasons are kept, ordered by safety priority', () => {
  const advice = outdoorAdvice(clear({ code: 95, aqi: 180, apparent: 5 }), { profile: 'senior' });
  assert.equal(advice.reasons.length, 2);
  assert.equal(advice.reasons[0].axis, 'precipWind');
  assert.equal(advice.reasons[1].axis, 'air');
  assert.equal(advice.level, 'bad');
});
test('gust threshold is stricter for strict profiles', () => {
  assert.equal(outdoorAdvice(clear({ gust: 35 }), { profile: 'adult' }).axes.precipWind.level, 'good');
  assert.equal(outdoorAdvice(clear({ gust: 35 }), { profile: 'child' }).axes.precipWind.level, 'caution');
});

/* ---------- Đơn vị °C / °F (FIX-04) ---------- */
test('threshold verdict is identical in C and F; only the spoken text changes', () => {
  const cold = bundle({ mutate: raw => { raw.current.apparent_temperature = 3; raw.current.temperature_2m = 5; } });
  const c = buildBriefing(cold, { unit: 'C', profile: 'child' });
  const f = buildBriefing(cold, { unit: 'F', profile: 'child' });
  assert.match(c.text, /Không nên cho bé ra ngoài/);
  assert.match(f.text, /Không nên cho bé ra ngoài/);
  assert.match(c.text, /cảm giác như 3 độ C/);
  assert.match(f.text, /cảm giác như 37 độ F/);   // 3°C = 37,4°F; chỉ đổi khi xuất chuỗi
  assert.match(f.text, /độ F/);
  assert.doesNotMatch(f.text, /độ C/);
});
test('37°F-equivalent value is not mistaken for freezing: heat uses raw Celsius', () => {
  const hot = bundle({ mutate: raw => { raw.current.apparent_temperature = 38; raw.current.temperature_2m = 36; } });
  const f = buildBriefing(hot, { unit: 'F' });
  assert.match(f.text, /Không khuyến khích ra ngoài/);
  assert.match(f.text, /100 độ F/);
});

/* ---------- Câu đọc Audio-first ---------- */
test('briefing follows inverted-pyramid order and drops the year when spoken', () => {
  const { sentences, text } = buildBriefing(bundle({ aqiAt: () => 130 }), { now: NOW });
  assert.match(sentences[0], /^Thứ Hai, ngày 9 tháng 11, tại Hà Nội\.$/);
  assert.doesNotMatch(sentences[0], /2026/);
  assert.match(sentences[1], /^Ra ngoài được nhưng cần lưu ý\.$/);
  assert.match(sentences[2], /^Vì không khí kém\.$/);
  assert.ok(text.indexOf('Nhiệt độ') > text.indexOf('Vì không khí kém'));
  const shown = buildBriefing(bundle(), { fullDate: true, now: NOW });
  assert.match(shown.sentences[0], /9\/11\/2026/);
});
test('US AQI is never called a dust index and PM2.5 is read with its unit', () => {
  const text = buildBriefing(bundle({ aqiAt: () => 130 }), { now: NOW }).text;
  assert.doesNotMatch(text, /AQI/);
  assert.doesNotMatch(text, /chỉ số bụi mịn/i);
  assert.match(text, /Không khí lúc này kém, có nhiều bụi mịn \(khoảng 33 microgam trên mét khối\)/);
  assert.match(text, /đeo khẩu trang lọc bụi mịn/);
});
test('concise mode drops the PM2.5 number; missing PM2.5 says so explicitly', () => {
  const concise = buildBriefing(bundle(), { concise: true, now: NOW }).text;
  assert.doesNotMatch(concise, /microgam/);
  const raw = bundle(); raw.air = { ...raw.air, pm25: null };
  assert.match(buildBriefing(raw, { now: NOW }).text, /chưa có số liệu bụi mịn/);
});
test('stale cache warning leads the briefing with the data age from the API timestamp (FIX-05)', () => {
  const sixHours = (reference + 6 * 3600) * 1000;
  const { sentences } = buildBriefing(bundle(), { isCached: true, now: sixHours });
  assert.match(sentences[0], /^Đây là bản lưu từ 6 giờ trước/);
  assert.match(sentences[0], /chưa được cập nhật/);
  assert.equal(buildBriefing(bundle(), { now: NOW }).sentences[0].startsWith('Đây là bản lưu'), false);
});
test('geolocation fallback is announced at the start of the briefing (FIX-06)', () => {
  const { sentences } = buildBriefing(bundle(), { geoFallback: true, now: NOW });
  assert.equal(sentences[0], 'Không lấy được vị trí hiện tại, đọc tạm dữ liệu tại Hà Nội.');
});
test('humidity labels and AQI words use plain Vietnamese', () => {
  assert.deepEqual([90, 80, 60, 40, 30].map(humidityLabel), ['rất nồm ẩm', 'khá nồm ẩm', 'dễ chịu', 'hơi hanh khô', 'rất hanh khô']);
  assert.deepEqual([50, 51, 100, 101, 150, 151].map(aqiWord), ['tốt', 'trung bình', 'trung bình', 'kém', 'kém', 'xấu']);
  assert.equal(aqiWord(null), null);
});
test('date label and data age helpers', () => {
  assert.equal(dateLabel(reference, 'Asia/Ho_Chi_Minh'), 'Thứ Hai, ngày 9 tháng 11');
  assert.equal(dateLabel(reference, 'Asia/Ho_Chi_Minh', true), 'Thứ Hai, 9/11/2026');
  assert.equal([30, 600, 7200, 200000].map(ageText).join('|'), '1 phút|10 phút|2 giờ|2 ngày');
});
test('slices 1-4 read the requested part only', () => {
  const b = bundle({ aqiAt: () => 130 });
  assert.match(buildSlice(1, b, { unit: 'C' }).text, /^Nhiệt độ 26 độ C/);
  assert.match(buildSlice(2, b, {}).text, /Không khí lúc này kém/);
  assert.match(buildSlice(3, b, {}).text, /12 giờ tới/);
  assert.match(buildSlice(4, b, {}).text, /khung giờ đẹp nhất|khung giờ nào/);
  assert.deepEqual(buildSlice(9, b, {}).sentences, []);
});

/* ---------- Khung giờ vàng ---------- */
test('findBestWindow picks the cleanest daytime window', () => {
  const b = bundle({ aqiAt: hour => (hour === 16 || hour === 17 ? 40 : 130) });
  const win = findBestWindow(b, { profile: 'adult' });
  assert.equal(win.startHour, 16);
  assert.equal(win.endHour, 18);
  assert.equal(win.level, 'good');
  assert.match(buildBriefing(b, { now: NOW }).text, /Lúc này không khí kém, nhưng 16 giờ đến 18 giờ là khung giờ đẹp nhất để ra ngoài\./);
});
test('findBestWindow stays inside 06:00-21:00 and handles missing data', () => {
  const night = bundle({ aqiAt: hour => (hour >= 6 && hour < 21 ? 130 : 10) });
  const win = findBestWindow(night, {});
  assert.ok(win.startHour >= 6 && win.endHour <= 21);
  assert.equal(findBestWindow({ weather: { hourly: [], timezone: 'Asia/Ho_Chi_Minh' } }), null);
  assert.equal(findBestWindow(null), null);
});
test('sensitive flag changes which window wins and bad windows are not recommended', () => {
  const b = bundle({ aqiAt: hour => (hour < 12 ? 120 : 20) });
  assert.ok(findBestWindow(b, { profile: 'adult', sensitive: true }).startHour >= 12);
  const allBad = bundle({ aqiAt: () => 200 });
  assert.match(buildSlice(4, allBad, {}).text, /chưa có khung giờ nào thật sự thuận lợi/);
});

/* ---------- So với hôm qua ---------- */
test('yesterday comparison adds a sentence only when the difference matters', () => {
  const today = { high: 22, pm25: 20 }, yesterday = { high: 26, pm25: 28 };
  assert.equal(compareWithYesterday(today, yesterday), 'Hôm nay lạnh hơn hôm qua khoảng 4 độ, bụi mịn giảm nhẹ.');
  assert.equal(compareWithYesterday({ high: 26, pm25: 20 }, { high: 25, pm25: 21 }), '');
  assert.equal(compareWithYesterday(today, null), '');
  assert.equal(compareWithYesterday({ high: 24, pm25: null }, { high: 22, pm25: 10 }, 'F'), 'Hôm nay ấm hơn hôm qua khoảng 4 độ.');
});
test('snapshot and yesterday key behave across month and year boundaries', () => {
  assert.equal(yesterdayKey('2026-03-01'), '2026-02-28');
  assert.equal(yesterdayKey('2027-01-01'), '2026-12-31');
  const snap = makeSnapshot(bundle());
  assert.equal(snap.date, '2026-11-09');
  assert.equal(snap.locKey, '21.03,105.85');
  assert.equal(snap.high, 29);
  assert.equal(makeSnapshot({}), null);
});
test('briefing appends the comparison only when a snapshot of yesterday exists', () => {
  const b = bundle();
  const withHistory = buildBriefing(b, { now: NOW, yesterday: { high: 35, pm25: 2 } }).text;
  assert.match(withHistory, /Hôm nay lạnh hơn hôm qua khoảng 6 độ/);
  assert.doesNotMatch(buildBriefing(b, { now: NOW }).text, /hôm qua/);
});

/* ---------- Chia câu, lời dặn, bộ đọc ---------- */
test('long text is split into short ordered sentences', () => {
  const long = `${'Đây là một mệnh đề khá dài, '.repeat(12)}kết thúc. Câu hai.`;
  const parts = splitSentences(long);
  assert.ok(parts.length >= 3 && parts.every(p => p.length <= 140));
  assert.equal(parts.at(-1), 'Câu hai.');
  assert.deepEqual(splitSentences(''), []);
});
test('share text is 2-4 short lines tailored to the profile', () => {
  const b = bundle({ aqiAt: () => 130 });
  const child = buildShareText(b, { profile: 'child' }).split('\n');
  assert.ok(child.length >= 2 && child.length <= 4);
  assert.match(child[0], /^Nhắc cho bé:/);
  assert.match(buildShareText(b, { profile: 'senior' }), /^Nhắc ông bà, bố mẹ nhé:/);
  assert.equal(buildShareText(null), '');
});

function fakeSynth(voices = [{ lang: 'vi-VN' }]) {
  const spoken = [];
  const synth = { spoken, cancelled: 0, speak: u => spoken.push(u), cancel() { this.cancelled += 1; }, getVoices: () => voices };
  class Utterance { constructor(text) { this.text = text; } }
  return { synth, Utterance };
}
test('speaker queues short utterances in vi-VN and only cancels on explicit speak/stop (FIX-07)', () => {
  const { synth, Utterance } = fakeSynth();
  const states = [];
  const speaker = createSpeaker({ synth, Utterance, onState: s => states.push(s) });
  assert.equal(speaker.voiceStatus(), 'ok');
  const out = speaker.speak(['Câu một.', 'Câu hai.']);
  assert.equal(out.count, 2);
  assert.equal(synth.cancelled, 1);               // chỉ 1 lần khi người dùng bấm đọc
  assert.ok(synth.spoken.every(u => u.lang === 'vi-VN'));
  assert.equal(speaker.isSpeaking(), true);
  synth.spoken[0].onstart(); synth.spoken[1].onend();
  assert.deepEqual(states, ['speaking', 'idle']);
  speaker.stop();
  assert.equal(synth.cancelled, 2);
});
test('speaker reports missing vi-VN voice, unknown voice list and lack of support', () => {
  assert.equal(createSpeaker({ ...fakeSynth([{ lang: 'en-US' }]) }).voiceStatus(), 'missing');
  assert.equal(createSpeaker({ ...fakeSynth([]) }).voiceStatus(), 'unknown');
  const none = createSpeaker({ synth: undefined, Utterance: undefined });
  assert.equal(none.voiceStatus(), 'unsupported');
  assert.deepEqual(none.speak('xin chào'), { started: false, reason: 'unsupported' });
});
test('an interrupted utterance from an older read does not flip state', () => {
  const { synth, Utterance } = fakeSynth();
  const states = [];
  const speaker = createSpeaker({ synth, Utterance, onState: s => states.push(s) });
  speaker.speak('Một.');
  const old = synth.spoken[0];
  speaker.speak('Hai.');
  old.onerror({ error: 'interrupted' });
  assert.deepEqual(states, []);
});

/* ---------- Nhắc đọc khi đang mở trang (FIX-02) ---------- */
test('reminder fires once per day inside its window only', () => {
  const at = (h, m) => new Date(2026, 10, 9, h, m);
  assert.equal(isReminderDue({ time: '07:00', now: at(6, 59) }), false);
  assert.equal(isReminderDue({ time: '07:00', now: at(7, 0) }), true);
  assert.equal(isReminderDue({ time: '07:00', now: at(7, 5) }), true);
  assert.equal(isReminderDue({ time: '07:00', now: at(7, 6) }), false);
  assert.equal(isReminderDue({ time: '07:00', now: at(7, 1), lastFiredDate: '2026-11-09' }), false);
  assert.equal(isReminderDue({ time: 'abc', now: at(7, 0) }), false);
});
