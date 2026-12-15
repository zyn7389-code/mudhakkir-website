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
