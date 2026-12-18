const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/files.json'), 'utf8'));
const calls = [];
const values = new Map([
  ['mudhakkir:analytics', JSON.stringify({ totalVisitors: 50, pageViews: 70 })],
  ['mudhakkir:preview:analytics', JSON.stringify({ totalVisitors: 2, pageViews: 3 })],
]);
let failNextAnalyticsRead = false;
let suspendRedis = false;
let failAccountExport = false;
let failCompactEvent = false;
const compactEvents = [];
let holdNextPublicCountRead = null;
let sharedSnapshotReads = 0;
let sharedSnapshot;
let commitScript;
let conflicts = 0;
let redisServer, supabaseServer, appServer, base;
const supabaseOnly = process.env.TEST_STORAGE_MODE === 'supabase';
const hybrid = supabaseOnly || process.env.TEST_STORAGE_MODE === 'hybrid';
const durableRows = new Map();
let failNextSaveRead = false;
let failNextSaveWrite = false;
let failCopyRefresh = false;
let staleSaveReads = 0;
let staleSaveSnapshot;
let copyScript;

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
    const args = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    const [command, arg1, value, scriptKey, expected, replacement] = args;
    const key = command === 'EVAL' ? scriptKey : arg1;
    calls.push({ command, key });
    res.setHeader('Content-Type', 'application/json');
    if (suspendRedis) {
      res.statusCode = 403;
      return res.end(JSON.stringify({ error: 'monthly bandwidth exceeded' }));
    }
    if (command === 'GET' && holdNextPublicCountRead && key === (hybrid ? 'mudhakkir:preview:cache:item-save-counts' : 'mudhakkir:preview:item_saves')) {
      const hold=holdNextPublicCountRead;
      holdNextPublicCountRead=null;
      const captured=JSON.stringify({result:values.get(key) ?? null});
      hold(()=>res.end(captured));
      return;
    }
    if (command === 'GET' && key === 'mudhakkir:preview:analytics' && failNextAnalyticsRead) {
      failNextAnalyticsRead = false;
      res.statusCode = 503;
      return res.end(JSON.stringify({ error: 'simulated unavailable Redis' }));
    }
    if (command === 'GET' && key === 'mudhakkir:preview:analytics' && sharedSnapshotReads > 0) {
      sharedSnapshotReads--;
      return res.end(JSON.stringify({ result: sharedSnapshot }));
    }
    if (command === 'GET' && key === 'mudhakkir:preview:item_saves' && failNextSaveRead) {
      failNextSaveRead = false;
      res.statusCode = 503;
      return res.end(JSON.stringify({ error: 'simulated unavailable Redis' }));
    }
    if (command === 'EVAL' && value === 3) {
      copyScript = arg1;
      if (failCopyRefresh) {
        failCopyRefresh = false;
        res.statusCode = 503;
        return res.end(JSON.stringify({ error: 'simulated cache failure' }));
      }
      const [, , , versionKey, copyKey, countKey, version, membership, counts] = args;
      if (Number(values.get(versionKey)) > Number(version)) return res.end(JSON.stringify({ result: 0 }));
      values.set(versionKey, version);
      values.set(copyKey, membership);
      values.set(countKey, counts);
      return res.end(JSON.stringify({ result: 1 }));
    }
    if (command === 'EVAL') {
      assert.equal(value, 1);
      if (key === 'mudhakkir:preview:item_saves' && failNextSaveWrite) {
        failNextSaveWrite = false;
        res.statusCode = 503;
        return res.end(JSON.stringify({ error: 'simulated commit failure' }));
      }
      commitScript = arg1;
      const current = values.get(key) ?? null;
      const version = current === null ? 'missing' : crypto.createHash('sha1').update(current).digest('hex');
      if (version !== expected) {
        conflicts++;
        return res.end(JSON.stringify({ result: [0, current] }));
      }
      values.set(key, replacement);
      return res.end(JSON.stringify({ result: [1] }));
    }
    if (command === 'GET') return res.end(JSON.stringify({ result: values.get(key) ?? null }));
    if (command === 'SET') {
      values.set(key, value);
      return res.end(JSON.stringify({ result: 'OK' }));
    }
    res.statusCode = 400;
    return res.end(JSON.stringify({ error: 'unknown mock command' }));
  }));

  if (hybrid) {
    // Exercise the exact method, filters and HTTP response contract of the durable store.
    supabaseServer = await start(http.createServer(async (req, res) => {
      const url = new URL(req.url, 'http://localhost');
      res.setHeader('Content-Type', 'application/json');
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = chunks.length ? JSON.parse(Buffer.concat(chunks)) : {};
      if (url.pathname === '/rest/v1/rpc/mudhakkir_track_event') {
        assert.equal(req.method,'POST');
        assert.equal(req.headers.apikey,'mock-only');
        compactEvents.push(body);
        if (failCompactEvent) { res.statusCode=503; return res.end('{}'); }
        return res.end(JSON.stringify({totalVisitors:42,pageViews:80}));
      }
      assert.equal(url.pathname, '/rest/v1/mudhakkir_state');
      if (req.method === 'GET' && url.searchParams.get('key')?.startsWith('like.')) {
        if (failAccountExport) { res.statusCode = 503; return res.end('{}'); }
        const prefix = url.searchParams.get('key').slice(5).replace(/\*$/, '');
        const cursor = url.searchParams.get('and')?.slice(8, -1) || '';
        const rows = [...durableRows].filter(([key]) => key.startsWith(prefix) && key > cursor)
          .sort(([a], [b]) => a.localeCompare(b)).slice(0, 2).map(([key, row]) => ({ key, ...row }));
        return res.end(JSON.stringify(rows));
      }
      const key = req.method === 'POST' ? body.key : url.searchParams.get('key').slice(3);
      assert.ok(key.startsWith('preview:'));
      if (req.method === 'POST' && ['preview:posts', 'preview:post_votes', 'preview:post_likes'].includes(key) &&
          req.headers.prefer?.includes('merge-duplicates')) {
        durableRows.set(key, { value: body.value, updated_at: body.updated_at });
        return res.end('');
      }
      const row = durableRows.get(key);
      if (req.method === 'GET') {
        if (url.searchParams.get('select') === 'counts:value->materialsReadCount') {
          return res.end(JSON.stringify(row ? [{ counts: row.value.materialsReadCount }] : []));
        }
        if (key === 'preview:item_saves' && failNextSaveRead) {
          failNextSaveRead = false;
          res.statusCode = 503;
          return res.end(JSON.stringify({ error: 'simulated database failure' }));
        }
        if (key === 'preview:item_saves' && staleSaveReads > 0) {
          staleSaveReads--;
          return res.end(JSON.stringify(staleSaveSnapshot ? [staleSaveSnapshot] : []));
        }
        return res.end(JSON.stringify(row ? [row] : []));
      }
      if (key === 'preview:item_saves' && failNextSaveWrite) {
        failNextSaveWrite = false;
        res.statusCode = 503;
        return res.end(JSON.stringify({ error: 'simulated database failure' }));
      }
      if (req.method === 'PATCH') {
        assert.equal(req.headers.prefer, 'return=representation');
        if (!row || url.searchParams.get('updated_at') !== 'eq.' + row.updated_at) {
          return res.end('[]');
        }
      } else if (req.method === 'POST') {
        assert.ok(req.headers.prefer.includes('ignore-duplicates'));
        if (row) return res.end('[]');
      } else {
        throw new Error('Unexpected Supabase request');
      }
      durableRows.set(key, { value: body.value, updated_at: body.updated_at });
      return res.end(JSON.stringify([{ updated_at: body.updated_at }]));
    }));
  }
  process.env.VERCEL = '1';
  process.env.VERCEL_ENV = 'preview';
  process.env.NODE_ENV = 'test';
  process.env.SESSION_SECRET = 'integration-test-only-not-a-real-secret-123456';
  process.env.ADMIN_PASSWORD = 'integration-test-password';
  process.env.MUDHAKKIR_SUPABASE_ONLY = supabaseOnly ? '1' : '0';
  process.env.MUDHAKKIR_STORAGE_MODE = hybrid ? 'hybrid' : 'redis';
  process.env.UPSTASH_REDIS_REST_URL = 'http://127.0.0.1:' + redisServer.address().port;
  process.env.UPSTASH_REDIS_REST_TOKEN = 'mock-only';
  for (const key of [
    'KV_REST_API_URL', 'KV_REST_API_TOKEN', 'SUPABASE_URL',
    'SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'GITHUB_TOKEN',
    'GITHUB_OWNER', 'GITHUB_REPO', 'ALLOWED_ORIGIN'
  ]) delete process.env[key];

  if (hybrid) {
    process.env.SUPABASE_URL = 'http://127.0.0.1:' + supabaseServer.address().port;
    process.env.SUPABASE_SECRET_KEY = 'mock-only';
  }
  const app = require('../server');
  appServer = await start(http.createServer(app));
  base = 'http://127.0.0.1:' + appServer.address().port;
});

test('draft updates stay private and one published update is selected for the home page', async () => {
  const headers = { 'x-admin-password': 'integration-test-password' };
  const ids = [];
  const admin = (route, method, body) => fetch(base + route, {
    method, headers: { ...headers, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  try {
    const first = await admin('/api/admin/posts', 'POST', {
      type: 'working', title: 'مسودة تجريبية', body: 'محتوى خاص', published: false,
      featured: true, imageUrl: '/assets/logo.jpg', materialId: catalog[0].id
    });
    assert.equal(first.status, 201);
    const draft = (await first.json()).post;
    ids.push(draft.id);
    assert.equal(draft.featured, false);
    const publicList = await fetch(base + '/api/posts');
    assert.match(publicList.headers.get('cache-control') || '', /public, max-age=0, s-maxage=15/);
    assert.equal((await publicList.json()).some(p => p.id === draft.id), false);
    assert.equal((await fetch(base + `/api/posts/${draft.id}/image`)).headers.get('content-type'), 'image/jpeg');
    assert.equal((await post(`/api/posts/${draft.id}/like`, {})).status, 404);
    const privateList = await admin('/api/admin/posts', 'GET');
    assert.equal(privateList.status, 200);
    assert.match(privateList.headers.get('cache-control') || '', /no-store/);
    assert.equal((await privateList.json()).find(p => p.id === draft.id).published, false);
    assert.equal((await fetch(base + '/api/admin/posts')).status, 401);

    const published = await admin('/api/admin/posts', 'POST', {
      type: 'teaser', title: 'خبر منشور', body: 'جاهز للعرض', published: true,
      featured: true, materialId: catalog[0].id, imageUrl: 'data:image/jpeg;base64,/9j/2Q=='
    });
    assert.equal(published.status, 201);
    const live = (await published.json()).post;
    ids.push(live.id);
    assert.equal(live.featured, true);
    assert.equal(live.materialId, catalog[0].id);
    assert.equal((await (await fetch(base + '/api/posts')).json()).find(p => p.id === live.id).imageUrl, `/api/posts/${live.id}/image`);
    assert.equal((await (await admin('/api/admin/posts', 'GET')).json()).find(p => p.id === live.id).imageUrl, 'data:image/jpeg;base64,/9j/2Q==');
    assert.equal((await fetch(base + `/api/posts/${live.id}/image`)).status, 200);

    const completedResponse = await admin(`/api/admin/posts/${live.id}`, 'PUT', { type: 'completed', body: 'اكتمل إعداد المحاضرة' });
    assert.equal(completedResponse.status, 200);
    const completed = (await completedResponse.json()).post;
    assert.equal(completed.id, live.id);
    assert.equal(completed.type, 'completed');
    assert.equal(completed.createdAt, live.createdAt);
    assert.ok(Date.parse(completed.completedAt) >= Date.parse(live.createdAt));
    assert.equal(completed.imageUrl, `/api/posts/${live.id}/image`);
    assert.equal((await (await fetch(base + '/api/posts')).json()).find(p => p.id === live.id).body, 'اكتمل إعداد المحاضرة');
    const revisedResponse = await admin(`/api/admin/posts/${live.id}`, 'PUT', { title: 'خبر الإتمام' });
    assert.equal(revisedResponse.status, 200);
    assert.equal((await revisedResponse.json()).post.completedAt, completed.completedAt);

    const invalidLink = await admin(`/api/admin/posts/${live.id}`, 'PUT', { materialId: 'not-a-material' });
    assert.equal(invalidLink.status, 400);
    const publishedDraft = await admin(`/api/admin/posts/${draft.id}`, 'PUT', { published: true, featured: true });
    assert.equal(publishedDraft.status, 200);
    const publicPosts = await (await fetch(base + '/api/posts')).json();
    const featured = await (await fetch(base + '/api/posts?featured=1')).json();
    assert.deepEqual(featured, publicPosts.filter(post => post.featured));
    assert.equal(publicPosts.filter(p => p.featured).length, 1);
    assert.equal(publicPosts.find(p => p.id === draft.id).featured, true);
    assert.equal(publicPosts.find(p => p.id === live.id).featured, false);
  } finally {
    for (const id of ids) await admin(`/api/admin/posts/${id}`, 'DELETE');
  }
});

test('concurrent votes and likes preserve counts and reject duplicate votes', async () => {
  const created = await fetch(base + '/api/admin/posts', {
    method: 'POST', headers: { 'x-admin-password': 'integration-test-password', 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'poll', title: 'استفتاء تجريبي', published: true, options: ['الأول', 'الثاني'] })
  });
  assert.equal(created.status, 201);
  const poll = (await created.json()).post;
  try {
    const headers = { 'x-forwarded-for': '198.51.100.47' };
    const vote = visitorId => post(`/api/posts/${poll.id}/vote`, { visitorId, optionId: poll.options[0].id }, headers);
    const votes = await Promise.all([vote('visitor_test_01'), vote('visitor_test_02'), vote('visitor_test_01')]);
    assert.deepEqual(votes.map(r => r.status).sort(), [200, 200, 409]);
    const likes = await Promise.all(['visitor_test_01', 'visitor_test_02'].map(visitorId =>
      post(`/api/posts/${poll.id}/like`, { visitorId }, headers)));
    assert.ok(likes.every(r => r.status === 200));
    const saved = (await (await fetch(base + '/api/posts')).json()).find(p => p.id === poll.id);
    assert.equal(saved.options[0].votes, 2);
    assert.equal(saved.likes, 2);
    assert.equal('_voters' in saved, false);
    assert.equal('_likers' in saved, false);
  } finally {
    await fetch(base + `/api/admin/posts/${poll.id}`, { method: 'DELETE', headers: { 'x-admin-password': 'integration-test-password' } });
  }
});

after(async () => {
  await stop(appServer);
  await stop(redisServer);
  await stop(supabaseServer);
  if (supabaseOnly) assert.equal(calls.length, 0, "Upstash must not receive any requests");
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

test('compact homepage preserves card links and leaves the full API available', async () => {
  const full = await (await fetch(base + '/api/home')).json();
  const response = await fetch(base + '/api/home?compact=1');
  assert.equal(response.status, 200);
  const compact = await response.json();
  assert.deepEqual(compact.latestItems.map(item => item.id), full.latestItems.map(item => item.id));
  assert.deepEqual(compact.featuredSeries.map(item => item.id), full.featuredSeries.map(item => item.id));
  for (let i = 0; i < full.latestItems.length; i++) {
    const original = full.latestItems[i];
    const card = compact.latestItems[i];
    assert.equal(card.htmlUrl, original.htmlUrl || original.htmlFile || (original.type === 'html' ? original.filename : '') || '');
    assert.equal(card.pdfUrl, original.pdfUrl || original.pdfFile || (original.type === 'pdf' ? original.filename : '') || '');
    assert.equal(card.speakerBio, undefined);
  }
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

test('upload fields reject misplaced document types and disguised binary files before publishing', async () => {
  const before=await (await fetch(base+'/api/files')).json();
  const send=async (field,name,bytes,title='تحقق رفع تجريبي',authorized=true)=>{
    const body=new FormData();
    if(title) body.set('title',title);
    body.set(field,new Blob([bytes]),name);
    return fetch(base+'/api/upload',{method:'POST',headers:authorized?{'x-admin-password':'integration-test-password'}:{},body});
  };
  for(const [field,name,bytes] of [
    ['speakerPhotoFile','document.html','<html>not an image</html>'],
    ['coverFile','cover.pdf','%PDF-1.7\n'],
    ['htmlFile','document.pdf','%PDF-1.7\n'],
    ['pdfFile','document.html','<html>interactive</html>'],
    ['coverFile','fake.jpg','<html>not a JPEG</html>'],
    ['pdfFile','fake.pdf','<html>not a PDF</html>'],
    ['pdfFile','disguised.pdf','<html><!-- %PDF-1.7 --></html>']
  ]) {
    const response=await send(field,name,bytes);
    assert.equal(response.status,400,field+': '+name);
    assert.match((await response.json()).error,/نوع الملف|محتوى الملف/);
  }
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aGDcAAAAASUVORK5CYII=','base64');
  for(const [field,name,bytes] of [['coverFile','cover.png',png],['speakerPhotoFile','photo.PNG',png],['pdfFile','material.pdf','%PDF-1.7\n'],['htmlFile','material.html','<!doctype html><html></html>']]) {
    const response=await send(field,name,bytes,'');
    assert.equal(response.status,400);
    assert.equal((await response.json()).error,'عنوان المادة مطلوب','matching file must reach metadata validation');
  }
  assert.equal((await send('htmlFile','blocked.html','<html></html>','',false)).status,401);
  assert.deepEqual(await (await fetch(base+'/api/files')).json(),before,'rejected uploads must not change the library');
});

test('public tracking rejects other origins and saves only to the preview key', async () => {
  const beforeProduction = values.get('mudhakkir:analytics');
  const beforeWrites = calls.filter(c => ['SET', 'EVAL'].includes(c.command)).length;
  const rejected = await post('/api/stats/track', { type: 'pageview', visitorId: 'integration-visitor' }, { Origin: 'https://untrusted.invalid' });
  assert.equal(rejected.status, 403);
  assert.equal(calls.filter(c => ['SET', 'EVAL'].includes(c.command)).length, beforeWrites);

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
  const writes = () => calls.filter(c => ['SET', 'EVAL'].includes(c.command)).length;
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
  if (!hybrid) assert.equal(writes(), afterFirst);
  assert.ok(calls.every(call => call.key.startsWith('mudhakkir:preview:')));
});

test('overlapping page views preserve every view and count each visitor once', async () => {
  const key = 'mudhakkir:preview:analytics';
  sharedSnapshot = values.get(key);
  const before = JSON.parse(sharedSnapshot);
  const conflictsBefore = conflicts;
  const visitors = ['parallel-first', 'parallel-second', 'parallel-first'];
  sharedSnapshotReads = visitors.length;
  const results = await Promise.all(visitors.map(visitorId => post('/api/stats/track', { type: 'pageview', visitorId })));
  assert.deepEqual(results.map(r => r.status), [200, 200, 200]);
  const after = JSON.parse(values.get(key));
  assert.equal(after.pageViews, before.pageViews + 3);
  assert.equal(after.totalVisitors, before.totalVisitors + 2);
  assert.ok(conflicts >= conflictsBefore + 2);
});

test('invalid stored analytics are preserved on error', async () => {
  const key = 'mudhakkir:preview:analytics';
  const prior = values.get(key);
  try {
    values.set(key, '[]');
    const response = await post('/api/stats/track', { type: 'pageview', visitorId: 'invalid-snapshot' });
    assert.equal(response.status, 500);
    assert.equal(values.get(key), '[]');
  } finally {
    values.set(key, prior);
  }
});

test('Redis executes the analytics script for missing, matching and conflicting snapshots', {
  skip: !process.env.TEST_REDIS_CONTAINER,
}, t => {
  const key = 'test:analytics:' + crypto.randomUUID();
  const command = (...args) => JSON.parse(execFileSync('docker', [
    'exec', process.env.TEST_REDIS_CONTAINER, 'redis-cli', '--json', ...args,
  ], { encoding: 'utf8' }));
  t.after(() => command('DEL', key));
  const commit = (version, body) => command('EVAL', commitScript, '1', key, version, body);
  const current = JSON.stringify({ name: 'مُذَكِّر', pageViews: 1 });
  const next = JSON.stringify({ pageViews: 2 });
  const version = crypto.createHash('sha1').update(current).digest('hex');
  assert.deepEqual(commit(version, next), [0, null]);
  assert.deepEqual(commit('missing', current), [1]);
  assert.deepEqual(commit('missing', next), [0, current]);
  assert.deepEqual(commit(version, next), [1]);
  assert.equal(command('GET', key), next);
});


test('overlapping saves preserve distinct members and never double-count retries', async () => {
  const item = catalog.find(x => x.id);
  const source = () => hybrid ? durableRows.get('preview:item_saves')?.value : JSON.parse(values.get('mudhakkir:preview:item_saves') || '{}');
  const before = (source()?.[item.id] || []).length;
  if (hybrid) {
    staleSaveSnapshot = structuredClone(durableRows.get('preview:item_saves'));
    staleSaveReads = 3;
  }
  const visitors = ['save-parallel-one', 'save-parallel-two', 'save-parallel-one'];
  const responses = await Promise.all(visitors.map(visitorId => post('/api/stats/item-save', { itemId: item.id, action: 'save', visitorId })));
  assert.deepEqual(responses.map(r => r.status), [200, 200, 200]);
  assert.equal(source()[item.id].length, before + 2);
  const counts = await (await fetch(base + '/api/stats/saves')).json();
  assert.equal(counts.saves[item.id], before + 2);
  const removed = await post('/api/stats/item-save', { itemId: item.id, action: 'unsave', visitorId: visitors[0] });
  assert.equal((await removed.json()).saves, before + 1);
  const duplicate = await post('/api/stats/item-save', { itemId: item.id, action: 'unsave', visitorId: visitors[0] });
  assert.equal((await duplicate.json()).saves, before + 1);
});

test('public save counts share concurrent reads and invalidate after membership changes', async () => {
  const item=catalog.find(x=>x.id);
  const payload={itemId:item.id,action:'save',visitorId:'public-count-cache-visitor'};
  const headers={'x-forwarded-for':'192.0.2.41'};
  const added=await post('/api/stats/item-save',payload,headers);
  assert.equal(added.status,200);
  const expected=(await added.json()).saves;
  const before=calls.length;
  const responses=await Promise.all(Array.from({length:8},()=>fetch(base+'/api/stats/saves')));
  for(const response of responses) {
    assert.equal(response.status,200);
    const body=await response.json();
    assert.equal(body.saves[item.id],expected);
    assert.equal(JSON.stringify(body).includes('public-count-cache-visitor'),false);
  }
  assert.equal(calls.length,before+1,'overlapping public counts must share one backend read');
  assert.equal((await fetch(base+'/api/stats/saves')).status,200);
  assert.equal(calls.length,before+1,'a fresh public count must not refetch storage');
  assert.equal((await post('/api/stats/item-save',{...payload,action:'unsave'},headers)).status,200);
  const current=await (await fetch(base+'/api/stats/saves')).json();
  assert.equal(current.saves[item.id],expected-1,'a successful change must invalidate cached public counts immediately');
});

test('an older in-flight public count cannot repopulate the cache after a new save', async () => {
  const item=catalog.find(x=>x.id);
  const payload={itemId:item.id,action:'save',visitorId:'cache-race-one'};
  const headers={'x-forwarded-for':'192.0.2.42'};
  const first=await post('/api/stats/item-save',payload,headers);
  assert.equal(first.status,200);
  const oldCount=(await first.json()).saves;
  let release;
  const started=new Promise(resolve=>{holdNextPublicCountRead=complete=>{release=complete;resolve();};});
  const slowRead=fetch(base+'/api/stats/saves');
  await started;
  try {
    const added=await post('/api/stats/item-save',{...payload,visitorId:'cache-race-two'},headers);
    assert.equal(added.status,200);
    assert.equal((await added.json()).saves,oldCount+1);
  } finally { release(); }
  assert.equal((await (await slowRead).json()).saves[item.id],oldCount);
  assert.equal((await (await fetch(base+'/api/stats/saves')).json()).saves[item.id],oldCount+1);
});

test('failed storage reads and writes preserve saved members and analytics', async () => {
  const item = catalog.find(x => x.id);
  const originalStats = values.get('mudhakkir:preview:analytics');
  const getStored = () => hybrid ? JSON.stringify(durableRows.get('preview:item_saves')) : values.get('mudhakkir:preview:item_saves');
  const originalSaves = getStored();
  const payload = { itemId: item.id, action: 'save', visitorId: 'failed-save-visitor' };
  failNextSaveRead = true;
  assert.equal((await post('/api/stats/item-save', payload)).status, 500);
  assert.equal(getStored(), originalSaves);
  failNextSaveWrite = true;
  assert.equal((await post('/api/stats/item-save', payload)).status, 500);
  assert.equal(getStored(), originalSaves);
  assert.equal(values.get('mudhakkir:preview:analytics'), originalStats);
});

test('durable save survives cache failure and retry heals the copy', { skip: !hybrid }, async () => {
  const item = catalog.find(x => x.id);
  const before = durableRows.get('preview:item_saves').value[item.id].length;
  const payload = { itemId: item.id, action: 'save', visitorId: 'cache-failure-visitor' };
  failCopyRefresh = true;
  assert.equal((await (await post('/api/stats/item-save', payload)).json()).saves, before + 1);
  assert.equal(durableRows.get('preview:item_saves').value[item.id].length, before + 1);
  assert.equal((await (await post('/api/stats/item-save', payload)).json()).saves, before + 1);
  const counts = await (await fetch(base + '/api/stats/saves')).json();
  assert.equal(counts.saves[item.id], before + 1);
  assert.deepEqual(JSON.parse(values.get('mudhakkir:preview:item_saves')), durableRows.get('preview:item_saves').value);
});

test('actual Redis refuses an older Supabase copy', { skip: !hybrid || !process.env.TEST_REDIS_CONTAINER }, () => {
  const command = (...args) => JSON.parse(execFileSync('docker', ['exec', process.env.TEST_REDIS_CONTAINER, 'redis-cli', '--json', ...args], { encoding: 'utf8' }));
  const refresh = (version, value) => command('EVAL', copyScript, '3', 'test:save-version', 'test:save-list', 'test:save-counts', version, value, value, '15');
  assert.equal(refresh('200', '{"new":2}'), 1);
  assert.equal(refresh('100', '{"old":1}'), 0);
  assert.equal(command('GET', 'test:save-list'), '{"new":2}');
  assert.equal(command('GET', 'test:save-counts'), '{"new":2}');
});

test('browser retains pending save actions while offline and replays only the latest action', async () => {
  const vm = require('node:vm');
  const localStorage = {};
  Object.defineProperties(localStorage, {
    getItem: { value: key => Object.hasOwn(localStorage, key) ? localStorage[key] : null },
    setItem: { value: (key, value) => { localStorage[key] = String(value); } },
    removeItem: { value: key => { delete localStorage[key]; } },
  });
  const sent = [];
  let fail = false;
  const navigator = { onLine: false };
  const context = vm.createContext({
    window: { dispatchEvent() {} }, document: { addEventListener() {}, querySelectorAll() { return []; } },
    CustomEvent: class {},
    localStorage, navigator, AbortController, setTimeout, clearTimeout,
    fetch: async (url, options) => {
      assert.equal(url, '/api/stats/item-save');
      sent.push(JSON.parse(options.body));
      if (fail) throw new Error('offline');
      return { ok: true, json: async () => ({ saves: 1 }) };
    },
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/js/common.js'), 'utf8'), context);
  context.showToast = () => {};
  context.updateSaveCountBadges = () => {};
  const key = 'mudhakkir_pending_save:test-material';
  context.toggleSaveItem('test-material', 'عنوان', null);
  assert.equal(JSON.parse(localStorage[key]).action, 'save');
  context.toggleSaveItem('test-material', 'عنوان', null);
  assert.equal(JSON.parse(localStorage[key]).action, 'unsave');
  assert.equal(sent.length, 0);
  navigator.onLine = true;
  fail = true;
  await context.flushPendingSaves();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].action, 'unsave');
  assert.equal(JSON.parse(localStorage[key]).action, 'unsave');
  fail = false;
  await context.flushPendingSaves();
  assert.equal(sent.length, 2);
  assert.equal(sent[1].action, 'unsave');
  assert.equal(localStorage.getItem(key), null);
  assert.deepEqual(JSON.parse(localStorage.mudhakkir_favorites), []);
});

function testUserToken(email, expires = Date.now() + 3600000) {
  const payload = Buffer.from(JSON.stringify({ role: 'user', email, isGoogle: true, exp: expires })).toString('base64url');
  return payload + '.' + crypto.createHmac('sha256', process.env.SESSION_SECRET).update(payload).digest('base64url');
}

const libraryUrl = '/api/account/library';
function libraryGet(token) {
  return fetch(base + libraryUrl, { headers: { 'x-user-token': token } });
}
function libraryPost(token, operations, extraHeaders = {}) {
  return post(libraryUrl, { operations }, { 'x-user-token': token, ...extraHeaders });
}

test('account library requires a validated signed session and disables shared caching', async () => {
  const unauth = await fetch(base + libraryUrl);
  assert.equal(unauth.status, 401);
  assert.match(unauth.headers.get('cache-control'), /private, no-store/);
  const expired = await libraryGet(testUserToken('expired@example.invalid', Date.now() - 1000));
  assert.equal(expired.status, 401);
  const tampered = await libraryGet(testUserToken('tampered@example.invalid') + 'x');
  assert.equal(tampered.status, 401);
  const token = testUserToken('example@example.invalid');
  assert.equal((await libraryPost(token, [], { Origin: 'https://untrusted.invalid' })).status, 403);
  assert.equal((await libraryPost(token, [{ type: 'arbitrary', id: 'test', itemId: 'test', at: 0 }])).status, 400);
});

test('two devices of one account synchronize, while another account stays independent', async () => {
  const [first, second] = catalog.filter(x => x.id).slice(0, 2);
  assert.ok(first && second);
  const tokenA = testUserToken('reader-a@example.invalid');
  const tokenB = testUserToken('reader-a@example.invalid', Date.now() + 7200000);
  const stranger = testUserToken('reader-b@example.invalid');
  const now = Date.now() - 100;
  const op = (type, item, at, id) => ({ type, itemId: item.id, at, id });
  const responses = await Promise.all([
    libraryPost(tokenA, [op('save', first, now + 1, 'device-one-save'), op('read', first, now + 2, 'device-one-read')]),
    libraryPost(tokenB, [op('save', second, now + 3, 'device-two-save'), op('read', second, now + 4, 'device-two-read')])
  ]);
  assert.deepEqual(responses.map(r => r.status), [200, 200]);
  const both = await (await libraryGet(tokenA)).json();
  assert.deepEqual(new Set(both.savedIds), new Set([first.id, second.id]));
  assert.deepEqual(both.history.map(entry => entry.id), [second.id, first.id]);
  assert.equal(both.history[0].title, second.title);
  assert.deepEqual(await (await libraryGet(tokenB)).json(), both);
  assert.deepEqual(await (await libraryGet(stranger)).json(), { revision: 0, savedIds: [], history: [] });
  const removed = await (await libraryPost(tokenB, [op('unsave', first, now + 6, 'device-two-remove')])).json();
  assert.deepEqual(removed.savedIds, [second.id]);
  const delayed = await (await libraryPost(tokenA, [op('save', first, now + 1, 'device-one-save'), op('import_save', first, 0, 'guest-import')])).json();
  assert.deepEqual(delayed, removed);
  const latest = await (await libraryPost(tokenA, [op('read', first, now + 8, 'device-one-revisit')])).json();
  assert.deepEqual(latest.history.map(entry => entry.id), [first.id, second.id]);
  assert.deepEqual(await (await libraryGet(stranger)).json(), { revision: 0, savedIds: [], history: [] });
  assert.ok(calls.every(call => call.key.startsWith('mudhakkir:preview:')));
});

test('account library browser queues offline actions independently of guest and other account data', async () => {
  const vm = require('node:vm');
  const storage = {};
  Object.defineProperties(storage, {
    getItem: { value: key => Object.hasOwn(storage, key) ? storage[key] : null },
    setItem: { value: (key, value) => { storage[key] = String(value); } },
    removeItem: { value: key => { delete storage[key]; } },
  });
  const first = catalog.find(x => x.id);
  const user = { email: 'offline-a@example.invalid', verified: true, userToken: testUserToken('offline-a@example.invalid') };
  const other = { email: 'offline-b@example.invalid', verified: true, userToken: testUserToken('offline-b@example.invalid') };
  const navigator = { onLine: false };
  const context = vm.createContext({
    window: { dispatchEvent() {}, location: { pathname: '/library.html' } },
    document: { addEventListener() {}, querySelectorAll() { return []; } },
    CustomEvent: class {}, localStorage: storage, sessionStorage: storage, navigator,
    AbortController, setTimeout, clearTimeout,
    fetch: async (url, options) => {
      if (url === libraryUrl) return fetch(base + url, options);
      return { ok: true, json: async () => ({ saves: 1 }) };
    },
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/js/common.js'), 'utf8'), context);
  context.showToast = () => {};
  storage.setItem('mudhakkir_favorites', JSON.stringify(['guest-only']));
  storage.setItem('mudhakkir_user_info', JSON.stringify(user));
  assert.deepEqual(Array.from(context.getSavedItemIds()), []);
  context.toggleSaveItem(first.id, first.title, null);
  context.recordReadHistory(first.id, first.title);
  assert.deepEqual(Array.from(context.getSavedItemIds()), [first.id]);
  assert.equal(context.getReadingHistory()[0].id, first.id);
  storage.setItem('mudhakkir_user_info', JSON.stringify(other));
  assert.deepEqual(Array.from(context.getSavedItemIds()), []);
  assert.equal(context.getReadingHistory().length, 0);
  storage.removeItem('mudhakkir_user_info');
  assert.deepEqual(Array.from(context.getSavedItemIds()), ['guest-only']);
  storage.setItem('mudhakkir_user_info', JSON.stringify(user));
  navigator.onLine = true;
  await context.syncAccountLibrary(true);
  const synced = await (await libraryGet(user.userToken)).json();
  assert.deepEqual(synced.savedIds, [first.id]);
  assert.equal(synced.history[0].id, first.id);
  assert.equal(Object.keys(storage).filter(key => key.includes('account_library:') && key.includes(':op:')).length, 0);
  storage.setItem('mudhakkir_user_info', JSON.stringify(other));
  await context.syncAccountLibrary(true);
  assert.deepEqual(Array.from(context.getSavedItemIds()), []);
  assert.equal(context.getReadingHistory().length, 0);
});

function accountStorageKey(email) {
  const id = 'library:' + crypto.createHmac('sha256', process.env.SESSION_SECRET).update('account-library:' + email).digest('hex');
  return hybrid ? 'preview:' + id : 'mudhakkir:preview:' + id;
}
function storedAccountValue(email) {
  const key = accountStorageKey(email);
  return hybrid ? durableRows.get(key)?.value : JSON.parse(values.get(key) || 'null');
}
function setStoredAccountValue(email, value) {
  const key = accountStorageKey(email);
  if (hybrid) durableRows.set(key, { value, updated_at: new Date().toISOString() });
  else values.set(key, JSON.stringify(value));
}

test('private account snapshots are encrypted and an invalid or swapped ciphertext is rejected', async () => {
  const item = catalog.find(x => x.id);
  const email = 'encrypted-library@example.invalid';
  const token = testUserToken(email);
  const response = await libraryPost(token, [
    { type: 'save', itemId: item.id, at: Date.now(), id: 'encrypted-save' },
    { type: 'read', itemId: item.id, at: Date.now(), id: 'encrypted-read' },
  ]);
  assert.equal(response.status, 200);
  const stored = storedAccountValue(email);
  assert.equal(stored.encryptionVersion, 1);
  assert.ok(stored.iv && stored.tag && stored.ciphertext);
  assert.equal(JSON.stringify(stored).includes(item.id), false);
  assert.equal(stored.favorites, undefined);
  assert.equal(stored.history, undefined);
  const data = await (await libraryGet(token)).json();
  assert.deepEqual(data.savedIds, [item.id]);
  assert.equal(data.history[0].id, item.id);

  const stranger = 'encrypted-stranger@example.invalid';
  setStoredAccountValue(stranger, stored);
  assert.equal((await libraryGet(testUserToken(stranger))).status, 503);
  const corrupted = { ...stored, tag: Buffer.alloc(16, 3).toString('base64url') };
  setStoredAccountValue(email, corrupted);
  assert.equal((await libraryGet(token)).status, 503);
  assert.equal((await libraryPost(token, [{ type: 'unsave', itemId: item.id, at: Date.now(), id: 'bad-tag-write' }])).status, 503);
  assert.deepEqual(storedAccountValue(email), corrupted);
  setStoredAccountValue(email, stored);
});

test('a previously stored plaintext library is migrated without changing its contents or revision', async () => {
  const item = catalog.find(x => x.id);
  const email = 'legacy-library@example.invalid';
  const at = Date.now() - 1000;
  setStoredAccountValue(email, { revision: 4, favorites: { [item.id]: { saved: true, at, id: 'legacy-save' } }, history: [{ itemId: item.id, at }] });
  const response = await libraryGet(testUserToken(email));
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.revision, 4);
  assert.deepEqual(data.savedIds, [item.id]);
  assert.equal(data.history[0].timestamp, new Date(at).toISOString());
  assert.equal(storedAccountValue(email).encryptionVersion, 1);
  assert.equal(storedAccountValue(email).history, undefined);
  const subsequent = await (await libraryGet(testUserToken(email))).json();
  assert.deepEqual(subsequent, data);
});

test('account save count follows one account across devices and rejects delayed changes', async () => {
  const item = catalog.find(x => x.id);
  const token = testUserToken('account-counter@example.invalid');
  const readCount = async () => (await (await fetch(base + '/api/stats/saves')).json()).saves[item.id] || 0;
  const before = await readCount();
  const at = Date.now() - 100;
  const op = (type, timestamp, id) => ({ type, itemId: item.id, at: timestamp, id });
  const send = (visitorId, operations) => post(libraryUrl, { visitorId, operations }, { 'x-user-token': token });
  const first = await send('counter-device-one', [op('save', at + 1, 'save-one')]);
  assert.equal(first.status, 200);
  assert.equal((await first.json()).saveCounts[item.id], before + 1);
  const repeated = await send('counter-device-two', [op('save', at + 2, 'save-two')]);
  assert.equal((await repeated.json()).saveCounts[item.id], before + 1);
  const removed = await send('counter-device-two', [op('unsave', at + 3, 'remove-two')]);
  assert.equal((await removed.json()).saveCounts[item.id], before);
  const delayed = await send('counter-device-one', [op('save', at + 1, 'save-one')]);
  const delayedData = await delayed.json();
  assert.equal(delayedData.saveCounts[item.id], before);
  assert.deepEqual(delayedData.savedIds, []);
  assert.equal(await readCount(), before);
});

test('account import converts the same browser fingerprint without double-counting', async () => {
  const item = catalog.find(x => x.id);
  const visitorId = 'guest-import-counter';
  const token = testUserToken('import-counter@example.invalid');
  const readCount = async () => (await (await fetch(base + '/api/stats/saves')).json()).saves[item.id] || 0;
  const before = await readCount();
  const guest = await post('/api/stats/item-save', { itemId: item.id, action: 'save', visitorId });
  assert.equal((await guest.json()).saves, before + 1);
  const imported = await post(libraryUrl, { visitorId, operations: [{ type: 'import_save', itemId: item.id, at: 0, id: 'import-browser-bookmark' }] }, { 'x-user-token': token });
  assert.equal(imported.status, 200);
  assert.equal((await imported.json()).saveCounts[item.id], before + 1);
  const removed = await post(libraryUrl, { visitorId, operations: [{ type: 'unsave', itemId: item.id, at: Date.now(), id: 'remove-browser-bookmark' }] }, { 'x-user-token': token });
  assert.equal((await removed.json()).saveCounts[item.id], before);
  assert.equal(await readCount(), before);
});

test('a failed public count projection does not lose the account bookmark and retry repairs the count', async () => {
  const item = catalog.find(x => x.id);
  const visitorId = 'counter-failure-device';
  const token = testUserToken('counter-failure@example.invalid');
  const readCount = async () => (await (await fetch(base + '/api/stats/saves')).json()).saves[item.id] || 0;
  const before = await readCount();
  const operation = { type: 'save', itemId: item.id, at: Date.now() - 1, id: 'recover-count' };
  failNextSaveWrite = true;
  const failed = await post(libraryUrl, { visitorId, operations: [operation] }, { 'x-user-token': token });
  assert.equal(failed.status, 503);
  assert.deepEqual((await (await libraryGet(token)).json()).savedIds, [item.id]);
  assert.equal(await readCount(), before);
  const retry = await post(libraryUrl, { visitorId, operations: [operation] }, { 'x-user-token': token });
  assert.equal(retry.status, 200);
  assert.equal((await retry.json()).saveCounts[item.id], before + 1);
  const duplicate = await post(libraryUrl, { visitorId, operations: [operation] }, { 'x-user-token': token });
  assert.equal((await duplicate.json()).saveCounts[item.id], before + 1);
  assert.equal(await readCount(), before + 1);
});

test('opposite save actions from overlapping account sessions retain the newer decision and count', async () => {
  const item = catalog.find(x => x.id);
  const token = testUserToken('counter-parallel@example.invalid');
  const before = (await (await fetch(base + '/api/stats/saves')).json()).saves[item.id] || 0;
  const at = Date.now() - 100;
  const responses = await Promise.all([
    post(libraryUrl, { visitorId: 'parallel-account-first', operations: [{ type: 'save', itemId: item.id, at, id: 'first-save' }] }, { 'x-user-token': token }),
    post(libraryUrl, { visitorId: 'parallel-account-second', operations: [{ type: 'unsave', itemId: item.id, at: at + 1, id: 'second-unsave' }] }, { 'x-user-token': token })
  ]);
  assert.deepEqual(responses.map(r => r.status), [200, 200]);
  assert.deepEqual((await (await libraryGet(token)).json()).savedIds, []);
  const counts = await (await fetch(base + '/api/stats/saves')).json();
  assert.equal(counts.saves[item.id], before);
});

test('a fresh device pulls remote data before a failed pending write, then retries safely', async () => {
  const vm = require('node:vm');
  const [first, second] = catalog.filter(item => item.id).slice(0, 2);
  const email = 'mobile-retry@example.invalid';
  const token = testUserToken(email);
  const at = Date.now() - 1000;
  await libraryPost(token, [
    { type: 'save', itemId: first.id, at, id: 'remote-save' },
    { type: 'read', itemId: first.id, at, id: 'remote-read' },
  ]);
  const storage = {};
  Object.defineProperties(storage, {
    getItem: { value: key => Object.hasOwn(storage, key) ? storage[key] : null },
    setItem: { value: (key, value) => { storage[key] = String(value); } },
    removeItem: { value: key => { delete storage[key]; } },
  });
  storage.setItem('mudhakkir_user_info', JSON.stringify({ email, verified: true, userToken: token }));
  const prefix = 'mudhakkir_account_library:' + encodeURIComponent(email) + ':';
  const pendingKey = prefix + 'op:mobile-clock-ahead';
  storage.setItem(pendingKey, JSON.stringify({
    type: 'save', itemId: second.id, at: Date.now() + 600000, id: 'mobile-clock-ahead'
  }));
  let failPost = true;
  const methods = [];
  const context = vm.createContext({
    window: { dispatchEvent() {} },
    document: { addEventListener() {}, querySelectorAll() { return []; }, visibilityState: 'visible' },
    CustomEvent: class {}, localStorage: storage,
    navigator: { onLine: true, locks: { request() { throw new Error('A frozen tab must not block a new device'); } } },
    AbortController, setTimeout, clearTimeout,
    fetch: async (url, options) => {
      methods.push(options.method);
      if (options.method === 'POST' && failPost) return { ok: false, status: 503 };
      return fetch(base + url, options);
    }
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/js/common.js'), 'utf8'), context);
  assert.equal(context.accountLibraryViewState().hasSnapshot, false);
  await context.syncAccountLibrary(true);
  assert.deepEqual(methods, ['GET', 'POST']);
  assert.equal(context.accountLibraryViewState().phase, 'error');
  assert.equal(context.accountLibraryViewState().hasSnapshot, true);
  assert.ok(Array.from(context.getSavedItemIds()).includes(first.id), 'remote bookmark must display even when pending write failed');
  assert.equal(context.getReadingHistory()[0].id, first.id);
  assert.ok(storage.getItem(pendingKey));
  failPost = false;
  await context.syncAccountLibrary(true);
  assert.equal(context.accountLibraryViewState().phase, 'ready');
  assert.equal(storage.getItem(pendingKey), null);
  assert.deepEqual(new Set((await (await libraryGet(token)).json()).savedIds), new Set([first.id, second.id]));
});

test('a device with a full local cache can still display the account data fetched from the server', async () => {
  const vm = require('node:vm');
  const first = catalog.find(item => item.id);
  const email = 'mobile-quota@example.invalid';
  const token = testUserToken(email);
  await libraryPost(token, [{ type: 'read', itemId: first.id, at: Date.now(), id: 'quota-read' }]);
  const storage = { mudhakkir_user_info: JSON.stringify({ email, verified: true, userToken: token }) };
  Object.defineProperties(storage, {
    getItem: { value: key => Object.hasOwn(storage, key) ? storage[key] : null },
    setItem: { value: () => { throw new Error('QuotaExceededError'); } },
    removeItem: { value: key => { delete storage[key]; } },
  });
  const context = vm.createContext({
    window: { dispatchEvent() {} },
    document: { addEventListener() {}, querySelectorAll() { return []; } },
    CustomEvent: class {}, localStorage: storage,
    navigator: { onLine: true }, AbortController, setTimeout, clearTimeout,
    fetch: (url, options) => fetch(base + url, options)
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/js/common.js'), 'utf8'), context);
  await context.syncAccountLibrary(true);
  assert.equal(context.accountLibraryViewState().phase, 'ready');
  assert.equal(context.accountLibraryViewState().hasSnapshot, true);
  assert.equal(context.getReadingHistory()[0].id, first.id);
});

const localDocuments = catalog.filter(item => typeof item.htmlFile === 'string' && !item.htmlFile.startsWith('http') && item.htmlFile.endsWith('.html'));
// Titles may move to Drive. Sync tests need two distinct registered uploads.
assert.ok(new Set(localDocuments.map(item => item.htmlFile)).size >= 2);
const registeredLocalDocument = localDocuments.find(item =>
  fs.readFileSync(path.join(__dirname, '../uploads', item.htmlFile), 'utf8').includes('data:font/otf;base64')
);
assert.ok(registeredLocalDocument, 'Drive test needs a local reader with embedded fonts');
const annotationRef = 'upload:' + registeredLocalDocument.htmlFile;
const annotationPath = '/api/account/annotations/' + encodeURIComponent(annotationRef);
const exampleHighlight = {
  id: 'original-highlight', c: 0, p: 'p1', s: 4, e: 4 + 'تظليل تجريبي'.length, t: 'تظليل تجريبي', k: 2, ts: Date.now(), n: 'ملاحظة مرتبطة'
};

function annotationGet(token, url = annotationPath) {
  return fetch(base + url, { headers: { 'x-user-token': token } });
}
function annotationPost(token, operations, url = annotationPath) {
  return post(url, { operations }, { 'x-user-token': token });
}
function annotationOp(type, id, highlight, at = Date.now()) {
  return { type, id, highlightId: highlight.id, at, ...(type === 'remove' ? {} : { highlight }) };
}

test('all local interactive files receive the reader annotation bridge without changing original text', async () => {
  const vm = require('node:vm');
  const files = localDocuments;
  let optimizedFontDocuments = 0;
  for (const item of files) {
    const res = await fetch(base + '/uploads/' + item.htmlFile + '?annotationSync=20261216-light');
    assert.match(res.headers.get('content-security-policy'), /frame-ancestors 'self'; base-uri 'self'; object-src 'none'/);
    assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(res.status, 200);
    const html = await res.text();
    const original = fs.readFileSync(path.join(__dirname, '../uploads', item.htmlFile), 'utf8');
    for (const [, asset] of html.matchAll(/(\/assets\/reader-[a-f0-9]+\.(?:png|webp))/g)) {
      const image = await fetch(base + asset);
      assert.equal(image.status, 200);
      const encoded = Buffer.from(await image.arrayBuffer()).toString('base64');
      assert.ok(original.includes(encoded));
      assert.ok(!html.includes(encoded));
    }
    if (original.includes('data:font/otf;base64') && html.includes("format('woff2')")) {
      assert.ok(html.includes('/fonts/thmanyahseriftext-Regular.woff2'));
      assert.ok(html.length < original.length - 300000, item.title);
      optimizedFontDocuments++;
    }
    assert.equal(html.match(/id="md-rotate"/g)?.length, 1);
    assert.ok(html.includes('/js/reader-rotate.js?v=5'));
    assert.equal(html.match(/id="md-site-home"/g)?.length, 1);
    assert.match(html, /id="md-site-home" href="\/" target="_top" aria-label="العودة إلى الصفحة الرئيسية/);
    assert.ok(html.includes('class="ttl" href="#home"'));
    assert.ok(html.includes('/js/annotation-sync.js?v=20261216-wird2'), item.title);
    assert.ok(html.includes('data-reader src="/js/wird.js?v=2"'), item.title);
    assert.ok(html.includes('window.MudhakkirAnnotations.connect(' + JSON.stringify('upload:' + item.htmlFile)));
    assert.ok(html.includes('mdAnnotations.capture(st.hl,st.bk,st.nt)'));
    assert.ok(html.includes('mdAnnotations.legacyStorageValue(v)'));
    const embedded = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).find(script => script.includes('mdAnnotations.start'));
    assert.ok(embedded);
    assert.doesNotThrow(() => new vm.Script(embedded), item.title);
  }
  assert.ok(optimizedFontDocuments > 0, 'at least one interactive document reuses compressed shared fonts');
  const fontResponse = await fetch(base + '/fonts/thmanyahseriftext-Regular.woff2');
  assert.equal(fontResponse.status, 200);
  assert.match(fontResponse.headers.get('content-type') || '', /font\/woff2/);
  assert.equal((await fontResponse.arrayBuffer()).byteLength, fs.statSync(path.join(__dirname, '../public/fonts/thmanyahseriftext-Regular.woff2')).size);
});

test('Drive interactive HTML reuses shared fonts without changing its reader content', async () => {
  const driveItem = catalog.find(item => typeof item.htmlUrl === 'string' && item.htmlUrl.includes('drive.google.com/file/d/'));
  const fileId = driveItem.htmlUrl.match(/\/file\/d\/([A-Za-z0-9_-]+)/)[1];
  const original = fs.readFileSync(path.join(__dirname, '../uploads', registeredLocalDocument.htmlFile), 'utf8');
  assert.ok(original.includes('data:font/otf;base64'));
  const realFetch = global.fetch;
  global.fetch = (url, options) => typeof url === 'string' && url.startsWith('https://drive.google.com/uc?')
    ? Promise.resolve(new Response(original, { headers: { 'Content-Type': 'text/html' } }))
    : realFetch(url, options);
  try {
    const res = await realFetch(base + '/api/render-html/' + fileId);
    assert.match(res.headers.get('content-security-policy'), /frame-ancestors 'self'; base-uri 'self'; object-src 'none'/);
    assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.ok(html.length < original.length - 300000);
    assert.ok(html.includes("/fonts/thmanyahseriftext-Regular.woff2"));
    assert.equal(html.match(/id="md-rotate"/g)?.length, 1);
    assert.ok(html.includes('/js/reader-rotate.js?v=5'));
    assert.equal(html.match(/id="md-site-home"/g)?.length, 1);
    assert.match(html, /id="md-site-home" href="\/" target="_top" aria-label="العودة إلى الصفحة الرئيسية/);
    assert.ok(html.includes('class="ttl" href="#home"'));
    assert.ok(html.includes('window.MudhakkirAnnotations.connect(' + JSON.stringify('drive:' + fileId)));
    assert.ok(html.includes('mdAnnotations.capture(st.hl,st.bk,st.nt)'));
  } finally {
    global.fetch = realFetch;
  }
});

test('document highlights sync for the same account and document, with encryption and revision-protected removal', async () => {
  const token = testUserToken('annotations@example.invalid');
  const secondDevice = testUserToken('annotations@example.invalid', Date.now() + 7200000);
  const stranger = testUserToken('other-annotations@example.invalid');
  const unauthorized = await fetch(base + annotationPath);
  assert.equal(unauthorized.status, 401);
  assert.match(unauthorized.headers.get('cache-control'), /private, no-store/);
  assert.equal((await annotationGet(token, '/api/account/annotations/upload%3Aunregistered.html')).status, 404);
  const now = Date.now() - 100;
  const added = await annotationPost(token, [annotationOp('put', 'add-highlight', exampleHighlight, now)]);
  assert.equal(added.status, 200);
  assert.deepEqual((await added.json()).highlights, [exampleHighlight]);
  assert.deepEqual((await (await annotationGet(secondDevice)).json()).highlights, [exampleHighlight]);
  assert.deepEqual((await (await annotationGet(stranger)).json()).highlights, []);
  const otherDoc = localDocuments.find(item => item.htmlFile !== registeredLocalDocument.htmlFile);
  assert.deepEqual((await (await annotationGet(token, '/api/account/annotations/' + encodeURIComponent('upload:' + otherDoc.htmlFile))).json()).highlights, []);
  const edited = { ...exampleHighlight, k: 4, n: 'ملاحظة معدلة' };
  const update = await annotationPost(secondDevice, [annotationOp('put', 'edit-highlight', edited, now + 1)]);
  assert.deepEqual((await update.json()).highlights, [edited]);
  const removed = await annotationPost(token, [annotationOp('remove', 'remove-highlight', edited, now + 2)]);
  assert.deepEqual((await removed.json()).highlights, []);
  const old = await annotationPost(secondDevice, [
    annotationOp('put', 'edit-highlight', edited, now + 1),
    annotationOp('import', 'import-old-highlight', exampleHighlight, 0)
  ]);
  assert.deepEqual((await old.json()).highlights, []);
  const stateId = 'library:' + crypto.createHmac('sha256', process.env.SESSION_SECRET).update('account-library:annotations@example.invalid').digest('hex') +
    ':annotations:' + crypto.createHash('sha256').update(annotationRef).digest('hex');
  const stored = hybrid ? durableRows.get('preview:' + stateId).value : JSON.parse(values.get('mudhakkir:preview:' + stateId));
  assert.equal(stored.encryptionVersion, 1);
  assert.equal(JSON.stringify(stored).includes(exampleHighlight.t), false);
});

test('interactive document imports legacy browser highlights and sends later changes without overwriting guest data', async () => {
  const vm = require('node:vm');
  const email = 'native-reader@example.invalid';
  const token = testUserToken(email);
  const localStorage = { mudhakkir_user_info: JSON.stringify({ email, verified: true, userToken: token }) };
  Object.defineProperties(localStorage, {
    getItem: { value: key => Object.hasOwn(localStorage, key) ? localStorage[key] : null },
    setItem: { value: (key, value) => { localStorage[key] = String(value); } },
    removeItem: { value: key => { delete localStorage[key]; } },
  });
  let panel;
  const hub = { insertBefore(node) { panel = node; } };
  const list = {};
  function element() {
    return { children: [], style: {}, setAttribute() {}, append(...nodes) { this.children.push(...nodes); } };
  }
  const navigator = { onLine: true };
  const ctx = vm.createContext({
    window: { addEventListener() {}, confirm: () => true },
    document: { hidden: false, getElementById(id) { return id === 'saved' ? hub : id === 'sv-list' ? list : null; }, createElement: element, addEventListener() {} },
    navigator, localStorage, AbortController, Blob, setTimeout, clearTimeout, setInterval() {},
    fetch: (url, options) => fetch(base + url, options),
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/js/annotation-sync.js'), 'utf8'), ctx);
  const bookmarks = { p65: Date.now() };
  const notes = { p66: { t: 'ملاحظة مستقلة من الجهاز القديم', ts: Date.now() } };
  const bridge = ctx.window.MudhakkirAnnotations.connect(annotationRef, [exampleHighlight], bookmarks, notes);
  assert.equal(bridge.initialHighlights().length, 0);
  let displayed = [];
  await bridge.start(next => { displayed = next; });
  const importer = panel.children.find(node => node.textContent === 'استيراد محفوظات هذا الجهاز');
  assert.ok(importer && !importer.hidden);
  await importer.onclick();
  assert.ok(displayed.some(h => h.id === exampleHighlight.id));
  const imported = (await (await annotationGet(token)).json()).highlights;
  assert.equal(imported.length, 3);
  assert.deepEqual(JSON.parse(JSON.stringify(bridge.unpack(imported))), { hl: [exampleHighlight], bk: bookmarks, nt: notes, last: null, p: {} });
  assert.deepEqual(JSON.parse(JSON.stringify(bridge.legacyStorageValue({ hl: [] }))).nt, notes);
  assert.equal(bridge.legacyStorageValue({ hl: displayed }).hl[0].id, exampleHighlight.id);
  const edited = { ...exampleHighlight, k: 3 };
  await bridge.capture([edited]);
  assert.deepEqual((await (await annotationGet(token)).json()).highlights, [edited]);
  await bridge.capture([]);
  assert.deepEqual((await (await annotationGet(token)).json()).highlights, []);
  assert.equal(bridge.legacyStorageValue({ hl: [] }).hl[0].id, exampleHighlight.id);
  assert.deepEqual(JSON.parse(JSON.stringify(bridge.legacyStorageValue({ hl: [] }))).bk, bookmarks);
  bridge.captureReading({ c: 'c0', p: 'p65' }, { c0: 0.5 });
  await bridge.flushReading();
  let resume = (await (await annotationGet(token)).json()).highlights;
  assert.deepEqual(resume, [{ id: '_md_position', kind: 'position', c: 'c0', p: 'p65', progress: { c0: 0.5 } }]);
  await bridge.capture([edited]);
  resume = (await (await annotationGet(token)).json()).highlights;
  assert.ok(resume.some(h => h.kind === 'position'));
  const reopened = ctx.window.MudhakkirAnnotations.connect(annotationRef, [], {}, {}, { last: { c: 'c1', p: 'p99' }, p: { c1: 1 } });
  assert.deepEqual(JSON.parse(JSON.stringify(reopened.initialState().last)), { c: 'c0', p: 'p65' });
  assert.deepEqual(JSON.parse(JSON.stringify(reopened.legacyStorageValue({}).last)), { c: 'c1', p: 'p99' });
});

test('resume position follows the latest device and retains highest chapter progress', async () => {
  const token = testUserToken('resume@example.invalid');
  const second = testUserToken('resume@example.invalid', Date.now() + 7200000);
  const a = { id: '_md_position', kind: 'position', c: 'c0', p: 'p70', progress: { c0: 0.7 } };
  const b = { ...a, c: 'c1', p: 'p100', progress: { c0: 0.2, c1: 0.3 } };
  const now = Date.now() - 100;
  assert.equal((await annotationPost(token, [annotationOp('put', 'resume-a', a, now)])).status, 200);
  await annotationPost(second, [annotationOp('put', 'resume-b', b, now + 1)]);
  await annotationPost(token, [annotationOp('put', 'resume-stale', a, now)]);
  assert.deepEqual((await (await annotationGet(token)).json()).highlights, [{ ...b, progress: { c0: 0.7, c1: 0.3 } }]);
  for (const invalid of [{ ...b, p: 'javascript:alert(1)' }, { ...b, progress: { c1: 2 } }, { ...b, c: 'bad' }]) {
    assert.equal((await annotationPost(token, [annotationOp('put', 'invalid-position', invalid)])).status, 400);
  }
});

test('bookmarks and independent notes sync across devices and stale imports cannot restore deletions', async () => {
  const token = testUserToken('reader-notes@example.invalid');
  const second = testUserToken('reader-notes@example.invalid', Date.now() + 7200000);
  const bookmark = { id: '_md_bookmark_p65', kind: 'bookmark', p: 'p65', ts: Date.now() };
  const note = { id: '_md_note_p66', kind: 'note', p: 'p66', ts: Date.now(), t: 'ملاحظة خاصة' };
  const now = Date.now() - 100;
  const write = await annotationPost(token, [annotationOp('put', 'bookmark-add', bookmark, now), annotationOp('put', 'note-add', note, now)]);
  assert.equal(write.status, 200);
  assert.deepEqual((await (await annotationGet(second)).json()).highlights, [bookmark, note]);
  const changed = { ...note, t: 'ملاحظة معدلة من الهاتف' };
  await annotationPost(second, [annotationOp('put', 'note-edit', changed, now + 1), annotationOp('remove', 'bookmark-remove', bookmark, now + 1)]);
  await annotationPost(token, [annotationOp('import', 'stale-bookmark', bookmark, 0), annotationOp('import', 'stale-note', note, 0)]);
  assert.deepEqual((await (await annotationGet(token)).json()).highlights, [changed]);
  assert.deepEqual((await (await annotationGet(testUserToken('notes-stranger@example.invalid'))).json()).highlights, []);
  for (const bad of [{ ...note, t: 'x'.repeat(8001) }, { ...note, p: '__proto__' }, { ...bookmark, id: 'wrong' }]) {
    assert.equal((await annotationPost(token, [annotationOp('put', 'invalid-note', bad)])).status, 400);
  }
});


test('two devices merge reading goals, notes and review awards once without affecting library saves', async () => {
  const token = testUserToken('wird-reader@example.invalid');
  const send = (input, auth = token) => post('/api/account/wird',input,{'x-user-token':auth});
  const day = {id:Number(new Date().toISOString().slice(0,10).replaceAll('-','')),seconds:900,
    target:35,completedGoal:0,note:true,review:false};
  const a = {device:'a'.repeat(32), goal:35,goalAt:Date.now(),total:900,days:[day]};
  assert.equal((await send(a,'')).status,401);
  assert.equal((await send({...a,goal:1441})).status,400);
  assert.equal((await send({...a,days:[{...day,id:20260231}]})).status,400);
  const first = await send(a);
  assert.equal(first.status,200);
  assert.match(first.headers.get('cache-control'),/private, no-store/);
  const v1 = await first.json();
  assert.deepEqual(await (await send(a)).json(),v1);
  assert.equal((await libraryPost(token,[{type:'save',itemId:catalog[0].id,at:Date.now(),id:'s1'}])).status,200);
  const b = {...a,device:'b'.repeat(32),goal:10,goalAt:0,total:1200,
    days:[{...day,seconds:1200,note:false,review:true}]};
  const merged = await (await send(b)).json();
  assert.equal(merged.progress.goal,35);
  assert.equal(merged.progress.total,2100);
  assert.equal(merged.progress.active,1);
  assert.equal(merged.progress.wins,1);
  assert.ok(merged.progress.note && merged.progress.review);
  assert.equal(merged.progress.devices,undefined);
  assert.equal(merged.progress.days[0].sources,undefined);
  assert.deepEqual(await (await send(a)).json(),merged);
  assert.ok((await (await libraryGet(token)).json()).savedIds.includes(catalog[0].id));
  const other = await send({...a,total:0,goalAt:0,days:[]},testUserToken('other-wird@example.invalid'));
  assert.equal((await other.json()).progress,null);
});

test('suspended Upstash is isolated from browsing and durable analytics', async () => {
  try {
    if (hybrid) {
      process.env.MUDHAKKIR_ANALYTICS_STORAGE = 'supabase';
      assert.equal((await post('/api/stats/track', { type: 'pageview', visitorId: 'durable-before-outage' })).status, 200);
      assert.ok(durableRows.has('preview:analytics'));
    }
    delete process.env.MUDHAKKIR_ANALYTICS_STORAGE;
    suspendRedis = true;
    const before = calls.length;
    assert.equal((await post('/api/stats/track', { type: 'pageview', visitorId: 'outage' })).status, 500);
    for (let i = 0; i < 3; i++) assert.equal((await fetch(base + '/api/home')).status, 200);
    assert.equal(calls.length, before + 1, 'breaker must stop repeated blocked Redis requests');
    if (hybrid) {
      const previous = durableRows.get('preview:analytics').value.pageViews;
      process.env.MUDHAKKIR_ANALYTICS_STORAGE = 'supabase';
      const responses = await Promise.all([1, 2].map(i => post('/api/stats/track', { type: 'pageview', visitorId: 'durable-after-' + i })));
      assert.ok(responses.every(r => r.status === 200));
      assert.equal(durableRows.get('preview:analytics').value.pageViews, previous + 2);
      assert.equal(calls.length, before + 1);
    }
  } finally { delete process.env.MUDHAKKIR_ANALYTICS_STORAGE; suspendRedis = false; }
});


test('a new analytics period starts without Redis and preserves all historical snapshots', { skip: !hybrid }, async () => {
  const oldRedis = values.get('mudhakkir:preview:analytics');
  const oldSupabase = JSON.stringify(durableRows.get('preview:analytics'));
  const before = calls.length;
  process.env.MUDHAKKIR_ANALYTICS_STORAGE = 'supabase';
  process.env.MUDHAKKIR_ANALYTICS_PERIOD_START = '2026-12-14';
  try {
    const responses = await Promise.all([1, 2, 3].map(i => post('/api/stats/track', { type: 'pageview', visitorId: 'fresh-period-' + i })));
    assert.ok(responses.every(r => r.status === 200));
    assert.equal(durableRows.get('preview:analytics:period:2026-12-14').value.pageViews, 3);
    assert.equal(values.get('mudhakkir:preview:analytics'), oldRedis);
    assert.equal(JSON.stringify(durableRows.get('preview:analytics')), oldSupabase);
    assert.equal(calls.length, before, 'the new period must never access suspended Redis');
    const home = await (await fetch(base + '/api/home')).json();
    assert.equal(home.stats.periodStartedAt, '2026-12-14');
    assert.equal(home.stats.totalVisitors, 3);
    assert.equal(home.stats.totalReadingHours, 0);
  } finally { delete process.env.MUDHAKKIR_ANALYTICS_STORAGE; delete process.env.MUDHAKKIR_ANALYTICS_PERIOD_START; }
});


test('opening balance is added to results once and preserves new period events', { skip: !hybrid }, async () => {
  const key = 'preview:analytics:period:2026-12-14';
  const before = structuredClone(durableRows.get(key).value);
  const [first, second] = catalog.filter(item => item.id).slice(0, 2);
  const firstViews = Number(before.materialsReadCount[first.id]?.views) || 0;
  const secondViews = Number(before.materialsReadCount[second.id]?.views) || 0;
  process.env.MUDHAKKIR_ANALYTICS_STORAGE = 'supabase';
  process.env.MUDHAKKIR_ANALYTICS_PERIOD_START = '2026-12-14';
  process.env.MUDHAKKIR_ANALYTICS_OPENING_BALANCE = JSON.stringify({ visitors: 7500, pageViews: 7500, readingSeconds: 630000, materialViews: { [first.id]: 2500, [second.id]: 1500 } });
  try {
    const result = await post('/api/stats/track', { type: 'pageview', visitorId: 'opening-balance-visitor' });
    assert.equal(result.status, 200);
    assert.equal((await result.json()).totalVisitors, 7500 + before.totalVisitors + 1);
    await post('/api/stats/track', { type: 'heartbeat', durationSeconds: 20 });
    for (let i = 0; i < 2; i++) assert.equal((await post('/api/stats/track', { type: 'read_item', itemId: first.id })).status, 200);
    for (let i = 0; i < 3; i++) {
      const data = await (await fetch(base + '/api/home')).json();
      assert.equal(data.stats.totalVisitors, 7500 + before.totalVisitors + 1);
      assert.equal(data.stats.totalReadingSeconds, 630000 + before.totalReadingSeconds + 20);
      assert.equal(data.stats.openingBalance.source, 'owner-provided');
      const files = await (await fetch(base + '/api/files')).json();
      assert.equal(files.find(item => item.id === first.id).readCount, 2500 + firstViews + 2);
      assert.equal(files.find(item => item.id === second.id).readCount, 1500 + secondViews);
      const admin = await (await fetch(base + '/api/stats/admin', { headers: { 'x-admin-password': 'integration-test-password' } })).json();
      assert.equal(admin.topMaterials.find(item => item.id === first.id).views, 2500 + firstViews + 2);
    }
    const stored = durableRows.get(key).value;
    assert.equal(stored.totalVisitors, before.totalVisitors + 1);
    assert.equal(stored.totalReadingSeconds, before.totalReadingSeconds + 20);
    assert.equal(stored.materialsReadCount[first.id].views, firstViews + 2);
    assert.equal(Number(stored.materialsReadCount[second.id]?.views) || 0, secondViews);
    assert.equal(stored.openingBalance, undefined);
  } finally {
    delete process.env.MUDHAKKIR_ANALYTICS_STORAGE; delete process.env.MUDHAKKIR_ANALYTICS_PERIOD_START; delete process.env.MUDHAKKIR_ANALYTICS_OPENING_BALANCE;
  }
});


test('compact analytics sends one bounded event and never falls back to rewriting a snapshot', { skip: !hybrid }, async () => {
 process.env.MUDHAKKIR_ANALYTICS_STORAGE='supabase';
 process.env.MUDHAKKIR_ANALYTICS_PERIOD_START='2026-12-14';
 process.env.MUDHAKKIR_ANALYTICS_RPC='1';
 process.env.MUDHAKKIR_ANALYTICS_OPENING_BALANCE=JSON.stringify({visitors:7500,pageViews:7500,readingSeconds:630000});
 const before=JSON.stringify([...durableRows]);
 const redisCalls=calls.length;
 try {
  const result=await post('/api/stats/track',{type:'pageview',visitorId:'compact-reader',isNewVisitor:true,unused:'x'.repeat(10000)});
  assert.equal(result.status,200);
  assert.deepEqual(await result.json(),{success:true,totalVisitors:7542,pageViews:7580});
  assert.equal(compactEvents.at(-1).p_state_key,'preview:analytics:period:2026-12-14');
  assert.equal(compactEvents.at(-1).p_event.visitorId,'compact-reader');
  assert.ok(Buffer.byteLength(JSON.stringify(compactEvents.at(-1)))<1024);
  const id = catalog[0].id;
  const stored = durableRows.get('preview:analytics:period:2026-12-14').value;
  process.env.MUDHAKKIR_ANALYTICS_OPENING_BALANCE=JSON.stringify({visitors:7500,pageViews:7500,readingSeconds:630000,materialViews:{[id]:50}});
  const reads = await fetch(base + '/api/stats/reads');
  assert.equal(reads.headers.get('cache-control'), 'no-store');
  const counts = await reads.json();
  assert.equal(counts[id], 50 + (stored.materialsReadCount[id]?.views || 0));
  assert.ok(Object.entries(counts).every(([key, n]) => catalog.some(item => item.id === key) && Number.isSafeInteger(n)));
  const count=compactEvents.length;
  assert.equal((await post('/api/stats/track',{type:'read_item',itemId:'unknown'})).status,200);
  assert.equal(compactEvents.length,count);
  assert.equal((await post('/api/stats/track',{type:'heartbeat',durationSeconds:20,sessionTotalSeconds:999999})).status,200);
  assert.equal(compactEvents.at(-1).p_event.sessionTotalSeconds,86400);
  failCompactEvent=true;
  assert.equal((await post('/api/stats/track',{type:'pageview',visitorId:'failing-compact-reader'})).status,500);
  assert.equal(calls.length,redisCalls,'compact events must never access suspended Redis');
  assert.equal(JSON.stringify([...durableRows]),before,'no fallback snapshot write after an uncertain RPC result');
 } finally {
  failCompactEvent=false;
  for(const name of ['MUDHAKKIR_ANALYTICS_STORAGE','MUDHAKKIR_ANALYTICS_PERIOD_START','MUDHAKKIR_ANALYTICS_RPC','MUDHAKKIR_ANALYTICS_OPENING_BALANCE']) delete process.env[name];
 }
});

test('admin backup restores encrypted libraries and reader state and rejects incomplete exports', { skip: !hybrid }, async () => {
 const prior = [...durableRows].filter(([k]) => k.startsWith('preview:library:'));
 prior.forEach(([k]) => durableRows.delete(k));
 process.env.MUDHAKKIR_ANALYTICS_STORAGE = 'supabase';
 process.env.MUDHAKKIR_ANALYTICS_PERIOD_START = '2026-12-14';
 try {
  for (const id of ['comments', 'posts', 'post_votes', 'post_likes']) if (!durableRows.has('preview:' + id)) durableRows.set('preview:' + id, { value: id === 'posts' ? [] : {}, updated_at: new Date().toISOString() });
  const accounts = Array.from({length:3}, (_, i) => testUserToken('backup-'+i+'@example.invalid'));
  for(let i=0;i<3;i++) assert.equal((await libraryPost(accounts[i], [
   {type:'save',itemId:catalog[i].id,id:'backup-save-'+i,at:Date.now()},
   {type:'read',itemId:catalog[i].id,id:'backup-read-'+i,at:Date.now()}
  ])).status,200);
  const readerRecords = [
   exampleHighlight,
   {id:'_md_bookmark_p65',kind:'bookmark',p:'p65',ts:Date.now()},
   {id:'_md_note_p66',kind:'note',p:'p66',ts:Date.now(),t:'ملاحظة لاستعادة النسخة'},
   {id:'_md_position',kind:'position',c:'c0',p:'p70',progress:{c0:0.7}}
  ];
  assert.equal((await annotationPost(accounts[0], readerRecords.map((value,i)=>annotationOp('put','backup-reader-'+i,value)))).status,200);
  const legacyKey=accountStorageKey('legacy-backup@example.invalid');
  const legacy={revision:1,favorites:{},history:[]};
  durableRows.set(legacyKey,{value:legacy,updated_at:new Date().toISOString()});
  const headers={'x-admin-password':'integration-test-password'};
  const response=await fetch(base+'/api/admin/backup',{headers});
  assert.equal(response.status,200);
  assert.equal(response.headers.get('cache-control'),'no-store');
  const exported=await response.json();
  assert.equal(exported.schemaVersion,3);
  const { inspectBackup } = require('../scripts/check-backup');
  assert.deepEqual(inspectBackup(exported).errors, []);
  assert.equal(exported.privateAccountState.dataScope,'preview');
  assert.equal(exported.privateAccountState.records.length,5);
  assert.equal(new Set(exported.privateAccountState.records.map(r=>r.key)).size,5);
  assert.ok(exported.privateAccountState.records.every(r=>r.value.encryptionVersion===1));
  const text=JSON.stringify(exported);
  for(const privateValue of ['backup-0@example.invalid',exampleHighlight.t,process.env.SESSION_SECRET]) assert.equal(text.includes(privateValue),false);
  assert.deepEqual(durableRows.get(legacyKey).value,legacy);
  // Simulate losing only the isolated fake account table, then restore the
  // exported ciphertext using the same scope and test encryption secret.
  const librariesBefore = await Promise.all(accounts.map(async token => (await libraryGet(token)).json()));
  const annotationsBefore = await (await annotationGet(accounts[0])).json();
  for(const k of [...durableRows.keys()]) if(k.startsWith('preview:library:')) durableRows.delete(k);
  for(const token of accounts) assert.deepEqual(await (await libraryGet(token)).json(),{revision:0,savedIds:[],history:[]});
  assert.deepEqual((await (await annotationGet(accounts[0])).json()).highlights,[]);
  const restoredRecords = JSON.parse(JSON.stringify(exported.privateAccountState.records));
  for(const row of restoredRecords) durableRows.set(row.key,{value:row.value,updated_at:row.updated_at});
  for(let i=0;i<accounts.length;i++) assert.deepEqual(await (await libraryGet(accounts[i])).json(),librariesBefore[i]);
  assert.deepEqual(await (await annotationGet(accounts[0])).json(),annotationsBefore);
  assert.equal(annotationsBefore.highlights.length,4);
  assert.deepEqual(await (await libraryGet(testUserToken('legacy-backup@example.invalid'))).json(),{revision:1,savedIds:[],history:[]});
  assert.deepEqual((await (await annotationGet(accounts[1])).json()).highlights,[]);
  assert.deepEqual(await (await libraryGet(testUserToken('unrelated-restore@example.invalid'))).json(),{revision:0,savedIds:[],history:[]});
  const oldVotes = durableRows.get('preview:post_votes');
  durableRows.delete('preview:post_votes');
  const currentOnly = await fetch(base+'/api/admin/backup',{headers});
  assert.equal(currentOnly.status,200);
  assert.equal(currentOnly.headers.get('x-backup-status'),'current-storage-only');
  const currentData = await currentOnly.json();
  assert.equal(currentData.postVotes,null);
  assert.equal(currentOnly.headers.get('x-backup-missing'), 'post_votes');
  assert.deepEqual(inspectBackup(currentData).errors, []);
  assert.ok(inspectBackup(currentData).warnings.some(w => w.includes('post_votes')));
  assert.deepEqual(currentData.backupCoverage.unavailableLegacyState,['post_votes']);
  assert.equal(currentData.privateAccountState.records.length,5);
  durableRows.set('preview:post_votes',oldVotes);
  if (supabaseOnly) {
    const saved = durableRows.get('preview:item_saves');
    durableRows.delete('preview:item_saves');
    const incomplete = await fetch(base+'/api/admin/backup',{headers});
    assert.equal(incomplete.headers.get('x-backup-missing'), 'item_saves');
    const body = await incomplete.json();
    assert.equal(body.analytics.itemSaves, null);
    assert.equal(body.itemSaves, null);
    assert.deepEqual(inspectBackup(body).errors, []);
    durableRows.set('preview:item_saves',saved);
  }
  failAccountExport=true;
  assert.equal((await fetch(base+'/api/admin/backup',{headers})).status,503);
 } finally {
  failAccountExport=false;
  for(const k of [...durableRows.keys()]) if(k.startsWith('preview:library:')) durableRows.delete(k);
  prior.forEach(([k,row])=>durableRows.set(k,row));
  delete process.env.MUDHAKKIR_ANALYTICS_STORAGE; delete process.env.MUDHAKKIR_ANALYTICS_PERIOD_START;
 }
});


test('local PDF redirect ignores untrusted host and forwarded protocol', async () => {
  const catalog = await (await fetch(base + '/api/files')).json();
  const item = catalog.find(file => String(file.pdfUrl || file.pdfFile || '').startsWith('/pdfs/'));
  assert.ok(item, 'fixture must include a local PDF');
  const response = await fetch(base + '/api/proxy-pdf/' + encodeURIComponent(item.id), {
    headers: { host: 'attacker.example', 'x-forwarded-proto': 'https' },
    redirect: 'manual'
  });
  assert.equal(response.status, 302);
  assert.match(response.headers.get('location'), /^\/pdfs\//);
  assert.ok(!response.headers.get('location').includes('attacker.example'));
});

test('sharing metadata and sitemap do not trust request host headers', async () => {
  const headers = { host: 'attacker.example', 'x-forwarded-proto': 'https' };
  const item = catalog.find(file => file.id);
  const page = await fetch(base + '/item.html?id=' + encodeURIComponent(item.id), { headers });
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.doesNotMatch(html, /attacker\.example/);
  assert.match(html, /https:\/\/mudhakkir-website-o58u\.vercel\.app\/item\.html/);
  for (const route of ['/robots.txt', '/sitemap.xml']) {
    const response = await fetch(base + route, { headers });
    assert.equal(response.status, 200);
    assert.doesNotMatch(await response.text(), /attacker\.example/);
  }
});

test('compact public views retain their links, filters, counts and recommendation ranking', async () => {
  const get = async endpoint => {
    const response = await fetch(base + '/api/' + endpoint);
    assert.equal(response.status, 200);
    return response.json();
  };
  const full = await get('files');
  const cards = await get('files?compact=1');
  assert.deepEqual(cards.map(c => [c.id, c.readCount]), full.map(c => [c.id, c.readCount]));
  const filters = await get('library-filters');
  assert.deepEqual(filters.categories, await get('categories'));
  assert.deepEqual(filters.speakers, (await get('speakers')).map(({ name, itemsCount }) => ({ name, itemsCount })));
  const speaker = filters.speakers[0].name;
  const bySpeaker = await get('files?compact=speaker&speaker=' + encodeURIComponent(speaker));
  const originals = full.filter(f => f.speaker === speaker);
  assert.deepEqual(bySpeaker.map(c => c.id), originals.map(f => f.id));
  assert.equal(bySpeaker[0].speakerBio, originals.find(f => f.speakerBio)?.speakerBio);
  for (const [i, file] of full.entries()) {
    assert.equal(cards[i].htmlUrl, file.htmlUrl || file.htmlFile || (file.type === 'html' && file.filename) || '');
    assert.equal(cards[i].pdfUrl, file.pdfUrl || file.pdfFile || (file.type === 'pdf' && file.filename) || '');
    const reader = await get('files/' + file.id + '?reader=1');
    assert.equal(reader.readCount, undefined);
    for (const key of ['id','title','speaker','type','filename','pdfFile','pdfUrl','htmlFile','htmlUrl','interactiveUrl','fileUrl','url']) {
      assert.deepEqual(reader[key], file[key]);
    }
    const detail = await get('files/' + file.id + '?related=1');
    const others = full.filter(f => f.id !== file.id);
    const expected = [...new Set([...others.filter(f => file.speaker && file.speaker === f.speaker),
      ...others.filter(f => file.category && file.category === f.category), ...others])].slice(0, 3);
    assert.deepEqual(detail.related.map(f => f.id), expected.map(f => f.id));
  }
});

test('Supabase only serves comments and save counts without contacting configured Redis', { skip: !supabaseOnly }, async () => {
  const item = catalog[0].id;
  const path = '/api/comments/' + item;
  const response = await post(path, { userName: 'قارئ', content: 'تعليق تجريبي' },
    { 'x-user-token': testUserToken('reader@example.invalid') });
  assert.equal(response.status, 201);
  assert.equal((await (await fetch(base + path)).json())[0].content, 'تعليق تجريبي');
  assert.equal((await fetch(base + '/api/stats/saves')).status, 200);
  assert.equal(calls.length, 0);
});

test('sitemap links each material and speaker to a distinct crawlable Arabic page', async () => {
  const sitemap = await (await fetch(base + '/sitemap.xml')).text();
  const urls = [...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map(match => new URL(match[1]));
  const speakers = new Set(catalog.map(f => f.speaker).filter(Boolean));
  assert.equal(new Set(urls.map(url => url.href)).size, urls.length);
  assert.equal(urls.filter(url => url.pathname === '/speaker.html' && url.searchParams.has('name')).length, speakers.size);
  assert.equal(urls.filter(url => url.pathname === '/item.html').length, catalog.length);
  for (const url of urls.filter(u => ['/item.html','/speaker.html'].includes(u.pathname))) {
    const response = await fetch(base + url.pathname + url.search);
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.ok(html.includes('rel="canonical" href="' + url.href + '"'));
    const schema = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
    const [entity, crumbs] = schema['@graph'];
    assert.equal(entity.url, url.href);
    assert.equal(crumbs.itemListElement.at(-1).item, url.href);
    assert.ok(!html.includes('{{title}}'));
    const title = html.match(/<h1[^>]*>(.*?)<\/h1>/)[1];
    if (url.pathname === '/speaker.html' && !url.search) {
      assert.equal(entity.mainEntity.itemListElement.length, speakers.size);
      assert.ok(!html.includes('js/speaker.js'));
      for (const name of speakers) assert.ok(html.includes('href="' + url.origin + '/speaker.html?name=' + encodeURIComponent(name) + '"'));
      for (const file of catalog.filter(f => f.speaker)) assert.ok(html.includes('href="/item.html?id=' + encodeURIComponent(file.id) + '"'));
    } else if (url.pathname === '/speaker.html') {
      const speaker = url.searchParams.get('name');
      assert.ok(speakers.has(speaker));
      assert.equal(entity.name, speaker);
      for (const file of catalog.filter(f => f.speaker === speaker)) {
        assert.ok(html.includes('href="' + url.origin + '/item.html?id=' + encodeURIComponent(file.id) + '"'));
      }
    } else {
      const file = catalog.find(f => f.id === url.searchParams.get('id'));
      assert.equal(entity.name, file.title);
      assert.ok(!entity.image.endsWith('.pdf'));
      assert.ok(!html.includes('جاري تحميل عنوان المادة'));
    }
    assert.ok(title.length > 0);
  }
  assert.equal(urls.filter(url => url.pathname === '/speaker.html' && !url.search).length, 1);
  const missing = await fetch(base + '/speaker.html?name=missing-example');
  assert.equal(missing.status, 404);
  assert.equal(missing.headers.get('x-robots-tag'), 'noindex');
});
