// Cấu hình địa chỉ API công khai và các thành phố mặc định
export const API = {
  weather: 'https://api.open-meteo.com/v1/forecast',
  air: 'https://air-quality-api.open-meteo.com/v1/air-quality',
  geocoding: 'https://geocoding-api.open-meteo.com/v1/search',
  timeout: 12000,
  refreshInterval: 10 * 60 * 1000,
  maxCacheAge: 24 * 60 * 60 * 1000,
};

export const DEFAULT_LOCATION = {
  name: 'Hà Nội', country: 'Việt Nam', admin1: 'Hà Nội',
  latitude: 21.0285, longitude: 105.8542,
};

export const QUICK_LOCATIONS = [
  DEFAULT_LOCATION,
  { name: 'TP. Hồ Chí Minh', country: 'Việt Nam', admin1: '', latitude: 10.8231, longitude: 106.6297 },
  { name: 'Đà Nẵng', country: 'Việt Nam', admin1: '', latitude: 16.0544, longitude: 108.2022 },
];

// ---------------------------------------------------------------------
// HỒ SƠ NGƯỜI DÙNG VÀ NGƯỠNG ĐÁNH GIÁ (cho giọng đọc dự báo)
// ---------------------------------------------------------------------
// LƯU Ý: đây là quy ước tham khảo của ứng dụng, KHÔNG phải tiêu chuẩn y tế
// và không thay thế khuyến cáo của bác sĩ. Muốn chỉnh mốc thì sửa tại đây.
export const PROFILES = Object.freeze({
  child: Object.freeze({
    key: 'child', label: 'Trẻ nhỏ', age: 'Dưới 12 tuổi', strict: true, who: 'cháu nhỏ',
    focus: 'Phụ huynh lưu ý mưa gió, bụi mịn khi trẻ vận động ngoài trời và nguy cơ sốc nhiệt.',
  }),
  adult: Object.freeze({
    key: 'adult', label: 'Người lớn', age: 'Từ 12 đến 59 tuổi', strict: false, who: 'bạn',
    focus: 'Thực dụng cho đi học, đi làm, tập thể dục ngoài trời.',
  }),
  senior: Object.freeze({
    key: 'senior', label: 'Người cao tuổi', age: 'Từ 60 tuổi trở lên', strict: true, who: 'bác',
    focus: 'Giữ ấm cổ và đường thở, tránh gió lùa và chênh lệch nhiệt độ sáng đêm, chú trọng chất lượng không khí.',
  }),
});
export const DEFAULT_PROFILE = 'adult';
export const PROFILE_AGE_LIMITS = Object.freeze({ childBelow: 12, seniorFrom: 60 }); // child: age < 12; senior: age >= 60

// Mọi mốc nhiệt độ so trên °C GỐC (nhiệt độ cảm giác), không bao giờ so trên °F.
// "strict" áp dụng cho trẻ nhỏ, người cao tuổi hoặc khi tick "Nhạy cảm".
export const THRESHOLDS = Object.freeze({
  cold: Object.freeze({ cool: 19, chilly: 15, severe: 10 }), // se lạnh <=19, rét <=15, rét đậm <=10
  heat: Object.freeze({
    strict: Object.freeze({ caution: 33, bad: 35 }),
    adult: Object.freeze({ caution: 36, bad: 38 }),
  }),
  air: Object.freeze({ // US AQI: mức > mốc thì áp dụng (null = không dùng mốc đó)
    strict: Object.freeze({ caution: null, bad: 100 }),
    adult: Object.freeze({ caution: 100, bad: 150 }),
  }),
  wind: Object.freeze({ // km/h, lấy max(gió, gió giật)
    strict: Object.freeze({ caution: 30, bad: 50 }),
    adult: Object.freeze({ caution: 40, bad: 60 }),
  }),
  rainProb: Object.freeze({ strict: 60, adult: 70 }), // % xác suất mưa -> caution
  // Mã thời tiết WMO
  badCodes: Object.freeze([65, 67, 71, 73, 75, 77, 82, 85, 86, 95, 96, 97, 99]), // mưa to, tuyết, dông
  stormCodes: Object.freeze([95, 96, 97, 99]),
  cautionCodes: Object.freeze([51, 53, 55, 56, 57, 61, 63, 66, 80, 81]), // mưa nhẹ / vừa
  humidity: Object.freeze({ veryHumid: 85, humid: 75, dry: 40, veryDry: 30 }),
  trendRainProb: 50, // % để coi một giờ là "dễ mưa" khi tóm tắt 12 giờ tới
});

export const VOICE = Object.freeze({
  settingsKey: 'weather-air:voice-settings:v1',
  historyKey: 'weather-air:history:v1',
  lang: 'vi-VN',
  reminderPollMs: 15 * 1000,       // chu kỳ kiểm tra "nhắc đọc khi đang mở trang"
  reminderWindowMinutes: 5,        // quá giờ hẹn tối đa bao nhiêu phút vẫn nhắc (tab bị throttle)
  bestWindowHours: 2,              // độ dài khung giờ vàng
  bestWindowFrom: 6, bestWindowTo: 21, // chỉ xét ban ngày 06:00-21:00
  maxReasons: 2,
});
