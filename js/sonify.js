// =====================================================================
//  js/sonify.js — QUÉT ÂM THANH 24 GIỜ (Weather & AQI Sonification)
// =====================================================================
//  Biến mảng dự báo 24 giờ thành đoạn âm thanh ngắn bằng Web Audio API.
//  Phần ÁNH XẠ là hàm thuần (test được bằng node:test); phần PHÁT dùng AudioContext
//  truyền vào, chỉ chạy khi người dùng chủ động bấm (không autoplay).
//    nhiệt độ  -> cao độ nốt nhạc trên thang ngũ cung
//    xác suất mưa -> mật độ tiếng giọt nước (lọc high-pass)
//    gió       -> độ mở bộ lọc band-pass trên tiếng nhiễu nền
//    AQI       -> độ "đục" (low-pass) + tiếng ù trầm khi vượt 100
import { isNumber } from './model.js';

export const SONIFY = Object.freeze({
  baseFrequency: 261.63,             // C4
  pentatonic: Object.freeze([0, 2, 4, 7, 9]),
  octaves: 2,
  durationSeconds: 5.5,
  sampleSeconds: 3,
  maxRainPerSecond: 12,
  windMaxKmh: 60,
  cleanCutoff: 9000, mutedCutoff: 700, aqiMax: 300,
  humFrom: 100, humFrequency: 98, humMaxGain: 0.08,
});

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const noteCount = () => SONIFY.pentatonic.length * SONIFY.octaves;

// Nhiệt độ -> tần số nốt (Hz). Thiếu dữ liệu -> null (nghỉ); dải phẳng -> nốt giữa
export function noteFrequency(value, min, max) {
  if (!isNumber(value)) return null;
  const n = noteCount();
  const flat = !isNumber(min) || !isNumber(max) || max <= min;
  const index = flat ? Math.floor(n / 2) : Math.round(clamp((value - min) / (max - min), 0, 1) * (n - 1));
  const steps = SONIFY.pentatonic.length;
  const semitones = SONIFY.pentatonic[index % steps] + 12 * Math.floor(index / steps);
  return SONIFY.baseFrequency * 2 ** (semitones / 12);
}

// Xác suất mưa (%) -> số giọt mỗi giây; dưới 15% coi như không mưa
export const rainRate = p => (isNumber(p) && p >= 15 ? (clamp(p, 0, 100) / 100) * SONIFY.maxRainPerSecond : 0);
export const windBandFrequency = w => 300 + (isNumber(w) ? clamp(w, 0, SONIFY.windMaxKmh) / SONIFY.windMaxKmh : 0) * 1500;
export const windLevel = w => (isNumber(w) ? (clamp(w, 0, SONIFY.windMaxKmh) / SONIFY.windMaxKmh) * 0.25 : 0);

// AQI càng cao âm càng "đục": cutoff giảm theo hàm mũ từ 9000 Hz xuống 700 Hz
export function lowpassCutoff(aqi) {
  const ratio = SONIFY.mutedCutoff / SONIFY.cleanCutoff;
  return SONIFY.cleanCutoff * ratio ** (isNumber(aqi) ? clamp(aqi, 0, SONIFY.aqiMax) / SONIFY.aqiMax : 0);
}
export const humLevel = aqi => (isNumber(aqi) && aqi > SONIFY.humFrom
  ? clamp((aqi - SONIFY.humFrom) / 200, 0, 1) * SONIFY.humMaxGain : 0);

// Dựng 1 khung âm thanh cho mỗi giờ; dữ liệu null không làm hỏng khung nào
export function buildSonifyFrames(hourly, airHourly = []) {
  if (!Array.isArray(hourly) || !hourly.length) return [];
  const temps = hourly.map(h => h?.temperature).filter(isNumber);
  const lo = temps.length ? Math.min(...temps) : null, hi = temps.length ? Math.max(...temps) : null;
  return hourly.map((h, i) => {
    const wind = [h?.wind, h?.gust].filter(isNumber);
    const aqi = airHourly?.[i]?.aqi;
    return {
      frequency: noteFrequency(h?.temperature, lo, hi), rain: rainRate(h?.rainProb),
      windFrequency: windBandFrequency(wind.length ? Math.max(...wind) : null), windGain: windLevel(wind.length ? Math.max(...wind) : null),
      cutoff: lowpassCutoff(aqi), hum: humLevel(aqi),
    };
  });
}

// "Chú giải mẫu" 3 giây: trời quang sạch -> mưa gió -> ô nhiễm cao
export function buildSampleFrames() {
  const clear = { frequency: noteFrequency(26, 20, 32), rain: 0, windFrequency: windBandFrequency(5), windGain: windLevel(5), cutoff: lowpassCutoff(20), hum: 0 };
  const stormy = { frequency: noteFrequency(22, 20, 32), rain: rainRate(90), windFrequency: windBandFrequency(45), windGain: windLevel(45), cutoff: lowpassCutoff(40), hum: 0 };
  const smoggy = { frequency: noteFrequency(30, 20, 32), rain: 0, windFrequency: windBandFrequency(5), windGain: windLevel(5), cutoff: lowpassCutoff(220), hum: humLevel(220) };
  return [clear, stormy, smoggy];
}

/**
 * Bộ phát. getContext: async () => AudioContext | null (đã mở khóa sau thao tác người dùng).
 * Chuỗi âm: nguồn -> low-pass (độ đục) -> DynamicsCompressor (chống vỡ tiếng) -> loa.
 */
export function createSonifier({ getContext, raf = globalThis.requestAnimationFrame?.bind(globalThis) ?? (fn => setTimeout(fn, 16)), caf = globalThis.cancelAnimationFrame?.bind(globalThis) ?? clearTimeout } = {}) {
  let active = null;

  function stop() {
    if (!active) return false;
    const run = active;
    active = null;
    run.cancelled = true;
    caf(run.frameId);
    for (const node of run.sources) { try { node.stop(); } catch { /* đã dừng */ } }
    for (const node of run.nodes) { try { node.disconnect(); } catch { /* đã ngắt */ } }
    run.onEnd?.({ completed: false });
    return true;
  }

  async function play(frames, { duration = SONIFY.durationSeconds, onProgress, onEnd } = {}) {
    if (!Array.isArray(frames) || !frames.length) return { played: false, reason: 'no-data' };
    stop();
    let ctx = null;
    try { ctx = await getContext?.(); } catch { ctx = null; }
    if (!ctx) return { played: false, reason: 'unsupported' };
    try { if (ctx.state === 'suspended') await ctx.resume?.(); } catch { /* xử lý bên dưới */ }
    if (ctx.state === 'suspended') return { played: false, reason: 'locked' };

    const run = { cancelled: false, sources: [], nodes: [], frameId: 0, onEnd };
    try {
      const start = ctx.currentTime + 0.05;
      const step = duration / frames.length;
      const muffle = ctx.createBiquadFilter(); muffle.type = 'lowpass'; muffle.Q.value = 0.7;
      const compressor = ctx.createDynamicsCompressor();
      const master = ctx.createGain(); master.gain.value = 0.55;
      muffle.connect(compressor); compressor.connect(master); master.connect(ctx.destination);
      run.nodes.push(muffle, compressor, master);

      // Tiếng gió: nhiễu trắng lặp qua band-pass
      const noiseBuffer = ctx.createBuffer(1, Math.max(1, Math.floor(ctx.sampleRate * 1)), ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
      const noise = ctx.createBufferSource(); noise.buffer = noiseBuffer; noise.loop = true;
      const band = ctx.createBiquadFilter(); band.type = 'bandpass'; band.Q.value = 1.2;
      const windVol = ctx.createGain(); windVol.gain.value = 0;
      noise.connect(band); band.connect(windVol); windVol.connect(muffle);
      // Tiếng ù trầm khi không khí xấu
      const hum = ctx.createOscillator(); hum.type = 'sine'; hum.frequency.value = SONIFY.humFrequency;
      const humVol = ctx.createGain(); humVol.gain.value = 0;
      hum.connect(humVol); humVol.connect(muffle);
      // Giọt nước qua high-pass
      const drops = ctx.createBiquadFilter(); drops.type = 'highpass'; drops.frequency.value = 1500;
      drops.connect(muffle);
      run.nodes.push(band, windVol, humVol, drops);
      run.sources.push(noise, hum);

      frames.forEach((f, i) => {
        const t = start + i * step;
        muffle.frequency.setValueAtTime(f.cutoff ?? SONIFY.cleanCutoff, t);
        band.frequency.setValueAtTime(f.windFrequency ?? 300, t);
        windVol.gain.setValueAtTime(f.windGain ?? 0, t);
        humVol.gain.setValueAtTime(f.hum ?? 0, t);
        if (isNumber(f.frequency)) { // nốt nhạc theo nhiệt độ; null = nghỉ
          const osc = ctx.createOscillator(); osc.type = 'triangle'; osc.frequency.value = f.frequency;
          const env = ctx.createGain();
          env.gain.setValueAtTime(0.0001, t);
          env.gain.linearRampToValueAtTime(0.16, t + 0.02);
          env.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(step * 0.9, 0.05));
          osc.connect(env); env.connect(muffle);
          osc.start(t); osc.stop(t + step);
          run.sources.push(osc); run.nodes.push(env);
        }
        const count = Math.round((f.rain ?? 0) * step);
        for (let d = 0; d < count; d += 1) {
          const dt = t + ((d + 0.5) / count) * step;
          const drop = ctx.createOscillator(); drop.type = 'sine'; drop.frequency.value = 1800 + ((d * 37) % 9) * 160;
          const env = ctx.createGain();
          env.gain.setValueAtTime(0.0001, dt);
          env.gain.linearRampToValueAtTime(0.07, dt + 0.003);
          env.gain.exponentialRampToValueAtTime(0.0001, dt + 0.04);
          drop.connect(env); env.connect(drops);
          drop.start(dt); drop.stop(dt + 0.05);
          run.sources.push(drop); run.nodes.push(env);
        }
      });
      noise.start(start); hum.start(start);
      noise.stop(start + duration + 0.05); hum.stop(start + duration + 0.05);

      active = run;
      const tick = () => {
        if (run.cancelled) return;
        const fraction = clamp((ctx.currentTime - start) / duration, 0, 1);
        onProgress?.(fraction);
        if (fraction >= 1) { if (active === run) active = null; run.nodes.forEach(n => { try { n.disconnect(); } catch { /* bỏ qua */ } }); onEnd?.({ completed: true }); return; }
        run.frameId = raf(tick);
      };
      run.frameId = raf(tick);
      return { played: true };
    } catch {
      active = run;
      stop();
      return { played: false, reason: 'error' };
    }
  }

  return { play, stop, isPlaying: () => active !== null };
}
