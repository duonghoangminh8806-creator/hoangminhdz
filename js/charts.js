// Vẽ biểu đồ nhiệt độ và độ ẩm 24 giờ (tái sử dụng 1 biểu đồ duy nhất)
import { localTime, temperature, temperatureColor } from './model.js';

const numFormat = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });
const TOOLTIP_FMT = { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' };
let chart = null;
let latestWeather = null;

// ---------------------------------------------------------------------
// BẢNG MÀU THEO THEME: đọc từ biến CSS, chỉ đọc lại khi theme thực sự đổi
// ---------------------------------------------------------------------
let paletteKey = '';
let palette = null;
const themeKey = () => {
  const { autotheme, time, weather } = document.documentElement.dataset;
  return `${autotheme}|${time}|${weather}`;
};

function currentPalette() {
  const key = themeKey();
  if (palette && key === paletteKey) return palette;
  const css = getComputedStyle(document.documentElement);
  const read = (name, fallback) => css.getPropertyValue(name).trim() || fallback;
  paletteKey = key;
  palette = {
    temp: read('--chart-temp', '#3159d9'), humidity: read('--chart-humidity', '#3d9a9a'),
    grid: read('--chart-grid', '#e9edf4'), tick: read('--chart-tick', '#64758b'), tooltip: read('--chart-tooltip', '#172b48'),
    dark: document.documentElement.dataset.autotheme === 'on' && document.documentElement.dataset.time === 'night',
  };
  return palette;
}

// Từng đoạn đường nhiệt độ lấy màu theo nhiệt độ gốc (°C) của hai mốc giờ liền kề
const heatSegment = colors => ctx => {
  const a = latestWeather?.hourly[ctx.p0DataIndex]?.temperature, b = latestWeather?.hourly[ctx.p1DataIndex]?.temperature;
  return typeof a === 'number' && typeof b === 'number' ? temperatureColor((a + b) / 2, colors.dark) : colors.temp;
};

// Đổi màu biểu đồ đang có khi theme đổi; trả về false (không vẽ lại) nếu theme không đổi
export function applyChartTheme() {
  if (themeKey() === paletteKey) return false;
  const colors = currentPalette();
  if (!chart) return true;
  const [temp, humidity] = chart.data.datasets;
  temp.segment = { borderColor: heatSegment(colors) };
  temp.backgroundColor = `${colors.temp}16`;
  humidity.borderColor = colors.humidity;
  chart.options.scales.x.ticks.color = colors.tick;
  chart.options.scales.temperature.grid.color = colors.grid;
  chart.options.scales.temperature.ticks.color = colors.tick;
  chart.options.scales.humidity.grid.color = colors.grid;
  chart.options.scales.humidity.ticks.color = colors.tick;
  chart.options.plugins.tooltip.backgroundColor = colors.tooltip;
  chart.update('none');
  return true;
}

function showFallback(placeholder, message) {
  placeholder.hidden = false;
  placeholder.textContent = message;
  document.querySelector('.hourly-table').open = true;
  return false;
}

export function renderChart(weather, unit, metric = 'both') {
  const placeholder = document.getElementById('chart-placeholder');
  if (typeof globalThis.Chart !== 'function') {
    return showFallback(placeholder, 'Không tải được Chart.js. Bạn có thể xem đầy đủ dữ liệu trong bảng bên dưới.');
  }

  latestWeather = weather;
  const noMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const colors = currentPalette();
  const labels = weather.hourly.map(h => localTime(h.time, weather.timezone, { hour: '2-digit', minute: '2-digit' }));
  const baseLine = { pointRadius: 0, pointHoverRadius: 5, pointHitRadius: 14, tension: 0.35, spanGaps: false };
  const datasets = [
    {
      ...baseLine, label: `Nhiệt độ (°${unit})`, yAxisID: 'temperature',
      data: weather.hourly.map(h => temperature(h.temperature, unit)),
      borderColor: colors.temp, segment: { borderColor: heatSegment(colors) }, backgroundColor: `${colors.temp}16`, borderWidth: 2.5, fill: true, hidden: metric === 'humidity',
    },
    {
      ...baseLine, label: 'Độ ẩm (%)', yAxisID: 'humidity',
      data: weather.hourly.map(h => h.humidity),
      borderColor: colors.humidity, backgroundColor: `${colors.humidity}12`, borderWidth: 2, borderDash: [5, 4], fill: false, hidden: metric === 'temperature',
    },
  ];

  const baseTicks = { color: colors.tick, padding: 10, font: { size: 10 } };
  const scales = {
    x: { grid: { display: false }, border: { display: false }, ticks: { color: colors.tick, maxTicksLimit: 8, maxRotation: 0, font: { size: 10 } } },
    temperature: {
      display: metric !== 'humidity', type: 'linear', position: 'left', border: { display: false },
      title: { display: true, text: `°${unit}`, color: colors.temp, font: { size: 10 } },
      grid: { color: colors.grid, drawTicks: false }, ticks: { ...baseTicks, maxTicksLimit: 5 },
    },
    humidity: {
      display: metric !== 'temperature', type: 'linear', position: 'right', min: 0, max: 100, border: { display: false },
      title: { display: true, text: '%', color: colors.humidity, font: { size: 10 } },
      grid: { drawOnChartArea: metric === 'humidity', color: colors.grid, drawTicks: false }, ticks: { ...baseTicks, stepSize: 25 },
    },
  };

  try {
    if (chart) {
      chart.data = { labels, datasets };
      chart.options.scales = scales;
      chart.options.plugins.tooltip.backgroundColor = colors.tooltip;
      chart.update(noMotion ? 'none' : 'default');
    } else {
      chart = new globalThis.Chart(document.getElementById('hourly-chart'), {
        type: 'line', data: { labels, datasets },
        options: {
          responsive: true, maintainAspectRatio: false,
          animation: noMotion ? false : { duration: 350 },
          interaction: { mode: 'index', intersect: false },
          plugins: {
            legend: { display: false },
            tooltip: {
              backgroundColor: colors.tooltip, padding: 12, cornerRadius: 10, displayColors: true,
              callbacks: {
                title: items => localTime(latestWeather.hourly[items[0].dataIndex].time, latestWeather.timezone, TOOLTIP_FMT),
                label: ctx => `${ctx.dataset.label}: ${ctx.parsed.y == null ? '—' : numFormat.format(ctx.parsed.y)}`,
              },
            },
          },
          scales,
        },
      });
    }
    placeholder.hidden = true;
    return true;
  } catch {
    chart?.destroy();
    chart = null;
    return showFallback(placeholder, 'Chưa thể vẽ biểu đồ. Bảng số liệu bên dưới vẫn có đầy đủ 24 giờ.');
  }
}

// Vùng vẽ của biểu đồ (px so với khung chứa) để đặt con trỏ quét âm thanh; null nếu chưa có biểu đồ
export function plotBounds() {
  const area = chart?.chartArea;
  return area ? { left: area.left, right: area.right, top: area.top, bottom: area.bottom } : null;
}
