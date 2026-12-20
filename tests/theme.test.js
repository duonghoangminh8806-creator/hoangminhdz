import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyTheme, setAutoTheme } from '../js/view.js';
import { normalizeWeather, temperatureColor } from '../js/model.js';
import { reference, weatherFixture } from './fixtures.js';

/* ---------- Đọc style.css để khóa tương phản WCAG của từng bảng màu ---------- */
const css = readFileSync(new URL('../style.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const blocks = new Map();
for (const [, selector, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
  const vars = Object.fromEntries([...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map(m => [m[1], m[2].trim()]));
  const key = selector.trim().replace(/\s+/g, ' ');
  blocks.set(key, { ...blocks.get(key), ...vars });
}
const AUTO = 'html[data-autotheme="on"]';
const STATES = {
  'mặc định (nhiều mây/tuyết ban ngày, hoặc công tắc tắt)': [':root'],
  'ban ngày nắng': [':root', `${AUTO}[data-time="day"][data-weather="sunny"]`],
  'ban ngày mưa': [':root', `${AUTO}[data-time="day"][data-weather="rainy"]`],
  'hoàng hôn': [':root', `${AUTO}[data-time="dusk"]`],
  'hoàng hôn có mưa': [':root', `${AUTO}[data-time="dusk"]`, `${AUTO}[data-time="dusk"][data-weather="rainy"]`],
  'ban đêm': [':root', `${AUTO}[data-time="night"]`],
};
const resolve = selectors => Object.assign({}, ...selectors.map(s => { assert.ok(blocks.has(s), `thiếu khối CSS ${s}`); return blocks.get(s); }));

const lin = v => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const lum = hex => { const [r, g, b] = rgb(hex).map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
// Giải biến: hex trực tiếp, var(--x) hoặc color-mix(in srgb, var(--a) N%, var(--b))
function color(vars, name) {
  const value = vars[name];
  assert.ok(value, `thiếu biến ${name}`);
  const mix = value.match(/^color-mix\(in srgb, var\((--[\w-]+)\) (\d+)%, var\((--[\w-]+)\)\)$/);
  if (mix) {
    const a = rgb(color(vars, mix[1])), b = rgb(color(vars, mix[3])), t = Number(mix[2]) / 100;
    return `#${a.map((v, i) => Math.round(v * t + b[i] * (1 - t)).toString(16).padStart(2, '0')).join('')}`;
  }
  const ref = value.match(/^var\((--[\w-]+)\)$/);
  if (ref) return color(vars, ref[1]);
  assert.match(value, /^#([0-9a-f]{3}|[0-9a-f]{6})$/i, `${name} phải là mã màu hex, nhận ${value}`);
  return value.length === 4 ? `#${[...value.slice(1)].map(c => c + c).join('')}` : value;
}

test('text tokens reach WCAG AA (4.5:1) on every surface in every theme state', () => {
  for (const [label, selectors] of Object.entries(STATES)) {
    const v = resolve(selectors);
    const surfaces = { 'nền ngoài': '--p-bg', 'mặt thẻ': '--panel', 'ô nền phụ': '--surface-muted', 'vùng câu đọc': '--briefing-bg', 'hàng xen kẽ': '--row-alt' };
    for (const [surfaceName, token] of Object.entries(surfaces)) {
      assert.ok(ratio(color(v, '--ink'), color(v, token)) >= 4.5, `${label}: chữ chính trên ${surfaceName}`);
      assert.ok(ratio(color(v, '--muted'), color(v, token)) >= 4.5, `${label}: chữ phụ trên ${surfaceName}`);
    }
    assert.ok(ratio(color(v, '--muted'), color(v, '--surface-active')) >= 4.5, `${label}: chữ phụ trên nút đang chọn`);
    for (const token of ['--p-bg', '--panel', '--hover-bg']) {
      assert.ok(ratio(color(v, '--p-accent'), color(v, token)) >= 4.5, `${label}: màu nhấn trên ${token}`);
    }
    for (const token of ['--rain-ink', '--feedback-ink', '--error-ink']) {
      assert.ok(ratio(color(v, token), color(v, '--panel')) >= 4.5, `${label}: ${token} trên mặt thẻ`);
    }
    assert.ok(ratio(color(v, '--p-accent-ink'), color(v, '--p-accent')) >= 4.5, `${label}: chữ trên nút nhấn`);
    assert.ok(ratio(color(v, '--p-action-ink'), color(v, '--p-action')) >= 4.5, `${label}: chữ trên nút hành động`);
  }
});
test('reference palette from the design brief is applied', () => {
  const expect = (label, selectors, bg, accent, panel) => {
    const v = resolve(selectors);
    assert.equal(color(v, '--p-bg').toLowerCase(), bg, `${label}: nền`);
    assert.equal(color(v, '--p-accent').toLowerCase(), accent, `${label}: màu nhấn`);
    if (panel) assert.equal(color(v, '--panel').toLowerCase(), panel, `${label}: mặt thẻ`);
  };
  expect('nắng', STATES['ban ngày nắng'], '#fff8e7', '#b45309', '#ffffff');
  expect('mưa', STATES['ban ngày mưa'], '#eef4f8', '#0369a1', '#ffffff');
  expect('hoàng hôn', STATES['hoàng hôn'], '#f8efea', '#9a3412', '#ffffff');
  expect('đêm', STATES['ban đêm'], '#0b1220', '#7dd3fc', '#1e293b');
  assert.equal(blocks.get(`${AUTO}[data-time="night"]`)['--line'], '#334155'); // viền thẻ ban đêm
});
test('surface discipline: only night changes card surfaces; day and dusk keep them neutral', () => {
  for (const selector of [`${AUTO}[data-time="day"][data-weather="sunny"]`, `${AUTO}[data-time="day"][data-weather="rainy"]`, `${AUTO}[data-time="dusk"]`, `${AUTO}[data-time="dusk"][data-weather="rainy"]`]) {
    const keys = Object.keys(blocks.get(selector));
    for (const forbidden of ['--panel', '--ink', '--muted', '--briefing-bg', '--surface-muted', '--temp-color']) {
      assert.ok(!keys.includes(forbidden), `${selector} không được đổi ${forbidden}`);
    }
  }
  assert.ok(!Object.keys(blocks.get(':root')).some(k => k.startsWith('--temp-') && /^#/.test(blocks.get(':root')[k]) && k !== '--temp-color'));
});
test('night block never leaks outside the auto-theme switch', () => {
  const nightSelectors = [...blocks.keys()].filter(k => k.includes('data-time="night"'));
  assert.ok(nightSelectors.length > 0);
  assert.ok(nightSelectors.every(k => k.startsWith(AUTO)), 'mọi quy tắc ban đêm phải nằm sau data-autotheme="on"');
});
test('chart and temperature ramp colors keep 3:1 graphic contrast on card surfaces', () => {
  for (const [label, selectors] of Object.entries(STATES)) {
    const v = resolve(selectors);
    const dark = label === 'ban đêm';
    for (const token of ['--chart-temp', '--chart-humidity']) assert.ok(ratio(color(v, token), color(v, '--panel')) >= 3, `${label}: ${token}`);
    for (const c of [5, 12, 20, 26, 33, 40]) assert.ok(ratio(temperatureColor(c, dark), color(v, '--panel')) >= 3, `${label}: ${c}°C`);
  }
});
test('motion is limited to no-preference and the stylesheet never forces color on temperature', () => {
  assert.match(readFileSync(new URL('../style.css', import.meta.url), 'utf8'), /@media \(prefers-reduced-motion: no-preference\)\s*\{[^@]*background-color \.5s/);
  assert.ok(!/body\s*\{[^}]*--temp-color/.test(css));
});

/* ---------- view.applyTheme với DOM giả ---------- */
const originalDocument = globalThis.document;
afterEach(() => { globalThis.document = originalDocument; });
function fakeRoot() {
  const props = new Map();
  const meta = { content: '', setAttribute(n, v) { this[n] = v; } };
  const root = { dataset: {}, style: { setProperty: (n, v) => props.set(n, v), calls: 0 } };
  const real = root.style.setProperty;
  root.style.setProperty = (n, v) => { root.style.calls += 1; real(n, v); };
  globalThis.document = { documentElement: root, querySelector: () => meta };
  return { root, props, meta };
}
const bundle = (temp = 26) => {
  const raw = weatherFixture(); raw.current.temperature_2m = temp;
  const weather = normalizeWeather(raw);
  weather.daily[0].sunrise = reference - 2 * 3600; // 06:00 địa phương
  weather.daily[0].sunset = reference + 10 * 3600; // 18:00 địa phương
  return { weather };
};
test('applyTheme sets data-time from the city clock and the heat color without repainting twice', () => {
  const { root, props } = fakeRoot();
  setAutoTheme(true);
  assert.equal(root.dataset.autotheme, 'on');
  applyTheme(bundle(), reference);                  // 08:00
  assert.equal(root.dataset.time, 'day');
  assert.equal(props.get('--temp-color'), temperatureColor(26, false));
  const before = root.style.calls;
  applyTheme(bundle(), reference + 3600);           // vẫn ban ngày, cùng nhiệt độ: không ghi lại
  assert.equal(root.style.calls, before);
  applyTheme(bundle(), reference + 10 * 3600 + 1800); // 18:30
  assert.equal(root.dataset.time, 'dusk');
  applyTheme(bundle(), reference + 14 * 3600);      // 22:00
  assert.equal(root.dataset.time, 'night');
  assert.equal(props.get('--temp-color'), temperatureColor(26, true)); // đêm + tự đổi màu: bản sáng cho nền tối
  setAutoTheme(false);
  assert.equal(root.dataset.autotheme, 'off');
});
test('applyTheme tolerates missing sun data and null temperature', () => {
  const { root, props } = fakeRoot();
  const b = bundle(null);
  b.weather.daily[0].sunrise = null; b.weather.daily[0].sunset = null;
  applyTheme(b, reference);
  assert.equal(root.dataset.time, 'day');
  assert.equal(props.get('--temp-color'), '#64748b');
});
