const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

class Element {
  constructor() {
    this.dataset = {};
    this.children = [];
    this.attributes = {};
    this.classes = new Set();
    this.classList = { add: c => this.classes.add(c), remove: c => this.classes.delete(c) };
  }
  setAttribute(key, value) { this.attributes[key] = value; }
  replaceChildren(...children) { this.children = children; }
  prepend(child) { this.children.unshift(child); }
  remove() {}
}

test('reading hours use whole hours and only changed digits flip', () => {
  const ids = Object.fromEntries(['home-total-visitors', 'home-total-materials', 'home-total-speakers', 'home-reading-hours'].map(id => [id, new Element()]));
  const document = { addEventListener() {}, getElementById: id => ids[id], createElement: () => new Element() };
  const context = vm.createContext({ document, window: { matchMedia: () => ({ matches: false }) },
    toArabicNumerals: n => String(n).replace(/[0-9]/g, d => '٠١٢٣٤٥٦٧٨٩'[Number(d)]),
    setTimeout: () => 1, clearTimeout() {} });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/js/main.js'), 'utf8'), context);
  context.renderHomeStats({ totalReadingSeconds: 185.9 * 3600, totalVisitors: 99 });
  const hours = ids['home-reading-hours'];
  assert.equal(hours.attributes['aria-label'], '١٨٥');
  const visitors = ids['home-total-visitors'];
  const oldUnits = visitors.children[1];
  context.renderHomeStats({ totalReadingSeconds: 186 * 3600, totalVisitors: 100 });
  assert.equal(hours.attributes['aria-label'], '١٨٦');
  assert.equal(hours.children[0].classes.has('is-flipping'), false);
  assert.equal(hours.children[2].classes.has('is-flipping'), true);
  assert.equal(visitors.children[2], oldUnits);
  assert.equal(visitors.attributes['aria-label'], '١٠٠');
});
