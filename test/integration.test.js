const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/files.json'), 'utf8'));
const calls = [];
const values = new Map([
  ['mudhakkir:analytics', JSON.stringify({ totalVisitors: 50, pageViews: 70 })],
  ['mudhakkir:preview:analytics', JSON.stringify({ totalVisitors: 2, pageViews: 3 })],
]);
let failNextAnalyticsRead = false;
let redisServer, appServer, base;

function start(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function stop(server) {
  if (!server) return;
  await new Promise(resolve => {
    server.close(resolve);
    if (server.closeAllConnections) server.closeAllConnections();
  });
}

before(async () => {
  // A local fake Redis server: never use credentials or keys from a real environment.
  redisServer = await start(http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const [command, key, value] = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    calls.push({ command, key });
    res.setHeader('Content-Type', 'application/json');
    if (command === 'GET' && key === 'mudhakkir:preview:analytics' && failNextAnalyticsRead) {
      failNextAnalyticsRead = false;
      res.statusCode = 503;
      return res.end(JSON.stringify({ error: 'simulated unavailable Redis' }));
    }
    if (command === 'GET') return res.end(JSON.stringify({ result: values.get(key) ?? null }));
    if (command === 'SET') {
      values.set(key, value);
      return res.end(JSON.stringify({ result: 'OK' }));
    }
    res.statusCode = 400;
    return res.end(JSON.stringify({ error: 'unknown mock command' }));
  }));

  process.env.VERCEL = '1';
  process.env.VERCEL_ENV = 'preview';
  process.env.NODE_ENV = 'test';
  process.env.SESSION_SECRET = 'integration-test-only-not-a-real-secret-123456';
  process.env.ADMIN_PASSWORD = 'integration-test-password';
  process.env.MUDHAKKIR_STORAGE_MODE = 'redis';
  process.env.UPSTASH_REDIS_REST_URL = 'http://127.0.0.1:' + redisServer.address().port;
  process.env.UPSTASH_REDIS_REST_TOKEN = 'mock-only';
  for (const key of [
    'KV_REST_API_URL', 'KV_REST_API_TOKEN', 'SUPABASE_URL',
    'SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'GITHUB_TOKEN',
    'GITHUB_OWNER', 'GITHUB_REPO', 'ALLOWED_ORIGIN'
  ]) delete process.env[key];

  const app = require('../server');
  appServer = await start(http.createServer(app));
  base = 'http://127.0.0.1:' + appServer.address().port;
});

after(async () => {
  await stop(appServer);
  await stop(redisServer);
});

function post(route, body, extraHeaders = {}) {
  return fetch(base + route, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'Mudhakkir-Integration-Browser',
      ...extraHeaders,
    },
    body: JSON.stringify(body),
  });
}

test('preview reports its isolated scope and does not read production analytics', async () => {
  const health = await fetch(base + '/api/health');
  assert.equal(health.status, 200);
  assert.equal((await health.json()).dataScope, 'preview');

  const res = await fetch(base + '/api/home');
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.stats.totalVisitors, 2);
  assert.equal(data.stats.pageViews, 3);
  assert.ok(calls.some(call => call.key === 'mudhakkir:preview:analytics'));
  assert.ok(calls.every(call => call.key.startsWith('mudhakkir:preview:')));
});

test('Arabic search works with unmarked title and rejects repeated malformed query', async () => {
  const item = catalog.find(x => x.id && x.title && /[\u0640\u064B-\u065F]/u.test(x.title)) || catalog.find(x => x.id && x.title);
  assert.ok(item, 'catalog must contain one searchable material');
  const query = item.title.normalize('NFKC').replace(/\p{M}|\u0640/gu, '');
  const result = await fetch(base + '/api/files?' + new URLSearchParams({ q: query }));
  assert.equal(result.status, 200);
  assert.ok((await result.json()).some(x => x.id === item.id));

  const malformed = await fetch(base + '/api/files?q=one&q=two');
  assert.equal(malformed.status, 400);
});

test('missing items are 404 and excluded from indexing; unauthorized routes are protected', async () => {
  const missing = await fetch(base + '/item.html?id=__missing_integration_test__');
  assert.equal(missing.status, 404);
  assert.equal(missing.headers.get('x-robots-tag'), 'noindex');

  const invalidDrive = await fetch(base + '/api/render-html/not_registered_test_123');
  assert.equal(invalidDrive.status, 403);

  for (const route of ['/api/admin/backup', '/api/speaker-photo?name=Test']) {
    const response = await fetch(base + route);
    assert.equal(response.status, 401);
    assert.equal(response.headers.get('cache-control'), 'no-store');
  }
});

test('public tracking rejects other origins and saves only to the preview key', async () => {
  const beforeProduction = values.get('mudhakkir:analytics');
  const beforeWrites = calls.filter(c => c.command === 'SET').length;
  const rejected = await post('/api/stats/track', { type: 'pageview', visitorId: 'integration-visitor' }, { Origin: 'https://untrusted.invalid' });
  assert.equal(rejected.status, 403);
  assert.equal(calls.filter(c => c.command === 'SET').length, beforeWrites);

  const accepted = await post('/api/stats/track', { type: 'pageview', visitorId: 'integration-visitor' });
  assert.equal(accepted.status, 200);
  const stats = JSON.parse(values.get('mudhakkir:preview:analytics'));
  assert.equal(stats.pageViews, 4);
  assert.equal(stats.totalVisitors, 3);
  assert.equal(values.get('mudhakkir:analytics'), beforeProduction);
});

test('a failed Redis read prevents overwriting analytics with fallback data', async () => {
  failNextAnalyticsRead = true;
  const before = values.get('mudhakkir:preview:analytics');
  const result = await post('/api/stats/track', { type: 'pageview', visitorId: 'another-test-visitor' });
  assert.equal(result.status, 500);
  assert.equal(values.get('mudhakkir:preview:analytics'), before);
});

test('saving an unknown item does not write and duplicate saves are no-ops', async () => {
  const item = catalog.find(x => x.id);
  assert.ok(item);
  const writes = () => calls.filter(c => c.command === 'SET').length;
  const initialWrites = writes();
  const invalid = await post('/api/stats/item-save', { itemId: 'not-a-real-material-for-test', action: 'save', visitorId: 'test-saver' });
  assert.equal(invalid.status, 404);
  assert.equal(writes(), initialWrites);

  const payload = { itemId: item.id, action: 'save', visitorId: 'test-saver' };
  const first = await post('/api/stats/item-save', payload);
  assert.equal(first.status, 200);
  const firstResult = await first.json();
  const afterFirst = writes();
  assert.ok(afterFirst > initialWrites);
  const duplicate = await post('/api/stats/item-save', payload);
  assert.equal(duplicate.status, 200);
  assert.equal((await duplicate.json()).saves, firstResult.saves);
  assert.equal(writes(), afterFirst);
  assert.ok(calls.every(call => call.key.startsWith('mudhakkir:preview:')));
});
