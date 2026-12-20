import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSampleFrames, buildSonifyFrames, createSonifier, humLevel, lowpassCutoff, noteFrequency, rainRate, SONIFY,
  windBandFrequency, windLevel,
} from '../js/sonify.js';

/* ---------- Ánh xạ thuần ---------- */
test('temperature maps monotonically onto a two-octave pentatonic scale', () => {
  const freqs = Array.from({ length: 11 }, (_, i) => noteFrequency(i, 0, 10));
  assert.ok(Math.abs(freqs[0] - SONIFY.baseFrequency) < 0.01);
  assert.ok(Math.abs(freqs[10] - 880) < 0.5);                       // A5 = 21 bán cung trên C4
  for (let i = 1; i < freqs.length; i += 1) assert.ok(freqs[i] >= freqs[i - 1]);
  for (const f of freqs) {
    const semitone = Math.round(12 * Math.log2(f / SONIFY.baseFrequency)) % 12;
    assert.ok(SONIFY.pentatonic.includes(semitone), `semitone ${semitone} not pentatonic`);
  }
});
test('temperature mapping clamps, rests on null and handles flat ranges', () => {
  assert.equal(noteFrequency(null, 0, 10), null);
  assert.equal(noteFrequency(Number.NaN, 0, 10), null);
  assert.equal(noteFrequency(-50, 0, 10), noteFrequency(0, 0, 10));
  assert.equal(noteFrequency(99, 0, 10), noteFrequency(10, 0, 10));
  const mid = noteFrequency(20, 20, 20);
  assert.ok(mid > SONIFY.baseFrequency && mid < 880);
  assert.equal(noteFrequency(5, null, null), mid);
});
test('rain density, wind band and AQI muffling follow the agreed mapping', () => {
  assert.deepEqual([null, 0, 14, 50, 100].map(rainRate), [0, 0, 0, 6, 12]);
  assert.equal(windBandFrequency(null), 300);
  assert.equal(windBandFrequency(60), 1800);
  assert.equal(windBandFrequency(999), 1800);
  assert.equal(windLevel(null), 0);
  assert.ok(windLevel(30) > 0 && windLevel(30) < windLevel(60));
  assert.equal(lowpassCutoff(0), SONIFY.cleanCutoff);
  assert.ok(Math.abs(lowpassCutoff(300) - SONIFY.mutedCutoff) < 1e-6);
  assert.equal(lowpassCutoff(null), SONIFY.cleanCutoff);
  assert.ok(lowpassCutoff(50) > lowpassCutoff(150));
});
test('low hum appears only above AQI 100 and is bounded', () => {
  assert.equal(humLevel(100), 0);
  assert.equal(humLevel(null), 0);
  assert.ok(humLevel(150) > 0);
  assert.equal(humLevel(5000), SONIFY.humMaxGain);
});
test('frames tolerate null data without NaN', () => {
  const hourly = Array.from({ length: 24 }, (_, i) => ({ time: i, temperature: i % 3 ? null : 20 + i / 4, rainProb: null, wind: null, gust: i % 2 ? 40 : null }));
  const frames = buildSonifyFrames(hourly, []);
  assert.equal(frames.length, 24);
  assert.equal(frames[1].frequency, null);
  for (const f of frames) for (const v of Object.values(f)) assert.ok(v === null || Number.isFinite(v));
  assert.deepEqual(buildSonifyFrames(undefined), []);
  assert.deepEqual(buildSonifyFrames([]), []);
});
test('3-second sample contrasts clean sky, rain and wind, then pollution', () => {
  const [clear, stormy, smoggy] = buildSampleFrames();
  assert.equal(clear.rain, 0); assert.equal(clear.hum, 0);
  assert.ok(stormy.rain > 5 && stormy.windGain > clear.windGain);
  assert.ok(smoggy.hum > 0 && smoggy.cutoff < clear.cutoff);
});

/* ---------- Bộ phát với AudioContext giả ---------- */
function fakeContext({ state = 'running' } = {}) {
  const created = { oscillators: 0, compressors: 0 };
  const node = extra => ({
    connect() {}, disconnect() { this.disconnected = true; }, start() {}, stop() { this.stopped = true; },
    frequency: param(), gain: param(), Q: { value: 0 }, ...extra,
  });
  const ctx = {
    state, currentTime: 0, sampleRate: 8000, destination: node(), resumed: 0,
    resume() { this.resumed += 1; return Promise.resolve(); },
    createGain: () => node(), createBiquadFilter: () => node(),
    createDynamicsCompressor: () => { created.compressors += 1; return node(); },
    createOscillator: () => { created.oscillators += 1; return node(); },
    createBufferSource: () => node(),
    createBuffer: (_c, len) => ({ getChannelData: () => new Float32Array(len) }),
  };
  return { ctx, created };
}
function param() { return { value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} }; }
const frames = () => buildSonifyFrames(Array.from({ length: 24 }, (_, i) => ({ temperature: 20 + i / 4, rainProb: i * 4, wind: 10, gust: 20 })), []);
const noRaf = { raf: () => 1, caf: () => {} };

test('playback routes sound through a compressor and can be stopped instantly', async () => {
  const { ctx, created } = fakeContext();
  const ends = [];
  const player = createSonifier({ getContext: async () => ctx, ...noRaf });
  const result = await player.play(frames(), { onEnd: e => ends.push(e) });
  assert.deepEqual(result, { played: true });
  assert.equal(created.compressors, 1);
  assert.ok(created.oscillators > 24);               // 24 nốt + giọt mưa + tiếng ù
  assert.equal(player.isPlaying(), true);
  assert.equal(player.stop(), true);
  assert.equal(player.isPlaying(), false);
  assert.deepEqual(ends, [{ completed: false }]);
  assert.equal(player.stop(), false);                // dừng lần hai không gây lỗi
});
test('playback fails safely when audio is unsupported, locked or there is no data', async () => {
  assert.deepEqual(await createSonifier({ getContext: async () => null, ...noRaf }).play(frames()), { played: false, reason: 'unsupported' });
  assert.deepEqual(await createSonifier({ getContext: async () => { throw new Error('x'); }, ...noRaf }).play(frames()), { played: false, reason: 'unsupported' });
  assert.deepEqual(await createSonifier({ getContext: async () => fakeContext().ctx, ...noRaf }).play([]), { played: false, reason: 'no-data' });
  const locked = fakeContext({ state: 'suspended' });
  assert.deepEqual(await createSonifier({ getContext: async () => locked.ctx, ...noRaf }).play(frames()), { played: false, reason: 'locked' });
  assert.equal(locked.ctx.resumed, 1);
});
test('a failure while building the audio graph is reported, not thrown', async () => {
  const { ctx } = fakeContext();
  ctx.createDynamicsCompressor = () => { throw new Error('boom'); };
  assert.deepEqual(await createSonifier({ getContext: async () => ctx, ...noRaf }).play(frames()), { played: false, reason: 'error' });
});
test('progress callback runs and finishes exactly once', async () => {
  const { ctx } = fakeContext();
  const queue = [];
  const player = createSonifier({ getContext: async () => ctx, raf: fn => queue.push(fn), caf: () => {} });
  const progress = [], ends = [];
  await player.play(frames(), { duration: 2, onProgress: f => progress.push(f), onEnd: e => ends.push(e) });
  ctx.currentTime = 1; queue.shift()();
  ctx.currentTime = 5; queue.shift()();
  assert.ok(progress.at(-1) === 1 && progress[0] < 1);
  assert.deepEqual(ends, [{ completed: true }]);
  assert.equal(player.isPlaying(), false);
});
