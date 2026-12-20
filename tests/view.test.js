import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { showNotice, updateConnectionStatus, updateDataStatus, clearDataStatus } from '../js/view.js';
import { normalizeWeather } from '../js/model.js';
import { location, weatherFixture } from './fixtures.js';

const originalDocument = globalThis.document;
const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

function makeNode(tag = 'div') {
  const attrs = new Map();
  const classes = new Set();
  const node = {
    tagName: tag.toUpperCase(),
    hidden: false,
    textContent: '',
    dataset: {},
    classList: {
      toggle(name, force) {
        if (force === undefined) {
          if (classes.has(name)) classes.delete(name); else classes.add(name);
        } else if (force) classes.add(name);
        else classes.delete(name);
      },
      contains: name => classes.has(name),
    },
    setAttribute(name, val) { attrs.set(name, String(val)); },
    getAttribute(name) { return attrs.get(name) ?? null; },
    querySelector() { return node._use ?? null; },
  };
  return node;
}

function installDom() {
  const noticeIcon = makeNode('svg');
  const noticeIconUse = makeNode('use');
  noticeIcon._use = noticeIconUse;

  const connStatus = makeNode('span');
  const connStatusUse = makeNode('use');
  connStatus._use = connStatusUse;

  const dot = makeNode('span');
  const elements = {
    notice: makeNode('div'),
    'notice-icon': noticeIcon,
    'notice-label': makeNode('strong'),
    'notice-text': makeNode('p'),
    'retry-button': makeNode('button'),
    'connection-status': connStatus,
    'connection-status-text': makeNode('span'),
    'cache-badge': makeNode('span'),
    'data-status': makeNode('span'),
  };

  globalThis.document = {
    getElementById: id => elements[id] ?? null,
    querySelector: sel => (sel === '.status-dot' ? dot : null),
  };
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { onLine: true },
  });

  return { elements, noticeIconUse, connStatusUse, dot };
}

afterEach(() => {
  globalThis.document = originalDocument;
  if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator);
  else delete globalThis.navigator;
});

test('showNotice sets priority, data-type, role, aria-live, aria-atomic and textContent for info/warning/error', () => {
  const { elements, noticeIconUse } = installDom();

  // Mức thấp (info)
  showNotice('info', 'Đã kết nối Internet. Đang cập nhật dữ liệu...', { label: 'Đã kết nối lại', icon: 'wifi' });
  assert.equal(elements.notice.hidden, false);
  assert.equal(elements.notice.dataset.type, 'info');
  assert.equal(elements.notice.dataset.priority, 'low');
  assert.equal(elements.notice.getAttribute('role'), 'status');
  assert.equal(elements.notice.getAttribute('aria-live'), 'polite');
  assert.equal(elements.notice.getAttribute('aria-atomic'), 'true');
  assert.equal(elements['notice-label'].textContent, 'Thông tin · Đã kết nối lại');
  assert.equal(elements['notice-text'].textContent, 'Đã kết nối Internet. Đang cập nhật dữ liệu...');
  assert.equal(elements['retry-button'].hidden, true);
  assert.equal(noticeIconUse.getAttribute('href'), 'assets/ui-icons.svg#wifi');

  // Mức trung bình (warning) - giữ tương thích tham số boolean thứ 3
  showNotice('warning', 'AQI tạm gián đoạn.', true);
  assert.equal(elements.notice.dataset.type, 'warning');
  assert.equal(elements.notice.dataset.priority, 'medium');
  assert.equal(elements.notice.getAttribute('role'), 'status');
  assert.equal(elements.notice.getAttribute('aria-live'), 'polite');
  assert.equal(elements.notice.getAttribute('aria-atomic'), 'true');
  assert.equal(elements['retry-button'].hidden, false);

  // Mức cao (error) - screen reader nhận alert/assertive
  showNotice('error', 'Mất kết nối Internet. Dữ liệu đang hiển thị là dữ liệu đã lưu, chưa được cập nhật.', {
    canRetry: true,
    label: 'Mất kết nối',
    icon: 'wifi-off',
  });
  assert.equal(elements.notice.dataset.type, 'error');
  assert.equal(elements.notice.dataset.priority, 'high');
  assert.equal(elements.notice.getAttribute('role'), 'alert');
  assert.equal(elements.notice.getAttribute('aria-live'), 'assertive');
  assert.equal(elements.notice.getAttribute('aria-atomic'), 'true');
  assert.equal(elements['notice-label'].textContent, 'Lỗi nghiêm trọng · Mất kết nối');
  assert.equal(elements['retry-button'].hidden, false);
  assert.equal(elements['retry-button'].getAttribute('aria-label'), 'Thử lại tải dữ liệu thời tiết');
  assert.equal(noticeIconUse.getAttribute('href'), 'assets/ui-icons.svg#wifi-off');

  // Xóa thông báo khi tải thành công
  showNotice('info', '');
  assert.equal(elements.notice.hidden, true);
  assert.equal(elements['notice-text'].textContent, '');
  assert.equal(elements['retry-button'].hidden, true);
});

test('showNotice safely renders HTML-like input as plain textContent', () => {
  const { elements } = installDom();
  const payload = '<img src=x onerror=alert(1)> Lỗi';
  showNotice('error', payload, true);
  assert.equal(elements['notice-text'].textContent, payload);
});

test('connection status and cache badge reflect offline, cached, and live states', () => {
  const { elements, connStatusUse, dot } = installDom();
  const bundle = { location, weather: normalizeWeather(weatherFixture()), air: null, airError: null, fetchedAt: Date.now() };

  updateConnectionStatus('online');
  assert.equal(elements['connection-status'].dataset.state, 'online');
  assert.equal(elements['connection-status-text'].textContent, 'Trực tuyến');
  assert.equal(connStatusUse.getAttribute('href'), 'assets/ui-icons.svg#wifi');
  assert.equal(dot.classList.contains('connected'), true);

  updateDataStatus(bundle, true);
  assert.equal(elements['cache-badge'].hidden, false);
  assert.ok(elements['data-status'].textContent.includes('Lưu lúc'));

  updateConnectionStatus('offline');
  assert.equal(elements['connection-status'].dataset.state, 'offline');
  assert.equal(elements['connection-status-text'].textContent, 'Ngoại tuyến');
  assert.equal(connStatusUse.getAttribute('href'), 'assets/ui-icons.svg#wifi-off');
  assert.equal(dot.classList.contains('connected'), false);

  clearDataStatus('Chưa có dữ liệu đã lưu');
  assert.equal(elements['cache-badge'].hidden, true);
  assert.equal(elements['data-status'].textContent, 'Chưa có dữ liệu đã lưu');
});
