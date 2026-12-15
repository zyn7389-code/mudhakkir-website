const test = require('node:test');
const assert = require('node:assert/strict');
const { getRateWindow } = require('../rate-window');

test('rate windows expire and remain bounded under distinct keys', () => {
  const entries = new Map();
  const first = getRateWindow(entries, 'a', 0, 100, 2);
  first.count++;
  assert.equal(getRateWindow(entries, 'a', 50, 100, 2).count, 1);
  getRateWindow(entries, 'b', 50, 100, 2);
  getRateWindow(entries, 'c', 100, 100, 2);
  assert.equal(entries.size, 2);
  assert.equal(entries.has('a'), false);
  assert.equal(entries.has('b'), true);
  getRateWindow(entries, 'd', 101, 100, 2);
  assert.equal(entries.size, 2);
  assert.equal(getRateWindow(entries, 'd', 202, 100, 2).count, 0);
});
