import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NOTICE_CONFIG,
  NOTIFICATION_SETTINGS_KEY,
  createNotificationManager,
  readNotificationSettings,
  saveNotificationSettings,
} from '../js/notifications.js';

function createMemoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    map: data,
    getItem: key => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
  };
}

function createFakeAudioContext(initialState = 'running') {
  const oscillators = [];
  const gains = [];
  let resumeCalls = 0;

  const ctx = {
    state: initialState,
    currentTime: 0,
    destination: { id: 'destination' },
    async resume() {
      resumeCalls += 1;
      ctx.state = 'running';
    },
    createOscillator() {
      const freqCalls = [];
      const osc = {
        type: 'sine',
        frequency: {
          setValueAtTime: (freq, at) => freqCalls.push({ freq, at }),
        },
        connect() {},
        start(at) { osc.startedAt = at; },
        stop(at) { osc.stoppedAt = at; },
        freqCalls,
      };
      oscillators.push(osc);
      return osc;
    },
    createGain() {
      const gainCalls = [];
      const node = {
        gain: {
          setValueAtTime: (val, at) => gainCalls.push({ op: 'set', val, at }),
          exponentialRampToValueAtTime: (val, at) => gainCalls.push({ op: 'ramp', val, at }),
        },
        connect() {},
        gainCalls,
      };
      gains.push(node);
      return node;
    },
    get oscillators() { return oscillators; },
    get gains() { return gains; },
    get resumeCalls() { return resumeCalls; },
  };

  return ctx;
}

test('NOTICE_CONFIG defines priority, role, ariaLive, and soundEnabled cleanly', () => {
  assert.equal(NOTICE_CONFIG.info.priority, 'low');
  assert.equal(NOTICE_CONFIG.info.role, 'status');
  assert.equal(NOTICE_CONFIG.info.ariaLive, 'polite');
  assert.equal(NOTICE_CONFIG.info.soundEnabled, false);

  assert.equal(NOTICE_CONFIG.warning.priority, 'medium');
  assert.equal(NOTICE_CONFIG.warning.role, 'status');
  assert.equal(NOTICE_CONFIG.warning.ariaLive, 'polite');
  assert.equal(NOTICE_CONFIG.warning.soundEnabled, false);

  assert.equal(NOTICE_CONFIG.error.priority, 'high');
  assert.equal(NOTICE_CONFIG.error.role, 'alert');
  assert.equal(NOTICE_CONFIG.error.ariaLive, 'assertive');
  assert.equal(NOTICE_CONFIG.error.soundEnabled, true);
});

test('notification settings default to off and do not touch cache or unit keys', () => {
  const storage = createMemoryStorage({
    'weather-air:cache:v1': '{"location":"keep"}',
    'weather-air:unit:v1': 'F',
  });

  assert.deepEqual(readNotificationSettings(storage), { soundEnabled: false });
  assert.equal(saveNotificationSettings({ soundEnabled: true }, storage), true);
  assert.deepEqual(readNotificationSettings(storage), { soundEnabled: true });
  assert.equal(storage.getItem(NOTIFICATION_SETTINGS_KEY), '{"soundEnabled":true}');
  assert.equal(storage.getItem('weather-air:cache:v1'), '{"location":"keep"}');
  assert.equal(storage.getItem('weather-air:unit:v1'), 'F');
});

test('corrupt or blocked notification storage falls back safely to sound disabled', () => {
  const corrupt = createMemoryStorage({ [NOTIFICATION_SETTINGS_KEY]: '{invalid' });
  assert.deepEqual(readNotificationSettings(corrupt), { soundEnabled: false });

  const blocked = {
    getItem() { throw new Error('Denied'); },
    setItem() { throw new Error('Denied'); },
  };
  assert.deepEqual(readNotificationSettings(blocked), { soundEnabled: false });
  assert.equal(saveNotificationSettings({ soundEnabled: true }, blocked), false);
});

test('sound disabled prevents audio playback for alerts and test button', async () => {
  const ctx = createFakeAudioContext('running');
  const storage = createMemoryStorage();
  const manager = createNotificationManager({
    storage,
    audioContextFactory: () => ctx,
    vibrate: () => true,
  });

  assert.equal(manager.isEnabled(), false);
  const offlineRes = manager.notify('offline');
  assert.equal(offlineRes.played, false);
  assert.equal(offlineRes.reason, 'disabled');
  assert.equal(manager.notify('online').played, false);
  assert.equal(manager.notify('error', { key: 'TIMEOUT' }).played, false);
  assert.equal((await manager.testSound()).reason, 'disabled');
  assert.equal(ctx.oscillators.length, 0);
});

test('sound enabled waits for user gesture unlock when AudioContext is suspended', async () => {
  const ctx = createFakeAudioContext('suspended');
  const storage = createMemoryStorage({ [NOTIFICATION_SETTINGS_KEY]: '{"soundEnabled":true}' });
  const manager = createNotificationManager({
    storage,
    audioContextFactory: () => ctx,
    vibrate: () => false,
  });

  // Trước khi có thao tác người dùng, AudioContext bị khóa nên không phát lỗi hoặc tự nổ âm
  const blocked = manager.notify('error', { key: 'HTTP' });
  assert.equal(blocked.played, false);
  assert.equal(blocked.reason, 'locked');
  assert.equal(ctx.oscillators.length, 0);

  // Sau thao tác người dùng, unlock() gọi resume() và âm thanh hoạt động bình thường
  const unlocked = await manager.unlock();
  assert.equal(unlocked.unlocked, true);
  assert.equal(ctx.resumeCalls, 1);

  const testResult = await manager.testSound();
  assert.equal(testResult.played, true);
  assert.ok(ctx.oscillators.length > 0);
});

test('distinct sounds play for offline, online recovery, and critical API errors', async () => {
  const ctx = createFakeAudioContext('running');
  let clock = 10000;
  const storage = createMemoryStorage({ [NOTIFICATION_SETTINGS_KEY]: '{"soundEnabled":true}' });
  const vibratedPatterns = [];
  const manager = createNotificationManager({
    storage,
    audioContextFactory: () => ctx,
    vibrate: pattern => { vibratedPatterns.push(pattern); return true; },
    now: () => clock,
  });

  await manager.unlock();

  // Mất mạng -> 2 nốt giảm dần
  const offlineRes = manager.notify('offline');
  assert.equal(offlineRes.played, true);
  assert.equal(offlineRes.vibrated, true);
  const offlineFreqs = ctx.oscillators.map(o => o.freqCalls[0].freq);
  assert.equal(offlineFreqs.length, 2);
  assert.ok(offlineFreqs[0] > offlineFreqs[1]);

  // Có mạng trở lại -> 2 nốt tăng dần
  clock += 5000;
  const beforeOnline = ctx.oscillators.length;
  const onlineRes = manager.notify('online');
  assert.equal(onlineRes.played, true);
  const onlineFreqs = ctx.oscillators.slice(beforeOnline).map(o => o.freqCalls[0].freq);
  assert.equal(onlineFreqs.length, 2);
  assert.ok(onlineFreqs[0] < onlineFreqs[1]);

  // Lỗi API nghiêm trọng -> 3 nốt ngắn phân biệt với mất mạng
  clock += 5000;
  const beforeErr = ctx.oscillators.length;
  const errRes = manager.notify('error', { key: 'TIMEOUT' });
  assert.equal(errRes.played, true);
  const errFreqs = ctx.oscillators.slice(beforeErr).map(o => o.freqCalls[0].freq);
  assert.equal(errFreqs.length, 3);
  assert.equal(vibratedPatterns.length, 3);
});

test('deduplication and cooldown prevent repeated alerts for the same state', async () => {
  const ctx = createFakeAudioContext('running');
  let clock = 1000;
  const storage = createMemoryStorage({ [NOTIFICATION_SETTINGS_KEY]: '{"soundEnabled":true}' });
  const manager = createNotificationManager({
    storage,
    audioContextFactory: () => ctx,
    vibrate: () => true,
    now: () => clock,
    cooldownMs: 3000,
  });

  await manager.unlock();

  // Online bình thường không phát âm khi trước đó chưa offline
  assert.equal(manager.notify('online').played, false);
  assert.equal(manager.notify('online').reason, 'not-recovering');

  // Offline liên tục chỉ phát 1 lần
  assert.equal(manager.notify('offline').played, true);
  const countAfterOffline = ctx.oscillators.length;
  assert.equal(manager.notify('offline').reason, 'duplicate');
  assert.equal(ctx.oscillators.length, countAfterOffline);

  // Hồi phục online -> chỉ phát 1 lần
  clock += 4000;
  assert.equal(manager.notify('online').played, true);
  const countAfterOnline = ctx.oscillators.length;
  assert.equal(manager.notify('online').reason, 'not-recovering');
  assert.equal(ctx.oscillators.length, countAfterOnline);

  // Lỗi trùng lặp cùng mã -> bỏ qua
  clock += 4000;
  assert.equal(manager.notify('error', { key: 'HTTP' }).played, true);
  const countAfterErr = ctx.oscillators.length;
  assert.equal(manager.notify('error', { key: 'HTTP' }).reason, 'duplicate');
  assert.equal(ctx.oscillators.length, countAfterErr);

  // Lỗi khác ngay sát thời gian cooldown -> bị chặn bởi cooldown
  clock += 500;
  assert.equal(manager.notify('error', { key: 'RATE_LIMIT' }).reason, 'cooldown');
  assert.equal(ctx.oscillators.length, countAfterErr);

  // Sau khi tải thành công (markOnline), lỗi tiếp theo sau cooldown mới được phát lại
  manager.markOnline();
  clock += 4000;
  assert.equal(manager.notify('error', { key: 'HTTP' }).played, true);
});

test('missing AudioContext and throwing vibrate are ignored safely', async () => {
  const storage = createMemoryStorage({ [NOTIFICATION_SETTINGS_KEY]: '{"soundEnabled":true}' });
  const manager = createNotificationManager({
    storage,
    audioContextFactory: () => null,
    vibrate: () => { throw new Error('Blocked'); },
  });

  const unlocked = await manager.unlock();
  assert.equal(unlocked.unlocked, false);
  assert.equal(unlocked.reason, 'unsupported');
  assert.equal(manager.isSupported(), false);

  const res = manager.notify('offline');
  assert.equal(res.played, false);
  assert.equal(res.vibrated, false);
  assert.equal(res.reason, 'unsupported');
});
