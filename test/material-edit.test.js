const { before, after, test, mock } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');

// Disposable GitHub and /tmp state: these tests never publish or edit repository data.
const originalCatalog = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/files.json'), 'utf8'));
let remoteCatalog = structuredClone(originalCatalog);
let failMetadata = false;
let failMedia = false;
let cacheWrites = 0;
let remoteWrites = 0;
let lastMediaContent = null;
let onMetadataPut = null;
let server, base;
const adminHeaders = { 'x-admin-password': 'material-edit-test-only' };

before(async () => {
  Object.assign(process.env, {
    VERCEL: '1', VERCEL_ENV: 'preview', NODE_ENV: 'test',
    SESSION_SECRET: 'material-edit-test-secret-not-for-production',
    ADMIN_PASSWORD: 'material-edit-test-only',
    GITHUB_TOKEN: 'mock-only', GITHUB_OWNER: 'fixture', GITHUB_REPO: 'fixture',
    MUDHAKKIR_STORAGE_MODE: 'redis'
  });
  for (const key of ['UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN',
    'KV_REST_API_URL', 'KV_REST_API_TOKEN', 'SUPABASE_URL', 'SUPABASE_SECRET_KEY',
    'SUPABASE_SERVICE_ROLE_KEY', 'ALLOWED_ORIGIN']) delete process.env[key];

  const exists = fs.existsSync.bind(fs);
  mock.method(fs, 'existsSync', (file) => {
    if (String(file).startsWith('/tmp/') || path.basename(file) === '.env' ||
        path.basename(file) === 'github_config.json') return false;
    return exists(file);
  });
  mock.method(fs, 'writeFileSync', (file) => {
    assert.equal(file, '/tmp/mudhakkir_files.json', 'no real disk writes allowed');
    cacheWrites++;
  });

  const nativeFetch = global.fetch;
  mock.method(global, 'fetch', async (input, options = {}) => {
    const url = new URL(input);
    if (url.hostname === '127.0.0.1') return nativeFetch(input, options);
    assert.equal(url.origin, 'https://api.github.com', 'no other outbound requests allowed');
    assert.ok(url.pathname.startsWith('/repos/fixture/fixture/contents/'));
    const metadata = url.pathname.endsWith('/data/files.json');
    if (options.method === 'GET') {
      return metadata
        ? Response.json({ sha: 'fixture-sha', content: Buffer.from(JSON.stringify(remoteCatalog)).toString('base64') })
        : Response.json({}, { status: 404 });
    }
    assert.equal(options.method, 'PUT');
    if (metadata && onMetadataPut) {
      const hook = onMetadataPut;
      onMetadataPut = null;
      hook();
      return Response.json({ error: 'SHA conflict' }, { status: 409 });
    }
    if ((metadata && failMetadata) || (!metadata && failMedia)) {
      return Response.json({ error: 'simulated GitHub failure' }, { status: 503 });
    }
    remoteWrites++;
    if (metadata) remoteCatalog = JSON.parse(Buffer.from(JSON.parse(options.body).content, 'base64').toString());
    else lastMediaContent = Buffer.from(JSON.parse(options.body).content, 'base64');
    return Response.json({ commit: { sha: 'fixture-new-sha' } });
  });
  server = http.createServer(require('../server'));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = 'http://127.0.0.1:' + server.address().port;
});

after(async () => {
  if (server) await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
  mock.restoreAll();
});

const item = originalCatalog.find(material => material.htmlUrl || material.htmlFile);
const snapshot = async () => (await (await fetch(base + '/api/files')).json());
const edit = body => fetch(base + '/api/files/' + item.id, {
  method: 'PUT', headers: { ...adminHeaders, 'Content-Type': 'application/json' }, body: JSON.stringify(body)
});
const upload = (field, filename, content, title) => {
  const body = new FormData();
  if (title) body.set('title', title);
  body.set(field, new Blob([content]), filename);
  return fetch(base + '/api/files/' + item.id, { method: 'PUT', headers: adminHeaders, body });
};

test('rejected metadata leaves the cached and durable material unchanged', async () => {
  const initial = await snapshot();
  for (const body of [
    { title: 'must not leak', youtubeUrl: 'https://untrusted.invalid/video' },
    { title: 'must not leak', speaker: { invalid: true } },
    { title: '   ' }
  ]) assert.equal((await edit(body)).status, 400);
  assert.deepEqual(await snapshot(), initial);
  assert.deepEqual(remoteCatalog, originalCatalog);
  assert.equal(cacheWrites, 0);
  assert.equal(remoteWrites, 0);
});

test('failed media upload and failed GitHub metadata commit keep the previous material', async () => {
  const initial = await snapshot();
  failMedia = true;
  try {
    assert.equal((await upload('htmlFile', 'new.html', '<html>replacement</html>', 'must not leak')).status, 500);
  } finally { failMedia = false; }
  failMetadata = true;
  try {
    assert.equal((await edit({ title: 'must not leak', htmlUrl: 'new-file.html' })).status, 502);
  } finally { failMetadata = false; }
  assert.deepEqual(await snapshot(), initial);
  assert.deepEqual(remoteCatalog, originalCatalog);
  assert.equal(cacheWrites, 0);
});

test('PDF replacement changes only the download target, including the legacy file field', async () => {
  for (const field of ['pdfFile', 'file']) {
    const previous = (await snapshot()).find(material => material.id === item.id);
    const response = await upload(field, 'replacement.pdf', '%PDF-1.7\nfixture');
    assert.equal(response.status, 200);
    const { file, githubSynced } = await response.json();
    assert.equal(githubSynced, true);
    assert.match(file.pdfUrl, /^\/pdfs\/[a-f0-9-]+\.pdf$/);
    assert.equal(file.pdfFile, file.pdfUrl);
    assert.equal(file.htmlUrl, previous.htmlUrl);
    assert.equal(file.htmlFile, previous.htmlFile);
    assert.equal(file.filename, previous.htmlUrl || previous.htmlFile);
    assert.equal(file.id, previous.id);
    assert.equal(file.uploadDate, previous.uploadDate);
    assert.equal((await snapshot()).find(material => material.id === item.id).readCount, previous.readCount);
    assert.deepEqual(remoteCatalog.find(material => material.id === item.id), file);
  }
});

test('HTML replacement preserves PDF and successful link removal clears the fallback target', async () => {
  const previous = (await snapshot()).find(material => material.id === item.id);
  const response = await upload('htmlFile', 'replacement.html', '<html>interactive</html>');
  assert.equal(response.status, 200);
  const { file } = await response.json();
  assert.match(file.htmlUrl, /^[a-f0-9-]+\.html$/);
  assert.equal(file.htmlFile, file.htmlUrl);
  assert.equal(file.filename, file.htmlUrl);
  assert.equal(file.pdfUrl, previous.pdfUrl);
  const removed = await edit({ htmlUrl: '', pdfUrl: '' });
  assert.equal(removed.status, 200);
  const cleared = (await removed.json()).file;
  for (const key of ['htmlUrl', 'htmlFile', 'pdfUrl', 'pdfFile', 'filename']) assert.equal(cleared[key], '');
  assert.deepEqual(remoteCatalog.find(material => material.id === item.id), cleared);
});

test('Vercel refuses ephemeral-only edits if GitHub is not configured', async () => {
  const previous = await snapshot();
  process.env.GITHUB_TOKEN = '';
  try {
    assert.equal((await edit({ title: 'must not leak' })).status, 503);
  } finally { process.env.GITHUB_TOKEN = 'mock-only'; }
  assert.deepEqual(await snapshot(), previous);
});

test('updating a cover accepts explicit link removal without changing the material identity', async () => {
  assert.equal((await edit({ htmlUrl: 'old.html', pdfUrl: '/pdfs/old.pdf' })).status, 200);
  const body = new FormData();
  body.set('pdfUrl', '');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aGDcAAAAASUVORK5CYII=', 'base64');
  body.set('coverFile', new Blob([png]), 'cover.png');
  const response = await fetch(base + '/api/files/' + item.id, { method: 'PUT', headers: adminHeaders, body });
  assert.equal(response.status, 200);
  const { file } = await response.json();
  assert.match(file.coverImage, /^\/images\/covers\/[a-f0-9-]+\.png$/);
  assert.equal(file.pdfUrl, '');
  assert.equal(file.pdfFile, '');
  assert.equal(file.htmlUrl, 'old.html');
  assert.equal(file.filename, 'old.html');
  assert.equal(file.id, item.id);
  assert.deepEqual(remoteCatalog.find(material => material.id === item.id), file);
});

test('a conflicting edit is rejected without overwriting the newer material', async () => {
  const response = await fetch(base + '/api/admin/materials', { headers: adminHeaders });
  assert.equal(response.status, 200);
  const material = (await response.json()).find(f => f.id === item.id);
  const previous = remoteCatalog.find(f => f.id === item.id);
  remoteCatalog = remoteCatalog.map(f => f.id === item.id ? { ...f, title: 'newer title' } : f);
  assert.equal((await edit({ title: 'stale title', baseRevision: material.editRevision })).status, 409);
  const deleted = await fetch(base + '/api/files/' + item.id, {
    method: 'DELETE', headers: { ...adminHeaders, 'x-material-revision': material.editRevision }
  });
  assert.equal(deleted.status, 409);
  assert.equal(remoteCatalog.find(f => f.id === item.id).title, 'newer title');
  remoteCatalog = remoteCatalog.map(f => f.id === item.id ? previous : f);
});

test('retry preserves changes to other materials and rejects changes to the same material', async () => {
  const other = remoteCatalog.find(f => f.id !== item.id);
  assert.ok(other);
  onMetadataPut = () => {
    remoteCatalog = remoteCatalog.map(f => f.id === other.id ? { ...f, title: 'other concurrent edit' } : f);
  };
  assert.equal((await edit({ title: 'safe retry' })).status, 200);
  assert.equal(remoteCatalog.find(f => f.id === other.id).title, 'other concurrent edit');
  onMetadataPut = () => {
    remoteCatalog = remoteCatalog.map(f => f.id === item.id ? { ...f, title: 'same concurrent edit' } : f);
  };
  assert.equal((await edit({ title: 'must not overwrite' })).status, 409);
  assert.equal(remoteCatalog.find(f => f.id === item.id).title, 'same concurrent edit');
});

test('uploaded interactive HTML embeds compressed project fonts and preserves other content', async () => {
  const otf = fs.readFileSync(path.join(__dirname, '../public/fonts/thmanyahseriftext-Regular.otf'));
  const woff = fs.readFileSync(path.join(__dirname, '../public/fonts/thmanyahseriftext-Regular.woff2'));
  const html = `<style>@font-face{font-family:test;src:url('data:font/otf;base64,${otf.toString('base64')}') format('opentype')} .other{src:url('data:font/otf;base64,YWJj')}</style><script>window.readerWorks=true</script>`;
  assert.equal((await upload('htmlFile', 'reader.html', html)).status, 200);
  const saved = lastMediaContent.toString('utf8');
  assert.ok(saved.includes('data:font/woff2;base64,' + woff.toString('base64')));
  assert.ok(!saved.includes(otf.toString('base64')));
  assert.ok(saved.includes('data:font/otf;base64,YWJj'));
  assert.ok(saved.includes('window.readerWorks=true'));
  assert.ok(Buffer.byteLength(saved) < Buffer.byteLength(html));
});
