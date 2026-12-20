// =====================================================================
//  js/notifications.js — CẤU HÌNH ƯU TIÊN THÔNG BÁO & ÂM THANH CẢNH BÁO
// =====================================================================
//  - Định nghĩa NOTICE_CONFIG tập trung (low / medium / high)
//  - Lưu cài đặt âm thanh vào khóa riêng (không chạm cache hay đơn vị)
//  - Tạo âm báo ngắn bằng Web Audio API (không cần file âm thanh ngoài)
//  - Chống phát âm lặp (dedupe theo trạng thái + debounce theo thời gian)
//  - Hỗ trợ rung tùy chọn (navigator.vibrate) trên thiết bị tương thích

export const NOTIFICATION_SETTINGS_KEY = 'weather-air:notification-settings:v1';

export const DEFAULT_NOTIFICATION_SETTINGS = Object.freeze({
  soundEnabled: false,
});

// Cấu hình tập trung cho mức độ ưu tiên của thông báo
export const NOTICE_CONFIG = Object.freeze({
  info: Object.freeze({
    priority: 'low',
    role: 'status',
    ariaLive: 'polite',
    soundEnabled: false,
    visualLevel: 'info',
    label: 'Thông tin',
    icon: 'info',
  }),
  warning: Object.freeze({
    priority: 'medium',
    role: 'status',
    ariaLive: 'polite',
    soundEnabled: false,
    visualLevel: 'warning',
    label: 'Cảnh báo',
    icon: 'warning',
  }),
  error: Object.freeze({
    priority: 'high',
    role: 'alert',
    ariaLive: 'assertive',
    soundEnabled: true,
    visualLevel: 'error',
    label: 'Lỗi nghiêm trọng',
    icon: 'alert',
  }),
});

// Mẫu âm thanh ngắn, khác biệt theo từng loại sự kiện (tần số Hz, thời lượng giây)
export const TONE_PATTERNS = Object.freeze({
  offline: Object.freeze([
    { frequency: 493.88, duration: 0.14, delay: 0.0, type: 'triangle', gain: 0.09 },
    { frequency: 329.63, duration: 0.19, delay: 0.16, type: 'triangle', gain: 0.09 },
  ]),
  online: Object.freeze([
    { frequency: 392.0, duration: 0.11, delay: 0.0, type: 'sine', gain: 0.09 },
    { frequency: 587.33, duration: 0.16, delay: 0.13, type: 'sine', gain: 0.09 },
  ]),
  error: Object.freeze([
    { frequency: 349.23, duration: 0.09, delay: 0.0, type: 'triangle', gain: 0.09 },
    { frequency: 349.23, duration: 0.09, delay: 0.14, type: 'triangle', gain: 0.09 },
    { frequency: 261.63, duration: 0.15, delay: 0.28, type: 'triangle', gain: 0.09 },
  ]),
  test: Object.freeze([
    { frequency: 523.25, duration: 0.16, delay: 0.0, type: 'sine', gain: 0.08 },
  ]),
});

// Mẫu rung bổ sung cho thiết bị có hỗ trợ (người khiếm thính / môi trường ồn)
export const VIBRATE_PATTERNS = Object.freeze({
  offline: Object.freeze([120, 60, 120]),
  online: Object.freeze([60]),
  error: Object.freeze([150, 70, 150]),
});

const DEFAULT_COOLDOWN_MS = 3000;
const TEST_DEBOUNCE_MS = 250;

// Đọc cài đặt thông báo an toàn kể cả khi localStorage bị chặn hoặc JSON hỏng
export function readNotificationSettings(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem(NOTIFICATION_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_NOTIFICATION_SETTINGS };
    const parsed = JSON.parse(raw);
    return {
      soundEnabled: parsed?.soundEnabled === true,
    };
  } catch {
    return { ...DEFAULT_NOTIFICATION_SETTINGS };
  }
}

// Lưu cài đặt thông báo vào khóa riêng, không ảnh hưởng cache hay đơn vị °C/°F
export function saveNotificationSettings(settings, storage = globalThis.localStorage) {
  try {
    const normalized = { soundEnabled: settings?.soundEnabled === true };
    storage?.setItem(NOTIFICATION_SETTINGS_KEY, JSON.stringify(normalized));
    return true;
  } catch {
    return false;
  }
}

export function getNoticeConfig(type) {
  return NOTICE_CONFIG[type] ?? NOTICE_CONFIG.info;
}

function defaultAudioContextFactory() {
  const AudioCtx = globalThis.AudioContext ?? globalThis.webkitAudioContext;
  return typeof AudioCtx === 'function' ? new AudioCtx() : null;
}

function defaultVibrate(pattern) {
  try {
    if (typeof globalThis.navigator?.vibrate === 'function') {
      return globalThis.navigator.vibrate(pattern);
    }
  } catch {
    // Một số trình duyệt từ chối rung ngoài thao tác người dùng — bỏ qua an toàn
  }
  return false;
}

function isAudioSupportedByDefault() {
  return typeof (globalThis.AudioContext ?? globalThis.webkitAudioContext) === 'function';
}

// Phát chuỗi nốt ngắn có envelope mượt để tránh tiếng "tách" ở đầu/cuối âm
function schedulePattern(ctx, pattern) {
  const baseTime = ctx.currentTime ?? 0;
  for (const step of pattern) {
    const oscillator = ctx.createOscillator();
    const gainNode = ctx.createGain();
    const startAt = baseTime + step.delay;
    const attackEnd = startAt + 0.015;
    const endAt = startAt + step.duration;

    oscillator.type = step.type;
    oscillator.frequency.setValueAtTime(step.frequency, startAt);

    gainNode.gain.setValueAtTime(0.0001, startAt);
    gainNode.gain.exponentialRampToValueAtTime(step.gain, attackEnd);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, endAt);

    oscillator.connect(gainNode);
    gainNode.connect(ctx.destination);
    oscillator.start(startAt);
    oscillator.stop(endAt + 0.02);
  }
}

/**
 * Tạo bộ quản lý thông báo đa phương thức (âm thanh + rung + chống lặp).
 * Có thể truyền dependency giả lập khi chạy unit test bằng Node.
 */
export function createNotificationManager(options = {}) {
  const {
    audioContextFactory = defaultAudioContextFactory,
    isSupportedFn = options.audioContextFactory ? () => true : isAudioSupportedByDefault,
    vibrate = defaultVibrate,
    storage = undefined,
    now = () => Date.now(),
    cooldownMs = DEFAULT_COOLDOWN_MS,
  } = options;

  let settings = readNotificationSettings(storage);
  let audioCtx = null;
  let audioUnsupported = false;
  let gestureUnlocked = false;
  let unlockBound = false;

  // Trạng thái dùng để chỉ phát âm 1 lần khi trạng thái kết nối/lỗi thay đổi
  let connectionState = 'unknown'; // 'unknown' | 'online' | 'offline' | 'error'
  let lastErrorKey = null;
  let lastCueAt = Object.create(null);

  function getStorage() {
    return storage === undefined ? globalThis.localStorage : storage;
  }

  function isSupported() {
    if (audioUnsupported) return false;
    try {
      return Boolean(isSupportedFn());
    } catch {
      return false;
    }
  }

  function ensureContext() {
    if (audioUnsupported) return null;
    if (audioCtx) return audioCtx;
    try {
      audioCtx = audioContextFactory();
      if (!audioCtx) audioUnsupported = true;
      return audioCtx;
    } catch {
      audioUnsupported = true;
      return null;
    }
  }

  // Kích hoạt AudioContext sau thao tác người dùng (tuân thủ chính sách autoplay)
  async function unlock() {
    gestureUnlocked = true;
    const ctx = ensureContext();
    if (!ctx) return { unlocked: false, reason: 'unsupported' };
    try {
      if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
        await ctx.resume();
      }
      if (ctx.state === 'suspended') {
        return { unlocked: false, reason: 'locked' };
      }
      return { unlocked: true, reason: 'ready' };
    } catch {
      return { unlocked: false, reason: 'locked' };
    }
  }

  // Lắng nghe thao tác người dùng đầu tiên để mở khóa lại âm thanh sau khi tải lại trang
  function bindUserGestureUnlock(target = globalThis.document) {
    if (unlockBound || !target?.addEventListener) return;
    unlockBound = true;
    const events = ['pointerdown', 'keydown', 'click'];
    const handleGesture = () => {
      if (!settings.soundEnabled) return;
      unlock().then(result => {
        if (result.unlocked) {
          events.forEach(evt => target.removeEventListener(evt, handleGesture, true));
          unlockBound = false;
        }
      });
    };
    events.forEach(evt => target.addEventListener(evt, handleGesture, { capture: true, passive: true }));
  }

  function setEnabled(enabled) {
    settings = { soundEnabled: Boolean(enabled) };
    const saved = saveNotificationSettings(settings, getStorage());
    return { saved, soundEnabled: settings.soundEnabled };
  }

  function isEnabled() {
    return settings.soundEnabled;
  }

  function isOnCooldown(cueKey, windowMs) {
    const prev = lastCueAt[cueKey];
    return typeof prev === 'number' && now() - prev < windowMs;
  }

  function playTone(kind, { bypassCooldown = false } = {}) {
    if (!settings.soundEnabled) return { played: false, reason: 'disabled' };
    const pattern = TONE_PATTERNS[kind];
    if (!pattern) return { played: false, reason: 'unknown-kind' };

    const minGap = kind === 'test' ? TEST_DEBOUNCE_MS : cooldownMs;
    if (!bypassCooldown && isOnCooldown(kind, minGap)) {
      return { played: false, reason: 'cooldown' };
    }

    const ctx = ensureContext();
    if (!ctx) return { played: false, reason: 'unsupported' };
    if (ctx.state === 'suspended' && !gestureUnlocked) {
      return { played: false, reason: 'locked' };
    }

    try {
      if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
        Promise.resolve(ctx.resume()).catch(() => {});
        if (ctx.state === 'suspended') {
          return { played: false, reason: 'locked' };
        }
      }
      schedulePattern(ctx, pattern);
      lastCueAt[kind] = now();
      return { played: true, reason: 'played' };
    } catch {
      return { played: false, reason: 'error' };
    }
  }

  function triggerVibration(pattern) {
    try {
      return Boolean(vibrate([...pattern]));
    } catch {
      return false;
    }
  }

  function triggerEventVibration(kind) {
    const pattern = VIBRATE_PATTERNS[kind];
    return pattern ? triggerVibration(pattern) : false;
  }

  // Phát thông báo phi thị giác (âm thanh + rung) khi có thay đổi trạng thái quan trọng
  function notify(kind, { key = kind } = {}) {
    if (kind === 'offline') {
      if (connectionState === 'offline') {
        return { played: false, vibrated: false, reason: 'duplicate' };
      }
      connectionState = 'offline';
      lastErrorKey = null;
      const vibrated = triggerEventVibration('offline');
      const sound = playTone('offline');
      return { ...sound, vibrated };
    }

    if (kind === 'online') {
      // Chỉ phát âm kết nối lại khi trước đó thực sự bị mất mạng
      const wasOffline = connectionState === 'offline';
      if (!wasOffline) {
        connectionState = 'online';
        return { played: false, vibrated: false, reason: 'not-recovering' };
      }
      connectionState = 'online';
      lastErrorKey = null;
      const vibrated = triggerEventVibration('online');
      const sound = playTone('online');
      return { ...sound, vibrated };
    }

    if (kind === 'error') {
      if (!NOTICE_CONFIG.error.soundEnabled) {
        return { played: false, vibrated: false, reason: 'disabled-by-config' };
      }
      const errorKey = `error:${key}`;
      if (connectionState === 'error' && lastErrorKey === errorKey) {
        return { played: false, vibrated: false, reason: 'duplicate' };
      }
      connectionState = 'error';
      lastErrorKey = errorKey;
      const vibrated = triggerEventVibration('error');
      const sound = playTone('error');
      return { ...sound, vibrated };
    }

    return { played: false, vibrated: false, reason: 'ignored' };
  }

  // Gọi khi tải dữ liệu thành công để reset trạng thái lỗi cho các sự cố tương lai
  function markOnline() {
    connectionState = 'online';
    lastErrorKey = null;
  }

  async function testSound() {
    if (!settings.soundEnabled) {
      return { played: false, vibrated: false, reason: 'disabled' };
    }
    const unlockRes = await unlock();
    if (!unlockRes.unlocked) {
      return { played: false, vibrated: false, reason: unlockRes.reason };
    }
    const sound = playTone('test');
    const vibrated = sound.played ? triggerVibration([50]) : false;
    return { ...sound, vibrated };
  }

  function getState() {
    return {
      soundEnabled: settings.soundEnabled,
      supported: isSupported(),
      unlocked: gestureUnlocked,
      connectionState,
    };
  }

  // Cho module khác (js/sonify.js) dùng chung AudioContext, không tạo thêm ngữ cảnh âm thanh thứ hai
  function getAudioContext() {
    return ensureContext();
  }

  return {
    unlock,
    getAudioContext,
    bindUserGestureUnlock,
    setEnabled,
    isEnabled,
    isSupported,
    notify,
    markOnline,
    testSound,
    getState,
  };
}

export const notifications = createNotificationManager();
