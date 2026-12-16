const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const script = fs.readFileSync(path.join(__dirname, '../public/js/item.js'), 'utf8');

function setup(withObserver) {
  let callback, disconnected = false, observed = null;
  class Observer {
    constructor(fn) { callback = fn; }
    observe(frame) { observed = frame; }
    disconnect() { disconnected = true; }
  }
  const window = withObserver ? { IntersectionObserver: Observer } : {};
  const context = vm.createContext({ window, IntersectionObserver: Observer, document: { addEventListener() {} } });
  vm.runInContext(script, context);
  const frame = new EventTarget();
  let starts = 0;
  context.deferReaderPreview(frame, '/api/render-html/example', () => starts++);
  return { frame, intersect: visible => callback([{ isIntersecting: visible }]),
    starts: () => starts, disconnected: () => disconnected, observed: () => observed };
}

test('preview waits for visibility and loads only once', () => {
  const state = setup(true);
  assert.equal(state.frame.src, undefined);
  assert.equal(state.observed(), state.frame);
  state.intersect(false);
  assert.equal(state.starts(), 0);
  state.intersect(true);
  state.frame.dispatchEvent(new Event('request-reader-preview'));
  assert.equal(state.frame.src, '/api/render-html/example');
  assert.equal(state.starts(), 1);
  assert.equal(state.disconnected(), true);
});

test('contents request opens preview immediately and older browsers still work', () => {
  const state = setup(true);
  state.frame.dispatchEvent(new Event('request-reader-preview'));
  assert.equal(state.starts(), 1);
  assert.equal(state.disconnected(), true);
  assert.equal(setup(false).starts(), 1);
});

test('fullscreen reader works with unavailable storage and progress without headings', () => {
  const elements = {};
  const listeners = {};
  const frameWindow = {
    innerHeight: 500, scrollY: 250,
    addEventListener(name, fn) { listeners[name] = fn; }
  };
  elements['reader-iframe'] = {
    style: {}, contentWindow: frameWindow,
    contentDocument: {
      readyState: 'complete', location: { href: '/book' },
      querySelectorAll: () => [], documentElement: { scrollHeight: 1500 }
    },
    addEventListener() {}
  };
  elements['reading-progress-bar'] = { style: {} };
  elements['btn-line-height'] = { addEventListener(_, fn) { this.click = fn; } };
  const context = {
    document: {
      addEventListener() {}, getElementById: id => elements[id], querySelectorAll: () => []
    },
    window: {}, requestAnimationFrame: fn => fn(),
    localStorage: {
      getItem: () => '{"lineHeightIdx":0.5}',
      setItem() { throw new Error('Storage disabled'); }
    },
    getMaterialFileUrl: () => '/book', recordReadHistory() {}
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../public/js/reader.js'), 'utf8'), context);
  context.initFullscreenReader({ htmlFile: 'book.html' });
  assert.equal(elements['reading-progress-bar'].style.width, '25.0%');
  frameWindow.scrollY = 1000;
  listeners.scroll();
  assert.equal(elements['reading-progress-bar'].style.width, '100.0%');
  elements['btn-line-height'].click();
  assert.match(elements['btn-line-height'].textContent, /واسع/);
});

test('data saver waits for a deliberate preview request even when visible', () => {
  const button = new EventTarget();
  button.remove = () => { button.removed = true; };
  const frame = Object.assign(new EventTarget(), { parentElement: {}, before(el) { this.trigger = el; } });
  const context = vm.createContext({
    window: { navigator: { connection: { saveData: true } } },
    document: { addEventListener() {}, createElement: () => button }
  });
  vm.runInContext(script, context);
  let starts = 0;
  context.deferReaderPreview(frame, '/book.html', () => starts++);
  assert.equal(frame.src, undefined);
  assert.equal(frame.hidden, true);
  frame.trigger.dispatchEvent(new Event('click'));
  frame.dispatchEvent(new Event('request-reader-preview'));
  assert.equal(starts, 1);
  assert.equal(frame.src, '/book.html');
  assert.equal(frame.hidden, false);
  assert.equal(button.removed, true);
});

test('a temporary item API failure keeps the visitor on the material page', async () => {
  const window = { location: { href: '/item.html?id=example' } };
  let notice;
  const context = vm.createContext({
    window, document: { addEventListener() {} },
    fetch: async () => ({ ok: false, status: 503 }),
    setTimeout: callback => callback(),
    console: { error() {} },
    showToast: message => { notice = message; }
  });
  vm.runInContext(script, context);
  await context.loadItemDetails('example');
  assert.match(notice, /أعد تحميل الصفحة/);
  assert.equal(window.location.href, '/item.html?id=example');
});

test('scrolling past Drive does not load it and explicit actions share one preview', () => {
  const button = new EventTarget();
  button.remove = () => {};
  const frame = new EventTarget();
  frame.parentElement = {};
  frame.before = el => assert.equal(el, button);
  const context = vm.createContext({
    window: {}, document: { addEventListener() {}, createElement: () => button }
  });
  vm.runInContext(script, context);
  let starts = 0;
  context.deferReaderPreview(frame, '/api/render-html/doc?v=1', () => starts++);
  assert.equal(frame.hidden, true);
  assert.equal(frame.src, undefined);
  button.dispatchEvent(new Event('click'));
  frame.dispatchEvent(new Event('request-reader-preview'));
  assert.equal(frame.hidden, false);
  assert.equal(frame.src, '/api/render-html/doc?v=1');
  assert.equal(starts, 1);
});
