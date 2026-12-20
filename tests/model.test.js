import test from 'node:test';
import assert from 'node:assert/strict';
import { aqiCategory, isNumber, localTime, next24Hours, normalizeAir, normalizeAirHourly, normalizeWeather, temperature, validLocation, weatherAppearance } from '../js/model.js';
import { airDayFixture, airFixture, location, reference, weatherFixture } from './fixtures.js';

test('null, strings and NaN are not measurements', () => {
  for (const value of [null, undefined, '', '24', NaN, Infinity]) assert.equal(isNumber(value), false);
  assert.equal(isNumber(0), true);
});
test('temperature conversion preserves zero, negatives and missing data', () => {
  assert.equal(temperature(0, 'F'), 32);
  assert.equal(temperature(-40, 'F'), -40);
  assert.equal(temperature(null, 'F'), null);
  assert.equal(temperature(25, 'C'), 25);
});
test('coordinates respect both geographic bounds and data types', () => {
  assert.equal(validLocation(location), true);
  assert.equal(validLocation({ ...location, latitude: 91 }), false);
  assert.equal(validLocation({ ...location, longitude: -181 }), false);
  assert.equal(validLocation({ ...location, latitude: '21' }), false);
});
test('all US AQI boundaries and unavailable values', () => {
  for (const [value, level] of [[0, 'good'], [50, 'good'], [51, 'moderate'], [100, 'moderate'],
    [101, 'sensitive'], [150, 'sensitive'], [151, 'unhealthy'], [200, 'unhealthy'],
    [201, 'very-unhealthy'], [300, 'very-unhealthy'], [301, 'hazardous'], [500, 'hazardous'],
    [null, 'unknown'], [-1, 'unknown']]) assert.equal(aqiCategory(value).level, level);
});
test('sun, rain, snow, night and unknown WMO codes select usable themes', () => {
  assert.equal(weatherAppearance(0).theme, 'sunny');
  assert.equal(weatherAppearance(61).theme, 'rainy');
  assert.equal(weatherAppearance(71).theme, 'snowy');
  assert.equal(weatherAppearance(95, 0).theme, 'night');
  assert.equal(weatherAppearance(95, 0).kind, 'storm');
  assert.equal(weatherAppearance(97).kind, 'storm');
  assert.equal(weatherAppearance(999).theme, 'cloudy');
});
test('hourly window starts in the future and contains exactly 24 instants', () => {
  const hours = next24Hours(weatherFixture().hourly, reference + 900);
  assert.equal(hours.length, 24);
  assert.equal(hours[0].time, reference + 3600);
  assert.equal(hours.at(-1).time, reference + 24 * 3600);
});
test('missing hourly measurements remain null rather than zero', () => {
  const raw = weatherFixture();
  raw.hourly.temperature_2m.fill(null);
  assert.equal(next24Hours(raw.hourly, reference)[0].temperature, null);
});
test('short or malformed hourly series are rejected', () => {
  assert.throws(() => next24Hours({ time: [reference] }, reference));
  assert.throws(() => next24Hours({}, reference));
});
test('weather response requires forecast and valid timezone', () => {
  assert.equal(normalizeWeather(weatherFixture()).daily.length, 7);
  assert.throws(() => normalizeWeather({}));
  assert.throws(() => normalizeWeather({ ...weatherFixture(), timezone: 'invalid-zone' }));
  assert.throws(() => normalizeWeather({ ...weatherFixture(), timezone: undefined }));
});
test('AQI uses latest non-future hour and preserves absent pollutants', () => {
  const raw = airFixture();
  raw.hourly.pm2_5[1] = null;
  const air = normalizeAir(raw, reference + 900);
  assert.equal(air.time, reference);
  assert.equal(air.aqi, 68);
  assert.equal(air.pm25, null);
});
test('stale AQI and all-future AQI are rejected', () => {
  assert.throws(() => normalizeAir(airFixture(), reference - 7200));
  assert.throws(() => normalizeAir(airFixture(), reference + 5 * 3600));
});
test('location time uses destination timezone including daylight saving', () => {
  const epoch = Date.UTC(2026, 6, 1, 12, 0) / 1000;
  assert.equal(localTime(epoch, 'Asia/Ho_Chi_Minh', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }), '19:00');
  assert.equal(localTime(epoch, 'America/New_York', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }), '08:00');
});

test('hourly window carries apparent temperature, rain, code and wind; absent fields are null', () => {
  const hours = next24Hours(weatherFixture().hourly, reference);
  assert.equal(hours[0].rainProb, 10);
  assert.equal(hours[0].code, 2);
  assert.equal(hours[0].gust, 18);
  assert.ok(Number.isFinite(hours[0].apparent));
  const old = weatherFixture(); delete old.hourly.apparent_temperature; delete old.hourly.wind_gusts_10m;
  const legacy = next24Hours(old.hourly, reference)[0];
  assert.equal(legacy.apparent, null);
  assert.equal(legacy.gust, null);
});
test('hourly air is aligned to weather hours and missing hours stay null', () => {
  const weather = normalizeWeather(weatherFixture());
  const times = weather.hourly.map(h => h.time);
  const aligned = normalizeAirHourly(airDayFixture(hour => (hour === 9 ? null : 55)), times);
  assert.equal(aligned.length, 24);
  assert.deepEqual(aligned[0], { aqi: 55, pm25: 13.75 });
  assert.deepEqual(aligned[1], { aqi: null, pm25: null });
  assert.deepEqual(normalizeAirHourly(null, times).every(h => h.aqi === null && h.pm25 === null), true);
});

/* ---------- Khung giờ data-time và dải màu nhiệt độ ---------- */
import { temperatureColor, TIME_BUCKETS, timeOfDay } from '../js/model.js';

const VN = 'Asia/Ho_Chi_Minh';
const at = (hour, minute = 0, tz = VN) => {
  // Epoch tương ứng giờ:phút địa phương của ngày 09/11/2026 (Việt Nam UTC+7, New York UTC-5)
  const offset = tz === VN ? 7 : -5;
  return Date.UTC(2026, 10, 9, hour - offset, minute) / 1000;
};
test('default buckets without sun data: day 07:00-16:59, dusk 05:00-06:59 and 17:00-18:59, night otherwise', () => {
  const bucket = (h, m = 0) => timeOfDay(at(h, m), VN);
  assert.deepEqual([[4, 59], [5, 0], [6, 59], [7, 0], [16, 59], [17, 0], [18, 59], [19, 0], [0, 0], [23, 59]].map(([h, m]) => bucket(h, m)),
    ['night', 'dusk', 'dusk', 'day', 'day', 'dusk', 'dusk', 'night', 'night', 'night']);
});
test('sunrise and sunset drive the buckets with a one-hour dusk margin', () => {
  const sun = [at(6, 0), at(18, 0)];
  const bucket = (h, m = 0) => timeOfDay(at(h, m), VN, ...sun);
  assert.deepEqual([[4, 59], [5, 0], [6, 59], [7, 0], [16, 59], [17, 0], [18, 59], [19, 0]].map(([h, m]) => bucket(h, m)),
    ['night', 'dusk', 'dusk', 'day', 'day', 'dusk', 'dusk', 'night']);
  // Mặt trời lặn sớm (mùa đông ở vĩ độ cao): hoàng hôn dịch theo
  assert.equal(timeOfDay(at(16, 30), VN, at(7, 30), at(16, 45)), 'dusk');
  assert.equal(timeOfDay(at(18, 0), VN, at(7, 30), at(16, 45)), 'night');
});
test('buckets follow the city timezone, not the device timezone', () => {
  const epoch = at(12, 0, VN); // cùng một thời điểm: 12:00 ở Việt Nam là 00:00 ở New York
  assert.equal(timeOfDay(epoch, VN), 'day');
  assert.equal(timeOfDay(epoch, 'America/New_York'), 'night');
});
test('stale sunrise/sunset from a cached day still bucket by time of day', () => {
  const yesterdaySun = [at(6, 0) - 86400, at(18, 0) - 86400];
  assert.equal(timeOfDay(at(12, 0), VN, ...yesterdaySun), 'day');
  assert.equal(timeOfDay(at(22, 0), VN, ...yesterdaySun), 'night');
});
test('invalid or absurd inputs fall back safely', () => {
  assert.equal(timeOfDay(null, VN), 'day');
  assert.equal(timeOfDay(at(3), 'Not/AZone'), 'day');
  assert.equal(timeOfDay(at(12, 0), VN, null, undefined), 'day');          // thiếu sunrise/sunset -> mốc giờ mặc định
  assert.equal(timeOfDay(at(3, 0), VN, at(18, 0), at(6, 0)), 'night');     // sunset trước sunrise (cực địa) -> mốc mặc định
  assert.ok(TIME_BUCKETS.includes(timeOfDay(at(10), VN)));
});
test('temperature color is a blue-teal-amber ramp, clamped, with a lighter dark-surface variant', () => {
  assert.equal(temperatureColor(-30), '#2563eb');
  assert.equal(temperatureColor(5), '#2563eb');
  assert.equal(temperatureColor(20), '#0d9488');
  assert.equal(temperatureColor(33), '#d97706');
  assert.equal(temperatureColor(60), '#c2410c');
  assert.match(temperatureColor(26.5), /^#[0-9a-f]{6}$/);
  assert.notEqual(temperatureColor(20), temperatureColor(20, true));
  assert.equal(temperatureColor(null), '#64748b');
  assert.equal(temperatureColor(Number.NaN), '#64748b');
});
