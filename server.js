const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const https = require('https');
const crypto = require('crypto');

// ──────────────────────────────────────────────
// قراءة متغيرات البيئة من ملف .env إن وجد
// ──────────────────────────────────────────────
const envPath = path.join(__dirname, '.env');
if (fs.existsSync(envPath)) {
  try {
    const envContent = fs.readFileSync(envPath, 'utf-8');
    envContent.split(/\r?\n/).forEach((line) => {
      const trimmed = line.trim();
      if (trimmed && !trimmed.startsWith('#')) {
        const firstEquals = trimmed.indexOf('=');
        if (firstEquals > 0) {
          const key = trimmed.slice(0, firstEquals).trim();
          const value = trimmed.slice(firstEquals + 1).trim();
          if (!process.env[key]) {
            process.env[key] = value.replace(/^["'](.*)["']$/, '$1');
          }
        }
      }
    });
  } catch (err) {
    console.warn('تنبيه: تعذر قراءة ملف .env:', err.message);
  }
}

// ──────────────────────────────────────────────
// إعداد التطبيق والمسارات
// ──────────────────────────────────────────────
const app = express();
const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = (process.env.ADMIN_PASSWORD || '').trim();
const IS_VERCEL = Boolean(process.env.VERCEL);
const configuredSessionSecret = (process.env.SESSION_SECRET || '').trim();
const isProduction = IS_VERCEL
  ? process.env.VERCEL_ENV === 'production'
  : process.env.NODE_ENV === 'production';
// Production retains its existing keys. Preview and development cannot accidentally update them.
const DATA_SCOPE = isProduction ? 'production' : IS_VERCEL ? 'preview' : 'development';
const REDIS_KEY_PREFIX = DATA_SCOPE === 'production' ? 'mudhakkir' : `mudhakkir:${DATA_SCOPE}`;
const scopedStateId = id => DATA_SCOPE === 'production' ? id : `${DATA_SCOPE}:${id}`;
if (isProduction && configuredSessionSecret.length < 32) {
  throw new Error('SESSION_SECRET is required in production and must contain at least 32 characters');
}
const SESSION_SECRET = configuredSessionSecret || crypto.randomBytes(32).toString('hex');
if (!configuredSessionSecret) {
  console.warn('SESSION_SECRET is not configured; local sessions will expire when this process restarts.');
}

const DATA_FILE = path.join(__dirname, 'data', 'files.json');
const TMP_DATA_FILE = '/tmp/mudhakkir_files.json';
const TMP_STATS_FILE = '/tmp/mudhakkir_stats.json';
const STATS_FILE = path.join(__dirname, 'data', 'stats.json');
const COMMENTS_FILE = path.join(__dirname, 'data', 'comments.json');
const ADMIN_CONFIG_FILE = path.join(__dirname, 'data', 'admin_config.json');
const GITHUB_CONFIG_FILE = path.join(__dirname, 'data', 'github_config.json');
const UPLOADS_DIR = path.join(__dirname, 'uploads');
const { buildMediaInventory } = require('./backup-media');
const { compactHomeItem, compactCard } = require('./home-data');
const { getRateWindow } = require('./rate-window');
const PUBLIC_DIR = path.join(__dirname, 'public');

// إنشاء المجلدات والملفات المحلية عند التشغيل خارج بيئة Vercel للقراءة فقط
if (!IS_VERCEL) {
  try {
    [path.join(__dirname, 'data'), UPLOADS_DIR, PUBLIC_DIR].forEach((dir) => {
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
    });

    if (!fs.existsSync(DATA_FILE)) {
      fs.writeFileSync(DATA_FILE, '[]', 'utf-8');
    }

    if (!fs.existsSync(STATS_FILE)) {
      const initialStats = {
        totalVisitors: 0,
        registeredUsers: 0,
        knownRegisteredUsers: [],
        totalReadingSeconds: 0,
        pageViews: 0,
        totalDownloads: 0,
        materialsReadCount: {},
        itemDownloads: {},
        itemSaves: {},
        dailyVisits: {},
        recentSessions: []
      };
      fs.writeFileSync(STATS_FILE, JSON.stringify(initialStats, null, 2), 'utf-8');
    }

    if (!fs.existsSync(COMMENTS_FILE)) {
      fs.writeFileSync(COMMENTS_FILE, '{}', 'utf-8');
    }
  } catch (err) {
    console.warn('Local initialization warning:', err.message);
  }
}

// ──────────────────────────────────────────────
// الوسائط (Middleware)
// ──────────────────────────────────────────────
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// ترويسات الأمان الأساسية و CORS
function isRestrictedCorsRoute(req) {
  const p = req.path || '';
  if (
    p.startsWith('/api/admin/') ||
    p === '/api/admin' ||
    p === '/api/verify-admin' ||
    p === '/api/admin-config' ||
    p === '/api/auth/session' ||
    p === '/api/account/library' ||
    p === '/api/account/wird' ||
    p.startsWith('/api/account/annotations/') ||
    p === '/api/auth/google' ||
    p.startsWith('/api/github-') ||
    p === '/api/stats/admin' ||
    p === '/api/stats/reset' ||
    p === '/api/speakers/sync-photos' ||
    p === '/api/speaker-photo'
  ) {
    return true;
  }

  const isMutationPath =
    p === '/api/upload' ||
    p === '/api/files' ||
    p.startsWith('/api/files/') ||
    p === '/api/comments' ||
    p.startsWith('/api/comments/') ||
    p.startsWith('/api/posts/') ||
    p === '/api/stats/item-save' ||
    p === '/api/stats/track';

  if (isMutationPath) {
    const method = (req.method || '').toUpperCase();
    const preflightMethod = String(req.headers['access-control-request-method'] || '').toUpperCase();
    if (['POST', 'PUT', 'DELETE'].includes(method)) {
      return true;
    }
    if (method === 'OPTIONS' && (!preflightMethod || ['POST', 'PUT', 'DELETE'].includes(preflightMethod))) {
      return true;
    }
  }

  return false;
}

function isAllowedCorsOrigin(origin, req) {
  if (!origin || typeof origin !== 'string') return false;
  const allowedEnv = (process.env.ALLOWED_ORIGIN || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (allowedEnv.includes(origin)) {
    return true;
  }
  const host = req.headers.host;
  if (!host) return false;
  try {
    const parsed = new URL(origin);
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.host === host;
  } catch {
    return false;
  }
}

/** قراءة بصمات المعجبين من Upstash Redis (مع نسخة احتياطية في الذاكرة) */
async function readPostLikesDataAsync() {
  if (!hasRedisConfig()) {
    return (memoryPostLikes && typeof memoryPostLikes === 'object') ? memoryPostLikes : {};
  }
  try {
    const res = await fetch(REDIS_REST_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REDIS_REST_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(['GET', POST_LIKES_REDIS_KEY])
    });
    if (!res.ok) {
      throw new Error(`Redis GET post_likes failed: ${res.status}`);
    }
    const payload = await res.json();
    if (!payload || payload.result === null || payload.result === undefined) {
      return (memoryPostLikes && typeof memoryPostLikes === 'object') ? memoryPostLikes : {};
    }
    const parsed = typeof payload.result === 'string' ? JSON.parse(payload.result) : payload.result;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      memoryPostLikes = parsed;
      return parsed;
    }
    return {};
  } catch (err) {
    console.error('Redis read post_likes error:', err.message);
    return (memoryPostLikes && typeof memoryPostLikes === 'object') ? memoryPostLikes : {};
  }
}

/** حفظ بصمات المعجبين في Upstash Redis (مع نسخة احتياطية في الذاكرة) */
async function writePostLikesDataAsync(likesData) {
  const safeLikes = (likesData && typeof likesData === 'object' && !Array.isArray(likesData)) ? likesData : {};
  memoryPostLikes = safeLikes;
  if (!hasRedisConfig()) {
    return true;
  }
  try {
    const res = await fetch(REDIS_REST_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REDIS_REST_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(['SET', POST_LIKES_REDIS_KEY, JSON.stringify(safeLikes)])
    });
    if (!res.ok) {
      throw new Error(`Redis SET post_likes failed: ${res.status}`);
    }
    return true;
  } catch (err) {
    console.error('Redis write post_likes error:', err.message);
    return false;
  }
}

/** قراءة بصمات حفظ المواد من Upstash Redis (مع نسخة احتياطية في الذاكرة) */
async function readItemSavesDataAsync() {
  if (!hasRedisConfig()) {
    return (memoryItemSaves && typeof memoryItemSaves === 'object') ? memoryItemSaves : {};
  }
  try {
    const res = await fetch(REDIS_REST_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REDIS_REST_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(['GET', ITEM_SAVES_REDIS_KEY])
    });
    if (!res.ok) {
      throw new Error(`Redis GET item_saves failed: ${res.status}`);
    }
    const payload = await res.json();
    if (!payload || payload.result === null || payload.result === undefined) {
      return (memoryItemSaves && typeof memoryItemSaves === 'object') ? memoryItemSaves : {};
    }
    const parsed = typeof payload.result === 'string' ? JSON.parse(payload.result) : payload.result;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      memoryItemSaves = parsed;
      return parsed;
    }
    return {};
  } catch (err) {
    console.error('Redis read item_saves error:', err.message);
    return (memoryItemSaves && typeof memoryItemSaves === 'object') ? memoryItemSaves : {};
  }
}

/** حفظ بصمات حفظ المواد في Upstash Redis (مع نسخة احتياطية في الذاكرة) */
async function writeItemSavesDataAsync(savesData) {
  const safeSaves = (savesData && typeof savesData === 'object' && !Array.isArray(savesData)) ? savesData : {};
  memoryItemSaves = safeSaves;
  if (!hasRedisConfig()) {
    return true;
  }
  try {
    const res = await fetch(REDIS_REST_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REDIS_REST_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(['SET', ITEM_SAVES_REDIS_KEY, JSON.stringify(safeSaves)])
    });
    if (!res.ok) {
      throw new Error(`Redis SET item_saves failed: ${res.status}`);
    }
    return true;
  } catch (err) {
    console.error('Redis write item_saves error:', err.message);
    return false;
  }
}

app.use((req, res, next) => {
  if (isRestrictedCorsRoute(req)) {
    res.header('Vary', 'Origin');
    const origin = req.headers.origin;
    if (origin && isAllowedCorsOrigin(origin, req)) {
      res.header('Access-Control-Allow-Origin', origin);
    } else if (origin && ['POST', 'PUT', 'DELETE'].includes(req.method)) {
      return res.status(403).json({ error: 'مصدر الطلب غير مسموح' });
    }
  } else {
    res.header('Access-Control-Allow-Origin', '*');
  }
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type, x-admin-password, x-admin-token, x-user-token, Authorization, x-github-token, x-github-owner, x-github-repo, x-material-revision');
  res.header('X-Content-Type-Options', 'nosniff');
  res.header('X-Frame-Options', 'SAMEORIGIN');
  res.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(204);
  }
  next();
});

// مسارات الأرشفة وتطبيق الويب التقدمي (robots.txt, sitemap.xml, manifest.json, service-worker.js)
app.get('/manifest.json', (req, res) => {
  res.type('application/manifest+json; charset=utf-8');
  res.sendFile(path.join(PUBLIC_DIR, 'manifest.json'));
});

app.get('/service-worker.js', (req, res) => {
  res.type('application/javascript; charset=utf-8');
  res.setHeader('Service-Worker-Allowed', '/');
  res.sendFile(path.join(PUBLIC_DIR, 'service-worker.js'));
});

function getRequestBaseUrl(req) {
  if (isProduction) return 'https://mudhakkir-website-o58u.vercel.app';
  const preview = String(process.env.VERCEL_URL || '').trim().toLowerCase();
  if (IS_VERCEL && /^[a-z0-9-]+\.vercel\.app$/.test(preview)) return 'https://' + preview;
  const host = String(req.headers.host || '');
  if (!IS_VERCEL && /^(?:localhost|127\.0\.0\.1)(?::[0-9]{1,5})?$/.test(host)) return 'http://' + host;
  return 'https://mudhakkir-website-o58u.vercel.app';
}

app.get('/robots.txt', (req, res) => {
  const baseUrl = getRequestBaseUrl(req);
  const robotsTxt = [
    'User-agent: *',
    'Allow: /',
    'Disallow: /admin.html',
    'Disallow: /api/',
    'Allow: /api/files',
    'Allow: /api/home',
    'Allow: /api/library-filters',
    'Allow: /api/posts',
    'Disallow: /data/',
    '',
    `Sitemap: ${baseUrl}/sitemap.xml`,
    ''
  ].join('\n');
  res.type('text/plain; charset=utf-8');
  res.send(robotsTxt);
});

function getSitemapLocalFileUrl(value, kind, baseUrl) {
  if (typeof value !== 'string' || !value.trim() || /^https?:\/\//i.test(value.trim())) return null;
  const raw = value.trim().replace(/\\/g, '/');
  let filename = '';
  let fullPath = '';

  if (kind === 'html') {
    filename = raw.replace(/^\/?uploads\//i, '').replace(/^\/+/, '');
    if (!/^[a-z0-9_.-]+\.html?$/i.test(filename)) return null;
    fullPath = path.resolve(UPLOADS_DIR, filename);
    if (!fullPath.startsWith(path.resolve(UPLOADS_DIR) + path.sep) || !fs.existsSync(fullPath)) return null;
    return baseUrl + '/uploads/' + encodeURIComponent(filename);
  }

  if (/^\/?pdfs\//i.test(raw)) {
    filename = raw.replace(/^\/?pdfs\//i, '');
    if (!/^[a-z0-9_.-]+\.pdf$/i.test(filename)) return null;
    fullPath = path.resolve(PUBLIC_DIR, 'pdfs', filename);
    if (!fullPath.startsWith(path.resolve(PUBLIC_DIR, 'pdfs') + path.sep) || !fs.existsSync(fullPath)) return null;
    return baseUrl + '/pdfs/' + encodeURIComponent(filename);
  }

  filename = raw.replace(/^\/?uploads\//i, '').replace(/^\/+/, '');
  if (!/^[a-z0-9_.-]+\.pdf$/i.test(filename)) return null;
  fullPath = path.resolve(UPLOADS_DIR, filename);
  if (!fullPath.startsWith(path.resolve(UPLOADS_DIR) + path.sep) || !fs.existsSync(fullPath)) return null;
  return baseUrl + '/uploads/' + encodeURIComponent(filename);
}

function getSitemapLastmod(item) {
  const rawDate = item && (item.updatedAt || item.uploadDate);
  if (!rawDate) return undefined;
  const parsedDate = new Date(rawDate);
  return Number.isNaN(parsedDate.getTime()) ? undefined : parsedDate.toISOString().split('T')[0];
}

app.get('/sitemap.xml', (req, res) => {
  const baseUrl = getRequestBaseUrl(req);
  const staticUrls = [
    { loc: `${baseUrl}/`, changefreq: 'daily', priority: '1.0' },
    { loc: `${baseUrl}/library.html`, changefreq: 'daily', priority: '0.9' },
    { loc: `${baseUrl}/speaker.html`, changefreq: 'weekly', priority: '0.8' },
    { loc: `${baseUrl}/about.html`, changefreq: 'monthly', priority: '0.8' },
    { loc: `${baseUrl}/updates.html`, changefreq: 'weekly', priority: '0.7' }
  ];

  const files = getAllMaterials();
  const speakerUrls = [...new Set(files.map(file => file && file.speaker).filter(Boolean))]
    .map(name => ({ loc: speakerUrl(baseUrl, name), changefreq: 'weekly', priority: '0.7' }));
  const materialUrls = files
    .filter(file => file && file.id)
    .map(file => ({
      loc: `${baseUrl}/item.html?id=${encodeURIComponent(file.id)}`,
      lastmod: getSitemapLastmod(file),
      changefreq: 'weekly',
      priority: '0.8'
    }));

  // أدرج الملفات التفاعلية وملفات PDF المستضافة داخل الموقع نفسه، لا روابط Drive الخارجية.
  const interactiveUrls = [];
  const pdfUrls = [];
  for (const file of files) {
    if (!file) continue;
    const htmlCandidates = [file.htmlUrl, file.htmlFile, file.filename];
    for (const candidate of htmlCandidates) {
      const htmlUrl = getSitemapLocalFileUrl(candidate, 'html', baseUrl);
      if (htmlUrl) interactiveUrls.push({
        loc: htmlUrl, lastmod: getSitemapLastmod(file), changefreq: 'monthly', priority: '0.8'
      });
    }

    const pdfCandidates = [file.pdfUrl, file.pdfFile, file.filename];
    for (const candidate of pdfCandidates) {
      const pdfUrl = getSitemapLocalFileUrl(candidate, 'pdf', baseUrl);
      if (pdfUrl) pdfUrls.push({
        loc: pdfUrl, lastmod: getSitemapLastmod(file), changefreq: 'monthly', priority: '0.6'
      });
    }
  }

  const uniqueUrls = new Map();
  [...staticUrls, ...materialUrls, ...speakerUrls, ...interactiveUrls, ...pdfUrls]
    .forEach(entry => uniqueUrls.set(entry.loc, entry));
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${[...uniqueUrls.values()]
    .map(entry =>
      `  <url>\n    <loc>${escapeHtmlServer(entry.loc)}</loc>${entry.lastmod ? `\n    <lastmod>${entry.lastmod}</lastmod>` : ''}\n    <changefreq>${entry.changefreq}</changefreq>\n    <priority>${entry.priority}</priority>\n  </url>`
    )
    .join('\n')}\n</urlset>\n`;

  res.set('Cache-Control', 'public, max-age=60, s-maxage=180, stale-while-revalidate=300');
  res.type('application/xml; charset=utf-8');
  res.send(xml);
});

// تقديم ملفات PDF المحلية في /pdfs/* بترويسة inline للقراءة الفورية بعارض المتصفح الأصلي
app.use('/pdfs', express.static(path.join(PUBLIC_DIR, 'pdfs'), {
  setHeaders: (res, filePath) => {
    if (filePath.toLowerCase().endsWith('.pdf')) {
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment');
      res.setHeader('Cache-Control', 'public, max-age=31536000, s-maxage=31536000, immutable');
      res.setHeader('Vercel-CDN-Cache-Control', 'public, s-maxage=31536000, immutable');
    }
  }
}));

function escapeHtmlServer(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildSearchTitle(title, speaker) {
  const cleanTitle = String(title || 'مادة علمية').replace(/\s+/g, ' ').trim();
  const cleanSpeaker = String(speaker || '').replace(/\s+/g, ' ').trim();
  const speakerPart = cleanSpeaker ? ' — ' + Array.from(cleanSpeaker).slice(0, 24).join('') : '';
  const suffix = speakerPart + ' | مُذَكِّر';
  const maxTitleLength = Math.max(12, 60 - Array.from(suffix).length);
  const points = Array.from(cleanTitle);
  const shortened = points.length > maxTitleLength
    ? points.slice(0, maxTitleLength - 1).join('').trimEnd() + '…'
    : cleanTitle;
  return shortened + suffix;
}

function buildAbsoluteOgImageUrl(item, origin) {
  const candidates = [
    item && item.coverImage,
    item && item.coverUrl,
    item && item.pdfUrl,
    item && item.pdfFile,
  ];
  for (const raw of candidates) {
    if (!raw || typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.includes('default-cover.svg')) continue;
    if (trimmed.toLowerCase().includes('drive.google.com')) {
      const m = trimmed.match(/(?:file\/d\/|uc\?[^\s]*id=|open\?id=|document\/d\/|thumbnail\?[^\s]*id=|[?&]id=)([a-zA-Z0-9_-]+)/);
      if (m && m[1]) return `https://drive.google.com/thumbnail?id=${m[1]}&sz=w1000`;
    }
    if (raw === item.pdfUrl || raw === item.pdfFile) continue;
    if (/^https?:\/\//i.test(trimmed)) {
      return trimmed.startsWith('http://') ? trimmed.replace(/^http:\/\//i, 'https://') : trimmed;
    }
    if (trimmed.startsWith('/')) {
      return `${origin}${trimmed}`;
    }
    if (trimmed.toLowerCase().endsWith('.jpg') || trimmed.toLowerCase().endsWith('.jpeg') || trimmed.toLowerCase().endsWith('.png') || trimmed.toLowerCase().endsWith('.webp')) {
      return `${origin}/uploads/${trimmed}`;
    }
  }
  return `${origin}/assets/logo.jpg`;
}

function speakerUrl(origin, name) {
  return origin + '/speaker.html?name=' + encodeURIComponent(name);
}

function addSearchMetadata(html, origin, url, title, entity) {
  const links = [['الرئيسية', origin + '/'], ['المكتبة', origin + '/library.html'], [title, url]];
  const graph = {
    '@context': 'https://schema.org',
    '@graph': [
      { ...entity, name: title, url, inLanguage: 'ar' },
      { '@type': 'BreadcrumbList', itemListElement: links.map(([name, item], index) =>
        ({ '@type': 'ListItem', position: index + 1, name, item })) }
    ]
  };
  const json = JSON.stringify(graph).replace(/</g, '\\u003c');
  return html.replace('</head>', () => '    <script type="application/ld+json">' + json + '</script>\n</head>');
}

function fillPageText(html, values) {
  return html.replace(/(<(?:h1|span|p)\b[^>]*\bid="([^"]+)"[^>]*>)[^<]*/g,
    (original, tag, id) => Object.hasOwn(values, id) ? tag + escapeHtmlServer(values[id]) : original);
}

function speakerTemplate(fields, directory = false) {
  const html = fs.readFileSync(path.join(__dirname, 'views', 'speaker.html'), 'utf8');
  return html.replace(/<!-- PROFILE -->([\s\S]*?)<!-- END_PROFILE -->/g, (_, profile) => directory ? '' : profile)
    .replace(/{{(title|description|url)}}/g, (_, field) => escapeHtmlServer(fields[field]));
}

function sendSpeakerDirectory(req, res) {
  const origin = getRequestBaseUrl(req);
  const url = origin + '/speaker.html';
  const title = 'دليل المقدّمين';
  const description = 'تصفّح مقدّمي المحاضرات والسلاسل والبودكاست في مكتبة مُذَكِّر، وانتقل إلى تفريغات كل مقدّم.';
  const groups = new Map();
  for (const file of getAllMaterials()) {
    if (!file.speaker || !file.id) continue;
    if (!groups.has(file.speaker)) groups.set(file.speaker, []);
    groups.get(file.speaker).push(file);
  }
  const names = [...groups.keys()].sort((a, b) => a.localeCompare(b, 'ar'));
  const cards = names.map(name => {
    const files = groups.get(name);
    const avatar = compactCard(files.find(f => f.speakerPhoto || f.speakerImage) || files[0]).speakerImage;
    const icon = avatar.startsWith('/images/avatars/')
      ? `<img width="48" height="48" loading="lazy" src="${escapeHtmlServer(avatar)}" alt="">`
      : `<span aria-hidden="true">${escapeHtmlServer(name.charAt(0))}</span>`;
    const works = files.map(file => `<li><a href="/item.html?id=${encodeURIComponent(file.id)}">${escapeHtmlServer(file.title)}</a></li>`).join('');
    return `<article><h2><a href="${escapeHtmlServer(speakerUrl(origin, name))}">${icon}${escapeHtmlServer(name)}</a></h2><ul>${works}</ul></article>`;
  }).join('');
  const content = `
    <main class="container speaker-directory">
      <h1 class="page-title">${title}</h1>
      <p>اختر اسم المقدّم لعرض صفحته، أو عنوان المادة لقراءة تفريغها.</p>
      <div class="directory-grid">${cards}</div>
    </main>`;
  const html = speakerTemplate({ title: title + ' | مُذَكِّر', description, url }, true)
    .replace('</head>', '<link rel="stylesheet" href="/css/directory.css?v=1"></head>')
    .replace('<!-- DIRECTORY_CRUMB -->', '<span aria-current="page">دليل المقدّمين</span>')
    .replace('<!-- DIRECTORY -->', () => content);
  res.set('Cache-Control', 'public, max-age=60, s-maxage=180');
  res.send(addSearchMetadata(html, origin, url, title, {
    '@type': 'CollectionPage', description,
    mainEntity: { '@type': 'ItemList', itemListElement: names.map((name, index) =>
      ({ '@type': 'ListItem', position: index + 1, name, url: speakerUrl(origin, name) })) }
  }));
}

app.get(['/speaker.html', '/speaker'], (req, res) => {
  if (req.query.name === undefined || req.query.name === '') return sendSpeakerDirectory(req, res);
  const name = typeof req.query.name === 'string' ? req.query.name : '';
  const materials = name ? getAllMaterials().filter(item => item.speaker === name) : [];
  if (!materials.length) {
    res.set('X-Robots-Tag', 'noindex');
    return res.status(404).sendFile(path.join(PUBLIC_DIR, '404.html'));
  }
  const origin = getRequestBaseUrl(req);
  const url = speakerUrl(origin, name);
  const title = `تفريغات ${name} | مُذَكِّر`;
  const description = `تصفّح تفريغات ${name} في مكتبة مُذَكِّر، ومنها ${materials.slice(0, 3).map(item => item.title).join('، ')}.`.slice(0, 160);
  const links = materials.map(item => ({
    name: item.title, url: origin + '/item.html?id=' + encodeURIComponent(item.id)
  }));
  let html = speakerTemplate({ title, description, url });
  html = fillPageText(html, {
    'speaker-title': name, 'speaker-breadcrumb': name,
    'speaker-meta': 'عدد المواد المفرغة في المكتبة ' + materials.length.toLocaleString('ar-EG')
  });
  html = html.replace('<!-- MATERIAL_LINKS -->', () => links.map(link =>
    `<a class="item-card" href="${escapeHtmlServer(link.url)}">${escapeHtmlServer(link.name)}</a>`).join('\n'));
  res.set('Cache-Control', 'public, max-age=60, s-maxage=180');
  res.send(addSearchMetadata(html, origin, url, name, {
    '@type': 'CollectionPage', description,
    mainEntity: { '@type': 'ItemList', itemListElement: links.map((link, index) =>
      ({ '@type': 'ListItem', position: index + 1, ...link })) }
  }));
});

// حقن وسوم Open Graph و Twitter Cards ديناميكياً لصفحة المادة عند المشاركة في تيليجرام وواتساب
app.get(['/item.html', '/item'], (req, res, next) => {
  try {
    const itemId = typeof req.query.id === 'string' ? req.query.id.trim() : '';
    const viewsHtmlPath = path.join(__dirname, 'views', 'item.html');
    const fallbackHtmlPath = path.join(PUBLIC_DIR, 'item.html');
    const itemHtmlPath = fs.existsSync(viewsHtmlPath) ? viewsHtmlPath : fallbackHtmlPath;
    if (!fs.existsSync(itemHtmlPath)) return next();

    let html = fs.readFileSync(itemHtmlPath, 'utf-8');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');

    const item = itemId ? getMaterialById(itemId) : null;
    if (!item) {
      res.setHeader('X-Robots-Tag', 'noindex');
      return res.status(404).send(html);
    }

    const origin = getRequestBaseUrl(req);

    const rawTitle = buildSearchTitle(item.title, item.speaker);
    const rawDesc = (item.description || 'اطّلع على التفريغ العلمي المراجَع والمفهرس بصيغتي PDF والملف التفاعلي في مكتبة مُذَكِّر.')
      .replace(/\s+/g, ' ')
      .trim();
    const shortDesc = rawDesc.length > 160 ? `${rawDesc.slice(0, 157)}...` : rawDesc;
    const ogImage = buildAbsoluteOgImageUrl(item, origin);
    const ogUrl = `${origin}/item.html?id=${encodeURIComponent(item.id)}`;

    const escTitle = escapeHtmlServer(rawTitle);
    const escDesc = escapeHtmlServer(shortDesc);
    const escImg = escapeHtmlServer(ogImage);
    const escUrl = escapeHtmlServer(ogUrl);

    html = html
      .replace(/<title>[\s\S]*?<\/title>/i, () => `<title>${escTitle}</title>`)
      .replace(/<meta\s+name="description"\s+content="[^"]*"\s*>/i, () => `<meta name="description" content="${escDesc}">`)
      .replace(/<link\s+rel="canonical"\s+href="[^"]*"\s*>/i, () => `<link rel="canonical" href="${escUrl}">`)
      .replace(/<meta\s+property="og:type"\s+content="[^"]*"\s*>/i, () => `<meta property="og:type" content="article">`)
      .replace(/<meta\s+property="og:title"\s+content="[^"]*"\s*>/i, () => `<meta property="og:title" content="${escTitle}">`)
      .replace(/<meta\s+property="og:description"\s+content="[^"]*"\s*>/i, () => `<meta property="og:description" content="${escDesc}">`)
      .replace(/<meta\s+property="og:url"\s+content="[^"]*"\s*>/i, () => `<meta property="og:url" content="${escUrl}">`)
      .replace(/<meta\s+property="og:image"\s+content="[^"]*"\s*>/i, () => `<meta property="og:image" content="${escImg}">`)
      .replace(/<meta\s+property="og:image:alt"\s+content="[^"]*"\s*>/i, () => `<meta property="og:image:alt" content="${escTitle}">`)
      .replace(/<meta\s+name="twitter:card"\s+content="[^"]*"\s*>/i, () => `<meta name="twitter:card" content="summary_large_image">`)
      .replace(/<meta\s+name="twitter:title"\s+content="[^"]*"\s*>/i, () => `<meta name="twitter:title" content="${escTitle}">`)
      .replace(/<meta\s+name="twitter:description"\s+content="[^"]*"\s*>/i, () => `<meta name="twitter:description" content="${escDesc}">`)
      .replace(/<meta\s+name="twitter:image"\s+content="[^"]*"\s*>/i, () => `<meta name="twitter:image" content="${escImg}">`);

    html = fillPageText(html, {
      'item-title': item.title, 'breadcrumb-title': item.title,
      'breadcrumb-category': item.category || 'عام', 'item-category-badge': item.category || 'عام',
      'item-type-badge': item.type || 'محاضرة', 'item-status-badge': item.reviewStatus || 'مراجَع',
      'item-description': rawDesc, 'item-speaker-name': item.speaker || 'غير محدد'
    });
    if (item.speaker) {
      html = html.replace('href="#" id="item-speaker-link"', () =>
        `href="${escapeHtmlServer(speakerUrl(origin, item.speaker))}" id="item-speaker-link"`);
    }

    // Expose the interactive-file URL in the initial HTML response so crawlers
    // can discover each material's file link without executing client JavaScript.
    const rawInteractiveUrl = item.htmlUrl || item.htmlFile || item.interactiveUrl ||
      (item.type === 'html' ? item.filename : null);
    let interactiveHref = '';
    if (typeof rawInteractiveUrl === 'string') {
      const candidate = rawInteractiveUrl.trim();
      if (/^https:\/\//i.test(candidate)) {
        try {
          const parsed = new URL(candidate);
          if (parsed.protocol === 'https:') interactiveHref = parsed.toString();
        } catch (_) {
          interactiveHref = '';
        }
      } else {
        const localFile = candidate.replace(/^\/+/, '').replace(/^uploads\//i, '');
        if (/^[a-z0-9_-]+\.html?$/i.test(localFile)) {
          interactiveHref = `/uploads/${encodeURIComponent(localFile)}`;
        }
      }
    }
    if (interactiveHref) {
      const safeInteractiveHref = escapeHtmlServer(interactiveHref);
      html = html
        .replace(
          'href="#" class="btn btn-primary btn-lg" id="btn-open-interactive"',
          `href="${safeInteractiveHref}" class="btn btn-primary btn-lg" id="btn-open-interactive"`
        )
        .replace(
          'href="#" class="reader-fullscreen-link" id="btn-fullscreen"',
          `href="${safeInteractiveHref}" class="reader-fullscreen-link" id="btn-fullscreen"`
        );
    }

    html = addSearchMetadata(html, origin, ogUrl, item.title, {
      '@type': 'CreativeWork', description: shortDesc, image: ogImage,
      genre: item.category, datePublished: item.uploadDate, dateModified: item.updatedAt,
      publisher: { '@type': 'Organization', name: 'مُذَكِّر', url: origin + '/' },
      contributor: item.speaker ? { '@type': /^قناة\s/.test(item.speaker) ? 'Organization' : 'Person', name: item.speaker, url: speakerUrl(origin, item.speaker) } : undefined
    });

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(html);
  } catch (err) {
    console.warn('OG injection error:', err.message);
    next();
  }
});

// حقن وسوم Open Graph وTwitter Card ديناميكياً لروابط منشورات المستجدات (?post=<id>)
app.get(['/updates', '/updates.html'], async (req, res, next) => {
  try {
    const postId = typeof req.query.post === 'string' ? req.query.post.trim() : '';
    const updatesHtmlPath = path.join(PUBLIC_DIR, 'updates.html');
    if (!fs.existsSync(updatesHtmlPath)) return next();

    let html = fs.readFileSync(updatesHtmlPath, 'utf-8');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');

    if (!postId) {
      return res.send(html);
    }

    const posts = await readPublicPosts();
    const post = posts.find(p => p && p.id === postId && p.published !== false);
    if (!post) {
      res.set('X-Robots-Tag', 'noindex');
      return res.status(404).send(html);
    }

    const origin = getRequestBaseUrl(req);

    const rawTitle = `${post.title || 'مستجد'} | مُذَكِّر`;
    let rawDesc = typeof post.body === 'string' ? post.body.replace(/\s+/g, ' ').trim() : '';
    if (!rawDesc && post.type === 'poll' && Array.isArray(post.options) && post.options.length) {
      rawDesc = `استفتاء: ${post.options.map(o => o.text).filter(Boolean).join(' • ')}`;
    }
    if (!rawDesc) {
      rawDesc = 'تابع أحدث المستجدات والاستفتاءات في مكتبة مُذَكِّر.';
    }
    const shortDesc = rawDesc.length > 160 ? `${rawDesc.slice(0, 157)}...` : rawDesc;
    const ogImage = `${origin}/api/posts/${encodeURIComponent(post.id)}/image`;
    const ogUrl = `${origin}/updates.html?post=${encodeURIComponent(post.id)}`;

    const escTitle = escapeHtmlServer(rawTitle);
    const escDesc = escapeHtmlServer(shortDesc);
    const escImg = escapeHtmlServer(ogImage);
    const escUrl = escapeHtmlServer(ogUrl);

    html = html
      .replace(/<title>[\s\S]*?<\/title>/i, `<title>${escTitle}</title>`)
      .replace(/<meta\s+name="description"\s+content="[^"]*"\s*>/i, `<meta name="description" content="${escDesc}">`)
      .replace(/<link\s+rel="canonical"\s+href="[^"]*"\s*>/i, `<link rel="canonical" href="${escUrl}">`)
      .replace(/<meta\s+property="og:type"\s+content="[^"]*"\s*>/i, `<meta property="og:type" content="article">`)
      .replace(/<meta\s+property="og:title"\s+content="[^"]*"\s*>/i, `<meta property="og:title" content="${escTitle}">`)
      .replace(/<meta\s+property="og:description"\s+content="[^"]*"\s*>/i, `<meta property="og:description" content="${escDesc}">`)
      .replace(/<meta\s+property="og:url"\s+content="[^"]*"\s*>/i, `<meta property="og:url" content="${escUrl}">`)
      .replace(/<meta\s+property="og:image"\s+content="[^"]*"\s*>/i, `<meta property="og:image" content="${escImg}">`);

    const extraMetaTags = [
      `<meta property="og:image:alt" content="${escTitle}">`,
      `<meta name="twitter:card" content="summary_large_image">`,
      `<meta name="twitter:title" content="${escTitle}">`,
      `<meta name="twitter:description" content="${escDesc}">`,
      `<meta name="twitter:image" content="${escImg}">`
    ].join('\n    ');
    html = html.replace(/<\/head>/i, `    ${extraMetaTags}\n</head>`);

    res.send(html);
  } catch (err) {
    console.warn('Updates OG injection error:', err.message);
    next();
  }
});

// مسار سريع لأيقونة الموقع لمنع طلبات 404 المتكررة عبر الخادم
app.get('/favicon.ico', (req, res) => {
  const logoPath = path.join(PUBLIC_DIR, 'assets', 'logo.jpg');
  res.setHeader('Cache-Control', 'public, max-age=31536000, s-maxage=31536000, immutable');
  if (fs.existsSync(logoPath)) {
    res.setHeader('Content-Type', 'image/jpeg');
    return res.sendFile(logoPath);
  }
  return res.status(204).end();
});

// Render crawlable material links in the initial library HTML response.
// The interactive library remains client-driven; this list gives crawlers and
// users direct, ordinary links to every published material without JS.
app.get('/library.html', (req, res, next) => {
  try {
    const libraryPath = path.join(PUBLIC_DIR, 'library-shell.html');
    if (!fs.existsSync(libraryPath)) return next();
    const files = getAllMaterials()
      .filter(item => item && item.id && item.title)
      .sort((a, b) => new Date(b.uploadDate || 0) - new Date(a.uploadDate || 0));
    const links = files.map(item => {
      const href = '/item.html?id=' + encodeURIComponent(item.id);
      const speaker = item.speaker
        ? ' <span class="library-crawl-speaker">— ' + escapeHtmlServer(item.speaker) + '</span>'
        : '';
      return '<li><a href="' + escapeHtmlServer(href) + '">' + escapeHtmlServer(item.title) + '</a>' + speaker + '</li>';
    }).join('\n');
    const crawlableSection = '\n<section class="section library-crawl-section" aria-labelledby="library-crawl-title">' +
      '<div class="container">' +
      '<h2 id="library-crawl-title" class="section-title">المواد المنشورة في المكتبة</h2>' +
      '<ul class="library-crawl-list" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));gap:8px 24px;list-style:disc;padding-inline-start:24px;line-height:1.9">' + links + '</ul>' +
      '</div></section>\n';
    let html = fs.readFileSync(libraryPath, 'utf8');
    html = html.replace('<!-- شبكة مواد المكتبة -->', () => crawlableSection + '<!-- شبكة مواد المكتبة -->');
    if (!html.includes('id="library-crawl-title"')) return next();
    res.set('Cache-Control', 'public, max-age=0, must-revalidate');
    res.type('html; charset=utf-8').send(html);
  } catch (err) {
    console.error('Library crawl links render error:', err);
    next(err);
  }
});

// تقديم الملفات الثابتة مع ترويسات كاش مخصصة لتقليل استهلاك Fast Origin Transfer
app.use(express.static(PUBLIC_DIR, {
  setHeaders: (res, filePath) => {
    const normalized = String(filePath || '').replace(/\\/g, '/').toLowerCase();
    const baseName = path.basename(normalized);
    if (baseName === 'service-worker.js' || normalized.endsWith('.html')) {
      res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
    } else if (normalized.endsWith('.pdf')) {
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment');
      res.setHeader('Cache-Control', 'public, max-age=31536000, s-maxage=31536000, immutable');
      res.setHeader('Vercel-CDN-Cache-Control', 'public, s-maxage=31536000, immutable');
    } else if (/\.(?:otf|woff2?|jpg|jpeg|png|webp|svg|ico)$/i.test(normalized)) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, s-maxage=31536000, immutable');
    } else if (/\.(?:css|js)$/i.test(normalized)) {
      res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400');
    }
  }
}));
// Recognize only the project's exact font files. Other embedded fonts stay intact.
const SHARED_FONT_BY_SHA256 = new Map();
[
  'thmanyahseriftext-Regular.otf',
  'thmanyahseriftext-Bold.otf',
  'thmanyahserifdisplay-Bold.otf'
].forEach((fontName) => {
  const compressedName = fontName.replace(/\.otf$/, '.woff2');
  const compressedPath = path.join(PUBLIC_DIR, 'fonts', compressedName);
  if (!fs.existsSync(compressedPath)) return;
  const compressed = fs.readFileSync(compressedPath);
  if (compressed.toString('ascii', 0, 4) !== 'wOF2') return;
  const font = { originalName: fontName, compressedName, compressed };
  for (const name of [fontName, compressedName]) {
    const fontPath = path.join(PUBLIC_DIR, 'fonts', name);
    if (!fs.existsSync(fontPath)) continue;
    const digest = crypto.createHash('sha256').update(fs.readFileSync(fontPath)).digest('hex');
    SHARED_FONT_BY_SHA256.set(digest, font);
  }
});

function replaceEmbeddedSharedFonts(html, forUpload = false) {
  return html.replace(/url\((['"]?)data:font\/[^,;]+;base64,([A-Za-z0-9+/=]+)\1\)(?:\s*format\([^)]*\))?/gi, (match, quote, encodedFont) => {
    const digest = crypto.createHash('sha256').update(Buffer.from(encodedFont, 'base64')).digest('hex');
    const font = SHARED_FONT_BY_SHA256.get(digest);
    if (!font) return match;
    // Uploaded HTML remains usable offline with the compressed font embedded.
    if (forUpload) return `url('data:font/woff2;base64,${font.compressed.toString('base64')}') format('woff2')`;
    return `url('/fonts/${font.compressedName}') format('woff2'), url('/fonts/${font.originalName}') format('opentype')`;
  });
}

// Only externalize exact copies of the shared artwork in served documents.
// Keep uploads self-contained and leave unfamiliar artwork intact.
const sharedReaderImages = new Map();
for (const name of ['reader-bf62ef4614b7.webp', 'reader-b4a919f11dab.png', 'reader-fd1aeab07ef4.png']) {
  const local = path.join(PUBLIC_DIR, 'assets', name);
  if (!fs.existsSync(local)) continue;
  const mime = path.extname(name).slice(1);
  sharedReaderImages.set(`data:image/${mime};base64,${fs.readFileSync(local, 'base64')}`, '/assets/' + name);
}

function optimizeReaderDocument(html) {
  return replaceEmbeddedSharedFonts(html).replace(
    /data:image\/(?:webp|png);base64,[A-Za-z0-9+/=]+/g,
    source => sharedReaderImages.get(source) || source
  );
}

// Keep the reader's existing #home link for the document contents.
function addReaderNavigation(html) {
  if (html.includes('id="md-site-home"')) return html;
  const toolbar = /<header class="top">/;
  if (!toolbar.test(html)) return html;
  const style = `<style>
header.top #md-rotate{display:none}
@media(pointer:coarse),(max-width:760px){
 header.top #md-rotate{display:inline-flex;align-items:center;justify-content:center;flex:0 0 36px;height:36px;padding:0;border-radius:8px}
 header.top #md-rotate:focus-visible{outline:2px solid #fff;outline-offset:2px}
}
#md-site-home{flex:none;display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:36px;padding:0 10px;border:1px solid var(--gold);border-radius:8px;color:var(--gold);text-decoration:none;font-size:15px;line-height:1}
#md-site-home:hover,#md-site-home:focus-visible{background:var(--gold);color:var(--mar)}
#md-site-home:focus-visible{outline:2px solid white;outline-offset:2px}
@media(max-width:760px){
 header.top{gap:6px;padding-inline:8px}
 #md-site-home{width:36px;padding:0}
 #md-site-home span{display:none}
 header.top #q{min-width:0}
}
@media(max-width:530px){header.top #hl,header.top .lgw{display:none}}
@media(max-width:380px){header.top{gap:4px;padding-inline:5px}header.top button{padding-inline:5px}header.top #q{padding-inline:6px;width:24vw}}
</style>`;
  const link = `<a id="md-site-home" href="/" target="_top" aria-label="العودة إلى الصفحة الرئيسية لمُذَكِّر" title="العودة إلى الصفحة الرئيسية لمُذَكِّر"><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10 12 3l9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z"/></svg><span>الرئيسية</span></a>`;
  const rotate = `<button type="button" id="md-rotate" aria-label="تدوير الشاشة" title="تدوير الشاشة"><svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="7.5" y="4" width="9" height="16" rx="2" transform="rotate(-40 12 12)"/><path d="M3 9a9 9 0 0 1 6-6M3 5v4h4m14 6a9 9 0 0 1-6 6m6-2v-4h-4"/></svg></button>`;
  return html.replace('</head>', style + '<script defer src="/js/reader-rotate.js?v=5"></script></head>')
    .replace(toolbar, match => match + link + rotate);
}

// All currently published interactive files use the same reader template.
// Patch its known lifecycle points so the original selection, colors,
// paragraph offsets and rendering logic remain intact.
function attachReaderAnnotationBridge(html, documentRef) {
  html = addReaderNavigation(html);
  if (!isRegisteredAnnotationDocument(documentRef)) return html;
  const start = '<script>var SITE=';
  const storage = 'function ls(k,v){try{if(v===undefined)return JSON.parse(localStorage.getItem(k));localStorage.setItem(k,JSON.stringify(v))}catch(e){return null}}';
  const initial = 'st.hl=st.hl||[];';
  const save = 'function save(){ls(KEY,st);cnt()}';
  const end = /route\(\);\s*\}\)\(\);\s*<\/script>/;
  if (![start, storage, initial, save].every(anchor => html.includes(anchor)) || !end.test(html)) return html;

  return html
    .replace(start, '<script src="/js/annotation-sync.js?v=20261216-wird2"></script><script defer data-reader src="/js/wird.js?v=2"></script>' + start)
    .replace(storage, 'var mdAnnotations=null;function ls(k,v){try{if(v===undefined)return JSON.parse(localStorage.getItem(k));if(k===KEY&&mdAnnotations&&v===st){mdAnnotations.captureReading(st.last,st.p);v=mdAnnotations.legacyStorageValue(v)}localStorage.setItem(k,JSON.stringify(v))}catch(e){return null}}')
    .replace(initial, initial + 'if(window.MudhakkirAnnotations){mdAnnotations=window.MudhakkirAnnotations.connect(' +
      JSON.stringify(documentRef) + ',st.hl,st.bk||{},st.nt||{},{last:st.last,p:st.p});Object.assign(st,mdAnnotations.initialState())}')
    .replace(save, 'function save(){if(mdAnnotations)mdAnnotations.capture(st.hl,st.bk,st.nt);ls(KEY,st);cnt()}')
    .replace(end, `route();
if(mdAnnotations)mdAnnotations.start(function(next){
  var touched={};st.hl.forEach(function(h){touched[h.p]=1});Object.keys(st.bk).concat(Object.keys(st.nt)).forEach(function(p){touched[p]=1});
  Object.assign(st,mdAnnotations.unpack(next));relink();st.hl.forEach(function(h){touched[h.p]=1});Object.keys(st.bk).concat(Object.keys(st.nt)).forEach(function(p){touched[p]=1});
  Object.keys(touched).forEach(function(id){var p=pel(id);if(p)renderP(p)});cnt();if(cur=="saved")renderSaved();if(cur=="home")home();mark();
});
})();
</script>`);
}

app.use('/uploads', (req, res, next) => {
  if (req.method !== 'GET' || !req.path.toLowerCase().endsWith('.html')) return next();
  const resolvedPath = path.resolve(UPLOADS_DIR, `.${req.path}`);
  if (!resolvedPath.startsWith(path.resolve(UPLOADS_DIR) + path.sep)) return next();

  fs.readFile(resolvedPath, 'utf8', (err, html) => {
    if (err) return next(err.code === 'ENOENT' ? undefined : err);
    let optimizedHtml = optimizeReaderDocument(html);
    const filename = path.basename(resolvedPath);
    const material = getAllMaterials().find(item =>
      item && [item.htmlFile, item.htmlUrl].some(value =>
        typeof value === 'string' && !/^https?:\/\//i.test(value.trim()) &&
        path.basename(value.trim().replace(/\\/g, '/')) === filename
      )
    );

    if (material) {
      const origin = getRequestBaseUrl(req);
      const pageUrl = origin + '/uploads/' + encodeURIComponent(filename);
      const pageTitle = `${material.title || 'ملف تفاعلي'}${material.speaker ? ' — ' + material.speaker : ''} | مُذَكِّر`;
      const pageDescription = String(material.description || `اقرأ الملف التفاعلي: ${material.title || 'مادة علمية'} في مكتبة مُذَكِّر.`)
        .replace(/\s+/g, ' ').trim().slice(0, 160);
      const replaceOrInsert = (source, pattern, tag) =>
        pattern.test(source) ? source.replace(pattern, tag) : source.replace(/<\/head>/i, tag + '\n</head>');
      optimizedHtml = replaceOrInsert(optimizedHtml, /<title[^>]*>[\s\S]*?<\/title>/i,
        '<title>' + escapeHtmlServer(pageTitle) + '</title>');
      optimizedHtml = replaceOrInsert(optimizedHtml, /<meta\s+name=["']description["'][^>]*>/i,
        '<meta name="description" content="' + escapeHtmlServer(pageDescription) + '">');
      optimizedHtml = replaceOrInsert(optimizedHtml, /<link\s+rel=["']canonical["'][^>]*>/i,
        '<link rel="canonical" href="' + escapeHtmlServer(pageUrl) + '">');
      optimizedHtml = replaceOrInsert(optimizedHtml, /<meta\s+property=["']og:title["'][^>]*>/i,
        '<meta property="og:title" content="' + escapeHtmlServer(pageTitle) + '">');
      optimizedHtml = replaceOrInsert(optimizedHtml, /<meta\s+property=["']og:description["'][^>]*>/i,
        '<meta property="og:description" content="' + escapeHtmlServer(pageDescription) + '">');
      optimizedHtml = replaceOrInsert(optimizedHtml, /<meta\s+property=["']og:url["'][^>]*>/i,
        '<meta property="og:url" content="' + escapeHtmlServer(pageUrl) + '">');
      optimizedHtml = addSearchMetadata(optimizedHtml, origin, pageUrl, material.title, {
        '@type': 'CreativeWork',
        description: pageDescription,
        genre: material.category,
        datePublished: material.uploadDate,
        dateModified: material.updatedAt,
        publisher: { '@type': 'Organization', name: 'مُذَكِّر', url: origin + '/' },
        contributor: material.speaker ? { '@type': /^قناة\s/.test(material.speaker) ? 'Organization' : 'Person', name: material.speaker, url: speakerUrl(origin, material.speaker) } : undefined
      });
    }

    res.type('html');
    res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate, s-maxage=300, stale-while-revalidate=600');
    res.setHeader('Vercel-CDN-Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
    res.setHeader('Content-Security-Policy', "frame-ancestors 'self'; base-uri 'self'; object-src 'none'");
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(attachReaderAnnotationBridge(optimizedHtml, 'upload:' + path.basename(resolvedPath)));
  });
});
app.use('/uploads', express.static(UPLOADS_DIR, {
  setHeaders: (res) => {
    res.setHeader('Cache-Control', 'public, max-age=31536000, s-maxage=31536000, immutable');
  }
}));

// ──────────────────────────────────────────────
// دوال إدارة البيانات المحلية (files.json)
// ──────────────────────────────────────────────

let memoryFilesCache = null;

/** قراءة بيانات المواد (من الذاكرة أو /tmp على Vercel، أو files.json محلياً) */
function readFilesData() {
  if (IS_VERCEL && Array.isArray(memoryFilesCache)) {
    return [...memoryFilesCache];
  }
  const sourcePath = (IS_VERCEL && fs.existsSync(TMP_DATA_FILE)) ? TMP_DATA_FILE : DATA_FILE;
  try {
    let raw = fs.readFileSync(sourcePath, 'utf-8');
    if (raw.charCodeAt(0) === 0xFEFF) {
      raw = raw.slice(1);
    }
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed) ? parsed : (parsed ? [parsed] : []);
    if (IS_VERCEL) memoryFilesCache = list;
    return list;
  } catch (err) {
    console.error('Error reading files data:', err);
    return Array.isArray(memoryFilesCache) ? [...memoryFilesCache] : [];
  }
}

/** كتابة بيانات المواد (في الذاكرة و/tmp على Vercel دون إسقاط الطلب، أو محلياً) */
function writeFilesData(data) {
  memoryFilesCache = Array.isArray(data) ? data : [];
  invalidateRegisteredHtmlIdsCache();
  if (IS_VERCEL) {
    try {
      fs.writeFileSync(TMP_DATA_FILE, JSON.stringify(memoryFilesCache, null, 2), 'utf-8');
    } catch (err) {
      console.warn('Vercel /tmp write warning:', err.message);
    }
    return true;
  }
  try {
    fs.writeFileSync(DATA_FILE, JSON.stringify(memoryFilesCache, null, 2), 'utf-8');
    return true;
  } catch (err) {
    console.error('Error writing files data:', err);
    return false;
  }
}

/** قراءة بصمات المعجبين من Upstash Redis (مع نسخة احتياطية في الذاكرة) */
async function readPostLikesDataAsync() {
  if (!hasRedisConfig()) {
    return (memoryPostLikes && typeof memoryPostLikes === 'object') ? memoryPostLikes : {};
  }
  try {
    const res = await fetch(REDIS_REST_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REDIS_REST_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(['GET', POST_LIKES_REDIS_KEY])
    });
    if (!res.ok) {
      throw new Error(`Redis GET post_likes failed: ${res.status}`);
    }
    const payload = await res.json();
    if (!payload || payload.result === null || payload.result === undefined) {
      return (memoryPostLikes && typeof memoryPostLikes === 'object') ? memoryPostLikes : {};
    }
    const parsed = typeof payload.result === 'string' ? JSON.parse(payload.result) : payload.result;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      memoryPostLikes = parsed;
      return parsed;
    }
    return {};
  } catch (err) {
    console.error('Redis read post_likes error:', err.message);
    return (memoryPostLikes && typeof memoryPostLikes === 'object') ? memoryPostLikes : {};
  }
}

/** حفظ بصمات المعجبين في Upstash Redis (مع نسخة احتياطية في الذاكرة) */
async function writePostLikesDataAsync(likesData) {
  const safeLikes = (likesData && typeof likesData === 'object' && !Array.isArray(likesData)) ? likesData : {};
  memoryPostLikes = safeLikes;
  if (!hasRedisConfig()) {
    return true;
  }
  try {
    const res = await fetch(REDIS_REST_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REDIS_REST_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(['SET', POST_LIKES_REDIS_KEY, JSON.stringify(safeLikes)])
    });
    if (!res.ok) {
      throw new Error(`Redis SET post_likes failed: ${res.status}`);
    }
    return true;
  } catch (err) {
    console.error('Redis write post_likes error:', err.message);
    return false;
  }
}

/** قراءة بصمات حفظ المواد من Upstash Redis (مع نسخة احتياطية في الذاكرة) */
async function readItemSavesDataAsync() {
  if (!hasRedisConfig()) {
    return (memoryItemSaves && typeof memoryItemSaves === 'object') ? memoryItemSaves : {};
  }
  try {
    const res = await fetch(REDIS_REST_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REDIS_REST_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(['GET', ITEM_SAVES_REDIS_KEY])
    });
    if (!res.ok) {
      throw new Error(`Redis GET item_saves failed: ${res.status}`);
    }
    const payload = await res.json();
    if (!payload || payload.result === null || payload.result === undefined) {
      return (memoryItemSaves && typeof memoryItemSaves === 'object') ? memoryItemSaves : {};
    }
    const parsed = typeof payload.result === 'string' ? JSON.parse(payload.result) : payload.result;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      memoryItemSaves = parsed;
      return parsed;
    }
    return {};
  } catch (err) {
    console.error('Redis read item_saves error:', err.message);
    return (memoryItemSaves && typeof memoryItemSaves === 'object') ? memoryItemSaves : {};
  }
}

/** حفظ بصمات حفظ المواد في Upstash Redis (مع نسخة احتياطية في الذاكرة) */
async function writeItemSavesDataAsync(savesData) {
  const safeSaves = (savesData && typeof savesData === 'object' && !Array.isArray(savesData)) ? savesData : {};
  memoryItemSaves = safeSaves;
  if (!hasRedisConfig()) {
    return true;
  }
  try {
    const res = await fetch(REDIS_REST_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REDIS_REST_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(['SET', ITEM_SAVES_REDIS_KEY, JSON.stringify(safeSaves)])
    });
    if (!res.ok) {
      throw new Error(`Redis SET item_saves failed: ${res.status}`);
    }
    return true;
  } catch (err) {
    console.error('Redis write item_saves error:', err.message);
    return false;
  }
}

/** جلب جميع المواد */
function getAllMaterials() {
  return readFilesData();
}

/** جلب مادة واحدة بالمعرف */
function getMaterialById(id) {
  const files = readFilesData();
  return files.find((f) => f.id === id) || null;
}

/** إعدادات Upstash Redis REST API للإحصائيات الدائمة على Vercel */
const SUPABASE_ONLY = process.env.MUDHAKKIR_SUPABASE_ONLY === '1';
const REDIS_REST_URL = (process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || '').replace(/\/+$/, '');
const REDIS_REST_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || '';
const STATS_REDIS_KEY = `${REDIS_KEY_PREFIX}:analytics`;
const COMMENTS_REDIS_KEY = `${REDIS_KEY_PREFIX}:comments`;
const TMP_COMMENTS_FILE = '/tmp/mudhakkir_comments.json';
const POSTS_REDIS_KEY = `${REDIS_KEY_PREFIX}:posts`;
const POST_VOTES_REDIS_KEY = `${REDIS_KEY_PREFIX}:post_votes`;
const POST_LIKES_REDIS_KEY = `${REDIS_KEY_PREFIX}:post_likes`;
const ITEM_SAVES_REDIS_KEY = `${REDIS_KEY_PREFIX}:item_saves`;
let memoryPosts = [];
let memoryPostVotes = {};
let memoryPostLikes = {};
let memoryItemSaves = {};

function hasRedisConfig() {
  return !SUPABASE_ONLY && Boolean(REDIS_REST_URL && REDIS_REST_TOKEN);
}

function normalizeStats(parsed) {
  const data = parsed && typeof parsed === 'object' ? parsed : {};
  return {
    totalVisitors: Number(data.totalVisitors) || 0,
    registeredUsers: Number(data.registeredUsers) || 0,
    knownRegisteredUsers: Array.isArray(data.knownRegisteredUsers) ? data.knownRegisteredUsers : [],
    totalReadingSeconds: Number(data.totalReadingSeconds) || 0,
    pageViews: Number(data.pageViews) || 0,
    totalDownloads: Number(data.totalDownloads) || 0,
    materialsReadCount: (data.materialsReadCount && typeof data.materialsReadCount === 'object') ? data.materialsReadCount : {},
    itemDownloads: (data.itemDownloads && typeof data.itemDownloads === 'object') ? data.itemDownloads : {},
    itemSaves: (data.itemSaves && typeof data.itemSaves === 'object') ? data.itemSaves : {},
    dailyVisits: (data.dailyVisits && typeof data.dailyVisits === 'object') ? data.dailyVisits : {},
    recentSessions: Array.isArray(data.recentSessions) ? data.recentSessions : [],
    knownVisitors: (data.knownVisitors && typeof data.knownVisitors === 'object') ? data.knownVisitors : {}
  };
}

/** قراءة بيانات إحصائيات الزوار (من Upstash Redis أو الملف المحلي) */
function readStatsData(strict = false) {
  const sourcePath = (IS_VERCEL && fs.existsSync(TMP_STATS_FILE)) ? TMP_STATS_FILE : STATS_FILE;
  try {
    if (!fs.existsSync(sourcePath)) {
      return normalizeStats(null);
    }
    const raw = fs.readFileSync(sourcePath, 'utf-8');
    return statsFromSnapshot(raw);
  } catch (err) {
    if (strict) throw err;
    console.error('Error reading local stats:', err);
    return normalizeStats(null);
  }
}

/** حفظ بيانات إحصائيات الزوار في /tmp على Vercel أو في الملف المحلي */
function writeStatsData(stats) {
  const targetPath = IS_VERCEL ? TMP_STATS_FILE : STATS_FILE;
  try {
    fs.writeFileSync(targetPath, JSON.stringify(stats, null, 2), 'utf-8');
    return true;
  } catch (err) {
    console.warn('Local stats write error:', err.message);
    return false;
  }
}

/** قراءة بصمات المعجبين من Upstash Redis (مع نسخة احتياطية في الذاكرة) */
async function readPostLikesDataAsync() {
  if (!hasRedisConfig()) {
    return (memoryPostLikes && typeof memoryPostLikes === 'object') ? memoryPostLikes : {};
  }
  try {
    const res = await fetch(REDIS_REST_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REDIS_REST_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(['GET', POST_LIKES_REDIS_KEY])
    });
    if (!res.ok) {
      throw new Error(`Redis GET post_likes failed: ${res.status}`);
    }
    const payload = await res.json();
    if (!payload || payload.result === null || payload.result === undefined) {
      return (memoryPostLikes && typeof memoryPostLikes === 'object') ? memoryPostLikes : {};
    }
    const parsed = typeof payload.result === 'string' ? JSON.parse(payload.result) : payload.result;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      memoryPostLikes = parsed;
      return parsed;
    }
    return {};
  } catch (err) {
    console.error('Redis read post_likes error:', err.message);
    return (memoryPostLikes && typeof memoryPostLikes === 'object') ? memoryPostLikes : {};
  }
}

/** حفظ بصمات المعجبين في Upstash Redis (مع نسخة احتياطية في الذاكرة) */
async function writePostLikesDataAsync(likesData) {
  const safeLikes = (likesData && typeof likesData === 'object' && !Array.isArray(likesData)) ? likesData : {};
  memoryPostLikes = safeLikes;
  if (!hasRedisConfig()) {
    return true;
  }
  try {
    const res = await fetch(REDIS_REST_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REDIS_REST_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(['SET', POST_LIKES_REDIS_KEY, JSON.stringify(safeLikes)])
    });
    if (!res.ok) {
      throw new Error(`Redis SET post_likes failed: ${res.status}`);
    }
    return true;
  } catch (err) {
    console.error('Redis write post_likes error:', err.message);
    return false;
  }
}

/** قراءة بصمات حفظ المواد من Upstash Redis (مع نسخة احتياطية في الذاكرة) */
async function readItemSavesDataAsync() {
  if (!hasRedisConfig()) {
    return (memoryItemSaves && typeof memoryItemSaves === 'object') ? memoryItemSaves : {};
  }
  try {
    const res = await fetch(REDIS_REST_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REDIS_REST_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(['GET', ITEM_SAVES_REDIS_KEY])
    });
    if (!res.ok) {
      throw new Error(`Redis GET item_saves failed: ${res.status}`);
    }
    const payload = await res.json();
    if (!payload || payload.result === null || payload.result === undefined) {
      return (memoryItemSaves && typeof memoryItemSaves === 'object') ? memoryItemSaves : {};
    }
    const parsed = typeof payload.result === 'string' ? JSON.parse(payload.result) : payload.result;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      memoryItemSaves = parsed;
      return parsed;
    }
    return {};
  } catch (err) {
    console.error('Redis read item_saves error:', err.message);
    return (memoryItemSaves && typeof memoryItemSaves === 'object') ? memoryItemSaves : {};
  }
}

/** حفظ بصمات حفظ المواد في Upstash Redis (مع نسخة احتياطية في الذاكرة) */
async function writeItemSavesDataAsync(savesData) {
  const safeSaves = (savesData && typeof savesData === 'object' && !Array.isArray(savesData)) ? savesData : {};
  memoryItemSaves = safeSaves;
  if (!hasRedisConfig()) {
    return true;
  }
  try {
    const res = await fetch(REDIS_REST_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REDIS_REST_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(['SET', ITEM_SAVES_REDIS_KEY, JSON.stringify(safeSaves)])
    });
    if (!res.ok) {
      throw new Error(`Redis SET item_saves failed: ${res.status}`);
    }
    return true;
  } catch (err) {
    console.error('Redis write item_saves error:', err.message);
    return false;
  }
}

async function analyticsCommand(command) {
  const payload = await redisJsonCommand(command);
  if (!payload || payload.error || !Object.hasOwn(payload, 'result')) {
    throw new Error('Unexpected Redis analytics response');
  }
  return payload.result;
}

let redisUnavailableUntil = 0;
let publicStatsCache = null;
let publicStatsPromise = null;
const PUBLIC_STATS_CACHE_MS = 60000;

async function redisJsonCommand(command) {
  if (SUPABASE_ONLY) throw new Error('Redis disabled in Supabase-only mode');
  if (Date.now() < redisUnavailableUntil) throw Object.assign(new Error('Upstash temporarily unavailable'), { statusCode: 503 });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(REDIS_REST_URL, {
      method: 'POST', signal: controller.signal,
      headers: { Authorization: `Bearer ${REDIS_REST_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(command)
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload || payload.error) {
      if ([401, 403, 429].includes(response.status) || /bandwidth|suspend|quota/i.test(String(payload?.error || ''))) {
        redisUnavailableUntil = Date.now() + 5 * 60000;
        console.warn('Upstash unavailable; requests paused for five minutes:', response.status);
      }
      throw Object.assign(new Error(`Upstash ${command[0]} failed: ${response.status}`), { statusCode: 503 });
    }
    return payload;
  } finally { clearTimeout(timer); }
}

function statsFromSnapshot(raw) {
  if (raw === null) return normalizeStats(null);
  if (typeof raw !== 'string') throw new Error('Unexpected analytics snapshot type');
  const data = JSON.parse(raw);
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid analytics snapshot');
  return normalizeStats(data);
}

async function readStatsDataAsync({ strict = false } = {}) {
  if ((SUPABASE_ONLY || process.env.MUDHAKKIR_ANALYTICS_STORAGE === 'supabase')) {
    if (!strict && publicStatsCache?.expires > Date.now()) return publicStatsCache.value;
    if (!strict && publicStatsPromise) return publicStatsPromise;
    const read = async () => {
      try {
        const value = withAnalyticsOpeningBalance((await readDurableAnalytics()).value);
        publicStatsCache = { value, expires: Date.now() + PUBLIC_STATS_CACHE_MS };
        return value;
      } catch (err) {
        if (strict) throw err;
        return publicStatsCache?.value || readStatsData();
      }
    };
    if (strict) return read();
    publicStatsPromise = read().finally(() => { publicStatsPromise = null; });
    return publicStatsPromise;
  }
  if (!hasRedisConfig()) {
    if (strict && IS_VERCEL) throw new Error('Persistent analytics storage is not configured');
    return readStatsData(strict);
  }
  if (!strict && publicStatsCache?.expires > Date.now()) return publicStatsCache.value;
  if (!strict && publicStatsPromise) return publicStatsPromise;
  const read = async () => {
    try {
      const value = statsFromSnapshot(await analyticsCommand(['GET', STATS_REDIS_KEY]));
      publicStatsCache = { value, expires: Date.now() + PUBLIC_STATS_CACHE_MS };
      return value;
    } catch (err) {
      if (strict) throw err;
      // An analytics outage must not break browsing, nor replace durable counts.
      if (Date.now() >= redisUnavailableUntil) console.warn('Analytics read unavailable:', err.message);
      return publicStatsCache?.value || readStatsData();
    }
  };
  if (strict) return read();
  publicStatsPromise = read().finally(() => { publicStatsPromise = null; });
  return publicStatsPromise;
}

// Compare at the primary, and return the current bytes on conflict so that a
// retry never reloads an older replica. A digest avoids resending the old JSON.
const COMMIT_STATS = `
local current = redis.call('GET', KEYS[1])
local version = current and redis.sha1hex(current) or 'missing'
if version ~= ARGV[1] then return {0, current or false} end
redis.call('SET', KEYS[1], ARGV[2])
return {1}
`;

// apply() is synchronous and may be replayed. Return false to skip a write.
async function updateStatsDataAsync(apply, snapshot) {
  if ((SUPABASE_ONLY || process.env.MUDHAKKIR_ANALYTICS_STORAGE === 'supabase')) {
    for (let attempt = 0; attempt < 8; attempt++) {
      const current = await readDurableAnalytics();
      const value = normalizeStats(current.value);
      if (apply(value) === false) return withAnalyticsOpeningBalance(value);
      if (await commitVersionedSupabaseState(analyticsStateId(), current, value)) {
        const displayed = withAnalyticsOpeningBalance(value);
        publicStatsCache = { value: displayed, expires: Date.now() + PUBLIC_STATS_CACHE_MS };
        return displayed;
      }
    }
    throw new Error('Too many concurrent analytics updates');
  }
  if (!hasRedisConfig()) {
    if (IS_VERCEL) throw new Error('Persistent analytics storage is not configured');
    const stats = readStatsData(true);
    if (apply(stats) !== false && !writeStatsData(stats)) throw new Error('Local analytics write failed');
    return stats;
  }
  let raw = snapshot === undefined ? await analyticsCommand(['GET', STATS_REDIS_KEY]) : snapshot;
  for (let attempt = 0; attempt < 8; attempt++) {
    const stats = statsFromSnapshot(raw);
    if (apply(stats) === false) return stats;
    const version = raw === null ? 'missing' : crypto.createHash('sha1').update(raw).digest('hex');
    const reply = await analyticsCommand(['EVAL', COMMIT_STATS, 1, STATS_REDIS_KEY, version, JSON.stringify(stats)]);
    if (Array.isArray(reply) && reply[0] === 1) {
      publicStatsCache = { value: stats, expires: Date.now() + PUBLIC_STATS_CACHE_MS };
      return stats;
    }
    if (!Array.isArray(reply) || reply[0] !== 0 || reply.length !== 2) throw new Error('Invalid analytics commit response');
    raw = reply[1];
  }
  throw new Error('Too many concurrent analytics updates');
}

/** قراءة بيانات التعليقات محلياً أو من /tmp على Vercel */
function readCommentsData() {
  const sourcePath = (IS_VERCEL && fs.existsSync(TMP_COMMENTS_FILE)) ? TMP_COMMENTS_FILE : COMMENTS_FILE;
  try {
    if (!fs.existsSync(sourcePath)) {
      return {};
    }
    const raw = fs.readFileSync(sourcePath, 'utf-8');
    const parsed = JSON.parse(raw);
    return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : {};
  } catch (err) {
    console.error('Error reading comments:', err);
    return {};
  }
}

/** كتابة بيانات التعليقات محلياً أو في /tmp على Vercel */
function writeCommentsData(data) {
  const safeData = (data && typeof data === 'object' && !Array.isArray(data)) ? data : {};
  if (IS_VERCEL) {
    try {
      fs.writeFileSync(TMP_COMMENTS_FILE, JSON.stringify(safeData, null, 2), 'utf-8');
      return true;
    } catch (err) {
      console.warn('Vercel /tmp comments write error:', err.message);
      return false;
    }
  }
  try {
    fs.writeFileSync(COMMENTS_FILE, JSON.stringify(safeData, null, 2), 'utf-8');
    return true;
  } catch (err) {
    console.warn('Comments write error:', err.message);
    return false;
  }
}

/** قراءة بصمات المعجبين من Upstash Redis (مع نسخة احتياطية في الذاكرة) */
async function readPostLikesDataAsync() {
  if (!hasRedisConfig()) {
    return (memoryPostLikes && typeof memoryPostLikes === 'object') ? memoryPostLikes : {};
  }
  try {
    const res = await fetch(REDIS_REST_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REDIS_REST_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(['GET', POST_LIKES_REDIS_KEY])
    });
    if (!res.ok) {
      throw new Error(`Redis GET post_likes failed: ${res.status}`);
    }
    const payload = await res.json();
    if (!payload || payload.result === null || payload.result === undefined) {
      return (memoryPostLikes && typeof memoryPostLikes === 'object') ? memoryPostLikes : {};
    }
    const parsed = typeof payload.result === 'string' ? JSON.parse(payload.result) : payload.result;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      memoryPostLikes = parsed;
      return parsed;
    }
    return {};
  } catch (err) {
    console.error('Redis read post_likes error:', err.message);
    return (memoryPostLikes && typeof memoryPostLikes === 'object') ? memoryPostLikes : {};
  }
}

/** حفظ بصمات المعجبين في Upstash Redis (مع نسخة احتياطية في الذاكرة) */
async function writePostLikesDataAsync(likesData) {
  const safeLikes = (likesData && typeof likesData === 'object' && !Array.isArray(likesData)) ? likesData : {};
  memoryPostLikes = safeLikes;
  if (!hasRedisConfig()) {
    return true;
  }
  try {
    const res = await fetch(REDIS_REST_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REDIS_REST_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(['SET', POST_LIKES_REDIS_KEY, JSON.stringify(safeLikes)])
    });
    if (!res.ok) {
      throw new Error(`Redis SET post_likes failed: ${res.status}`);
    }
    return true;
  } catch (err) {
    console.error('Redis write post_likes error:', err.message);
    return false;
  }
}

/** قراءة بصمات حفظ المواد من Upstash Redis (مع نسخة احتياطية في الذاكرة) */
async function readItemSavesDataAsync() {
  if (!hasRedisConfig()) {
    return (memoryItemSaves && typeof memoryItemSaves === 'object') ? memoryItemSaves : {};
  }
  try {
    const res = await fetch(REDIS_REST_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REDIS_REST_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(['GET', ITEM_SAVES_REDIS_KEY])
    });
    if (!res.ok) {
      throw new Error(`Redis GET item_saves failed: ${res.status}`);
    }
    const payload = await res.json();
    if (!payload || payload.result === null || payload.result === undefined) {
      return (memoryItemSaves && typeof memoryItemSaves === 'object') ? memoryItemSaves : {};
    }
    const parsed = typeof payload.result === 'string' ? JSON.parse(payload.result) : payload.result;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      memoryItemSaves = parsed;
      return parsed;
    }
    return {};
  } catch (err) {
    console.error('Redis read item_saves error:', err.message);
    return (memoryItemSaves && typeof memoryItemSaves === 'object') ? memoryItemSaves : {};
  }
}

/** حفظ بصمات حفظ المواد في Upstash Redis (مع نسخة احتياطية في الذاكرة) */
async function writeItemSavesDataAsync(savesData) {
  const safeSaves = (savesData && typeof savesData === 'object' && !Array.isArray(savesData)) ? savesData : {};
  memoryItemSaves = safeSaves;
  if (!hasRedisConfig()) {
    return true;
  }
  try {
    const res = await fetch(REDIS_REST_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REDIS_REST_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(['SET', ITEM_SAVES_REDIS_KEY, JSON.stringify(safeSaves)])
    });
    if (!res.ok) {
      throw new Error(`Redis SET item_saves failed: ${res.status}`);
    }
    return true;
  } catch (err) {
    console.error('Redis write item_saves error:', err.message);
    return false;
  }
}

/** قراءة بيانات التعليقات من Upstash Redis (مع الرجوع للملف المحلي عند عدم تهيئة Redis) */
async function readCommentsDataAsync() {
  if (!hasRedisConfig()) {
    return readCommentsData();
  }
  try {
    const res = await fetch(REDIS_REST_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REDIS_REST_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(['GET', COMMENTS_REDIS_KEY])
    });
    if (!res.ok) {
      throw new Error(`Redis GET comments failed: ${res.status}`);
    }
    const payload = await res.json();
    if (!payload || payload.result === null || payload.result === undefined) {
      return readCommentsData();
    }
    const parsed = typeof payload.result === 'string' ? JSON.parse(payload.result) : payload.result;
    return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : {};
  } catch (err) {
    console.error('Redis read comments error:', err.message);
    return readCommentsData();
  }
}

/** حفظ بيانات التعليقات في Upstash Redis (مع نسخة احتياطية محلية) */
async function writeCommentsDataAsync(data) {
  const safeData = (data && typeof data === 'object' && !Array.isArray(data)) ? data : {};
  if (!hasRedisConfig()) {
    return writeCommentsData(safeData);
  }
  try {
    const res = await fetch(REDIS_REST_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REDIS_REST_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(['SET', COMMENTS_REDIS_KEY, JSON.stringify(safeData)])
    });
    if (!res.ok) {
      throw new Error(`Redis SET comments failed: ${res.status}`);
    }
    if (!IS_VERCEL) {
      writeCommentsData(safeData);
    }
    return true;
  } catch (err) {
    console.error('Redis write comments error:', err.message);
    return writeCommentsData(safeData);
  }
}

// Comments are stored as one document. Compare versions before writing so two
// simultaneous submissions or deletions cannot overwrite each other.
async function readCommentsSnapshot() {
  if (isHybridStorageEnabled()) {
    if (!hasSupabaseStorageConfig()) throw new Error('Supabase comments storage unavailable');
    const query = new URLSearchParams({ key: `eq.${scopedStateId('comments')}`, select: 'value,updated_at' });
    const response = await fetch(`${SUPABASE_REST_URL}/rest/v1/${SUPABASE_STATE_TABLE}?${query}`, {
      headers: getSupabaseRequestHeaders({ Accept: 'application/json' })
    });
    if (!response.ok) throw new Error(`Supabase comments read failed: ${response.status}`);
    const rows = await response.json();
    if (!Array.isArray(rows) || rows.length > 1) throw new Error('Invalid comments snapshot');
    if (rows.length) {
      if (!Number.isFinite(Date.parse(rows[0].updated_at))) throw new Error('Invalid comments version');
      return { value: validateCommentsSnapshot(rows[0].value), version: rows[0].updated_at };
    }
    const legacy = await readUpstashJsonValue(COMMENTS_REDIS_KEY);
    return { value: legacy.found ? validateCommentsSnapshot(legacy.value) : {}, version: null };
  }
  if (hasRedisConfig()) {
    const raw = await analyticsCommand(['GET', COMMENTS_REDIS_KEY]);
    return { value: raw === null ? {} : validateCommentsSnapshot(JSON.parse(raw)), raw };
  }
  if (IS_VERCEL) throw new Error('Persistent comments storage unavailable');
  return { value: validateCommentsSnapshot(readCommentsData()), local: true };
}

function validateCommentsSnapshot(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.values(value).some(list => !Array.isArray(list))) {
    throw new Error('Invalid comments data');
  }
  return value;
}

async function mutateComments(apply) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const snapshot = await readCommentsSnapshot();
    const value = validateCommentsSnapshot(snapshot.value);
    if (apply(value) === false) return false;
    if (snapshot.local) {
      if (!writeCommentsData(value)) throw new Error('Local comments write failed');
      return true;
    }
    if (isHybridStorageEnabled()) {
      const version = await commitVersionedSupabaseState('comments', snapshot, value);
      if (version) {
        if (hasRedisConfig()) {
          try {
            await analyticsCommand(['EVAL', REFRESH_SAVES_COPY, 3, `${REDIS_KEY_PREFIX}:comments-copy-version`,
              COMMENTS_REDIS_KEY, HYBRID_CACHE_PREFIX + 'comments', String(Date.parse(version)),
              JSON.stringify(value), JSON.stringify(value), String(HYBRID_CACHE_TTL_SECONDS)]);
          } catch (err) { console.warn('Comments copy refresh failed:', err.message); }
        }
        return true;
      }
    } else {
      const version = snapshot.raw === null ? 'missing' : crypto.createHash('sha1').update(snapshot.raw).digest('hex');
      const result = await analyticsCommand(['EVAL', COMMIT_STATS, 1, COMMENTS_REDIS_KEY, version, JSON.stringify(value)]);
      if (Array.isArray(result) && result[0] === 1) return true;
      if (!Array.isArray(result) || result[0] !== 0) throw new Error('Invalid comments commit result');
    }
  }
  throw new Error('Too many concurrent comments updates');
}

/** قراءة المنشورات من Upstash Redis (مع نسخة احتياطية في الذاكرة) */
async function readPostsDataAsync() {
  if (!hasRedisConfig()) {
    return Array.isArray(memoryPosts) ? memoryPosts : [];
  }
  try {
    const res = await fetch(REDIS_REST_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REDIS_REST_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(['GET', POSTS_REDIS_KEY])
    });
    if (!res.ok) {
      throw new Error(`Redis GET posts failed: ${res.status}`);
    }
    const payload = await res.json();
    if (!payload || payload.result === null || payload.result === undefined) {
      return Array.isArray(memoryPosts) ? memoryPosts : [];
    }
    const parsed = typeof payload.result === 'string' ? JSON.parse(payload.result) : payload.result;
    if (Array.isArray(parsed)) {
      memoryPosts = parsed;
      return parsed;
    }
    return [];
  } catch (err) {
    console.error('Redis read posts error:', err.message);
    return Array.isArray(memoryPosts) ? memoryPosts : [];
  }
}

/** حفظ المنشورات في Upstash Redis (مع نسخة احتياطية في الذاكرة) */
async function writePostsDataAsync(posts) {
  const safePosts = Array.isArray(posts) ? posts : [];
  memoryPosts = safePosts;
  if (!hasRedisConfig()) {
    return true;
  }
  try {
    const res = await fetch(REDIS_REST_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REDIS_REST_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(['SET', POSTS_REDIS_KEY, JSON.stringify(safePosts)])
    });
    if (!res.ok) {
      throw new Error(`Redis SET posts failed: ${res.status}`);
    }
    return true;
  } catch (err) {
    console.error('Redis write posts error:', err.message);
    return false;
  }
}

/** قراءة بصمات المعجبين من Upstash Redis (مع نسخة احتياطية في الذاكرة) */
async function readPostLikesDataAsync() {
  if (!hasRedisConfig()) {
    return (memoryPostLikes && typeof memoryPostLikes === 'object') ? memoryPostLikes : {};
  }
  try {
    const res = await fetch(REDIS_REST_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REDIS_REST_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(['GET', POST_LIKES_REDIS_KEY])
    });
    if (!res.ok) {
      throw new Error(`Redis GET post_likes failed: ${res.status}`);
    }
    const payload = await res.json();
    if (!payload || payload.result === null || payload.result === undefined) {
      return (memoryPostLikes && typeof memoryPostLikes === 'object') ? memoryPostLikes : {};
    }
    const parsed = typeof payload.result === 'string' ? JSON.parse(payload.result) : payload.result;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      memoryPostLikes = parsed;
      return parsed;
    }
    return {};
  } catch (err) {
    console.error('Redis read post_likes error:', err.message);
    return (memoryPostLikes && typeof memoryPostLikes === 'object') ? memoryPostLikes : {};
  }
}

/** حفظ بصمات المعجبين في Upstash Redis (مع نسخة احتياطية في الذاكرة) */
async function writePostLikesDataAsync(likesData) {
  const safeLikes = (likesData && typeof likesData === 'object' && !Array.isArray(likesData)) ? likesData : {};
  memoryPostLikes = safeLikes;
  if (!hasRedisConfig()) {
    return true;
  }
  try {
    const res = await fetch(REDIS_REST_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REDIS_REST_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(['SET', POST_LIKES_REDIS_KEY, JSON.stringify(safeLikes)])
    });
    if (!res.ok) {
      throw new Error(`Redis SET post_likes failed: ${res.status}`);
    }
    return true;
  } catch (err) {
    console.error('Redis write post_likes error:', err.message);
    return false;
  }
}

/** قراءة بصمات حفظ المواد من Upstash Redis (مع نسخة احتياطية في الذاكرة) */
async function readItemSavesDataAsync() {
  if (!hasRedisConfig()) {
    return (memoryItemSaves && typeof memoryItemSaves === 'object') ? memoryItemSaves : {};
  }
  try {
    const res = await fetch(REDIS_REST_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REDIS_REST_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(['GET', ITEM_SAVES_REDIS_KEY])
    });
    if (!res.ok) {
      throw new Error(`Redis GET item_saves failed: ${res.status}`);
    }
    const payload = await res.json();
    if (!payload || payload.result === null || payload.result === undefined) {
      return (memoryItemSaves && typeof memoryItemSaves === 'object') ? memoryItemSaves : {};
    }
    const parsed = typeof payload.result === 'string' ? JSON.parse(payload.result) : payload.result;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      memoryItemSaves = parsed;
      return parsed;
    }
    return {};
  } catch (err) {
    console.error('Redis read item_saves error:', err.message);
    return (memoryItemSaves && typeof memoryItemSaves === 'object') ? memoryItemSaves : {};
  }
}

/** حفظ بصمات حفظ المواد في Upstash Redis (مع نسخة احتياطية في الذاكرة) */
async function writeItemSavesDataAsync(savesData) {
  const safeSaves = (savesData && typeof savesData === 'object' && !Array.isArray(savesData)) ? savesData : {};
  memoryItemSaves = safeSaves;
  if (!hasRedisConfig()) {
    return true;
  }
  try {
    const res = await fetch(REDIS_REST_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REDIS_REST_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(['SET', ITEM_SAVES_REDIS_KEY, JSON.stringify(safeSaves)])
    });
    if (!res.ok) {
      throw new Error(`Redis SET item_saves failed: ${res.status}`);
    }
    return true;
  } catch (err) {
    console.error('Redis write item_saves error:', err.message);
    return false;
  }
}

/** قراءة بصمات المصوّتين من Upstash Redis (مع نسخة احتياطية في الذاكرة) */
async function readPostVotesDataAsync() {
  if (!hasRedisConfig()) {
    return (memoryPostVotes && typeof memoryPostVotes === 'object') ? memoryPostVotes : {};
  }
  try {
    const res = await fetch(REDIS_REST_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REDIS_REST_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(['GET', POST_VOTES_REDIS_KEY])
    });
    if (!res.ok) {
      throw new Error(`Redis GET post_votes failed: ${res.status}`);
    }
    const payload = await res.json();
    if (!payload || payload.result === null || payload.result === undefined) {
      return (memoryPostVotes && typeof memoryPostVotes === 'object') ? memoryPostVotes : {};
    }
    const parsed = typeof payload.result === 'string' ? JSON.parse(payload.result) : payload.result;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      memoryPostVotes = parsed;
      return parsed;
    }
    return {};
  } catch (err) {
    console.error('Redis read post_votes error:', err.message);
    return (memoryPostVotes && typeof memoryPostVotes === 'object') ? memoryPostVotes : {};
  }
}

/** حفظ بصمات المصوّتين في Upstash Redis (مع نسخة احتياطية في الذاكرة) */
async function writePostVotesDataAsync(votesData) {
  const safeVotes = (votesData && typeof votesData === 'object' && !Array.isArray(votesData)) ? votesData : {};
  memoryPostVotes = safeVotes;
  if (!hasRedisConfig()) {
    return true;
  }
  try {
    const res = await fetch(REDIS_REST_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REDIS_REST_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(['SET', POST_VOTES_REDIS_KEY, JSON.stringify(safeVotes)])
    });
    if (!res.ok) {
      throw new Error(`Redis SET post_votes failed: ${res.status}`);
    }
    return true;
  } catch (err) {
    console.error('Redis write post_votes error:', err.message);
    return false;
  }
}

/** قراءة بصمات المعجبين من Upstash Redis (مع نسخة احتياطية في الذاكرة) */
async function readPostLikesDataAsync() {
  if (!hasRedisConfig()) {
    return (memoryPostLikes && typeof memoryPostLikes === 'object') ? memoryPostLikes : {};
  }
  try {
    const res = await fetch(REDIS_REST_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REDIS_REST_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(['GET', POST_LIKES_REDIS_KEY])
    });
    if (!res.ok) {
      throw new Error(`Redis GET post_likes failed: ${res.status}`);
    }
    const payload = await res.json();
    if (!payload || payload.result === null || payload.result === undefined) {
      return (memoryPostLikes && typeof memoryPostLikes === 'object') ? memoryPostLikes : {};
    }
    const parsed = typeof payload.result === 'string' ? JSON.parse(payload.result) : payload.result;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      memoryPostLikes = parsed;
      return parsed;
    }
    return {};
  } catch (err) {
    console.error('Redis read post_likes error:', err.message);
    return (memoryPostLikes && typeof memoryPostLikes === 'object') ? memoryPostLikes : {};
  }
}

/** حفظ بصمات المعجبين في Upstash Redis (مع نسخة احتياطية في الذاكرة) */
async function writePostLikesDataAsync(likesData) {
  const safeLikes = (likesData && typeof likesData === 'object' && !Array.isArray(likesData)) ? likesData : {};
  memoryPostLikes = safeLikes;
  if (!hasRedisConfig()) {
    return true;
  }
  try {
    const res = await fetch(REDIS_REST_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REDIS_REST_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(['SET', POST_LIKES_REDIS_KEY, JSON.stringify(safeLikes)])
    });
    if (!res.ok) {
      throw new Error(`Redis SET post_likes failed: ${res.status}`);
    }
    return true;
  } catch (err) {
    console.error('Redis write post_likes error:', err.message);
    return false;
  }
}

/** قراءة بصمات حفظ المواد من Upstash Redis (مع نسخة احتياطية في الذاكرة) */
async function readItemSavesDataAsync() {
  if (!hasRedisConfig()) {
    return (memoryItemSaves && typeof memoryItemSaves === 'object') ? memoryItemSaves : {};
  }
  try {
    const res = await fetch(REDIS_REST_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REDIS_REST_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(['GET', ITEM_SAVES_REDIS_KEY])
    });
    if (!res.ok) {
      throw new Error(`Redis GET item_saves failed: ${res.status}`);
    }
    const payload = await res.json();
    if (!payload || payload.result === null || payload.result === undefined) {
      return (memoryItemSaves && typeof memoryItemSaves === 'object') ? memoryItemSaves : {};
    }
    const parsed = typeof payload.result === 'string' ? JSON.parse(payload.result) : payload.result;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      memoryItemSaves = parsed;
      return parsed;
    }
    return {};
  } catch (err) {
    console.error('Redis read item_saves error:', err.message);
    return (memoryItemSaves && typeof memoryItemSaves === 'object') ? memoryItemSaves : {};
  }
}

/** حفظ بصمات حفظ المواد في Upstash Redis (مع نسخة احتياطية في الذاكرة) */
async function writeItemSavesDataAsync(savesData) {
  const safeSaves = (savesData && typeof savesData === 'object' && !Array.isArray(savesData)) ? savesData : {};
  memoryItemSaves = safeSaves;
  if (!hasRedisConfig()) {
    return true;
  }
  try {
    const res = await fetch(REDIS_REST_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REDIS_REST_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(['SET', ITEM_SAVES_REDIS_KEY, JSON.stringify(safeSaves)])
    });
    if (!res.ok) {
      throw new Error(`Redis SET item_saves failed: ${res.status}`);
    }
    return true;
  } catch (err) {
    console.error('Redis write item_saves error:', err.message);
    return false;
  }
}

/** قراءة إعدادات المدير وبيانات الدخول التلقائي */
function readAdminConfig() {
  try {
    if (fs.existsSync(ADMIN_CONFIG_FILE)) {
      const raw = fs.readFileSync(ADMIN_CONFIG_FILE, 'utf-8');
      return JSON.parse(raw);
    }
  } catch (err) {
    console.error('Error reading admin config:', err);
  }
  return { adminEmail: '' };
}

/** حفظ إعدادات المدير */
function writeAdminConfig(cfg) {
  try {
    fs.writeFileSync(ADMIN_CONFIG_FILE, JSON.stringify(cfg, null, 2), 'utf-8');
    return true;
  } catch (err) {
    console.error('Error writing admin config:', err);
    return false;
  }
}

/** قراءة بصمات المعجبين من Upstash Redis (مع نسخة احتياطية في الذاكرة) */
async function readPostLikesDataAsync() {
  if (!hasRedisConfig()) {
    return (memoryPostLikes && typeof memoryPostLikes === 'object') ? memoryPostLikes : {};
  }
  try {
    const res = await fetch(REDIS_REST_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REDIS_REST_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(['GET', POST_LIKES_REDIS_KEY])
    });
    if (!res.ok) {
      throw new Error(`Redis GET post_likes failed: ${res.status}`);
    }
    const payload = await res.json();
    if (!payload || payload.result === null || payload.result === undefined) {
      return (memoryPostLikes && typeof memoryPostLikes === 'object') ? memoryPostLikes : {};
    }
    const parsed = typeof payload.result === 'string' ? JSON.parse(payload.result) : payload.result;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      memoryPostLikes = parsed;
      return parsed;
    }
    return {};
  } catch (err) {
    console.error('Redis read post_likes error:', err.message);
    return (memoryPostLikes && typeof memoryPostLikes === 'object') ? memoryPostLikes : {};
  }
}

/** حفظ بصمات المعجبين في Upstash Redis (مع نسخة احتياطية في الذاكرة) */
async function writePostLikesDataAsync(likesData) {
  const safeLikes = (likesData && typeof likesData === 'object' && !Array.isArray(likesData)) ? likesData : {};
  memoryPostLikes = safeLikes;
  if (!hasRedisConfig()) {
    return true;
  }
  try {
    const res = await fetch(REDIS_REST_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REDIS_REST_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(['SET', POST_LIKES_REDIS_KEY, JSON.stringify(safeLikes)])
    });
    if (!res.ok) {
      throw new Error(`Redis SET post_likes failed: ${res.status}`);
    }
    return true;
  } catch (err) {
    console.error('Redis write post_likes error:', err.message);
    return false;
  }
}

/** قراءة بصمات حفظ المواد من Upstash Redis (مع نسخة احتياطية في الذاكرة) */
async function readItemSavesDataAsync() {
  if (!hasRedisConfig()) {
    return (memoryItemSaves && typeof memoryItemSaves === 'object') ? memoryItemSaves : {};
  }
  try {
    const res = await fetch(REDIS_REST_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REDIS_REST_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(['GET', ITEM_SAVES_REDIS_KEY])
    });
    if (!res.ok) {
      throw new Error(`Redis GET item_saves failed: ${res.status}`);
    }
    const payload = await res.json();
    if (!payload || payload.result === null || payload.result === undefined) {
      return (memoryItemSaves && typeof memoryItemSaves === 'object') ? memoryItemSaves : {};
    }
    const parsed = typeof payload.result === 'string' ? JSON.parse(payload.result) : payload.result;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      memoryItemSaves = parsed;
      return parsed;
    }
    return {};
  } catch (err) {
    console.error('Redis read item_saves error:', err.message);
    return (memoryItemSaves && typeof memoryItemSaves === 'object') ? memoryItemSaves : {};
  }
}

/** حفظ بصمات حفظ المواد في Upstash Redis (مع نسخة احتياطية في الذاكرة) */
async function writeItemSavesDataAsync(savesData) {
  const safeSaves = (savesData && typeof savesData === 'object' && !Array.isArray(savesData)) ? savesData : {};
  memoryItemSaves = safeSaves;
  if (!hasRedisConfig()) {
    return true;
  }
  try {
    const res = await fetch(REDIS_REST_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REDIS_REST_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(['SET', ITEM_SAVES_REDIS_KEY, JSON.stringify(safeSaves)])
    });
    if (!res.ok) {
      throw new Error(`Redis SET item_saves failed: ${res.status}`);
    }
    return true;
  } catch (err) {
    console.error('Redis write item_saves error:', err.message);
    return false;
  }
}

/** قراءة إعدادات GitHub للنشر التلقائي (الأولوية القصوى لمتغيرات البيئة في Vercel) */
function readGitHubConfig() {
  const envToken = (process.env.GITHUB_TOKEN || '').trim();
  const envOwner = (process.env.GITHUB_OWNER || '').trim();
  const envRepo = (process.env.GITHUB_REPO || '').trim();
  const envBranch = (process.env.GITHUB_BRANCH || '').trim();

  if (envToken && envOwner && envRepo) {
    return {
      owner: envOwner,
      repo: envRepo,
      token: envToken,
      branch: envBranch || 'main',
      source: 'env'
    };
  }

  try {
    if (fs.existsSync(GITHUB_CONFIG_FILE)) {
      const raw = fs.readFileSync(GITHUB_CONFIG_FILE, 'utf-8');
      const parsed = JSON.parse(raw) || {};
      return {
        owner: (envOwner || parsed.owner || '').trim(),
        repo: (envRepo || parsed.repo || '').trim(),
        token: (envToken || parsed.token || '').trim(),
        branch: (envBranch || parsed.branch || 'main').trim(),
        source: 'file'
      };
    }
  } catch (err) {
    console.error('Error reading github config:', err);
  }
  return {
    owner: envOwner,
    repo: envRepo,
    token: envToken,
    branch: envBranch || 'main',
    source: (envToken || envOwner || envRepo) ? 'env' : 'none'
  };
}

/** حفظ إعدادات GitHub للنشر التلقائي الدائم */
function writeGitHubConfig(cfg) {
  try {
    fs.writeFileSync(GITHUB_CONFIG_FILE, JSON.stringify(cfg, null, 2), 'utf-8');
    return true;
  } catch (err) {
    console.error('Error writing github config:', err);
    return false;
  }
}

/** قراءة بصمات المعجبين من Upstash Redis (مع نسخة احتياطية في الذاكرة) */
async function readPostLikesDataAsync() {
  if (!hasRedisConfig()) {
    return (memoryPostLikes && typeof memoryPostLikes === 'object') ? memoryPostLikes : {};
  }
  try {
    const res = await fetch(REDIS_REST_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REDIS_REST_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(['GET', POST_LIKES_REDIS_KEY])
    });
    if (!res.ok) {
      throw new Error(`Redis GET post_likes failed: ${res.status}`);
    }
    const payload = await res.json();
    if (!payload || payload.result === null || payload.result === undefined) {
      return (memoryPostLikes && typeof memoryPostLikes === 'object') ? memoryPostLikes : {};
    }
    const parsed = typeof payload.result === 'string' ? JSON.parse(payload.result) : payload.result;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      memoryPostLikes = parsed;
      return parsed;
    }
    return {};
  } catch (err) {
    console.error('Redis read post_likes error:', err.message);
    return (memoryPostLikes && typeof memoryPostLikes === 'object') ? memoryPostLikes : {};
  }
}

/** حفظ بصمات المعجبين في Upstash Redis (مع نسخة احتياطية في الذاكرة) */
async function writePostLikesDataAsync(likesData) {
  const safeLikes = (likesData && typeof likesData === 'object' && !Array.isArray(likesData)) ? likesData : {};
  memoryPostLikes = safeLikes;
  if (!hasRedisConfig()) {
    return true;
  }
  try {
    const res = await fetch(REDIS_REST_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REDIS_REST_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(['SET', POST_LIKES_REDIS_KEY, JSON.stringify(safeLikes)])
    });
    if (!res.ok) {
      throw new Error(`Redis SET post_likes failed: ${res.status}`);
    }
    return true;
  } catch (err) {
    console.error('Redis write post_likes error:', err.message);
    return false;
  }
}

/** قراءة بصمات حفظ المواد من Upstash Redis (مع نسخة احتياطية في الذاكرة) */
async function readItemSavesDataAsync() {
  if (!hasRedisConfig()) {
    return (memoryItemSaves && typeof memoryItemSaves === 'object') ? memoryItemSaves : {};
  }
  try {
    const res = await fetch(REDIS_REST_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REDIS_REST_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(['GET', ITEM_SAVES_REDIS_KEY])
    });
    if (!res.ok) {
      throw new Error(`Redis GET item_saves failed: ${res.status}`);
    }
    const payload = await res.json();
    if (!payload || payload.result === null || payload.result === undefined) {
      return (memoryItemSaves && typeof memoryItemSaves === 'object') ? memoryItemSaves : {};
    }
    const parsed = typeof payload.result === 'string' ? JSON.parse(payload.result) : payload.result;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      memoryItemSaves = parsed;
      return parsed;
    }
    return {};
  } catch (err) {
    console.error('Redis read item_saves error:', err.message);
    return (memoryItemSaves && typeof memoryItemSaves === 'object') ? memoryItemSaves : {};
  }
}

/** حفظ بصمات حفظ المواد في Upstash Redis (مع نسخة احتياطية في الذاكرة) */
async function writeItemSavesDataAsync(savesData) {
  const safeSaves = (savesData && typeof savesData === 'object' && !Array.isArray(savesData)) ? savesData : {};
  memoryItemSaves = safeSaves;
  if (!hasRedisConfig()) {
    return true;
  }
  try {
    const res = await fetch(REDIS_REST_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REDIS_REST_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(['SET', ITEM_SAVES_REDIS_KEY, JSON.stringify(safeSaves)])
    });
    if (!res.ok) {
      throw new Error(`Redis SET item_saves failed: ${res.status}`);
    }
    return true;
  } catch (err) {
    console.error('Redis write item_saves error:', err.message);
    return false;
  }
}

/** مقارنة نصين بأسلوب آمن ضد هجمات التوقيت */
function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

/** إنشاء توكن جلسة مشفّر وموقّع للمدير (صالح 12 ساعة) */
function createAdminToken() {
  const payload = Buffer.from(JSON.stringify({
    role: 'admin',
    exp: Date.now() + 12 * 60 * 60 * 1000
  })).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

/** التحقق من صحة توكن جلسة المدير */
function verifyAdminToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return false;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return false;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  if (!safeEqual(sig, expectedSig)) return false;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return data && data.role === 'admin' && typeof data.exp === 'number' && data.exp > Date.now();
  } catch {
    return false;
  }
}

/** قراءة بصمات المعجبين من Upstash Redis (مع نسخة احتياطية في الذاكرة) */
async function readPostLikesDataAsync() {
  if (!hasRedisConfig()) {
    return (memoryPostLikes && typeof memoryPostLikes === 'object') ? memoryPostLikes : {};
  }
  try {
    const res = await fetch(REDIS_REST_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REDIS_REST_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(['GET', POST_LIKES_REDIS_KEY])
    });
    if (!res.ok) {
      throw new Error(`Redis GET post_likes failed: ${res.status}`);
    }
    const payload = await res.json();
    if (!payload || payload.result === null || payload.result === undefined) {
      return (memoryPostLikes && typeof memoryPostLikes === 'object') ? memoryPostLikes : {};
    }
    const parsed = typeof payload.result === 'string' ? JSON.parse(payload.result) : payload.result;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      memoryPostLikes = parsed;
      return parsed;
    }
    return {};
  } catch (err) {
    console.error('Redis read post_likes error:', err.message);
    return (memoryPostLikes && typeof memoryPostLikes === 'object') ? memoryPostLikes : {};
  }
}

/** حفظ بصمات المعجبين في Upstash Redis (مع نسخة احتياطية في الذاكرة) */
async function writePostLikesDataAsync(likesData) {
  const safeLikes = (likesData && typeof likesData === 'object' && !Array.isArray(likesData)) ? likesData : {};
  memoryPostLikes = safeLikes;
  if (!hasRedisConfig()) {
    return true;
  }
  try {
    const res = await fetch(REDIS_REST_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REDIS_REST_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(['SET', POST_LIKES_REDIS_KEY, JSON.stringify(safeLikes)])
    });
    if (!res.ok) {
      throw new Error(`Redis SET post_likes failed: ${res.status}`);
    }
    return true;
  } catch (err) {
    console.error('Redis write post_likes error:', err.message);
    return false;
  }
}

/** قراءة بصمات حفظ المواد من Upstash Redis (مع نسخة احتياطية في الذاكرة) */
async function readItemSavesDataAsync() {
  if (!hasRedisConfig()) {
    return (memoryItemSaves && typeof memoryItemSaves === 'object') ? memoryItemSaves : {};
  }
  try {
    const res = await fetch(REDIS_REST_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REDIS_REST_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(['GET', ITEM_SAVES_REDIS_KEY])
    });
    if (!res.ok) {
      throw new Error(`Redis GET item_saves failed: ${res.status}`);
    }
    const payload = await res.json();
    if (!payload || payload.result === null || payload.result === undefined) {
      return (memoryItemSaves && typeof memoryItemSaves === 'object') ? memoryItemSaves : {};
    }
    const parsed = typeof payload.result === 'string' ? JSON.parse(payload.result) : payload.result;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      memoryItemSaves = parsed;
      return parsed;
    }
    return {};
  } catch (err) {
    console.error('Redis read item_saves error:', err.message);
    return (memoryItemSaves && typeof memoryItemSaves === 'object') ? memoryItemSaves : {};
  }
}

/** حفظ بصمات حفظ المواد في Upstash Redis (مع نسخة احتياطية في الذاكرة) */
async function writeItemSavesDataAsync(savesData) {
  const safeSaves = (savesData && typeof savesData === 'object' && !Array.isArray(savesData)) ? savesData : {};
  memoryItemSaves = safeSaves;
  if (!hasRedisConfig()) {
    return true;
  }
  try {
    const res = await fetch(REDIS_REST_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REDIS_REST_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(['SET', ITEM_SAVES_REDIS_KEY, JSON.stringify(safeSaves)])
    });
    if (!res.ok) {
      throw new Error(`Redis SET item_saves failed: ${res.status}`);
    }
    return true;
  } catch (err) {
    console.error('Redis write item_saves error:', err.message);
    return false;
  }
}


/* Hybrid persistence: Supabase is durable storage; Upstash remains cache and rollback copy. */
const SUPABASE_REST_URL = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const SUPABASE_SERVER_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || '';
const SUPABASE_STATE_TABLE = 'mudhakkir_state';
const HYBRID_CACHE_TTL_SECONDS = 15;
const HYBRID_CACHE_PREFIX = `${REDIS_KEY_PREFIX}:cache:state:`;
const MUDHAKKIR_STORAGE_MODE = SUPABASE_ONLY ? 'supabase' : String(process.env.MUDHAKKIR_STORAGE_MODE || 'redis').trim().toLowerCase();
const STORAGE_MIGRATION_ITEMS = [
  { id: 'comments', redisKey: COMMENTS_REDIS_KEY },
  { id: 'posts', redisKey: POSTS_REDIS_KEY },
  { id: 'post_votes', redisKey: POST_VOTES_REDIS_KEY },
  { id: 'post_likes', redisKey: POST_LIKES_REDIS_KEY },
  { id: 'item_saves', redisKey: ITEM_SAVES_REDIS_KEY }
];

function isHybridStorageEnabled() { return SUPABASE_ONLY || MUDHAKKIR_STORAGE_MODE === 'hybrid'; }
function hasSupabaseStorageConfig() { return Boolean(SUPABASE_REST_URL && SUPABASE_SERVER_KEY); }

function analyticsPeriodStart() {
  const date = process.env.MUDHAKKIR_ANALYTICS_PERIOD_START || '';
  if (!date) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) throw new Error('Invalid analytics period');
  return date;
}
function analyticsStateId() {
  const date = analyticsPeriodStart();
  return date ? 'analytics:period:' + date : 'analytics';
}
function withAnalyticsOpeningBalance(stats) {
  const configured = process.env.MUDHAKKIR_ANALYTICS_OPENING_BALANCE;
  if (!configured) return stats;
  const balance = JSON.parse(configured);
  if (!balance || ![balance.visitors, balance.pageViews, balance.readingSeconds].every(n => Number.isSafeInteger(n) && n >= 0)) {
    throw new Error('Invalid analytics opening balance');
  }
  const materialViews = balance.materialViews === undefined ? {} : balance.materialViews;
  if (!materialViews || typeof materialViews !== 'object' || Array.isArray(materialViews)) {
    throw new Error('Invalid material view opening balance');
  }
  const materialsReadCount = { ...stats.materialsReadCount };
  for (const [id, views] of Object.entries(materialViews)) {
    if (!Number.isSafeInteger(views) || views < 0 || !/^[a-zA-Z0-9_-]{1,120}$/.test(id)) {
      throw new Error('Invalid material view opening balance');
    }
    const material = getMaterialById(id);
    // Keep balances for removed materials in configuration without listing them.
    if (!material) continue;
    materialsReadCount[id] = {
      ...materialsReadCount[id],
      title: material.title,
      views: (Number(materialsReadCount[id]?.views) || 0) + views
    };
  }
  // Keep new events in the existing durable period. The historical balance is
  // a persistent configuration, added once to each result, never to stored events.
  return {
    ...stats,
    totalVisitors: stats.totalVisitors + balance.visitors,
    pageViews: stats.pageViews + balance.pageViews,
    totalReadingSeconds: stats.totalReadingSeconds + balance.readingSeconds,
    materialsReadCount,
    openingBalance: { ...balance, source: 'owner-provided' }
  };
}
async function readDurableAnalytics(attempt = 0) {
  if (attempt >= 4) throw new Error('Analytics migration conflict');
  if (!hasSupabaseStorageConfig()) throw new Error('Supabase analytics is not configured');
  const query = new URLSearchParams({ key: `eq.${scopedStateId(analyticsStateId())}`, select: 'value,updated_at' });
  const response = await fetch(`${SUPABASE_REST_URL}/rest/v1/${SUPABASE_STATE_TABLE}?${query}`, {
    headers: getSupabaseRequestHeaders({ Accept: 'application/json' })
  });
  if (!response.ok) throw new Error(`Supabase analytics read failed: ${response.status}`);
  const rows = await response.json();
  if (!Array.isArray(rows) || rows.length > 1) throw new Error('Invalid analytics state');
  if (rows.length) {
    if (!Number.isFinite(Date.parse(rows[0].updated_at))) throw new Error('Invalid analytics version');
    return { value: statsFromSnapshot(JSON.stringify(rows[0].value)), version: rows[0].updated_at };
  }
  // A missing durable row is seeded only from a successful Redis read.
  // Never replace inaccessible historical data with zeroes or a local fallback.
  if (SUPABASE_ONLY && !analyticsPeriodStart()) throw new Error('Missing durable analytics history');
  const legacy = analyticsPeriodStart() ? normalizeStats(null) : statsFromSnapshot(await analyticsCommand(['GET', STATS_REDIS_KEY]));
  await commitVersionedSupabaseState(analyticsStateId(), { version: null }, legacy);
  return readDurableAnalytics(attempt + 1);
}
function getSupabaseRequestHeaders(extra = {}) {
  const headers = { apikey: SUPABASE_SERVER_KEY, ...extra };
  // New opaque sb_secret_* keys belong in apikey only; legacy service_role JWTs also accept Bearer.
  if (!SUPABASE_SERVER_KEY.startsWith('sb_secret_')) {
    headers.Authorization = `Bearer ${SUPABASE_SERVER_KEY}`;
  }
  return headers;
}

async function recordCompactAnalyticsEvent(event) {
  if (!analyticsPeriodStart()) throw new Error('Compact analytics requires an explicit analytics period');
  const response = await fetch(`${SUPABASE_REST_URL}/rest/v1/rpc/mudhakkir_track_event`, {
    method: 'POST',
    headers: getSupabaseRequestHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ p_state_key: scopedStateId(analyticsStateId()), p_event: event })
  });
  if (!response.ok) throw new Error(`Supabase analytics event failed: ${response.status}`);
  const totals = await response.json();
  if (!totals || ![totals.totalVisitors, totals.pageViews].every(n => Number.isSafeInteger(n) && n >= 0)) {
    throw new Error('Invalid analytics event result');
  }
  publicStatsCache = null;
  return withAnalyticsOpeningBalance(normalizeStats(totals));
}

function parseRedisJsonResult(payload) {
  if (!payload || payload.result === null || payload.result === undefined) return { found: false, value: null };
  let value = payload.result;
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch { /* preserve non-JSON values */ }
  }
  return { found: true, value };
}

async function readUpstashJsonValue(redisKey) {
  if (!hasRedisConfig()) return { found: false, value: null };
  return parseRedisJsonResult(await redisJsonCommand(['GET', redisKey]));
}

async function writeUpstashJsonValue(redisKey, value, ttlSeconds = 0) {
  if (!hasRedisConfig()) return false;
  const command = ['SET', redisKey, JSON.stringify(value)];
  if (ttlSeconds > 0) command.push('EX', String(ttlSeconds));
  await redisJsonCommand(command);
  return true;
}

async function readSupabaseState(stateId) {
  if (!hasSupabaseStorageConfig()) throw new Error('Supabase credentials are not configured');
  const query = new URLSearchParams({ key: `eq.${scopedStateId(stateId)}`, select: 'value' });
  const res = await fetch(`${SUPABASE_REST_URL}/rest/v1/${SUPABASE_STATE_TABLE}?${query}`, {
    headers: getSupabaseRequestHeaders({ Accept: 'application/json' })
  });
  if (!res.ok) throw new Error(`Supabase state read failed: ${res.status}`);
  const rows = await res.json();
  if (!Array.isArray(rows) || rows.length > 1) throw new Error('Invalid Supabase state result');
  return rows.length ? { found: true, value: rows[0].value } : { found: false, value: null };
}

async function writeSupabaseState(stateId, value) {
  if (!hasSupabaseStorageConfig()) throw new Error('Supabase credentials are not configured');
  const res = await fetch(`${SUPABASE_REST_URL}/rest/v1/${SUPABASE_STATE_TABLE}?on_conflict=key`, {
    method: 'POST',
    headers: getSupabaseRequestHeaders({
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal'
    }),
    body: JSON.stringify({ key: scopedStateId(stateId), value, updated_at: new Date().toISOString() })
  });
  if (!res.ok) throw new Error(`Supabase state write failed: ${res.status}`);
}

async function readHybridState(stateId, redisKey, fallback) {
  if (!hasSupabaseStorageConfig()) throw new Error('Hybrid mode requires Supabase credentials');
  if (SUPABASE_ONLY) {
    const row = await readSupabaseState(stateId);
    if (!row.found) return stateId === 'posts' ? [] : {};
    return row.value;
  }
  const cacheKey = HYBRID_CACHE_PREFIX + stateId;
  if (hasRedisConfig()) {
    try {
      const cache = await readUpstashJsonValue(cacheKey);
      if (cache.found) return cache.value;
    } catch (err) { console.warn(`Upstash cache read failed for ${stateId}:`, err.message); }
  }

  try {
    const durable = await readSupabaseState(stateId);
    if (durable.found) {
      if (hasRedisConfig()) {
        try { await writeUpstashJsonValue(cacheKey, durable.value, HYBRID_CACHE_TTL_SECONDS); }
        catch (err) { console.warn(`Upstash cache write failed for ${stateId}:`, err.message); }
      }
      return durable.value;
    }
  } catch (err) {
    console.error(`Supabase read failed for ${stateId}; trying the Upstash copy:`, err.message);
    const fallbackCopy = await readUpstashJsonValue(redisKey);
    if (fallbackCopy.found) return fallbackCopy.value;
    throw err;
  }

  // Safe lazy migration for a key that has not yet been copied by the admin action.
  const legacy = await readUpstashJsonValue(redisKey);
  if (!legacy.found) return fallback;
  await writeSupabaseState(stateId, legacy.value);
  if (hasRedisConfig()) {
    try { await writeUpstashJsonValue(cacheKey, legacy.value, HYBRID_CACHE_TTL_SECONDS); }
    catch (err) { console.warn(`Upstash cache write failed for ${stateId}:`, err.message); }
  }
  return legacy.value;
}

async function writeHybridState(stateId, redisKey, value) {
  // Require the durable write first; a failed DB write must not be reported as successful.
  await writeSupabaseState(stateId, value);
  if (hasRedisConfig()) {
    try {
      await writeUpstashJsonValue(redisKey, value); // rollback copy
      await writeUpstashJsonValue(HYBRID_CACHE_PREFIX + stateId, value, HYBRID_CACHE_TTL_SECONDS);
    } catch (err) {
      console.warn(`Supabase saved ${stateId}, but Upstash refresh failed:`, err.message);
    }
  }
  return true;
}

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/* These final declarations intentionally override legacy helpers above while retaining Redis mode by default. */
async function readCommentsDataAsync() {
  if (isHybridStorageEnabled()) {
    const value = await readHybridState('comments', COMMENTS_REDIS_KEY, SUPABASE_ONLY ? {} : readCommentsData());
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  }
  if (!hasRedisConfig()) return readCommentsData();
  try {
    const result = await readUpstashJsonValue(COMMENTS_REDIS_KEY);
    return result.found && result.value && typeof result.value === 'object' && !Array.isArray(result.value) ? result.value : readCommentsData();
  } catch (err) { console.error('Redis read comments error:', err.message); return readCommentsData(); }
}
async function writeCommentsDataAsync(data) {
  const safe = data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  if (isHybridStorageEnabled()) return writeHybridState('comments', COMMENTS_REDIS_KEY, safe);
  if (!hasRedisConfig()) return writeCommentsData(safe);
  try { return await writeUpstashJsonValue(COMMENTS_REDIS_KEY, safe); }
  catch (err) { console.error('Redis write comments error:', err.message); return writeCommentsData(safe); }
}
async function readPostsDataAsync() {
  if (isHybridStorageEnabled()) {
    const value = await readHybridState('posts', POSTS_REDIS_KEY, Array.isArray(memoryPosts) ? memoryPosts : []);
    return Array.isArray(value) ? (memoryPosts = value) : [];
  }
  if (!hasRedisConfig()) return Array.isArray(memoryPosts) ? memoryPosts : [];
  try {
    const result = await readUpstashJsonValue(POSTS_REDIS_KEY);
    if (result.found && Array.isArray(result.value)) memoryPosts = result.value;
    return Array.isArray(result.value) ? result.value : (Array.isArray(memoryPosts) ? memoryPosts : []);
  } catch (err) { console.error('Redis read posts error:', err.message); return Array.isArray(memoryPosts) ? memoryPosts : []; }
}
async function writePostsDataAsync(posts) {
  const safe = Array.isArray(posts) ? posts : [];
  memoryPosts = safe;
  if (isHybridStorageEnabled()) return writeHybridState('posts', POSTS_REDIS_KEY, safe);
  if (!hasRedisConfig()) return true;
  try { return await writeUpstashJsonValue(POSTS_REDIS_KEY, safe); }
  catch (err) { console.error('Redis write posts error:', err.message); return false; }
}
async function readPostVotesDataAsync() {
  if (isHybridStorageEnabled()) {
    const value = await readHybridState('post_votes', POST_VOTES_REDIS_KEY, memoryPostVotes);
    return value && typeof value === 'object' && !Array.isArray(value) ? (memoryPostVotes = value) : {};
  }
  if (!hasRedisConfig()) return memoryPostVotes && typeof memoryPostVotes === 'object' ? memoryPostVotes : {};
  try {
    const result = await readUpstashJsonValue(POST_VOTES_REDIS_KEY);
    if (result.found && result.value && typeof result.value === 'object' && !Array.isArray(result.value)) return (memoryPostVotes = result.value);
    return memoryPostVotes && typeof memoryPostVotes === 'object' ? memoryPostVotes : {};
  } catch (err) { console.error('Redis read post_votes error:', err.message); return memoryPostVotes && typeof memoryPostVotes === 'object' ? memoryPostVotes : {}; }
}
async function writePostVotesDataAsync(data) {
  const safe = data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  memoryPostVotes = safe;
  if (isHybridStorageEnabled()) return writeHybridState('post_votes', POST_VOTES_REDIS_KEY, safe);
  if (!hasRedisConfig()) return true;
  try { return await writeUpstashJsonValue(POST_VOTES_REDIS_KEY, safe); }
  catch (err) { console.error('Redis write post_votes error:', err.message); return false; }
}
async function readPostLikesDataAsync() {
  if (isHybridStorageEnabled()) {
    const value = await readHybridState('post_likes', POST_LIKES_REDIS_KEY, memoryPostLikes);
    return value && typeof value === 'object' && !Array.isArray(value) ? (memoryPostLikes = value) : {};
  }
  if (!hasRedisConfig()) return memoryPostLikes && typeof memoryPostLikes === 'object' ? memoryPostLikes : {};
  try {
    const result = await readUpstashJsonValue(POST_LIKES_REDIS_KEY);
    if (result.found && result.value && typeof result.value === 'object' && !Array.isArray(result.value)) return (memoryPostLikes = result.value);
    return memoryPostLikes && typeof memoryPostLikes === 'object' ? memoryPostLikes : {};
  } catch (err) { console.error('Redis read post_likes error:', err.message); return memoryPostLikes && typeof memoryPostLikes === 'object' ? memoryPostLikes : {}; }
}
async function writePostLikesDataAsync(data) {
  const safe = data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  memoryPostLikes = safe;
  if (isHybridStorageEnabled()) return writeHybridState('post_likes', POST_LIKES_REDIS_KEY, safe);
  if (!hasRedisConfig()) return true;
  try { return await writeUpstashJsonValue(POST_LIKES_REDIS_KEY, safe); }
  catch (err) { console.error('Redis write post_likes error:', err.message); return false; }
}
// Membership is authoritative: the displayed number is derived from the
// fingerprints, so a failed second-store write cannot increment it twice.
const SAVES_COUNT_CACHE = `${REDIS_KEY_PREFIX}:cache:item-save-counts`;
const SAVES_COPY_VERSION = `${REDIS_KEY_PREFIX}:item-saves-copy-version`;
const PUBLIC_SAVE_COUNTS_CACHE_MS = 30000;
let publicSaveCountsCache = null;
let publicSaveCountsPromise = null;
let publicSaveCountsGeneration = 0;

function invalidatePublicSaveCounts() {
  publicSaveCountsGeneration++;
  publicSaveCountsCache = null;
}

function validateItemSaves(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid item saves snapshot');
  for (const list of Object.values(value)) {
    if (!Array.isArray(list) || list.some(id => typeof id !== 'string')) throw new Error('Invalid item saves membership');
  }
  return value;
}

// Account projection entries carry a monotonically increasing library
// revision. An "unsaved" entry is retained as a tombstone to reject a
// delayed operation from another device, but contributes zero to the count.
const ACCOUNT_SAVE_ENTRY = /^a:([a-f0-9]{64}):(\d+):([01])$/;

function countSavedMembership(list) {
  let count = 0;
  for (const entry of new Set(list)) {
    const account = ACCOUNT_SAVE_ENTRY.exec(entry);
    if (!account || account[3] === '1') count++;
  }
  return count;
}

function countItemSaves(data) {
  return Object.fromEntries(Object.entries(data).map(([id, list]) => [id, countSavedMembership(list)]));
}

async function readItemSavesSnapshot() {
  if (isHybridStorageEnabled()) {
    if (!hasSupabaseStorageConfig()) throw new Error('Supabase item saves storage unavailable');
    const query = new URLSearchParams({ key: `eq.${scopedStateId('item_saves')}`, select: 'value,updated_at' });
    const res = await fetch(`${SUPABASE_REST_URL}/rest/v1/${SUPABASE_STATE_TABLE}?${query}`, {
      headers: getSupabaseRequestHeaders({ Accept: 'application/json' })
    });
    if (!res.ok) throw new Error(`Supabase item saves read failed: ${res.status}`);
    const rows = await res.json();
    if (!Array.isArray(rows) || rows.length > 1) throw new Error('Invalid Supabase item saves result');
    if (rows.length) {
      if (!Number.isFinite(Date.parse(rows[0].updated_at))) throw new Error('Invalid item saves version');
      return { value: validateItemSaves(rows[0].value), version: rows[0].updated_at };
    }
    // Import only if the durable row does not exist. A failed read never enters this path.
    if (SUPABASE_ONLY) return { value: {}, version: null };
    if (!hasRedisConfig()) throw new Error('Legacy item saves storage unavailable');
    const legacy = await readUpstashJsonValue(ITEM_SAVES_REDIS_KEY);
    return { value: legacy.found ? validateItemSaves(legacy.value) : {}, version: null };
  }
  if (!hasRedisConfig()) {
    if (IS_VERCEL) throw new Error('Persistent item saves storage unavailable');
    return { value: memoryItemSaves, raw: null };
  }
  const raw = await analyticsCommand(['GET', ITEM_SAVES_REDIS_KEY]);
  return { value: raw === null ? {} : validateItemSaves(JSON.parse(raw)), raw };
}

async function commitSupabaseItemSaves(snapshot, value) {
  return commitVersionedSupabaseState('item_saves', snapshot, value);
}

async function commitVersionedSupabaseState(stateId, snapshot, value) {
  const key = scopedStateId(stateId);
  const previous = snapshot.version ? Date.parse(snapshot.version) : 0;
  const updated_at = new Date(Math.max(Date.now(), previous + 1)).toISOString();
  const query = snapshot.version
    ? new URLSearchParams({ key: `eq.${key}`, updated_at: `eq.${snapshot.version}`, select: 'updated_at' })
    : new URLSearchParams({ on_conflict: 'key', select: 'updated_at' });
  const res = await fetch(`${SUPABASE_REST_URL}/rest/v1/${SUPABASE_STATE_TABLE}?${query}`, {
    method: snapshot.version ? 'PATCH' : 'POST',
    headers: getSupabaseRequestHeaders({
      'Content-Type': 'application/json',
      Prefer: snapshot.version ? 'return=representation' : 'resolution=ignore-duplicates,return=representation'
    }),
    body: JSON.stringify(snapshot.version ? { value, updated_at } : { key, value, updated_at })
  });
  if (!res.ok) throw new Error(`Supabase versioned state write failed: ${res.status}`);
  const rows = await res.json();
  if (!Array.isArray(rows) || rows.length > 1) throw new Error('Invalid Supabase versioned state write result');
  if (!rows.length) return null;
  if (!Number.isFinite(Date.parse(rows[0].updated_at))) throw new Error('Invalid committed state version');
  return rows[0].updated_at;
}

// Copy the durable state and small public count cache together. A slower
// request must never replace a newer Supabase version with an older one.
const REFRESH_SAVES_COPY = `
local current = redis.call('GET', KEYS[1])
if current and tonumber(current) > tonumber(ARGV[1]) then return 0 end
redis.call('SET', KEYS[2], ARGV[2])
redis.call('SET', KEYS[3], ARGV[3], 'EX', ARGV[4])
redis.call('SET', KEYS[1], ARGV[1])
return 1
`;

async function refreshItemSavesCopy(snapshot) {
  if (!hasRedisConfig() || !snapshot.version) return;
  try {
    await analyticsCommand(['EVAL', REFRESH_SAVES_COPY, 3, SAVES_COPY_VERSION, ITEM_SAVES_REDIS_KEY, SAVES_COUNT_CACHE,
      String(Date.parse(snapshot.version)), JSON.stringify(snapshot.value), JSON.stringify(countItemSaves(snapshot.value)),
      String(HYBRID_CACHE_TTL_SECONDS)]);
  } catch (err) {
    console.warn('Item saves committed in Supabase; Redis copy refresh failed:', err.message);
  }
}

async function mutateItemSaves(apply) {
  if (!isHybridStorageEnabled() && !hasRedisConfig() && !IS_VERCEL) {
    memoryItemSaves = apply(memoryItemSaves);
    invalidatePublicSaveCounts();
    return memoryItemSaves;
  }
  let snapshot = await readItemSavesSnapshot();
  for (let attempt = 0; attempt < 8; attempt++) {
    const value = apply(snapshot.value);
    if (value === snapshot.value) {
      if (isHybridStorageEnabled()) await refreshItemSavesCopy(snapshot);
      return value;
    }
    if (isHybridStorageEnabled()) {
      const version = await commitSupabaseItemSaves(snapshot, value);
      if (version) {
        invalidatePublicSaveCounts();
        await refreshItemSavesCopy({ value, version });
        return value;
      }
      snapshot = await readItemSavesSnapshot();
    } else if (hasRedisConfig()) {
      const version = snapshot.raw === null ? 'missing' : crypto.createHash('sha1').update(snapshot.raw).digest('hex');
      const reply = await analyticsCommand(['EVAL', COMMIT_STATS, 1, ITEM_SAVES_REDIS_KEY, version, JSON.stringify(value)]);
      if (Array.isArray(reply) && reply[0] === 1) {
        invalidatePublicSaveCounts();
        return value;
      }
      if (!Array.isArray(reply) || reply[0] !== 0 || reply.length !== 2) throw new Error('Invalid item saves commit response');
      snapshot = { raw: reply[1], value: reply[1] === null ? {} : validateItemSaves(JSON.parse(reply[1])) };
    }
  }
  throw new Error('Too many concurrent item saves updates');
}

async function updateItemSaves(itemId, fingerprint, action) {
  const result = await mutateItemSaves(current => {
    const list = new Set(Object.hasOwn(current, itemId) ? current[itemId] : []);
    if (list.has(fingerprint) === (action === 'save')) return current;
    if (action === 'save') list.add(fingerprint);
    else list.delete(fingerprint);
    return { ...current, [itemId]: [...list] };
  });
  return countSavedMembership(Object.hasOwn(result, itemId) ? result[itemId] : []);
}

async function projectAccountSaves(stateId, library, changes, visitorId) {
  const ids = [...new Set(changes.filter(op => op.type !== 'read').map(op => op.itemId))];
  if (!ids.length) return {};
  const result = await mutateItemSaves(current => {
    let next = current;
    for (const itemId of ids) {
      if (!Object.hasOwn(library.favorites, itemId)) continue;
      const entry = library.favorites[itemId];
      const fingerprint = crypto.createHmac('sha256', SESSION_SECRET).update(`account-save:${stateId}:${itemId}`).digest('hex');
      const guestFingerprint = crypto.createHmac('sha256', SESSION_SECRET).update(`${visitorId}:${itemId}`).digest('hex');
      const list = Object.hasOwn(current, itemId) ? current[itemId] : [];
      const existing = list.find(value => {
        const account = ACCOUNT_SAVE_ENTRY.exec(value);
        return account && account[1] === fingerprint;
      });
      if (existing && Number(ACCOUNT_SAVE_ENTRY.exec(existing)[2]) > library.revision) continue;
      const marker = `a:${fingerprint}:${library.revision}:${entry.saved ? '1' : '0'}`;
      // Convert the browser's existing anonymous count when the same
      // material is explicitly synchronized; never count the two twice.
      if (existing === marker && !list.includes(guestFingerprint)) continue;
      const updated = list.filter(value => value !== existing && value !== guestFingerprint);
      updated.push(marker);
      if (next === current) next = { ...current };
      next[itemId] = updated;
    }
    return next;
  });
  return Object.fromEntries(ids.map(id => [id, countSavedMembership(Object.hasOwn(result, id) ? result[id] : [])]));
}

async function readItemSavesDataAsync() {
  return (await readItemSavesSnapshot()).value;
}

async function readItemSaveCounts() {
  if (publicSaveCountsCache?.expires > Date.now()) return publicSaveCountsCache.value;
  if (publicSaveCountsPromise?.generation === publicSaveCountsGeneration) return publicSaveCountsPromise.promise;
  const generation = publicSaveCountsGeneration;
  const promise = loadItemSaveCounts().then(value => {
    // A read started before a successful save must not repopulate the cache
    // with an older count after that save invalidates it.
    if (generation === publicSaveCountsGeneration) {
      publicSaveCountsCache = { value, expires: Date.now() + PUBLIC_SAVE_COUNTS_CACHE_MS };
    }
    return value;
  }).finally(() => {
    if (publicSaveCountsPromise?.promise === promise) publicSaveCountsPromise = null;
  });
  publicSaveCountsPromise = { generation, promise };
  return promise;
}

async function loadItemSaveCounts() {
  if (isHybridStorageEnabled() && hasRedisConfig()) {
    try {
      const cached = await readUpstashJsonValue(SAVES_COUNT_CACHE);
      if (cached.found) return cached.value;
    } catch (err) { console.warn('Item save counts cache read failed:', err.message); }
  }
  const snapshot = await readItemSavesSnapshot();
  if (isHybridStorageEnabled()) await refreshItemSavesCopy(snapshot);
  return countItemSaves(snapshot.value);
}

/** إنشاء توكن جلسة موقّع للمستخدم الموثّق عبر Google (صالح 30 يوماً) */
function createUserToken(email) {
  const payload = Buffer.from(JSON.stringify({
    role: 'user',
    email: String(email || '').toLowerCase().trim(),
    isGoogle: true,
    exp: Date.now() + 30 * 24 * 60 * 60 * 1000
  })).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

/** التحقق من صحة توكن المستخدم الموقّع */
function verifyUserToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  if (!safeEqual(sig, expectedSig)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (data && data.role === 'user' && data.isGoogle === true && typeof data.exp === 'number' && data.exp > Date.now()) {
      return data;
    }
    return null;
  } catch {
    return null;
  }
}

// Private account library. Each account has a separate durable row; the
// account identifier is derived only from the verified session on the server.
const ACCOUNT_LIBRARY_HISTORY_LIMIT = 50;
const ACCOUNT_LIBRARY_BATCH_LIMIT = 100;
const accountLibraryRate = new Map();

function emptyAccountLibrary() {
  return { revision: 0, favorites: {}, history: [] };
}

function validAccountLibrary(value) {
  if (!value || !Number.isSafeInteger(value.revision) || value.revision < 0 ||
      !value.favorites || typeof value.favorites !== 'object' || Array.isArray(value.favorites) ||
      !Array.isArray(value.history)) throw new Error('Invalid account library snapshot');
  return value;
}

// The account key was already tied to the stable session secret. Derive a
// separate encryption key and authenticate the scoped account ID with each row.
const ACCOUNT_LIBRARY_CIPHER_KEY = crypto.createHmac('sha256', SESSION_SECRET)
  .update('mudhakkir:account-library:encryption:v1').digest();

function sealAccountLibrary(stateId, value) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', ACCOUNT_LIBRARY_CIPHER_KEY, iv);
  cipher.setAAD(Buffer.from(scopedStateId(stateId), 'utf8'));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return {
    encryptionVersion: 1,
    iv: iv.toString('base64url'),
    ciphertext: ciphertext.toString('base64url'),
    tag: cipher.getAuthTag().toString('base64url')
  };
}

function openPrivateAccountState(stateId, stored, validate) {
  if (stored && stored.encryptionVersion === 1) {
    const iv = Buffer.from(stored.iv, 'base64url');
    const tag = Buffer.from(stored.tag, 'base64url');
    if (iv.length !== 12 || tag.length !== 16) throw new Error('Invalid encrypted account library');
    const decipher = crypto.createDecipheriv('aes-256-gcm', ACCOUNT_LIBRARY_CIPHER_KEY, iv);
    decipher.setAAD(Buffer.from(scopedStateId(stateId), 'utf8'));
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(Buffer.from(stored.ciphertext, 'base64url')), decipher.final()]);
    return { value: validate(JSON.parse(plain.toString('utf8'))), needsEncryption: false };
  }
  // Existing rows created by the initial library release are migrated using
  // the same compare-and-set guard, without changing their logical revision.
  return { value: validate(stored), needsEncryption: true };
}

function accountLibraryId(email) {
  return 'library:' + crypto.createHmac('sha256', SESSION_SECRET).update('account-library:' + email).digest('hex');
}

async function exportPrivateAccountState() {
  const records = [];
  function include(key, stored, updatedAt = null) {
    const prefix = DATA_SCOPE === 'production' ? '' : DATA_SCOPE + ':';
    if (!key.startsWith(prefix)) throw new Error('Unexpected backup data scope');
    const id = key.slice(prefix.length);
    if (!/^library:[a-f0-9]{64}(?::annotations:[a-f0-9]{64})?$/.test(id)) throw new Error('Invalid account backup key');
    const validate = id.includes(':annotations:') ? validDocumentAnnotations : validAccountLibrary;
    const opened = openPrivateAccountState(id, stored, validate);
    records.push({ key, value: opened.needsEncryption ? sealAccountLibrary(id, opened.value) : stored, updated_at: updatedAt });
  }
  if (isHybridStorageEnabled()) {
    let cursor = '';
    for (;;) {
      const query = new URLSearchParams({ key: 'like.' + scopedStateId('library:') + '*', select: 'key,value,updated_at', order: 'key.asc', limit: '200' });
      if (cursor) query.set('and', '(key.gt.' + cursor + ')');
      const response = await fetch(`${SUPABASE_REST_URL}/rest/v1/${SUPABASE_STATE_TABLE}?${query}`, { headers: getSupabaseRequestHeaders({ Accept: 'application/json' }) });
      if (!response.ok) throw new Error('Account synchronization backup unavailable');
      const rows = await response.json();
      if (!Array.isArray(rows)) throw new Error('Invalid account backup response');
      for (const row of rows) {
        if (typeof row.key !== 'string' || row.key <= cursor || !Number.isFinite(Date.parse(row.updated_at))) throw new Error('Invalid account backup cursor');
        include(row.key, row.value, row.updated_at);
        cursor = row.key;
      }
      if (!rows.length) break;
    }
  } else if (hasRedisConfig()) {
    let cursor = '0';
    const seen = new Set();
    do {
      const scan = await analyticsCommand(['SCAN', cursor, 'MATCH', REDIS_KEY_PREFIX + ':library:*', 'COUNT', 200]);
      if (!Array.isArray(scan) || !Array.isArray(scan[1])) throw new Error('Invalid account backup scan');
      cursor = String(scan[0]);
      for (const redisKey of scan[1]) {
        if (seen.has(redisKey)) continue;
        seen.add(redisKey);
        const raw = await analyticsCommand(['GET', redisKey]);
        if (raw === null) continue;
        include(scopedStateId(redisKey.slice(REDIS_KEY_PREFIX.length + 1)), JSON.parse(raw));
      }
    } while (cursor !== '0');
  } else if (IS_VERCEL) throw new Error('Account synchronization storage unavailable');
  return { encryptionVersion: 1, dataScope: DATA_SCOPE, requiresOriginalSessionSecret: true, records };
}

async function readPrivateAccountState(stateId, empty, open) {
  if (isHybridStorageEnabled()) {
    if (!hasSupabaseStorageConfig()) throw new Error('Account library storage unavailable');
    const query = new URLSearchParams({ key: `eq.${scopedStateId(stateId)}`, select: 'value,updated_at' });
    const response = await fetch(`${SUPABASE_REST_URL}/rest/v1/${SUPABASE_STATE_TABLE}?${query}`, {
      headers: getSupabaseRequestHeaders({ Accept: 'application/json' })
    });
    if (!response.ok) throw new Error(`Account library read failed: ${response.status}`);
    const rows = await response.json();
    if (!Array.isArray(rows) || rows.length > 1) throw new Error('Invalid account library read result');
    if (!rows.length) return { value: empty(), version: null };
    if (!Number.isFinite(Date.parse(rows[0].updated_at))) throw new Error('Invalid account library version');
    return { ...open(stateId, rows[0].value), version: rows[0].updated_at };
  }
  if (!hasRedisConfig()) throw new Error('Account library storage unavailable');
  const raw = await analyticsCommand(['GET', `${REDIS_KEY_PREFIX}:${stateId}`]);
  return raw === null ? { value: empty(), raw } : { ...open(stateId, JSON.parse(raw)), raw };
}

function compareLibraryOperations(a, b) {
  return a.at - b.at || a.id.localeCompare(b.id);
}

function applyAccountLibraryOperations(previous, operations) {
  const next = { ...previous, favorites: { ...previous.favorites }, history: [...previous.history] };
  let changed = false;
  for (const op of operations) {
    if (op.type === 'read') {
      const existing = next.history.find(entry => entry.itemId === op.itemId);
      if (existing && existing.at >= op.at) continue;
      next.history = next.history.filter(entry => entry.itemId !== op.itemId);
      next.history.push({ itemId: op.itemId, at: op.at });
      changed = true;
      continue;
    }
    const existing = Object.hasOwn(next.favorites, op.itemId) ? next.favorites[op.itemId] : null;
    // Import only adds a previously unknown item; it never resurrects an
    // account bookmark that was explicitly removed on another device.
    if (op.type === 'import_save' && existing) continue;
    if (existing && compareLibraryOperations(op, existing) <= 0) continue;
    next.favorites[op.itemId] = { saved: op.type !== 'unsave', at: op.at, id: op.id };
    changed = true;
  }
  next.history = next.history.sort((a, b) => b.at - a.at || a.itemId.localeCompare(b.itemId)).slice(0, ACCOUNT_LIBRARY_HISTORY_LIMIT);
  if (!changed) return previous;
  next.revision += 1;
  return next;
}

function formatAccountLibrary(value) {
  return {
    revision: value.revision,
    savedIds: Object.entries(value.favorites).filter(([id, entry]) => entry.saved && getMaterialById(id)).map(([id]) => id),
    history: value.history.flatMap(entry => {
      const material = getMaterialById(entry.itemId);
      return material ? [{ id: entry.itemId, title: material.title || '', timestamp: new Date(entry.at).toISOString() }] : [];
    })
  };
}

async function mutatePrivateAccountState(stateId, operations, empty, open, apply) {
  let snapshot = await readPrivateAccountState(stateId, empty, open);
  for (let attempt = 0; attempt < 8; attempt++) {
    const next = apply(snapshot.value, operations);
    if (next === snapshot.value && !snapshot.needsEncryption) return next;
    const sealed = sealAccountLibrary(stateId, next);
    if (isHybridStorageEnabled()) {
      if (await commitVersionedSupabaseState(stateId, snapshot, sealed)) return next;
      snapshot = await readPrivateAccountState(stateId, empty, open);
    } else {
      const key = `${REDIS_KEY_PREFIX}:${stateId}`;
      const version = snapshot.raw === null ? 'missing' : crypto.createHash('sha1').update(snapshot.raw).digest('hex');
      const reply = await analyticsCommand(['EVAL', COMMIT_STATS, 1, key, version, JSON.stringify(sealed)]);
      if (Array.isArray(reply) && reply[0] === 1) return next;
      if (!Array.isArray(reply) || reply[0] !== 0 || reply.length !== 2) throw new Error('Invalid account library commit response');
      snapshot = reply[1] === null ? { raw: null, value: empty() } : { raw: reply[1], ...open(stateId, JSON.parse(reply[1])) };
    }
  }
  throw new Error('Too many concurrent account library updates');
}

function mutateAccountLibrary(stateId, operations) {
  return mutatePrivateAccountState(stateId, operations, emptyAccountLibrary,
    (id, stored) => openPrivateAccountState(id, stored, validAccountLibrary), applyAccountLibraryOperations);
}

function accountLibraryAuth(req, res, next) {
  res.set('Cache-Control', 'private, no-store');
  const user = verifyUserToken(String(req.headers['x-user-token'] || ''));
  if (!user || typeof user.email !== 'string' || !user.email || !configuredSessionSecret) {
    return res.status(401).json({ error: 'يرجى تسجيل الدخول مجددًا لمزامنة مكتبتك' });
  }
  req.accountLibraryId = accountLibraryId(user.email);
  // Bound repeated requests from one account without a paid rate-limit service.
  const now = Date.now();
  let entry = accountLibraryRate.get(req.accountLibraryId);
  if (!entry || entry.resetAt <= now) {
    if (accountLibraryRate.size >= 5000) {
      for (const [key, record] of accountLibraryRate) if (record.resetAt <= now) accountLibraryRate.delete(key);
      if (accountLibraryRate.size >= 5000) accountLibraryRate.delete(accountLibraryRate.keys().next().value);
    }
    entry = { count: 0, resetAt: now + 60000 };
    accountLibraryRate.set(req.accountLibraryId, entry);
  }
  if (++entry.count > 60) return res.status(429).json({ error: 'طلبات مزامنة كثيرة، حاول بعد قليل' });
  next();
}

const wirdState = require('./wird-state');
app.post('/api/account/wird', accountLibraryAuth, async (req, res) => {
  if (!wirdState.validate(req.body)) return res.status(400).json({ error: 'بيانات الوِرد غير صالحة' });
  try {
    const value = await mutatePrivateAccountState(req.accountLibraryId, req.body, emptyAccountLibrary,
      (id, stored) => openPrivateAccountState(id, stored, validAccountLibrary), wirdState.merge);
    res.json({ revision: value.revision, progress: wirdState.summary(value) });
  } catch {
    res.status(503).json({ error: 'تعذّرت مزامنة الوِرد' });
  }
});

app.get('/api/account/library', accountLibraryAuth, async (req, res) => {
  try {
    const value = await mutateAccountLibrary(req.accountLibraryId, []);
    res.json(formatAccountLibrary(value));
  } catch (err) {
    console.warn('Account library read failed:', err.message);
    res.status(503).json({ error: 'تعذر الاتصال بمكتبتك، حاول مرة أخرى' });
  }
});

app.post('/api/account/library', accountLibraryAuth, async (req, res) => {
  const operations = req.body?.operations;
  if (!Array.isArray(operations) || operations.length === 0 || operations.length > ACCOUNT_LIBRARY_BATCH_LIMIT) {
    return res.status(400).json({ error: 'طلبات المزامنة غير صالحة' });
  }
  const now = Date.now();
  if (operations.some(op => !op || !['save', 'unsave', 'import_save', 'read'].includes(op.type) ||
      typeof op.itemId !== 'string' || op.itemId.length > 120 ||
      typeof op.id !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(op.id) ||
      !Number.isSafeInteger(op.at) || op.at < 0 || op.at > now + 5 * 60 * 1000)) {
    return res.status(400).json({ error: 'بيانات المزامنة غير صالحة' });
  }
  // A deleted material may still be in a device's offline queue. Acknowledge
  // the batch without resurrecting deleted records or blocking other items.
  const valid = operations.filter(op => getMaterialById(op.itemId));
  try {
    const value = await mutateAccountLibrary(req.accountLibraryId, valid);
    const visitorId = typeof req.body.visitorId === 'string' && /^[A-Za-z0-9_-]{8,80}$/.test(req.body.visitorId) ? req.body.visitorId : '';
    // New clients deliver bookmark changes through this route only. If the
    // public projection fails, the client keeps the idempotent batch pending.
    const saveCounts = visitorId ? await projectAccountSaves(req.accountLibraryId, value, valid, visitorId) : {};
    res.json({ ...formatAccountLibrary(value), ... (visitorId ? { saveCounts } : {}) });
  } catch (err) {
    console.warn('Account library write failed:', err.message);
    res.status(503).json({ error: 'تعذر مزامنة المكتبة، حاول مرة أخرى' });
  }
});

// User highlighting is scoped per registered interactive document. It
// shares the account encryption and optimistic concurrency implementation,
// but never overwrites the user's separate bookmarks or reading history.
const MAX_DOCUMENT_ANNOTATIONS = 4000;
const MAX_ANNOTATION_OPERATIONS = 20;

function emptyDocumentAnnotations() {
  return { revision: 0, entries: {} };
}

function validDocumentAnnotations(value) {
  if (!value || !Number.isSafeInteger(value.revision) || value.revision < 0 ||
      !value.entries || typeof value.entries !== 'object' || Array.isArray(value.entries)) {
    throw new Error('Invalid document annotation snapshot');
  }
  return value;
}

function isRegisteredAnnotationDocument(ref) {
  if (typeof ref !== 'string') return false;
  if (ref.startsWith('drive:')) return isRegisteredHtmlFileId(ref.slice(6));
  if (!/^upload:[A-Za-z0-9_-]+\.html$/i.test(ref)) return false;
  const filename = ref.slice(7);
  const matches = value => typeof value === 'string' && [filename, '/uploads/' + filename, 'uploads/' + filename].includes(value.trim());
  return getAllMaterials().some(material => [material, ...(Array.isArray(material.episodes) ? material.episodes : [])]
    .some(entry => entry && (matches(entry.htmlUrl) || matches(entry.htmlFile) ||
      (!entry.htmlUrl && !entry.htmlFile && entry.type === 'html' && matches(entry.filename)))));
}

function cleanDocumentHighlight(raw, id) {
  if (raw?.kind === 'position') {
    if (raw.id !== id || id !== '_md_position' || !/^c\d{1,5}$/.test(raw.c) || !/^p\d{1,8}$/.test(raw.p) ||
        !raw.progress || typeof raw.progress !== 'object' || Array.isArray(raw.progress) || Object.keys(raw.progress).length > 1000 ||
        Object.entries(raw.progress).some(([k, v]) => !/^c\d{1,5}$/.test(k) || !Number.isFinite(v) || v < 0 || v > 1)) return null;
    return { id, kind: raw.kind, c: raw.c, p: raw.p, progress: { ...raw.progress } };
  }
  if (raw && ['bookmark', 'note'].includes(raw.kind)) {
    if (raw.id !== id || typeof raw.p !== 'string' || !/^p\d{1,8}$/.test(raw.p) ||
        id !== '_md_' + raw.kind + '_' + raw.p || !Number.isSafeInteger(raw.ts) || raw.ts < 0 ||
        (raw.kind === 'note' && (typeof raw.t !== 'string' || !raw.t.trim() || raw.t.length > 8000))) return null;
    return { id, kind: raw.kind, p: raw.p, ts: raw.ts, ...(raw.kind === 'note' ? { t: raw.t } : {}) };
  }
  if (!raw || raw.id !== id || !Number.isSafeInteger(raw.c) || raw.c < 0 || raw.c > 10000 ||
      typeof raw.p !== 'string' || !/^p\d{1,8}$/.test(raw.p) ||
      !Number.isSafeInteger(raw.s) || !Number.isSafeInteger(raw.e) || raw.s < 0 || raw.e <= raw.s || raw.e > 1000000 ||
      typeof raw.t !== 'string' || !raw.t.length || raw.t.length > 20000 ||
      !Number.isInteger(raw.k) || raw.k < 1 || raw.k > 4 ||
      !Number.isSafeInteger(raw.ts) || raw.ts < 0 ||
      (raw.n !== undefined && (typeof raw.n !== 'string' || raw.n.length > 8000))) return null;
  return { id, c: raw.c, p: raw.p, s: raw.s, e: raw.e, t: raw.t, k: raw.k, ts: raw.ts, ...(raw.n ? { n: raw.n } : {}) };
}

function normalizeAnnotationOperations(operations) {
  if (!Array.isArray(operations) || !operations.length || operations.length > MAX_ANNOTATION_OPERATIONS) return null;
  const now = Date.now();
  const cleaned = [];
  for (const op of operations) {
    if (!op || !['put', 'remove', 'import'].includes(op.type) ||
        typeof op.id !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(op.id) ||
        typeof op.highlightId !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(op.highlightId) || op.highlightId === '__proto__' ||
        !Number.isSafeInteger(op.at) || op.at < 0 || op.at > now + 5 * 60 * 1000) return null;
    const value = op.type === 'remove' ? null : cleanDocumentHighlight(op.highlight, op.highlightId);
    if (op.type !== 'remove' && !value) return null;
    cleaned.push({ type: op.type, id: op.id, highlightId: op.highlightId, at: op.at, value });
  }
  return cleaned;
}

function applyDocumentAnnotations(previous, operations) {
  const entries = { ...previous.entries };
  let changed = false;
  for (const op of operations) {
    const existing = Object.hasOwn(entries, op.highlightId) ? entries[op.highlightId] : null;
    // Import does not resurrect a highlight explicitly removed on another device.
    if (op.type === 'import' && existing) continue;
    if (existing && (existing.id === op.id || compareLibraryOperations(op, existing) <= 0)) continue;
    if (!existing && Object.keys(entries).length >= MAX_DOCUMENT_ANNOTATIONS) {
      const error = new Error('Document annotation limit reached');
      error.statusCode = 413;
      throw error;
    }
    let value = op.value;
    if (value?.kind === 'position' && existing?.value?.kind === 'position') {
      const progress = { ...existing.value.progress };
      for (const [chapter, fraction] of Object.entries(value.progress)) progress[chapter] = Math.max(progress[chapter] || 0, fraction);
      value = { ...value, progress };
    }
    entries[op.highlightId] = { id: op.id, at: op.at, value };
    changed = true;
  }
  return changed ? { revision: previous.revision + 1, entries } : previous;
}

function mutateDocumentAnnotations(stateId, operations) {
  const open = (id, stored) => {
    if (stored?.encryptionVersion !== 1) throw new Error('Unencrypted document annotation snapshot');
    return openPrivateAccountState(id, stored, validDocumentAnnotations);
  };
  return mutatePrivateAccountState(stateId, operations, emptyDocumentAnnotations, open, applyDocumentAnnotations);
}

function annotationDocumentAuth(req, res, next) {
  if (!isRegisteredAnnotationDocument(req.params.documentRef)) {
    return res.status(404).json({ error: 'الملف التفاعلي غير مسجل' });
  }
  req.annotationStateId = req.accountLibraryId + ':annotations:' + crypto.createHash('sha256').update(req.params.documentRef).digest('hex');
  next();
}

function formatDocumentAnnotations(value) {
  return {
    revision: value.revision,
    highlights: Object.values(value.entries).flatMap(entry => entry.value ? [entry.value] : []),
  };
}

app.get('/api/account/annotations/:documentRef', accountLibraryAuth, annotationDocumentAuth, async (req, res) => {
  try {
    res.json(formatDocumentAnnotations(await mutateDocumentAnnotations(req.annotationStateId, [])));
  } catch (err) {
    console.warn('Document annotation read failed:', err.message);
    res.status(503).json({ error: 'تعذر تحميل التظليلات من حسابك' });
  }
});

app.post('/api/account/annotations/:documentRef', accountLibraryAuth, annotationDocumentAuth, async (req, res) => {
  const operations = normalizeAnnotationOperations(req.body?.operations);
  if (!operations) return res.status(400).json({ error: 'بيانات التظليل غير صالحة' });
  try {
    res.json(formatDocumentAnnotations(await mutateDocumentAnnotations(req.annotationStateId, operations)));
  } catch (err) {
    console.warn('Document annotation write failed:', err.message);
    res.status(err.statusCode === 413 ? 413 : 503).json({ error: 'تعذر مزامنة التظليلات' });
  }
});

/** فحص ما إذا كان الطلب يحمل صلاحية مدير موثقة (عبر التوكن الموقع أو كلمة المرور الرسمية) */
function isRequestAdmin(req) {
  if (!ADMIN_PASSWORD) {
    return false;
  }
  const authHeader = req.headers['authorization'] || '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const headerToken = (req.headers['x-admin-token'] || bearerToken || '').trim();
  if (headerToken && verifyAdminToken(headerToken)) {
    return true;
  }
  const password = req.headers['x-admin-password'];
  if (typeof password === 'string' && password.length > 0 && safeEqual(password, ADMIN_PASSWORD)) {
    return true;
  }
  return false;
}

// حماية بسيطة ضد محاولات التخمين (Rate Limiting) لمسارات المصادقة
const authAttempts = new Map();
function checkAuthRateLimit(req, res, next) {
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown').split(',')[0].trim();
  const now = Date.now();
  const entry = authAttempts.get(ip) || { count: 0, resetAt: now + 15 * 60 * 1000 };
  if (now > entry.resetAt) {
    entry.count = 0;
    entry.resetAt = now + 15 * 60 * 1000;
  }
  if (entry.count >= 15) {
    return res.status(429).json({ error: 'محاولات كثيرة جداً، يرجى الانتظار ١٥ دقيقة ثم المحاولة مجدداً' });
  }
  req._rateEntry = { ip, entry };
  next();
}
function recordFailedAuth(req) {
  if (req._rateEntry) {
    req._rateEntry.entry.count += 1;
    if (!authAttempts.has(req._rateEntry.ip) && authAttempts.size >= 4096) {
      authAttempts.delete(authAttempts.keys().next().value);
    }
    authAttempts.set(req._rateEntry.ip, req._rateEntry.entry);
  }
}

/** التحقق من صلاحية المدير (بدون أي ثغرة انتحال بريد) */
function requireAdmin(req, res, next) {
  res.setHeader('Cache-Control', 'no-store');
  if (!ADMIN_PASSWORD) {
    return res.status(503).json({
      error: 'كلمة مرور المدير (ADMIN_PASSWORD) غير مهيأة في متغيرات البيئة (environment variables)'
    });
  }
  const authorize = () => {
    if (isRequestAdmin(req)) return next();
    recordFailedAuth(req);
    return res.status(401).json({ error: 'غير مصرح - يلزم صلاحيات المدير الموثقة' });
  };
  return req._rateEntry ? authorize() : checkAuthRateLimit(req, res, authorize);
}

/** استخراج بيانات ربط GitHub للتحديث التلقائي (الأولوية القصوى لمتغيرات البيئة) */
function extractGitHubCreds(req) {
  const envToken = (process.env.GITHUB_TOKEN || '').trim();
  const envOwner = (process.env.GITHUB_OWNER || '').trim();
  const envRepo = (process.env.GITHUB_REPO || '').trim();
  const envBranch = (process.env.GITHUB_BRANCH || '').trim();

  if (envToken && envOwner && envRepo) {
    return {
      token: envToken,
      owner: envOwner,
      repo: envRepo,
      branch: envBranch || 'main',
      source: 'env'
    };
  }

  const ghSaved = readGitHubConfig();
  const token = (envToken || req.headers['x-github-token'] || ghSaved.token || '').trim();
  const owner = (envOwner || req.headers['x-github-owner'] || ghSaved.owner || '').trim();
  const repo = (envRepo || req.headers['x-github-repo'] || ghSaved.repo || '').trim();
  const branch = (envBranch || ghSaved.branch || 'main').trim();
  return { token, owner, repo, branch, source: ghSaved.source || 'file' };
}

/** رفع أو تحديث أي ملف في مستودع GitHub عبر API */
async function uploadFileToGitHub({ owner, repo, token, branch, repoPath, base64Content, message }) {
  if (!owner || !repo || !token) {
    return { success: false, skipped: true, reason: 'بيانات GitHub غير متوفرة في متغيرات البيئة' };
  }

  const encodedPath = repoPath.split('/').map(encodeURIComponent).join('/');
  const branchQuery = branch ? `?ref=${encodeURIComponent(branch)}` : '';
  const apiUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedPath}`;
  const headers = {
    'User-Agent': 'Mudhakkir-Website-AutoSync',
    'Authorization': `Bearer ${token}`,
    'Accept': 'application/vnd.github+json',
    'Content-Type': 'application/json',
  };

  let sha = null;
  let existingContent = null;
  const getRes = await fetch(`${apiUrl}${branchQuery}`, { method: 'GET', headers });
  if (getRes.ok) {
    const parsed = await getRes.json().catch(() => null);
    if (parsed) {
      sha = parsed.sha || null;
      existingContent = parsed.content || null;
    }
  } else if (getRes.status !== 404) {
    const errText = await getRes.text().catch(() => '');
    return { success: false, statusCode: getRes.status, error: `GitHub GET ${repoPath} (${getRes.status}): ${errText}` };
  }

  const payload = {
    message: message || `تحديث ${repoPath}`,
    content: base64Content,
  };
  if (sha) payload.sha = sha;
  if (branch) payload.branch = branch;

  const putRes = await fetch(apiUrl, {
    method: 'PUT',
    headers,
    body: JSON.stringify(payload),
  });

  if (putRes.ok) {
    return { success: true, statusCode: putRes.status, existingContent };
  }
  const errBody = await putRes.text().catch(() => '');
  return { success: false, statusCode: putRes.status, error: `GitHub PUT ${repoPath} (${putRes.status}): ${errBody}` };
}

/** مزامنة ملف data/files.json مباشرة مع مستودع GitHub مع قراءة أحدث نسخة و sha أولاً */
function materialRevision(material) {
  return crypto.createHash('sha256').update(stableJson(material)).digest('hex');
}

function materialConflict() {
  const error = new Error('تغيرت المادة منذ فتحها. حدّث القائمة وراجع التعديلات قبل الحفظ.');
  error.statusCode = 409;
  return error;
}

async function readGitHubCatalog({ owner, repo, token, branch }) {
  const apiUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/data/files.json`;
  const headers = {
    'User-Agent': 'Mudhakkir-Website-AutoSync',
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'Content-Type': 'application/json',
    'Cache-Control': 'no-cache'
  };
  const response = await fetch(`${apiUrl}?ref=${encodeURIComponent(branch || 'main')}`, { method: 'GET', headers, cache: 'no-store' });
  if (!response.ok) throw new Error(`GitHub catalog read failed (${response.status})`);
  const data = await response.json();
  if (!data.sha || typeof data.content !== 'string') throw new Error('Invalid GitHub catalog response');
  const files = JSON.parse(Buffer.from(data.content, 'base64').toString('utf8'));
  if (!Array.isArray(files)) throw new Error('Invalid GitHub catalog');
  return { files, sha: data.sha, apiUrl, headers };
}

app.get('/api/admin/materials', requireAdmin, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const creds = extractGitHubCreds(req);
    const connected = Boolean(creds.owner && creds.repo && creds.token);
    if (IS_VERCEL && !connected) return res.status(503).json({ error: 'ربط GitHub غير مكتمل' });
    const files = connected ? (await readGitHubCatalog(creds)).files : readFilesData();
    const stats = await readStatsDataAsync();
    const enriched = attachReadCounts(files, stats);
    res.set('X-Storage-Mode', MUDHAKKIR_STORAGE_MODE);
    res.json(enriched.map((file, index) => ({ ...file, editRevision: materialRevision(files[index]) })));
  } catch (err) {
    console.error('Admin catalog read failed:', err.message);
    res.status(503).json({ error: 'تعذر جلب أحدث نسخة من المواد' });
  }
});

async function syncFilesJsonToGitHub({ owner, repo, token, branch, content, message, transformLatest }) {
  const envFallback = extractGitHubCreds({});
  const finalOwner = owner || envFallback.owner;
  const finalRepo = repo || envFallback.repo;
  const finalToken = token || envFallback.token;
  const finalBranch = branch || envFallback.branch || 'main';

  if (!finalOwner || !finalRepo || !finalToken) {
    return { success: false, skipped: true, reason: 'بيانات GitHub غير متوفرة' };
  }

  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      const latest = await readGitHubCatalog({ owner: finalOwner, repo: finalRepo, token: finalToken, branch: finalBranch });
      const finalArray = typeof transformLatest === 'function' ? transformLatest(latest.files) : content;
      if (!Array.isArray(finalArray)) throw new Error('Invalid catalog update');
      const payload = {
        message: message || 'تحديث تلقائي لمكتبة مُذَكِّر',
        content: Buffer.from(JSON.stringify(finalArray, null, 2)).toString('base64'),
        sha: latest.sha,
        branch: finalBranch
      };
      const putRes = await fetch(latest.apiUrl, {
        method: 'PUT', headers: latest.headers, body: JSON.stringify(payload)
      });
      if (putRes.ok) {
        writeFilesData(finalArray);
        return { success: true, statusCode: putRes.status };
      }
      if (putRes.status === 409) continue;
      return { success: false, statusCode: putRes.status, error: 'تعذر حفظ فهرس المواد في GitHub' };
    }
    return { success: false, statusCode: 409, error: 'تغير فهرس المواد أثناء الحفظ. حدّث القائمة وحاول مجددًا.' };
  } catch (err) {
    return { success: false, statusCode: err.statusCode || 502, error: err.message };
  }
}

// ──────────────────────────────────────────────
// إعداد رفع الملفات المحلية (Multer)
// ──────────────────────────────────────────────
const fileFilter = (req, file, cb) => {
  const ext = path.extname(file.originalname).toLowerCase();
  const allowed = {
    speakerPhotoFile: ['.jpg', '.jpeg', '.png', '.webp', '.gif'],
    coverFile: ['.jpg', '.jpeg', '.png', '.webp', '.gif'],
    htmlFile: ['.html', '.htm'],
    pdfFile: ['.pdf'],
    file: ['.html', '.htm', '.pdf']
  };
  if (allowed[file.fieldname]?.includes(ext)) return cb(null, true);
  return cb(new Error('نوع الملف غير مناسب للحقل المحدد. اختر صورة لحقل الصورة، وHTML للتفاعلي، وPDF للتنزيل.'), false);
};

function uploadedFilePrefix(file) {
  if (file.buffer) return file.buffer.subarray(0, 1024);
  const descriptor = fs.openSync(file.path, 'r');
  try {
    const buffer = Buffer.alloc(1024);
    const length = fs.readSync(descriptor, buffer, 0, buffer.length, 0);
    return buffer.subarray(0, length);
  } finally { fs.closeSync(descriptor); }
}

function validateUploadedBinary(file) {
  const ext = path.extname(file.originalname || '').toLowerCase();
  if (['.html', '.htm'].includes(ext)) return;
  const bytes = uploadedFilePrefix(file);
  const ascii = (start, end) => bytes.subarray(start, end).toString('ascii');
  const valid = ext === '.pdf' ? ascii(0, 5) === '%PDF-'
    : ext === '.png' ? bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))
    : ['.jpg', '.jpeg'].includes(ext) ? bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
    : ext === '.gif' ? ['GIF87a', 'GIF89a'].includes(ascii(0, 6))
    : ext === '.webp' ? ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP'
    : false;
  if (!valid) throw new Error('محتوى الملف لا يطابق نوعه. اختر ملف صورة أو PDF مطابقًا لامتداده.');
}

function removeRejectedUploadFiles(files) {
  const root = path.resolve(UPLOADS_DIR) + path.sep;
  for (const file of files) {
    if (!file.path || !path.resolve(file.path).startsWith(root)) continue;
    try { fs.unlinkSync(file.path); } catch {}
  }
}

const storage = IS_VERCEL
  ? multer.memoryStorage()
  : multer.diskStorage({
      destination: (req, file, cb) => {
        try {
          if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });
        } catch {}
        cb(null, UPLOADS_DIR);
      },
      filename: (req, file, cb) => {
        const ext = path.extname(file.originalname).toLowerCase();
        const uniqueName = `${crypto.randomUUID()}${ext}`;
        cb(null, uniqueName);
      },
    });

const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 100 * 1024 * 1024,
  },
});

const uploadMiddleware = (req, res, next) => {
  const contentType = req.headers['content-type'] || '';
  if (contentType.includes('application/json')) {
    return next();
  }
  const runMulter = upload.fields([
    { name: 'htmlFile', maxCount: 1 },
    { name: 'pdfFile', maxCount: 1 },
    { name: 'file', maxCount: 1 },
    { name: 'speakerPhotoFile', maxCount: 1 },
    { name: 'coverFile', maxCount: 1 },
  ]);
  return runMulter(req, res, (err) => {
    if (err) {
      console.error('Multer upload error:', err);
      return res.status(400).json({ error: err.message || 'فشل معالجة الملف المرفوع' });
    }
    const files = Object.values(req.files || {}).flat();
    try { files.forEach(validateUploadedBinary); }
    catch (error) {
      removeRejectedUploadFiles(files);
      return res.status(400).json({ error: error.message || 'تعذر التحقق من محتوى الملف' });
    }
    return next();
  });
};

// ──────────────────────────────────────────────
// نقاط النهاية (API Endpoints)
// ──────────────────────────────────────────────

/**
 * GET /api/config
 * معلومات الإعدادات والتخزين
 */
app.get('/api/config', (req, res) => {
  const githubConfig = readGitHubConfig();
  const githubSyncConfigured = Boolean(githubConfig.token && githubConfig.owner && githubConfig.repo);

  res.json({
    metadataProvider: githubSyncConfigured ? 'github-sync' : 'local-or-ephemeral',
    mediaProvider: 'google-drive-links',
    githubSyncConfigured,
    version: '1.0.0',
    adminConfigured: Boolean(ADMIN_PASSWORD),
  });
});

/**
 * GET /api/health
 * فحص جاهزية الخادم
 */
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    app: 'mudhakkir',
    dataScope: DATA_SCOPE,
    uptimeSeconds: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
  });
});

/**
 * GET /api/admin/backup
 * تصدير نسخة احتياطية شاملة ومحمية للمدير بصيغة JSON منسّق
 */

/** نسخ بيانات Upstash إلى Supabase دون حذفها أو تفعيل التحويل تلقائيًا. */
app.post('/api/admin/storage/migrate-to-supabase', requireAdmin, async (req, res) => {
  if (!hasRedisConfig() || !hasSupabaseStorageConfig()) {
    return res.status(503).json({ error: 'يلزم اتصال Upstash وSupabase قبل بدء النسخ.' });
  }
  const report = [];
  const conflicts = [];
  try {
    for (const item of STORAGE_MIGRATION_ITEMS) {
      const legacy = await readUpstashJsonValue(item.redisKey);
      if (!legacy.found) {
        report.push({ id: item.id, status: 'missing-in-upstash' });
        continue;
      }
      const existing = await readSupabaseState(item.id);
      if (existing.found) {
        if (stableJson(existing.value) === stableJson(legacy.value)) {
          report.push({ id: item.id, status: 'already-matches' });
        } else {
          report.push({ id: item.id, status: 'conflict' });
          conflicts.push(item.id);
        }
        continue;
      }
      if (item.id === 'item_saves') {
        await commitSupabaseItemSaves({ version: null }, validateItemSaves(legacy.value));
      } else {
        await writeSupabaseState(item.id, legacy.value);
      }
      const verified = await readSupabaseState(item.id);
      if (!verified.found || stableJson(verified.value) !== stableJson(legacy.value)) {
        report.push({ id: item.id, status: 'verification-failed' });
        conflicts.push(item.id);
      } else {
        report.push({ id: item.id, status: 'copied-and-verified', bytes: Buffer.byteLength(JSON.stringify(legacy.value), 'utf8') });
      }
    }
    if (conflicts.length) {
      return res.status(409).json({
        success: false,
        enabled: false,
        message: 'وجدت بيانات مختلفة في Supabase؛ لم أستبدلها. راجع العناصر المتعارضة قبل التحويل.',
        conflicts,
        report
      });
    }
    res.json({
      success: true,
      enabled: false,
      storageMode: MUDHAKKIR_STORAGE_MODE,
      message: 'اكتمل نسخ البيانات والتحقق منها. بقي التطبيق على Upstash حتى تفعيل الوضع المزدوج بعد المراجعة.',
      report
    });
  } catch (err) {
    console.error('Supabase migration failed:', err.message);
    res.status(500).json({ success: false, message: 'تعذر إكمال النسخ. لم تُحذف بيانات Upstash.', report });
  }
});

app.get('/api/admin/backup', requireAdmin, async (req, res) => {
  try {
    let files = readFilesData();
    const ghCreds = extractGitHubCreds(req);
    let repositorySnapshot = { status: 'unavailable' };

    // جلب أحدث نسخة من data/files.json من GitHub إن توفرت بيانات الربط
    if (ghCreds.token && /^[A-Za-z0-9_.-]+$/.test(ghCreds.owner) && /^[A-Za-z0-9_.-]+$/.test(ghCreds.repo)) {
      try {
        const repoApi = `https://api.github.com/repos/${encodeURIComponent(ghCreds.owner)}/${encodeURIComponent(ghCreds.repo)}`;
        const headers = {
          'User-Agent': 'Mudhakkir-Website-Backup',
          'Authorization': `Bearer ${ghCreds.token}`,
          'Accept': 'application/vnd.github+json',
        };
        const commitRes = await fetch(`${repoApi}/commits/${encodeURIComponent(ghCreds.branch || 'main')}`, { headers });
        const commit = commitRes.ok ? await commitRes.json() : null;
        if (!commit || !/^[a-f0-9]{40}$/i.test(commit.sha || '')) throw new Error('Repository snapshot unavailable');
        const branchQuery = `?ref=${commit.sha}`;
        const ghRes = await fetch(
          `${repoApi}/contents/data/files.json${branchQuery}`,
          {
            method: 'GET',
            headers: {
              'User-Agent': 'Mudhakkir-Website-Backup',
              'Authorization': `Bearer ${ghCreds.token}`,
              'Accept': 'application/vnd.github+json',
            },
          }
        );
        if (ghRes.ok) {
          const ghData = await ghRes.json().catch(() => null);
          if (ghData && ghData.content) {
            const decoded = Buffer.from(ghData.content, 'base64').toString('utf-8');
            const parsed = JSON.parse(decoded);
            if (Array.isArray(parsed)) {
              files = parsed;
              repositorySnapshot = {
                status: 'pinned',
                owner: ghCreds.owner,
                repo: ghCreds.repo,
                commit: commit.sha,
                archiveUrl: `https://github.com/${ghCreds.owner}/${ghCreds.repo}/archive/${commit.sha}.zip`
              };
            }
          }
        }
      } catch (e) {
        console.warn('Backup GitHub fetch fallback:', e.message);
      }
    }

    const unavailableLegacyState = [];
    async function currentSharedState(id, legacyReader) {
      if (!isHybridStorageEnabled()) return legacyReader();
      // Back up the current durable provider directly. A missing row is not
      // a successful read of the suspended historical Redis database.
      const stored = await readSupabaseState(id);
      if (stored.found) return stored.value;
      unavailableLegacyState.push(id);
      return null;
    }
    const [stats, comments, posts, postVotes, postLikes, itemSaves, privateAccountState] = await Promise.all([
      readStatsDataAsync({ strict: true }),
      currentSharedState('comments', readCommentsDataAsync),
      currentSharedState('posts', readPostsDataAsync),
      currentSharedState('post_votes', readPostVotesDataAsync),
      currentSharedState('post_likes', readPostLikesDataAsync),
      SUPABASE_ONLY ? currentSharedState('item_saves', readItemSavesDataAsync) : readItemSavesDataAsync(),
      exportPrivateAccountState(),
    ]);
    const adminConfig = readAdminConfig();
    const ghCfg = readGitHubConfig();

    const categoriesMap = {};
    const speakersMap = {};
    files.forEach((f) => {
      const cat = (f.category || 'عام').trim();
      categoriesMap[cat] = (categoriesMap[cat] || 0) + 1;
      const spk = (f.speaker || '').trim();
      if (spk) {
        if (!speakersMap[spk]) {
          speakersMap[spk] = {
            name: spk,
            itemsCount: 0,
            speakerImage: f.speakerPhoto || f.speakerImage || '',
            speakerBio: f.speakerBio || '',
          };
        }
        speakersMap[spk].itemsCount += 1;
      }
    });

    const today = new Date().toISOString().slice(0, 10);
    const backupPayload = {
      app: 'mudhakkir',
      schemaVersion: 3,
      storageMode: MUDHAKKIR_STORAGE_MODE,
      exportedAt: new Date().toISOString(),
      totalMaterials: files.length,
      categories: Object.keys(categoriesMap).map((name) => ({ name, count: categoriesMap[name] })),
      speakers: Object.values(speakersMap),
      materials: files,
      analytics: { ...stats, periodStartedAt: analyticsPeriodStart(), itemSaves: itemSaves === null ? null : countItemSaves(validateItemSaves(itemSaves)) },
      settings: {
        adminConfig,
        github: {
          configured: Boolean(ghCfg.owner && ghCfg.repo && ghCfg.token),
          source: ghCfg.source || 'file',
          owner: ghCfg.owner || '',
          repo: ghCfg.repo || '',
          branch: ghCfg.branch || 'main',
        },
      },
      comments,
      posts,
      postVotes,
      postLikes,
      itemSaves,
      privateAccountState,
      mediaBackup: {
        repositorySnapshot,
        references: buildMediaInventory(files),
        includesMediaBytes: false,
        note: 'أرشيف GitHub يشمل الملفات الموجودة في المستودع عند الإصدار المحدد. احتفظ بنسخة مستقلة من ملفات Drive والمصادر الخارجية.'
      },
      backupCoverage: { currentProvider: isHybridStorageEnabled() ? 'supabase' : 'redis', unavailableLegacyState: unavailableLegacyState.sort(), includesSourceCodeOrMediaBytes: false },
    };

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    if (unavailableLegacyState.length) res.setHeader('X-Backup-Missing', unavailableLegacyState.join(','));
    res.setHeader('X-Backup-Status', unavailableLegacyState.length ? 'current-storage-only' : 'complete-data');
    res.setHeader('Content-Disposition', `attachment; filename="mudhakkir-backup-${today}.json"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(JSON.stringify(backupPayload, null, 2));
  } catch (err) {
    console.error('Admin backup error:', err);
    res.status(503).json({ error: 'تعذر إنشاء نسخة كاملة من البيانات الحالية. مصدر بيانات غير متاح؛ حاول لاحقًا.' });
  }
});

/**
 * GET /api/export-data
 * تصدير ملف files.json للتحميل المباشر
 */
app.get('/api/export-data', (req, res) => {
  const files = readFilesData();
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', 'attachment; filename="files.json"');
  res.send(JSON.stringify(files, null, 2));
});

/** إرفاق عدد القراءات الفعلي من إحصائيات Redis/المحلي لكل مادة */
function attachReadCounts(filesList, stats) {
  const counts = (stats && stats.materialsReadCount) || {};
  return (filesList || []).map((f) => ({
    ...f,
    readCount: Number((counts[f.id] && counts[f.id].views) || 0),
  }));
}

// On return from a reader, fetch only public counts, without the cached catalog.
app.get('/api/stats/reads', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    let stats;
    if ((SUPABASE_ONLY || process.env.MUDHAKKIR_ANALYTICS_STORAGE === 'supabase') && process.env.MUDHAKKIR_ANALYTICS_RPC === '1') {
      // Project only the counter object, never the visitor registry or sessions.
      const query = new URLSearchParams({
        key: 'eq.' + scopedStateId(analyticsStateId()), select: 'counts:value->materialsReadCount'
      });
      const response = await fetch(`${SUPABASE_REST_URL}/rest/v1/${SUPABASE_STATE_TABLE}?${query}`, {
        headers: getSupabaseRequestHeaders({ Accept: 'application/json' })
      });
      if (!response.ok) throw new Error('Counters unavailable');
      const [row] = await response.json();
      if (!row?.counts) throw new Error('Missing counters');
      stats = withAnalyticsOpeningBalance(normalizeStats({ materialsReadCount: row.counts }));
    } else {
      stats = await readStatsDataAsync({ strict: true });
    }
    res.json(Object.fromEntries(attachReadCounts(getAllMaterials(), stats).map(item => [item.id, item.readCount])));
  } catch {
    res.status(503).json({ error: 'تعذر تحديث عدد القراءات' });
  }
});

/**
 * GET /api/home
 * بيانات الصفحة الرئيسية: الإحصاءات، المجالات، أحدث الإضافات، والسلاسل
 */
app.get('/api/home/stats', async (req, res) => {
  try {
    const stats = await readStatsDataAsync();
    const files = getAllMaterials();
    res.set('Cache-Control', 'public, max-age=30, s-maxage=60, stale-while-revalidate=30');
    res.json({
      totalVisitors: stats.totalVisitors || 0,
      totalItems: files.length,
      totalSpeakers: new Set(files.map(file => file.speaker).filter(Boolean)).size,
      totalReadingSeconds: stats.totalReadingSeconds || 0
    });
  } catch (err) {
    console.error('Home counters error:', err.message);
    res.status(503).json({ error: 'تعذر تحديث العدادات' });
  }
});

app.get('/api/home', async (req, res) => {
  try {
    const stats = await readStatsDataAsync();
    const files = attachReadCounts(getAllMaterials(), stats);

    const categoriesMap = {};
    const speakersSet = new Set();
    let seriesCount = 0;

    files.forEach((f) => {
      const cat = f.category || 'عام';
      categoriesMap[cat] = (categoriesMap[cat] || 0) + 1;
      if (f.speaker) speakersSet.add(f.speaker);
      if (f.type === 'سلسلة') seriesCount++;
    });

    const categories = Object.keys(categoriesMap).map((name) => ({
      name,
      count: categoriesMap[name],
    }));

    const sorted = [...files].sort((a, b) => new Date(b.uploadDate) - new Date(a.uploadDate));
    const latestItems = sorted.slice(0, 6);
    const featuredSeries = files.filter((f) => f.type === 'سلسلة' || f.featured);
    const compact = req.query.compact === '1';

    const totalHours = Number(((stats.totalReadingSeconds || 0) / 3600).toFixed(1));

    res.set('Cache-Control', 'public, max-age=60, s-maxage=180, stale-while-revalidate=600');
    res.json({
      stats: {
        periodStartedAt: analyticsPeriodStart(),
        openingBalance: stats.openingBalance || null,
        totalItems: files.length,
        totalCategories: categories.length,
        totalSpeakers: speakersSet.size,
        totalSeries: seriesCount,
        totalVisitors: stats.totalVisitors || 0,
        totalReadingHours: totalHours,
        totalReadingSeconds: stats.totalReadingSeconds || 0,
        registeredUsers: stats.registeredUsers || 0,
        pageViews: stats.pageViews || 0,
      },
      categories,
      latestItems: compact ? latestItems.map(item => compactCard(item)) : latestItems,
      featuredSeries: compact ? featuredSeries.map(item => compactCard(item, true)) : featuredSeries,
    });
  } catch (err) {
    console.error('Home API error:', err);
    res.status(500).json({ error: 'حدث خطأ أثناء تحميل بيانات الصفحة الرئيسية' });
  }
});

function isBotUserAgent(userAgent) {
  const ua = typeof userAgent === 'string' ? userAgent : '';
  if (!ua) return false;
  if (/(FBAN|FBAV|Telegram)/i.test(ua) && !/(headless|curl|wget)/i.test(ua)) {
    return false;
  }
  return /(bot|crawler|spider|headless|lighthouse|pingdom|uptime|curl|wget)/i.test(ua);
}

/**
 * POST /api/stats/track
 * تسجيل حركة الزوار، تصفح الصفحات، وقت القراءة، قراءة المواد، وتحميلات PDF
 */
const analyticsAttempts = new Map();
function allowAnalyticsRequest(req) {
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown').split(',')[0].trim();
  const now = Date.now();
  const existing = analyticsAttempts.get(ip);
  const entry = existing && existing.resetAt > now ? existing : { count: 0, resetAt: now + 5 * 60 * 1000 };
  if (entry.count >= 300) return false;
  if (!analyticsAttempts.has(ip) && analyticsAttempts.size >= 4096) analyticsAttempts.delete(analyticsAttempts.keys().next().value);
  entry.count += 1;
  analyticsAttempts.set(ip, entry);
  return true;
}

app.post('/api/stats/track', async (req, res) => {
  try {
    if (req.headers.origin && !isAllowedCorsOrigin(req.headers.origin, req)) return res.sendStatus(403);
    if (isBotUserAgent(req.headers['user-agent'])) {
      return res.json({ success: true, ignored: true });
    }

    const {
      type,
      durationSeconds,
      sessionTotalSeconds,
      itemId: rawItemId,
      itemTitle: rawItemTitle,
      path: rawPagePath,
      visitorId
    } = req.body || {};
    const supportedTypes = new Set(['pageview', 'heartbeat', 'session_end', 'read_item', 'download_pdf']);
    if (!supportedTypes.has(type)) {
      return res.json({ success: true, ignored: true });
    }

    const itemId = typeof rawItemId === 'string' ? rawItemId.trim().slice(0, 120) : '';
    const material = itemId ? getMaterialById(itemId) : null;
    if ((type === 'read_item' || type === 'download_pdf') && !material) {
      return res.json({ success: true, ignored: true });
    }
    const validDuration = typeof durationSeconds === 'number' && Number.isFinite(durationSeconds) && durationSeconds > 0 && durationSeconds <= 600;
    const validTotal = typeof sessionTotalSeconds === 'number' && Number.isFinite(sessionTotalSeconds) && sessionTotalSeconds > 0;
    if ((type === 'heartbeat' && !validDuration) || (type === 'session_end' && !validDuration && !validTotal)) {
      return res.json({ success: true, ignored: true });
    }
    if (!allowAnalyticsRequest(req)) return res.status(429).json({ error: 'Too many tracking requests' });
    const itemTitle = material ? String(material.title || '').slice(0, 200) : (typeof rawItemTitle === 'string' ? rawItemTitle.trim().slice(0, 200) : '');
    const pagePath = typeof rawPagePath === 'string' ? rawPagePath.slice(0, 300) : '';
    const cleanVisitorId = typeof visitorId === 'string' && visitorId.trim() !== '__proto__' && /^[A-Za-z0-9_-]{1,80}$/.test(visitorId.trim())
      ? visitorId.trim()
      : '';
    if ((SUPABASE_ONLY || process.env.MUDHAKKIR_ANALYTICS_STORAGE === 'supabase') && process.env.MUDHAKKIR_ANALYTICS_RPC === '1') {
      const totals = await recordCompactAnalyticsEvent({
        type, visitorId: cleanVisitorId, itemId: material ? itemId : '', itemTitle, path: pagePath,
        durationSeconds: validDuration ? Math.round(durationSeconds) : 0,
        sessionTotalSeconds: validTotal ? Math.min(Math.round(sessionTotalSeconds), 86400) : validDuration ? Math.round(durationSeconds) : 0
      });
      return res.json({ success: true, totalVisitors: totals.totalVisitors, pageViews: totals.pageViews });
    }
    const stats = await updateStatsDataAsync(stats => {
      if (type === 'pageview') {
        stats.pageViews = (stats.pageViews || 0) + 1;

        const isUniqueNew = Boolean(cleanVisitorId && !Object.prototype.hasOwnProperty.call(stats.knownVisitors, cleanVisitorId));

        if (isUniqueNew) {
          stats.totalVisitors = (stats.totalVisitors || 0) + 1;
          const today = new Date().toISOString().slice(0, 10);
          stats.dailyVisits = stats.dailyVisits || {};
          stats.dailyVisits[today] = (stats.dailyVisits[today] || 0) + 1;
        }

        if (cleanVisitorId) {
          const keys = Object.keys(stats.knownVisitors);
          if (keys.length > 5000) {
            delete stats.knownVisitors[keys[0]];
          }
          stats.knownVisitors[cleanVisitorId] = true;
        }
      }

      if ((type === 'heartbeat' || type === 'session_end') && validDuration) {
        stats.totalReadingSeconds = (stats.totalReadingSeconds || 0) + Math.round(durationSeconds);
      }


      if (type === 'read_item' && itemId) {
        stats.materialsReadCount = stats.materialsReadCount || {};
        if (!stats.materialsReadCount[itemId]) {
          stats.materialsReadCount[itemId] = { title: itemTitle || 'مادة علمية', views: 0 };
        }
        stats.materialsReadCount[itemId].views += 1;
        if (itemTitle) stats.materialsReadCount[itemId].title = itemTitle;
      }

      if (type === 'download_pdf' && itemId) {
        stats.totalDownloads = (stats.totalDownloads || 0) + 1;
        stats.itemDownloads = stats.itemDownloads || {};
        stats.itemDownloads[itemId] = (Number(stats.itemDownloads[itemId]) || 0) + 1;
      }

      if (type === 'read_item') {
        stats.recentSessions = stats.recentSessions || [];
        stats.recentSessions.unshift({
          date: new Date().toISOString(),
          durationSeconds: 0,
          page: itemTitle || pagePath || 'مادة علمية',
          type: 'read_item'
        });
      } else if (type === 'download_pdf') {
        stats.recentSessions = stats.recentSessions || [];
        stats.recentSessions.unshift({
          date: new Date().toISOString(),
          durationSeconds: 0,
          page: itemTitle || pagePath || 'ملف PDF',
          type: 'download_pdf'
        });
      } else if (type === 'session_end') {
        const fullSessionDur = validTotal
          ? Math.min(Math.round(sessionTotalSeconds), 86400)
          : validDuration ? Math.round(durationSeconds) : 0;
        if (fullSessionDur >= 10) {
          stats.recentSessions = stats.recentSessions || [];
          stats.recentSessions.unshift({
            date: new Date().toISOString(),
            durationSeconds: fullSessionDur,
            page: itemTitle || pagePath || 'تصفح عام',
            type: 'session_end'
          });
        }
      }

      if (Array.isArray(stats.recentSessions) && stats.recentSessions.length > 50) {
        stats.recentSessions = stats.recentSessions.slice(0, 50);
      }
    });
    res.json({ success: true, totalVisitors: stats.totalVisitors, pageViews: stats.pageViews });
  } catch (err) {
    res.status(500).json({ error: 'Failed to record tracking' });
  }
});

/**
 * POST /api/stats/item-save
 * تحديث عدّاد «حفظ في مكتبتي» لكل مادة مع منع التكرار ببصمة HMAC-SHA256
 */
app.post('/api/stats/item-save', checkVoteRateLimit, async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const itemId = typeof body.itemId === 'string' ? body.itemId.trim() : '';
    const action = typeof body.action === 'string' ? body.action.trim() : '';
    const rawVisitorId = typeof body.visitorId === 'string' ? body.visitorId.trim().slice(0, 80) : '';

    if (!itemId || itemId.length > 120) {
      return res.status(400).json({ error: 'معرّف المادة غير صالح' });
    }
    if (!getMaterialById(itemId)) {
      return res.status(404).json({ error: 'المادة غير موجودة' });
    }
    if (action !== 'save' && action !== 'unsave') {
      return res.status(400).json({ error: 'إجراء غير صالح' });
    }

    const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown').split(',')[0].trim();
    const cleanVisitorId = /^[A-Za-z0-9_-]{8,80}$/.test(rawVisitorId) ? rawVisitorId : '';
    const actorKey = cleanVisitorId || ip;
    const saveFingerprint = crypto.createHmac('sha256', SESSION_SECRET).update(`${actorKey}:${itemId}`).digest('hex');

    const currentSaves = await updateItemSaves(itemId, saveFingerprint, action);
    res.json({ itemId, saves: currentSaves });
  } catch (err) {
    console.error('POST /api/stats/item-save error:', err);
    res.status(500).json({ error: 'تعذر تحديث عدّاد الحفظ' });
  }
});

/**
 * GET /api/stats/saves
 * جلب أعداد الحفظ لجميع المواد
 */
app.get('/api/stats/saves', async (req, res) => {
  try {
    const saves = await readItemSaveCounts();
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.json({ saves });
  } catch (err) {
    res.status(500).json({ error: 'تعذر جلب أعداد الحفظ' });
  }
});

/**
 * GET /api/stats/admin
 * جلب تفاصيل إحصائية الزوار الشاملة للوحة التحكم
 */
app.get('/api/stats/admin', requireAdmin, async (req, res) => {
  try {
    const [stats, itemSaves] = await Promise.all([readStatsDataAsync(), readItemSaveCounts()]);
    const itemDownloads = stats.itemDownloads || {};

    const topMaterials = Object.keys(stats.materialsReadCount || {}).map((id) => ({
      id,
      title: stats.materialsReadCount[id].title,
      views: stats.materialsReadCount[id].views,
      saves: Math.max(0, Number(itemSaves[id]) || 0),
      downloads: Math.max(0, Number(itemDownloads[id]) || 0)
    })).sort((a, b) => b.views - a.views).slice(0, 10);

    const totalSaves = Object.values(itemSaves).reduce((sum, val) => sum + Math.max(0, Number(val) || 0), 0);
    const avgMinutesPerVisitor = stats.totalVisitors > 0
      ? (stats.totalReadingSeconds / stats.totalVisitors / 60).toFixed(1)
      : '0';

    res.json({
      totalVisitors: stats.totalVisitors || 0,
      registeredUsers: stats.registeredUsers || 0,
      totalReadingSeconds: stats.totalReadingSeconds || 0,
      totalReadingHours: (stats.totalReadingSeconds / 3600).toFixed(1),
      avgMinutesPerVisitor,
      periodStartedAt: analyticsPeriodStart(),
      openingBalance: stats.openingBalance || null,
      pageViews: stats.pageViews || 0,
      totalSaves,
      itemSaves,
      totalDownloads: stats.totalDownloads || 0,
      itemDownloads,
      topMaterials,
      recentSessions: (stats.recentSessions || []).slice(0, 20),
      dailyVisits: stats.dailyVisits || {}
    });
  } catch (err) {
    res.status(500).json({ error: 'تعذر جلب إحصائية الزوار' });
  }
});

/**
 * POST /api/stats/reset
 * تصفير الإحصائيات وبدء الرصد الفعلي من الصفر للمدير
 */
app.post('/api/stats/reset', requireAdmin, async (req, res) => {
  try {
    await updateStatsDataAsync(stats => Object.assign(stats, normalizeStats(null)));
    res.json({ success: true, message: 'تم تصفير الإحصائيات بنجاح وبدء العد الفعلي الدقيق' });
  } catch (err) {
    res.status(500).json({ error: 'تعذر تصفير الإحصائيات' });
  }
});

/**
 * GET /api/files
 * جلب قائمة جميع الملفات مع دعم البحث والفلترة
 */
// ابحث في العربية دون اشتراط التشكيل أو التطويل أو أشكال الألف المختلفة.
function normalizeLibrarySearch(value) {
  return String(value || '').normalize('NFKC').toLowerCase()
    .replace(/\p{M}|\u0640/gu, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

app.get('/api/library-filters', (req, res) => {
  const categories = new Set();
  const speakers = new Map();
  for (const { category, speaker } of getAllMaterials()) {
    if (category) categories.add(category);
    if (speaker) speakers.set(speaker, (speakers.get(speaker) || 0) + 1);
  }
  res.set('Cache-Control', 'public, max-age=60, s-maxage=180');
  res.json({
    categories: [...categories],
    speakers: Array.from(speakers, ([name, itemsCount]) => ({ name, itemsCount }))
  });
});

app.get('/api/files', async (req, res) => {
  try {
    let files = getAllMaterials();
    const { category, speaker, type, format, q, sort } = req.query;

    if (category && category !== 'all') {
      files = files.filter((f) => f.category === category);
    }
    if (speaker) {
      files = files.filter((f) => f.speaker === speaker);
    }
    if (type && type !== 'all') {
      files = files.filter((f) => f.type === type);
    }
    if (format) {
      if (format === 'pdf') files = files.filter((f) => f.type === 'pdf' || f.pdfFile || f.pdfUrl);
      if (format === 'html') files = files.filter((f) => f.type === 'html' || f.htmlFile || f.htmlUrl);
    }
    if (q !== undefined && typeof q !== 'string') {
      return res.status(400).json({ error: 'صيغة البحث غير صالحة' });
    }
    if (q) {
      const terms = normalizeLibrarySearch(q.slice(0, 200)).split(' ').filter(Boolean);
      files = files.filter((f) => {
        const searchable = normalizeLibrarySearch([f.title, f.description, f.speaker, f.category].filter(Boolean).join(' '));
        return terms.every((term) => searchable.includes(term));
      });
    }

    const stats = await readStatsDataAsync();
    files = attachReadCounts(files, stats);

    if (sort === 'popular') {
      files.sort((a, b) => (b.readCount - a.readCount) || (new Date(b.uploadDate) - new Date(a.uploadDate)));
    } else {
      files.sort((a, b) => new Date(b.uploadDate) - new Date(a.uploadDate));
    }
    res.set('Cache-Control', 'public, max-age=60, s-maxage=180, stale-while-revalidate=600');
    if (req.query.compact === 'speaker' && speaker && speaker !== 'all') {
      const cards = files.map(file => compactHomeItem(file));
      const bio = files.find(file => file.speakerBio)?.speakerBio;
      if (bio) cards[0].speakerBio = bio;
      return res.json(cards);
    }
    res.json(req.query.compact === '1' ? files.map(file => compactCard(file)) : files);
  } catch (err) {
    console.error('Files API error:', err);
    res.status(500).json({ error: 'حدث خطأ أثناء جلب قائمة المواد' });
  }
});

/**
 * GET /api/speakers
 * جلب قائمة بأسماء المقدّمين وعدد موادهم
 */
app.get('/api/speakers', (req, res) => {
  try {
    const files = getAllMaterials();
    const speakerMap = {};
    files.forEach((f) => {
      if (f.speaker) {
        if (!speakerMap[f.speaker]) {
          speakerMap[f.speaker] = {
            name: f.speaker,
            itemsCount: 0,
            categories: new Set(),
            image: f.speakerImage || '',
            bio: f.speakerBio || ''
          };
        }
        speakerMap[f.speaker].itemsCount++;
        if (f.speakerImage && !speakerMap[f.speaker].image) {
          speakerMap[f.speaker].image = f.speakerImage;
        }
        if (f.speakerBio && !speakerMap[f.speaker].bio) {
          speakerMap[f.speaker].bio = f.speakerBio;
        }
        if (f.category) speakerMap[f.speaker].categories.add(f.category);
      }
    });
    const list = Object.values(speakerMap).map((s) => ({
      name: s.name,
      itemsCount: s.itemsCount,
      categories: [...s.categories],
      image: s.image,
      bio: s.bio,
    }));
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: 'تعذر جلب قائمة المقدّمين' });
  }
});

/** تحويل رابط Google Drive لصورة متحدث إلى رابط مباشر */
function convertDriveToSpeakerThumb(url) {
  if (!url || typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (!trimmed.toLowerCase().includes('drive.google.com')) return trimmed;
  const m = trimmed.match(/(?:file\/d\/|uc\?[^\s]*id=|open\?id=|thumbnail\?[^\s]*id=|[?&]id=)([a-zA-Z0-9_-]+)/);
  return (m && m[1]) ? `https://drive.google.com/thumbnail?id=${m[1]}&sz=w400` : trimmed;
}

/** تنظيف اسم المتحدث من الألقاب الشائعة للبحث الدقيق */
function cleanSpeakerNameForSearch(rawName) {
  let s = String(rawName || '').trim();
  // إزالة الألقاب العربية والإنجليزية المتكررة في بداية الاسم
  const prefixRe = /^(?:فضيلة\s+|سماحة\s+|معالي\s+|الأستاذ\s+الدكتور\s+|أ\.\s*د\.?\s*|أ\.د\.?\s*|الدكتور\s+|د\.\s*|الشيخ\s+|الإمام\s+|المفتي\s+|القارئ\s+|الحافظ\s+|المهندس\s+|م\.\s*|الأستاذ\s+|أ\.\s*|الحبيب\s+|Sheikh\s+|Shaykh\s+|Dr\.?\s+|Prof\.?\s+)+/i;
  s = s.replace(prefixRe, '').replace(/\s+/g, ' ').trim();
  return s || String(rawName || '').trim();
}

/** التحقق من صلاحية رابط الصورة الشخصية واستبعاد الأيقونات والخرائط وملفات SVG */
function isValidPortraitUrl(url) {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) return false;
  const lower = trimmed.toLowerCase();
  if (lower.endsWith('.svg') || lower.includes('.svg?') || lower.includes('/svg/')) return false;
  const badPatterns = [
    'flag_of', 'map_of', 'location_map', 'locator_map', 'coat_of_arms',
    'emblem', 'commons-logo', 'wikimedia-logo', 'wikipedia-logo', 'wikidata',
    'crystal_clear', 'nuvola_', 'ambox_', 'edit-clear', 'question_book',
    'no_image', 'placeholder', 'default-speaker', 'blank.', 'spacer.',
    '/icon', 'favicon', 'logo.'
  ];
  return !badPatterns.some((pat) => lower.includes(pat));
}

/** جلب قائمة صور مرشّحة للمتحدث من عدة مصادر مستقلة */
async function findSpeakerPhoto({ name, bio, files }) {
  const rawName = String(name || '').trim();
  if (!rawName || rawName.length < 2) return { found: false, photos: [] };

  const cleanedName = cleanSpeakerNameForSearch(rawName);
  const normalizedRaw = rawName.toLowerCase().replace(/\s+/g, ' ');
  const normalizedCleaned = cleanedName.toLowerCase().replace(/\s+/g, ' ');

  const photos = [];
  const seenUrls = new Set();
  const addCandidate = (url, source) => {
    const cleanUrl = convertDriveToSpeakerThumb(url);
    if (!cleanUrl || !isValidPortraitUrl(cleanUrl)) return;
    const dedupKey = cleanUrl.split('#')[0];
    if (seenUrls.has(dedupKey)) return;
    seenUrls.add(dedupKey);
    photos.push({ url: cleanUrl, source });
  };

  // 1. البحث في المواد المسجلة مسبقاً في المكتبة
  try {
    const list = Array.isArray(files) ? files : getAllMaterials();
    list.forEach((f) => {
      const spkRaw = (f.speaker || '').trim().toLowerCase().replace(/\s+/g, ' ');
      const spkClean = cleanSpeakerNameForSearch(f.speaker || '').toLowerCase();
      const img = (f.speakerPhoto || f.speakerImage || '').trim();
      if (img && (spkRaw === normalizedRaw || (spkClean && spkClean === normalizedCleaned))) {
        addCandidate(img, 'المكتبة');
      }
    });
  } catch {}

  const headers = {
    'User-Agent': 'Mudhakkir-Library/1.0 (https://mudhakkir.vercel.app)',
    'Accept': 'application/json',
  };

  const fetchWithTimeout = async (url, opts = {}, ms = 4500) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms);
    try {
      return await fetch(url, { ...opts, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  };

  const words = cleanedName.split(/\s+/).filter(Boolean);
  const shortName = words.length > 2 ? `${words[0]} ${words[words.length - 1]}` : (words.length > 1 ? words.slice(0, 2).join(' ') : '');
  const bioKeywords = String(bio || '').trim().split(/\s+/).filter(w => w.length > 3).slice(0, 2).join(' ');

  const queries = [cleanedName];
  if (bioKeywords) queries.push(`${cleanedName} ${bioKeywords}`);
  if (shortName && shortName !== cleanedName) queries.push(shortName);

  async function collectWikipediaImages(lang, sourceLabel) {
    for (const query of queries) {
      if (!query || query.length < 2) continue;
      try {
        const summaryUrl = `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(query)}`;
        const sumRes = await fetchWithTimeout(summaryUrl, { headers });
        if (sumRes.ok) {
          const sumData = await sumRes.json().catch(() => null);
          const img = sumData && ((sumData.thumbnail && sumData.thumbnail.source) || (sumData.originalimage && sumData.originalimage.source));
          if (img) addCandidate(img, sourceLabel);
        }
      } catch {}

      try {
        const searchUrl = `https://${lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=3&format=json&origin=*`;
        const searchRes = await fetchWithTimeout(searchUrl, { headers });
        if (!searchRes.ok) continue;
        const searchData = await searchRes.json().catch(() => null);
        const hits = (searchData && searchData.query && searchData.query.search) || [];
        const titles = hits.map(h => h.title).filter(Boolean);
        if (titles.length === 0) continue;

        const imgUrl = `https://${lang}.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(titles.join('|'))}&prop=pageimages&piprop=thumbnail|original&pithumbsize=500&format=json&origin=*`;
        const imgRes = await fetchWithTimeout(imgUrl, { headers });
        if (!imgRes.ok) continue;
        const imgData = await imgRes.json().catch(() => null);
        const pages = imgData && imgData.query && imgData.query.pages;
        if (pages) {
          Object.values(pages).forEach((page) => {
            const img = page && ((page.thumbnail && page.thumbnail.source) || (page.original && page.original.source));
            if (img) addCandidate(img, sourceLabel);
          });
        }
      } catch {}
    }
  }

  // 2. DuckDuckGo Image Search (جلب vqd token ثم استعلام i.js)
  try {
    const ddgQuery = `الشيخ ${cleanedName}${bioKeywords ? ' ' + bioKeywords : ''}`;
    const ddgHeaders = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      'Accept-Language': 'ar,en;q=0.9',
    };
    const initRes = await fetchWithTimeout(
      `https://duckduckgo.com/?q=${encodeURIComponent(ddgQuery)}&iax=images&ia=images`,
      { headers: ddgHeaders }
    );
    if (initRes.ok) {
      const initHtml = await initRes.text();
      const vqdMatch = initHtml.match(/vqd=["']?([0-9-]+)["']?/i) || initHtml.match(/vqd=([0-9-]+)/i);
      if (vqdMatch && vqdMatch[1]) {
        const imgApiUrl = `https://duckduckgo.com/i.js?l=wt-wt&o=json&q=${encodeURIComponent(ddgQuery)}&vqd=${encodeURIComponent(vqdMatch[1])}&f=,,,,,&p=1`;
        const ddgRes = await fetchWithTimeout(imgApiUrl, {
          headers: { ...ddgHeaders, Referer: 'https://duckduckgo.com/', Accept: 'application/json' },
        });
        if (ddgRes.ok) {
          const ddgData = await ddgRes.json().catch(() => null);
          const results = (ddgData && ddgData.results) || [];
          results.slice(0, 6).forEach((r) => {
            if (r && r.image) addCandidate(r.image, 'DuckDuckGo');
          });
        }
      }
    }
  } catch {}

  // 3. Openverse API
  try {
    const ovRes = await fetchWithTimeout(
      `https://api.openverse.org/v1/images/?q=${encodeURIComponent(cleanedName)}&page_size=6`,
      { headers }
    );
    if (ovRes.ok) {
      const ovData = await ovRes.json().catch(() => null);
      const ovResults = (ovData && ovData.results) || [];
      ovResults.forEach((r) => {
        if (r && r.url) addCandidate(r.url, 'Openverse');
      });
    }
  } catch {}

  // 4. ويكيبيديا العربية والإنجليزية
  await collectWikipediaImages('ar', 'ويكيبيديا العربية');
  await collectWikipediaImages('en', 'ويكيبيديا الإنجليزية');

  // 5. Wikimedia Commons
  try {
    const commonsUrl = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(cleanedName)}&gsrlimit=6&prop=imageinfo&iiprop=url|mime&iiurlwidth=500&format=json&origin=*`;
    const res = await fetchWithTimeout(commonsUrl, { headers });
    if (res.ok) {
      const data = await res.json().catch(() => null);
      const pages = data && data.query && data.query.pages;
      if (pages) {
        Object.values(pages).forEach((page) => {
          const info = page.imageinfo && page.imageinfo[0];
          if (info && info.mime && info.mime.startsWith('image/') && !info.mime.includes('svg')) {
            addCandidate(info.thumburl || info.url, 'Wikimedia Commons');
          }
        });
      }
    }
  } catch {}

  const limited = photos.slice(0, 12);
  return {
    found: limited.length > 0,
    photoUrl: limited[0] ? limited[0].url : '',
    source: limited[0] ? limited[0].source : '',
    photos: limited,
  };
}

/**
 * GET /api/speaker-photo?name=...&bio=...
 * جلب صورة المقدّم تلقائياً بالاسم والنبذة
 */
app.get('/api/speaker-photo', requireAdmin, async (req, res) => {
  try {
    const name = typeof req.query.name === 'string' ? req.query.name.trim() : '';
    const bio = typeof req.query.bio === 'string' ? req.query.bio.trim().slice(0, 500) : '';
    if (name.length < 2 || name.length > 180) return res.status(400).json({ found: false, error: 'اسم المقدّم غير صالح' });
    const result = await findSpeakerPhoto({
      name,
      bio,
      files: getAllMaterials(),
    });
    res.json(result);
  } catch (err) {
    console.warn('Speaker photo lookup error:', err.message);
    res.json({ found: false });
  }
});

/**
 * POST /api/speakers/sync-photos
 * تحويل روابط Drive وتحديث صور جميع المتحدثين المضافين في المكتبة تلقائياً ومزامنتها مع GitHub
 */
app.post('/api/speakers/sync-photos', requireAdmin, async (req, res) => {
  try {
    const files = readFilesData();
    const lookupCache = new Map();
    let updatedCount = 0;
    let convertedCount = 0;

    async function isBrokenExternalImage(url) {
      if (!url || !url.startsWith('http')) return false;
      if (url.includes('drive.google.com/thumbnail')) return false;
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 3500);
        const headRes = await fetch(url, { method: 'HEAD', signal: controller.signal });
        clearTimeout(timer);
        return !headRes.ok && headRes.status !== 405;
      } catch {
        return false;
      }
    }

    for (let i = 0; i < files.length; i++) {
      const item = files[i];
      const speakerName = (item.speaker || '').trim();
      if (!speakerName || speakerName === 'غير محدد') continue;

      let currentImg = (item.speakerPhoto || item.speakerImage || '').trim();
      if (currentImg && currentImg.toLowerCase().includes('drive.google.com')) {
        const converted = convertDriveToSpeakerThumb(currentImg);
        if (converted !== currentImg) {
          item.speakerImage = converted;
          if (item.speakerPhoto !== undefined) item.speakerPhoto = converted;
          currentImg = converted;
          convertedCount++;
        }
      }

      const needsLookup = !currentImg || (await isBrokenExternalImage(currentImg));
      if (needsLookup) {
        const cacheKey = `${cleanSpeakerNameForSearch(speakerName).toLowerCase()}::${(item.speakerBio || '').trim().slice(0, 40)}`;
        let foundRes;
        if (lookupCache.has(cacheKey)) {
          foundRes = lookupCache.get(cacheKey);
        } else {
          foundRes = await findSpeakerPhoto({ name: speakerName, bio: item.speakerBio, files });
          lookupCache.set(cacheKey, foundRes);
        }

        if (foundRes && foundRes.found && foundRes.photoUrl) {
          item.speakerImage = foundRes.photoUrl;
          if (item.speakerPhoto !== undefined) item.speakerPhoto = foundRes.photoUrl;
          updatedCount++;
        }
      }
    }

    const totalChanges = updatedCount + convertedCount;
    let ghSync = null;
    if (totalChanges > 0) {
      writeFilesData(files);
      const ghCreds = extractGitHubCreds(req);
      if (ghCreds.token && ghCreds.owner && ghCreds.repo) {
        ghSync = await syncFilesJsonToGitHub({
          ...ghCreds,
          content: files,
          message: `تحديث صور المتحدثين تلقائياً (${totalChanges} مادة)`,
        });
      }
    }

    res.json({
      success: true,
      updatedCount,
      convertedCount,
      totalUpdated: totalChanges,
      githubSynced: Boolean(ghSync && ghSync.success),
      message: totalChanges > 0
        ? `تم تحديث ${updatedCount} صورة متحدث وتحويل ${convertedCount} رابط Drive بنجاح.`
        : 'جميع صور المتحدثين محدّثة بالفعل أو لم يُعثر على صور إضافية.'
    });
  } catch (err) {
    console.error('Sync speaker photos error:', err);
    res.status(500).json({ error: err.message || 'تعذر مزامنة صور المتحدثين' });
  }
});

/**
 * GET /api/categories
 * جلب قائمة المجالات والتصنيفات
 */
app.get('/api/categories', (req, res) => {
  try {
    const files = getAllMaterials();
    const categories = [...new Set(files.map((f) => f.category).filter(Boolean))];
    res.json(categories);
  } catch (err) {
    res.status(500).json({ error: 'تعذر جلب التصنيفات' });
  }
});

/**
 * GET /api/files/:id
 * جلب معلومات مادة واحدة بالمعرّف
 */
function relatedCards(files, current, stats) {
  const speaker = (current.speaker || '').trim();
  const category = (current.category || '').trim();
  function priority(file) {
    if (speaker && (file.speaker || '').trim() === speaker) return 0;
    if (category && (file.category || '').trim() === category) return 1;
    return 2;
  }
  const seen = new Set([current.id]);
  const selected = [];
  for (const file of files.slice().sort((a, b) => priority(a) - priority(b) ||
    new Date(b.uploadDate || 0) - new Date(a.uploadDate || 0))) {
    if (!file.id || seen.has(file.id)) continue;
    selected.push(file);
    seen.add(file.id);
    if (selected.length === 3) break;
  }
  return attachReadCounts(selected, stats).map(file => compactCard(file));
}

app.get('/api/files/:id', async (req, res) => {
  try {
    const catalog = getAllMaterials();
    const file = catalog.find(entry => entry.id === req.params.id);
    if (!file) {
      return res.status(404).json({ error: 'المادة غير موجودة' });
    }
    res.set('Cache-Control', 'public, max-age=60, s-maxage=180, stale-while-revalidate=600');
    // Both readers need links and attribution only. Avoid loading analytics here.
    if (req.query.reader === '1') {
      const { id, title, speaker, type, filename, htmlUrl, htmlFile, interactiveUrl,
        pdfUrl, pdfFile, fileUrl, url } = file;
      return res.json({ id, title, speaker, type, filename, htmlUrl, htmlFile, interactiveUrl,
        pdfUrl, pdfFile, fileUrl, url });
    }
    const stats = await readStatsDataAsync();
    const [enriched] = attachReadCounts([file], stats);
    if (req.query.related === '1') enriched.related = relatedCards(catalog, file, stats);
    res.json(enriched);
  } catch (err) {
    res.status(500).json({ error: 'تعذر جلب المادة المطلوبة' });
  }
});

/**
 * GET /api/proxy-pdf/:id
 * تحويل روابط العارض القديم إلى المصدر مباشرةً؛ لا تمرير لملفات PDF عبر Vercel.
 */
app.get('/api/proxy-pdf/:id', (req, res) => {
  try {
    const file = getMaterialById(req.params.id);
    if (!file) return res.status(404).json({ error: 'المادة غير موجودة' });

    const rawPdf = file.pdfUrl || file.pdfFile || file.fileUrl || file.url || file.filename;
    if (!rawPdf || typeof rawPdf !== 'string') {
      return res.status(404).json({ error: 'لا يوجد ملف PDF لهذه المادة' });
    }

    let targetUrl = rawPdf.trim();
    const driveMatch = targetUrl.match(/(?:file\/d\/|uc\?[^\s]*id=|open\?id=|document\/d\/|[?&]id=)([a-zA-Z0-9_-]+)/);
    if (driveMatch && driveMatch[1]) {
      targetUrl = `https://drive.google.com/uc?export=download&id=${driveMatch[1]}`;
    } else if (/^https?:\/\//i.test(targetUrl)) {
      const parsed = new URL(targetUrl);
      if (parsed.protocol !== 'https:') {
        return res.status(400).json({ error: 'رابط PDF يجب أن يستخدم HTTPS' });
      }
      targetUrl = parsed.toString();
    } else {
      const cleanRel = targetUrl.replace(/^\/+/, '').replace(/^public\//i, '');
      const baseName = path.basename(cleanRel);
      const publicCandidates = [
        path.join(PUBLIC_DIR, cleanRel),
        path.join(PUBLIC_DIR, 'pdfs', baseName),
      ];
      const localPublicPath = publicCandidates.find((candidate) =>
        candidate.startsWith(PUBLIC_DIR + path.sep) &&
        fs.existsSync(candidate) &&
        fs.statSync(candidate).isFile()
      );

      if (!localPublicPath && !req.headers.host) {
        return res.status(404).json({ error: 'الملف غير موجود' });
      }

      const webPath = localPublicPath
        ? path.relative(PUBLIC_DIR, localPublicPath).replace(/\\/g, '/')
        : (cleanRel.startsWith('pdfs/') ? cleanRel : `pdfs/${baseName}`);
      targetUrl = '/' + webPath.split('/').map(encodeURIComponent).join('/');
    }

    res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=3600');
    return res.redirect(302, targetUrl);
  } catch (err) {
    console.error('PDF redirect error:', err);
    return res.status(500).json({ error: 'تعذر إعداد تنزيل ملف PDF' });
  }
});

const HTML_IDS_CACHE_TTL_MS = 5 * 60 * 1000;
let registeredHtmlCache = { ids: null, expiresAt: 0 };

function invalidateRegisteredHtmlIdsCache() {
  registeredHtmlCache = { ids: null, expiresAt: 0 };
}

function extractGoogleDriveFileId(value) {
  if (typeof value !== 'string') return '';
  try {
    const url = new URL(value.trim());
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.port) return '';
    if (!['drive.google.com', 'docs.google.com', 'drive.usercontent.google.com'].includes(url.hostname)) return '';
    const pathMatch = url.pathname.match(/\/(?:file|document|presentation)\/d\/([A-Za-z0-9_-]+)(?:\/|$)/);
    const id = pathMatch ? pathMatch[1] : url.searchParams.get('id');
    return id && /^[A-Za-z0-9_-]{10,128}$/.test(id) ? id : '';
  } catch {
    return '';
  }
}

/** المطابقة مع معرّفات HTML المسجلة فعليًا، دون الاحتفاظ بطلبات غير معروفة في الذاكرة. */
function isRegisteredHtmlFileId(fileId) {
  if (!/^[A-Za-z0-9_-]{10,128}$/.test(fileId || '')) return false;
  const now = Date.now();
  if (!registeredHtmlCache.ids || now >= registeredHtmlCache.expiresAt) {
    const ids = new Set();
    const add = value => {
      const id = extractGoogleDriveFileId(value);
      if (id) ids.add(id);
    };
    for (const material of getAllMaterials()) {
      if (!material || typeof material !== 'object') continue;
      add(material.htmlUrl);
      add(material.htmlFile);
      if (!material.htmlUrl && !material.htmlFile && material.type === 'html') add(material.filename);
      if (Array.isArray(material.episodes)) {
        for (const episode of material.episodes) {
          if (!episode || typeof episode !== 'object') continue;
          add(episode.htmlUrl);
          add(episode.htmlFile);
        }
      }
    }
    registeredHtmlCache = { ids, expiresAt: now + HTML_IDS_CACHE_TTL_MS };
  }
  return registeredHtmlCache.ids.has(fileId);
}

const MAX_INTERACTIVE_HTML_BYTES = 12 * 1024 * 1024;
async function readBoundedDriveHtml(response) {
  const length = Number(response.headers.get('content-length'));
  if (Number.isFinite(length) && length > MAX_INTERACTIVE_HTML_BYTES) {
    if (response.body) await response.body.cancel();
    return null;
  }
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_INTERACTIVE_HTML_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks, size).toString('utf8');
  } finally {
    reader.releaseLock();
  }
}

/**
 * GET /api/render-html/:fileId
 * جلب وعرض ملفات HTML المرفوعة على Google Drive كصفحات ويب تفاعلية حقيقية
 * بدلاً من عرض الأكواد والرموز في وضع المعاينة
 */
app.get('/api/render-html/:fileId', async (req, res) => {
  try {
    const { fileId } = req.params;
    if (!fileId || !/^[A-Za-z0-9_-]{10,128}$/.test(fileId)) {
      return res.status(400).send('معرّف الملف غير صالح');
    }

    if (!isRegisteredHtmlFileId(fileId)) {
      return res.status(403).send('هذا الملف غير مسجل في مواد الموقع');
    }

    const driveDownloadUrl = `https://drive.google.com/uc?export=download&id=${fileId}`;
    const response = await fetch(driveDownloadUrl, {
      redirect: 'follow',
      signal: AbortSignal.timeout(15000),
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
      }
    });

    if (!response.ok) {
      return res.status(response.status).send(`تعذر جلب الملف من Google Drive: ${response.statusText}`);
    }

    const rawHtmlContent = await readBoundedDriveHtml(response);
    if (rawHtmlContent === null) return res.status(413).send('الملف التفاعلي يتجاوز الحد المسموح للعرض');
    if (!rawHtmlContent || /^%PDF-/i.test(rawHtmlContent) || rawHtmlContent.slice(0, 4096).includes('\u0000')) {
      return res.status(415).send('الملف المسجل ليس ملف HTML صالحًا');
    }
    const quoteOptionsCleanupScript = `<script>
(function () {
  var TARGETS = { 'الفصل': 1, 'القسم': 1, 'الفقرات': 1 };

  function isElementActive(el, input) {
    if (input && input.checked) return true;
    if (!el || !el.classList) return false;
    if (
      el.classList.contains('active') ||
      el.classList.contains('selected') ||
      el.classList.contains('is-active') ||
      el.classList.contains('checked') ||
      el.classList.contains('on')
    ) return true;
    return (
      el.getAttribute('aria-pressed') === 'true' ||
      el.getAttribute('aria-selected') === 'true' ||
      el.getAttribute('aria-checked') === 'true'
    );
  }

  function findAssociatedInput(el) {
    if (!el) return null;
    if (el.tagName === 'INPUT') return el;
    var nested = el.querySelector('input[type="checkbox"], input[type="radio"]');
    if (nested) return nested;
    var forId = el.getAttribute && el.getAttribute('for');
    return forId ? document.getElementById(forId) : null;
  }

  function deactivateAndHide(el) {
    if (!el || el.getAttribute('data-mudhakkir-removed') === '1') return;
    el.setAttribute('data-mudhakkir-removed', '1');

    var input = findAssociatedInput(el);
    if (isElementActive(el, input)) {
      if (input && input.checked) {
        input.checked = false;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        input.dispatchEvent(new Event('input', { bubbles: true }));
      } else if (typeof el.click === 'function') {
        try { el.click(); } catch (e) {}
      }
    }

    el.style.setProperty('display', 'none', 'important');
    if (input && input !== el) {
      input.setAttribute('data-mudhakkir-removed', '1');
      input.style.setProperty('display', 'none', 'important');
    }
  }

  function pruneQuoteOptions() {
    var root = document.body || document.documentElement;
    if (!root) return;
    var candidates = root.querySelectorAll('button, [role="button"], label, input[type="checkbox"], input[type="radio"]');
    for (var i = 0; i < candidates.length; i++) {
      var el = candidates[i];
      if (el.getAttribute('data-mudhakkir-removed') === '1') continue;
      var text = (el.textContent || '').trim();
      if (!TARGETS[text]) {
        if (el.tagName === 'INPUT') {
          var parentLabel = el.closest('label');
          if (!parentLabel || !TARGETS[(parentLabel.textContent || '').trim()]) continue;
          el = parentLabel;
          if (el.getAttribute('data-mudhakkir-removed') === '1') continue;
        } else {
          continue;
        }
      }
      deactivateAndHide(el);
    }
  }

    function schedulePrune() {
    setTimeout(pruneQuoteOptions, 40);
  }

  document.addEventListener('click', schedulePrune, true);
  document.addEventListener('mouseup', function () {
    setTimeout(pruneQuoteOptions, 80);
  }, true);
  document.addEventListener('touchend', function () {
    setTimeout(pruneQuoteOptions, 120);
  }, true);
})();
</script>`;

    const htmlContent = /<\/body>/i.test(rawHtmlContent)
      ? rawHtmlContent.replace(/<\/body>/i, () => `${quoteOptionsCleanupScript}\n</body>`)
      : `${rawHtmlContent}\n${quoteOptionsCleanupScript}`;

    res.removeHeader('Set-Cookie');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800');
    res.setHeader('CDN-Cache-Control', 'public, s-maxage=86400, stale-while-revalidate=604800');
    res.setHeader('Vercel-CDN-Cache-Control', 'public, s-maxage=86400, stale-while-revalidate=604800');
    res.setHeader('Content-Security-Policy', "sandbox allow-same-origin allow-scripts allow-popups allow-forms allow-orientation-lock; frame-ancestors 'self'; base-uri 'self'; object-src 'none'");
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.send(attachReaderAnnotationBridge(optimizeReaderDocument(htmlContent), 'drive:' + fileId));
  } catch (err) {
    console.error('Error rendering Drive HTML:', err.message);
    if (err.name === 'TimeoutError' || err.name === 'AbortError') return res.status(504).send('انتهت مهلة جلب الملف، يرجى المحاولة لاحقًا');
    res.status(500).send('حدث خطأ أثناء محاولة عرض الملف التفاعلي');
  }
});

/**
 * GET /api/comments/:itemId
 * جلب جميع التعليقات الخاصة بمادة علمية معينة
 */
app.get('/api/comments/:itemId', async (req, res) => {
  try {
    const itemId = String(req.params.itemId || '').trim();
    const commentsData = await readCommentsDataAsync();
    const list = Array.isArray(commentsData[itemId]) ? commentsData[itemId] : [];
    const sorted = [...list].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    const publicComments = sorted.map((comment) => ({
      id: comment.id,
      itemId: comment.itemId,
      userName: comment.userName,
      userAvatar: comment.userAvatar,
      isGoogle: comment.isGoogle,
      content: comment.content,
      createdAt: comment.createdAt,
    }));
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.json(publicComments);
  } catch (err) {
    res.status(500).json({ error: 'تعذر جلب التعليقات' });
  }
});

// حماية ضد إغراق التعليقات (Rate Limiting) لكل عنوان IP
const commentAttempts = new Map();
function checkCommentRateLimit(req, res, next) {
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown').split(',')[0].trim();
  const now = Date.now();
  const windowMs = 10 * 60 * 1000;
  const entry = getRateWindow(commentAttempts, ip, now, windowMs, 4096);
  if (entry.count >= 10) {
    return res.status(429).json({ error: 'تم إرسال تعليقات كثيرة جداً، يرجى الانتظار قليلاً ثم المحاولة مجدداً' });
  }
  entry.count += 1;
  next();
}

/**
 * POST /api/comments/:itemId
 * إضافة تعليق جديد (يتطلب أن يكون المستخدم مسجلاً في الموقع)
 */
app.post('/api/comments/:itemId', checkCommentRateLimit, async (req, res) => {
  try {
    const itemId = String(req.params.itemId || '').trim();
    const material = getMaterialById(itemId);
    if (!material) {
      return res.status(404).json({ error: 'المادة غير موجودة' });
    }

    const { userName, userEmail, userAvatar, content } = req.body || {};

    const rawUserName = typeof userName === 'string' ? userName.replace(/[<>]/g, '').trim() : '';
    const rawUserEmail = typeof userEmail === 'string' ? userEmail.replace(/[<>]/g, '').trim() : '';

    if (!rawUserName && !rawUserEmail) {
      return res.status(401).json({ error: 'التعليق متاح للأعضاء المسجلين في الموقع فقط' });
    }

    const cleanContent = typeof content === 'string' ? content.trim() : '';
    if (!cleanContent || cleanContent.length < 2) {
      return res.status(400).json({ error: 'يرجى كتابة نص التعليق أو الفائدة' });
    }

    if (cleanContent.length > 2000) {
      return res.status(400).json({ error: 'التعليق طويل جداً (الحد الأقصى ٢٠٠٠ حرف)' });
    }

    const rawAvatar = typeof userAvatar === 'string' ? userAvatar.trim() : '';
    const safeAvatar = rawAvatar.startsWith('https://') ? rawAvatar.slice(0, 500) : '';

    // التحقق من توكن المستخدم الموقّع إن وُجد؛ عدم الوثوق بأي ادعاء غير موثّق لـ isGoogle
    const authHeader = req.headers['authorization'] || '';
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const userToken = String(req.headers['x-user-token'] || bearerToken || '').trim();
    const verifiedUser = userToken ? verifyUserToken(userToken) : null;
    if (!verifiedUser || (rawUserEmail && rawUserEmail.toLowerCase() !== verifiedUser.email)) {
      return res.status(401).json({ error: 'انتهت جلسة الدخول أو لم يتم التحقق منها، يرجى تسجيل الدخول مجدداً' });
    }
    const isVerifiedGoogle = verifiedUser.isGoogle === true;

    const fallbackName = verifiedUser.email.split('@')[0];
    const safeUserName = (rawUserName || fallbackName || 'طالب علم').slice(0, 80);
    const safeUserEmail = verifiedUser.email.slice(0, 120);

    const newComment = {
      id: crypto.randomUUID(),
      itemId,
      userName: safeUserName,
      userEmail: safeUserEmail,
      userAvatar: safeAvatar,
      isGoogle: isVerifiedGoogle,
      content: cleanContent,
      createdAt: new Date().toISOString()
    };

    const saved = await mutateComments(commentsData => {
      if (!Array.isArray(commentsData[itemId])) commentsData[itemId] = [];
      commentsData[itemId].unshift(newComment);
    });
    if (!saved) {
      return res.status(500).json({ error: 'تعذر حفظ التعليق في قاعدة البيانات' });
    }

    res.status(201).json({
      success: true,
      message: 'تم نشر تعليقك المبارك بنجاح!',
      comment: {
        id: newComment.id,
        itemId: newComment.itemId,
        userName: newComment.userName,
        userAvatar: newComment.userAvatar,
        isGoogle: newComment.isGoogle,
        content: newComment.content,
        createdAt: newComment.createdAt,
      }
    });
  } catch (err) {
    console.error('Error adding comment:', err);
    res.status(500).json({ error: 'حدث خطأ أثناء حفظ التعليق' });
  }
});

/**
 * DELETE /api/comments/:itemId/:commentId
 * حذف تعليق (للمدير)
 */
app.delete('/api/comments/:itemId/:commentId', requireAdmin, async (req, res) => {
  try {
    const itemId = String(req.params.itemId || '').trim();
    const commentId = String(req.params.commentId || '').trim();
    const saved = await mutateComments(commentsData => {
      if (!Array.isArray(commentsData[itemId])) return false;
      const filtered = commentsData[itemId].filter(c => c.id !== commentId);
      if (filtered.length === commentsData[itemId].length) return false;
      commentsData[itemId] = filtered;
    });
    if (!saved) {
      return res.status(404).json({ error: 'التعليق غير موجود' });
    }
    res.json({ success: true, message: 'تم حذف التعليق بنجاح' });
  } catch (err) {
    res.status(500).json({ error: 'تعذر حذف التعليق' });
  }
});

/** جلب معرّف Google Client ID من متغير البيئة أولاً ثم من ملف الإعدادات */
function getEffectiveGoogleClientId(cfg) {
  const config = cfg || readAdminConfig();
  return (process.env.GOOGLE_CLIENT_ID || config.googleClientId || '').trim();
}

/** جلب بريد المدير المعتمد من متغير البيئة أولاً ثم من ملف الإعدادات */
function getEffectiveAdminEmail(cfg) {
  const config = cfg || readAdminConfig();
  return (process.env.ADMIN_EMAIL || config.adminEmail || '').toLowerCase().trim();
}

/**
 * GET /api/admin-config
 * جلب معرّف Google Client ID وإعدادات الظهور فقط للعامة (ولا يكشف بريد المدير إلا للمدير الموثق)
 */
app.get('/api/admin-config', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const cfg = readAdminConfig();
  const response = {
    googleClientId: getEffectiveGoogleClientId(cfg),
    showAdminEntry: cfg.showAdminEntry === true
  };
  if (isRequestAdmin(req)) {
    response.adminEmail = getEffectiveAdminEmail(cfg);
  }
  res.json(response);
});

/**
 * POST /api/admin-config
 * حفظ وتعيين بريد المدير المعتمد ومعرّف Google Client ID
 */
app.post('/api/admin-config', requireAdmin, (req, res) => {
  try {
    const { adminEmail, googleClientId, showAdminEntry } = req.body || {};
    const cfg = readAdminConfig();
    if (adminEmail !== undefined) cfg.adminEmail = (adminEmail || '').toLowerCase().trim();
    if (googleClientId !== undefined) cfg.googleClientId = (googleClientId || '').trim();
    if (showAdminEntry !== undefined) cfg.showAdminEntry = Boolean(showAdminEntry);
    writeAdminConfig(cfg);
    res.json({ success: true, adminEmail: cfg.adminEmail, googleClientId: cfg.googleClientId, showAdminEntry: cfg.showAdminEntry, message: 'تم حفظ إعدادات الإدارة بنجاح' });
  } catch (err) {
    res.status(500).json({ error: 'تعذر حفظ إعدادات الإدارة' });
  }
});

/**
 * GET /api/github-config
 * جلب حالة إعدادات النشر التلقائي عبر GitHub (لا يكشف أي بيانات حساسة لغير المدير الموثق)
 */
app.get('/api/github-config', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const cfg = readGitHubConfig();
  const isConfigured = Boolean(cfg.owner && cfg.repo && cfg.token);
  const isAdmin = isRequestAdmin(req);

  if (!isAdmin) {
    return res.json({ configured: isConfigured, enabled: isConfigured });
  }

  // لا نرسل قيمة GITHUB_TOKEN الحقيقية إلى الواجهة الأمامية أبداً لحمايته
  res.json({
    configured: isConfigured,
    enabled: isConfigured,
    source: cfg.source || 'file',
    owner: cfg.owner || '',
    repo: cfg.repo || '',
    branch: cfg.branch || 'main',
    hasToken: Boolean(cfg.token)
  });
});

/**
 * POST /api/github-config
 * حفظ إعدادات النشر التلقائي عبر GitHub على الخادم بشكل دائم
 */
app.post('/api/github-config', requireAdmin, (req, res) => {
  try {
    const { owner, repo, token } = req.body || {};
    const cfg = readGitHubConfig();
    if (owner !== undefined) cfg.owner = (owner || '').trim();
    if (repo !== undefined) cfg.repo = (repo || '').trim();
    if (token !== undefined) cfg.token = (token || '').trim();
    writeGitHubConfig(cfg);
    res.json({ success: true, message: 'تم حفظ إعدادات GitHub بنجاح', owner: cfg.owner, repo: cfg.repo });
  } catch (err) {
    res.status(500).json({ error: 'تعذر حفظ إعدادات GitHub على الخادم' });
  }
});

/**
 * POST /api/verify-admin
 * التحقق من صحة كلمة مرور المدير أو التوكن وإصدار توكن جلسة موقّع
 */
app.post('/api/verify-admin', checkAuthRateLimit, requireAdmin, (req, res) => {
  res.json({
    valid: true,
    token: createAdminToken(),
    message: 'تم التحقق من صلاحيات المدير بنجاح'
  });
});

// ──────────────────────────────────────────────
// المصادقة الحقيقية عبر حساب Google فقط
// ──────────────────────────────────────────────

/** POST /api/auth/google — التحقق من توكن Google Identity رسمياً عبر خادم Google */
app.post('/api/auth/google', checkAuthRateLimit, (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const { credential } = req.body || {};
  if (!credential || typeof credential !== 'string') {
    return res.status(400).json({ error: 'رمز التحقق من Google غير متوفر' });
  }

  const cfg = readAdminConfig();
  const effectiveGoogleClientId = getEffectiveGoogleClientId(cfg);
  if (!effectiveGoogleClientId) {
    return res.status(503).json({ error: 'تسجيل الدخول بحساب Google غير مفعّل بعد في إعدادات الموقع' });
  }

  https.get(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`, (gRes) => {
    let data = '';
    gRes.on('data', chunk => data += chunk);
    gRes.on('end', async () => {
      try {
        if (gRes.statusCode !== 200) {
          recordFailedAuth(req);
          return res.status(401).json({ error: 'تعذر التحقق من حساب Google' });
        }
        const info = JSON.parse(data);
        if (info.aud !== effectiveGoogleClientId) {
          recordFailedAuth(req);
          return res.status(401).json({ error: 'معرّف التطبيق في Google غير مطابق' });
        }
        if (info.email_verified !== 'true' || !info.email) {
          return res.status(401).json({ error: 'البريد الإلكتروني في Google غير موثق' });
        }

        const cleanEmail = info.email.toLowerCase().trim();
        const adminEmail = getEffectiveAdminEmail(cfg);
        const isAdmin = Boolean(adminEmail && cleanEmail === adminEmail);

        try {
          const emailHash = crypto.createHmac('sha256', SESSION_SECRET).update(cleanEmail).digest('hex');
          await updateStatsDataAsync(stats => {
            if (stats.knownRegisteredUsers.includes(emailHash)) return false;
            stats.knownRegisteredUsers.push(emailHash);
            stats.registeredUsers += 1;
          });
        } catch (statsErr) {
          console.warn('Google auth stats update warning:', statsErr.message);
        }

        res.json({
          success: true,
          isAdmin,
          adminToken: isAdmin ? createAdminToken() : null,
          userToken: createUserToken(cleanEmail),
          user: {
            name: info.name || cleanEmail.split('@')[0],
            email: cleanEmail,
            picture: info.picture || 'assets/logo.jpg',
            isGoogle: true,
            verified: true
          }
        });
      } catch {
        res.status(500).json({ error: 'خطأ في قراءة استجابة Google' });
      }
    });
  }).on('error', () => {
    res.status(502).json({ error: 'تعذر الاتصال بخدمة التحقق من Google' });
  });
});

/** GET /api/auth/session — التحقق من جلسة المستخدم واستعادة توكن المدير عند المطابقة */
app.get('/api/auth/session', (req, res) => {
  res.set('Cache-Control', 'no-store');
  const userToken = String(req.headers['x-user-token'] || '').trim();
  const verifiedUser = verifyUserToken(userToken);
  const cfg = readAdminConfig();
  const adminEmail = getEffectiveAdminEmail(cfg);
  const cleanEmail = verifiedUser ? String(verifiedUser.email || '').toLowerCase().trim() : '';
  const isAdmin = Boolean(verifiedUser && verifiedUser.isGoogle === true && adminEmail && cleanEmail === adminEmail);

  if (isAdmin) {
    return res.json({
      valid: true,
      isAdmin: true,
      adminToken: createAdminToken()
    });
  }

  return res.json({
    valid: Boolean(verifiedUser),
    isAdmin: false,
    adminToken: null
  });
});

/**
 * POST /api/github-test
 * فحص صحة بيانات ربط مستودع GitHub
 */
app.post('/api/github-test', requireAdmin, (req, res) => {
  const { owner, repo, token } = extractGitHubCreds(req);
  if (!owner || !repo || !token) {
    return res.status(400).json({ error: 'يرجى إدخال اسم المستخدم، والمستودع، ورمز الـ Token' });
  }

  const testOptions = {
    hostname: 'api.github.com',
    path: `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
    method: 'GET',
    headers: {
      'User-Agent': 'Mudhakkir-Website-AutoSync',
      'Authorization': `Bearer ${token}`,
      'Accept': 'application/vnd.github+json',
    },
  };

  const testReq = https.request(testOptions, (ghRes) => {
    let body = '';
    ghRes.on('data', c => body += c);
    ghRes.on('end', () => {
      if (ghRes.statusCode === 200) {
        return res.json({ success: true, message: 'تم التحقق من مستودع GitHub بنجاح!' });
      }
      return res.status(400).json({ error: `فشل الاتصال بـ GitHub (كود ${ghRes.statusCode}): تأكد من صحة الرمز واسم المستودع والصلاحيات (repo contents)` });
    });
  });

  testReq.on('error', err => res.status(500).json({ error: 'خطأ اتصال: ' + err.message }));
  testReq.end();
});

/** معالجة ملف مرفوع عبر Multer (من الذاكرة إلى GitHub على Vercel أو من القرص محلياً) */
async function processUploadedFile(f, titleLabel, ghCreds) {
  const ext = path.extname(f.originalname || '').toLowerCase();
  if (['.html', '.htm'].includes(ext)) {
    const original = f.buffer || (f.path ? await fs.promises.readFile(f.path) : null);
    if (original) {
      const html = original.toString('utf8');
      const optimized = replaceEmbeddedSharedFonts(html, true);
      if (optimized !== html) {
        if (f.buffer) f.buffer = Buffer.from(optimized, 'utf8');
        else await fs.promises.writeFile(f.path, optimized, 'utf8');
      }
    }
  }
  if (f.buffer) {
    if (!ghCreds.token || !ghCreds.owner || !ghCreds.repo) {
      throw new Error('رفع الملفات المباشر على Vercel يتطلب ضبط متغيرات GitHub (GITHUB_TOKEN, GITHUB_OWNER, GITHUB_REPO)');
    }
    const uniqueName = `${crypto.randomUUID()}${ext}`;
    const isPdf = ext === '.pdf';
    const repoPath = isPdf ? `public/pdfs/${uniqueName}` : `uploads/${uniqueName}`;
    const upRes = await uploadFileToGitHub({
      ...ghCreds,
      repoPath,
      base64Content: f.buffer.toString('base64'),
      message: `رفع ملف: ${titleLabel} (${uniqueName})`,
    });
    if (!upRes.success) {
      throw new Error(upRes.error || 'فشل رفع الملف إلى مستودع GitHub');
    }
    return { isPdf, value: isPdf ? `/pdfs/${uniqueName}` : uniqueName };
  }
  return { isPdf: ext === '.pdf', value: f.filename };
}

/** رفع صورة عامة (غلاف مادة أو صورة متحدث) إلى public/images/<subdir>/ */
async function processUploadedPublicImage(f, subdir, label, ghCreds) {
  const ext = path.extname(f.originalname || '.jpg').toLowerCase() || '.jpg';
  const uniqueName = `${crypto.randomUUID()}${ext}`;
  const publicPath = `/images/${subdir}/${uniqueName}`;
  if (f.buffer) {
    if (!ghCreds.token || !ghCreds.owner || !ghCreds.repo) {
      throw new Error('رفع الصور على Vercel يتطلب ضبط متغيرات GitHub (GITHUB_TOKEN, GITHUB_OWNER, GITHUB_REPO)');
    }
    const upRes = await uploadFileToGitHub({
      ...ghCreds,
      repoPath: `public/images/${subdir}/${uniqueName}`,
      base64Content: f.buffer.toString('base64'),
      message: `رفع صورة (${subdir}): ${label || uniqueName}`,
    });
    if (!upRes.success) {
      throw new Error(upRes.error || 'فشل رفع الصورة إلى GitHub');
    }
    return publicPath;
  }

  const targetDir = path.join(PUBLIC_DIR, 'images', subdir);
  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
  }
  const destPath = path.join(targetDir, uniqueName);
  fs.copyFileSync(f.path, destPath);
  try { fs.unlinkSync(f.path); } catch {}
  return publicPath;
}

function validateYoutubeUrl(rawUrl) {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return { valid: true, value: '' };
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') {
      return { valid: false, error: 'رابط يوتيوب يجب أن يبدأ بـ https://' };
    }
    const host = parsed.hostname.toLowerCase();
    const allowedHosts = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be', 'www.youtu.be']);
    if (!allowedHosts.has(host)) {
      return { valid: false, error: 'يُسمح فقط بروابط يوتيوب الرسمية (youtube.com أو youtu.be)' };
    }
    return { valid: true, value: trimmed };
  } catch {
    return { valid: false, error: 'صيغة رابط يوتيوب غير صحيحة' };
  }
}

/**
 * POST /api/upload
 * إضافة وتوثيق مادة علمية جديدة (رابط جوجل درايف أو رفع ملف محلي) مع مزامنة GitHub
 */
app.post('/api/upload', requireAdmin, uploadMiddleware, async (req, res) => {
  try {
    const {
      title,
      speaker,
      category,
      type = 'محاضرة',
      reviewStatus = 'مراجَع',
      originalSourceUrl,
      youtubeUrl,
      description,
      featured,
      episodes,
      htmlUrl,
      pdfUrl,
      coverImage,
      coverUrl,
      speakerImage,
      speakerImageUrl,
      speakerBio,
    } = req.body;

    if (!title || !title.trim()) {
      return res.status(400).json({ error: 'عنوان المادة مطلوب' });
    }

    const configuredCreds = extractGitHubCreds(req);
    if (IS_VERCEL && !(configuredCreds.token && configuredCreds.owner && configuredCreds.repo)) {
      return res.status(503).json({ error: 'تعذر حفظ المادة: ربط GitHub غير مكتمل' });
    }

    const ytCheck = validateYoutubeUrl(youtubeUrl);
    if (!ytCheck.valid) {
      return res.status(400).json({ error: ytCheck.error });
    }

    let finalHtmlUrl = (htmlUrl || '').trim();
    let finalPdfUrl = (pdfUrl || '').trim();
    let finalCoverImage = (coverImage || coverUrl || '').trim();
    let finalSpeakerImage = (speakerImage || speakerImageUrl || '').trim();
    const finalSpeakerBio = (speakerBio || '').trim();

    const ghCreds = extractGitHubCreds(req);

    // إذا تم رفع ملفات عبر Multer (من القرص محلياً أو من الذاكرة إلى GitHub على Vercel)
    if (req.files) {
      if (req.files.htmlFile && req.files.htmlFile[0]) {
        const uploaded = await processUploadedFile(req.files.htmlFile[0], title.trim(), ghCreds);
        finalHtmlUrl = uploaded.value;
      }
      if (req.files.pdfFile && req.files.pdfFile[0]) {
        const uploaded = await processUploadedFile(req.files.pdfFile[0], title.trim(), ghCreds);
        finalPdfUrl = uploaded.value;
      }
      if (req.files.file && req.files.file[0]) {
        const uploaded = await processUploadedFile(req.files.file[0], title.trim(), ghCreds);
        if (uploaded.isPdf) finalPdfUrl = uploaded.value;
        else finalHtmlUrl = uploaded.value;
      }
      if (req.files.speakerPhotoFile && req.files.speakerPhotoFile[0]) {
        finalSpeakerImage = await processUploadedPublicImage(req.files.speakerPhotoFile[0], 'speakers', speaker, ghCreds);
      }
      if (req.files.coverFile && req.files.coverFile[0]) {
        finalCoverImage = await processUploadedPublicImage(req.files.coverFile[0], 'covers', title.trim(), ghCreds);
      }
    }

    let parsedEpisodes = [];
    if (episodes) {
      try {
        parsedEpisodes = typeof episodes === 'string' ? JSON.parse(episodes) : episodes;
      } catch {}
    }

    const fileEntry = {
      id: crypto.randomUUID(),
      title: title.trim(),
      speaker: (speaker || 'غير محدد').trim(),
      category: (category || 'عام').trim(),
      type: type.trim(),
      description: (description || '').trim(),
      originalSourceUrl: (originalSourceUrl || '').trim(),
      youtubeUrl: ytCheck.value,
      reviewStatus: reviewStatus.trim(),
      featured: featured === 'true' || featured === true,
      htmlFile: finalHtmlUrl,
      pdfFile: finalPdfUrl,
      htmlUrl: finalHtmlUrl,
      pdfUrl: finalPdfUrl,
      coverImage: finalCoverImage,
      speakerImage: finalSpeakerImage,
      speakerBio: finalSpeakerBio,
      filename: finalHtmlUrl || finalPdfUrl || '',
      episodes: Array.isArray(parsedEpisodes) ? parsedEpisodes : [],
      uploadDate: new Date().toISOString(),
    };

    const files = readFilesData();
    files.unshift(fileEntry);

    // مزامنة تلقائية مع مستودع GitHub
    let ghSync = null;
    if (ghCreds.token && ghCreds.owner && ghCreds.repo) {
      ghSync = await syncFilesJsonToGitHub({
        ...ghCreds,
        content: files,
        message: `إضافة مادة: ${fileEntry.title}`,
        transformLatest: (latest) => [fileEntry, ...latest.filter((item) => item.id !== fileEntry.id)],
      });
      if (!ghSync.success) {
        return res.status(ghSync.statusCode === 409 ? 409 : 502).json({
          error: ghSync.error || 'فشل تحديث ملف data/files.json في مستودع GitHub',
          file: fileEntry,
        });
      }
    }
    if (!ghSync && !writeFilesData(files)) return res.status(500).json({ error: 'تعذر حفظ المادة' });

    res.status(201).json({
      message: (ghSync && ghSync.success)
        ? 'تم حفظ المادة وتحديث مستودع GitHub بنجاح! سيتم نشرها تلقائياً على الموقع خلال ثوانٍ.'
        : 'تم حفظ المادة بنجاح.',
      file: fileEntry,
      githubSynced: Boolean(ghSync && ghSync.success),
    });
  } catch (err) {
    console.error('Upload handler error:', err);
    res.status(500).json({ error: err.message || 'حدث خطأ أثناء معالجة إضافة المادة' });
  }
});

/**
 * PUT /api/files/:id
 * تعديل البيانات الوصفية وروابط مادة منشورة (مع دعم استبدال ملف HTML عبر FormData) ومزامنة GitHub
 */
app.put('/api/files/:id', requireAdmin, uploadMiddleware, async (req, res) => {
  try {
    const {
      title,
      speaker,
      category,
      type,
      description,
      originalSourceUrl,
      youtubeUrl,
      reviewStatus,
      featured,
      pdfUrl,
      htmlUrl,
      coverImage,
      coverUrl,
      speakerImage,
      speakerImageUrl,
      speakerBio,
    } = req.body || {};

    const ghCreds = extractGitHubCreds(req);
    const connected = Boolean(ghCreds.token && ghCreds.owner && ghCreds.repo);
    if (IS_VERCEL && !connected) return res.status(503).json({ error: 'ربط GitHub غير مكتمل' });
    const files = connected ? (await readGitHubCatalog(ghCreds)).files : readFilesData();
    const index = files.findIndex((f) => f.id === req.params.id);

    if (index === -1) {
      return res.status(404).json({ error: 'المادة غير موجودة' });
    }

    // Work on a copy: validation or upload failure must not mutate the live cache.
    const current = { ...files[index] };
    const baseRevision = req.body?.baseRevision || materialRevision(files[index]);
    if (baseRevision !== materialRevision(files[index])) return res.status(409).json({ error: materialConflict().message });

    const textFields = ['title', 'speaker', 'category', 'type', 'description', 'originalSourceUrl',
      'youtubeUrl', 'reviewStatus', 'pdfUrl', 'htmlUrl', 'coverImage', 'coverUrl',
      'speakerImage', 'speakerImageUrl', 'speakerBio'];
    if (textFields.some((key) => (req.body || {})[key] !== undefined && typeof req.body[key] !== 'string')) {
      return res.status(400).json({ error: 'حقول بيانات المادة يجب أن تكون نصوصًا' });
    }
    if (title !== undefined && !title.trim()) {
      return res.status(400).json({ error: 'عنوان المادة مطلوب' });
    }
    if (IS_VERCEL && (!ghCreds.token || !ghCreds.owner || !ghCreds.repo)) {
      return res.status(503).json({ error: 'تعذر حفظ التعديل: ربط GitHub غير مكتمل' });
    }

    if (title !== undefined) current.title = title.trim();
    if (speaker !== undefined) current.speaker = speaker.trim();
    if (category !== undefined) current.category = category.trim();
    if (type !== undefined) current.type = type.trim();
    if (description !== undefined) current.description = description.trim();
    if (originalSourceUrl !== undefined) current.originalSourceUrl = originalSourceUrl.trim();
    if (youtubeUrl !== undefined) {
      const ytCheck = validateYoutubeUrl(youtubeUrl);
      if (!ytCheck.valid) {
        return res.status(400).json({ error: ytCheck.error });
      }
      current.youtubeUrl = ytCheck.value;
    }
    if (reviewStatus !== undefined) current.reviewStatus = reviewStatus.trim();
    if (featured !== undefined) current.featured = featured === true || featured === 'true';
    if (pdfUrl !== undefined) {
      current.pdfUrl = pdfUrl.trim();
      current.pdfFile = pdfUrl.trim();
    }
    if (htmlUrl !== undefined) {
      current.htmlUrl = htmlUrl.trim();
      current.htmlFile = htmlUrl.trim();
    }
    if (coverImage !== undefined || coverUrl !== undefined) {
      const incomingCover = (coverImage !== undefined ? coverImage : coverUrl).trim();
      current.coverImage = incomingCover;
      if (current.coverUrl !== undefined) current.coverUrl = incomingCover;
    }
    if (speakerImage !== undefined || speakerImageUrl !== undefined) {
      current.speakerImage = (speakerImage !== undefined ? speakerImage : speakerImageUrl).trim();
    }
    if (speakerBio !== undefined) {
      current.speakerBio = speakerBio.trim();
    }

    // استبدال الملفات مع الحفاظ على هوية المادة وعدّاد القراءات.
    if (req.files) {
      for (const field of ['htmlFile', 'pdfFile', 'file']) {
        const replacement = req.files[field] && req.files[field][0];
        if (!replacement) continue;
        const uploaded = await processUploadedFile(replacement, current.title || req.params.id, ghCreds);
        if (uploaded.isPdf) {
          current.pdfUrl = uploaded.value;
          current.pdfFile = uploaded.value;
        } else {
          current.htmlUrl = uploaded.value;
          current.htmlFile = uploaded.value;
        }
      }
      if (req.files.speakerPhotoFile && req.files.speakerPhotoFile[0]) {
        const uploadedSpeakerPath = await processUploadedPublicImage(req.files.speakerPhotoFile[0], 'speakers', current.speaker, ghCreds);
        current.speakerImage = uploadedSpeakerPath;
        current.speakerPhoto = uploadedSpeakerPath;
      }
      if (req.files.coverFile && req.files.coverFile[0]) {
        const uploadedCoverPath = await processUploadedPublicImage(req.files.coverFile[0], 'covers', current.title || req.params.id, ghCreds);
        current.coverImage = uploadedCoverPath;
        if (current.coverUrl !== undefined) current.coverUrl = uploadedCoverPath;
      }
    }

    if (htmlUrl !== undefined || pdfUrl !== undefined ||
        (req.files && (req.files.htmlFile || req.files.pdfFile || req.files.file))) {
      current.filename = current.htmlUrl || current.htmlFile || current.pdfUrl || current.pdfFile || '';
    }
    current.updatedAt = new Date().toISOString();

    files[index] = current;

    // مزامنة مع GitHub
    let ghSync = null;
    if (ghCreds.token && ghCreds.owner && ghCreds.repo) {
      ghSync = await syncFilesJsonToGitHub({
        ...ghCreds,
        content: files,
        message: `تعديل مادة: ${current.title}`,
        transformLatest: (latest) => {
          const idx = latest.findIndex((f) => f.id === req.params.id);
          if (idx === -1 || materialRevision(latest[idx]) !== baseRevision) throw materialConflict();
          const updated = [...latest];
          updated[idx] = current;
          return updated;
        },
      });
      if (!ghSync.success) {
        return res.status(ghSync.statusCode === 409 ? 409 : 502).json({
          error: ghSync.error || 'فشل تحديث ملف data/files.json في مستودع GitHub',
          file: current,
        });
      }
    }

    // GitHub sync commits the cache only on success. Local mode saves here instead.
    if (!ghSync || !ghSync.success) {
      if (!writeFilesData(files)) {
        return res.status(500).json({ error: 'تعذر حفظ تعديلات المادة' });
      }
    }

    res.json({
      message: (ghSync && ghSync.success)
        ? 'تم تحديث بيانات المادة وتحديث مستودع GitHub بنجاح!'
        : 'تم تحديث بيانات المادة بنجاح',
      file: current,
      githubSynced: Boolean(ghSync && ghSync.success),
    });
  } catch (err) {
    console.error('Update error:', err);
    res.status(500).json({ error: err.message || 'حدث خطأ أثناء تحديث بيانات المادة' });
  }
});

/**
 * DELETE /api/files/:id
 * حذف مادة بالمعرّف مع مزامنة GitHub
 */
app.delete('/api/files/:id', requireAdmin, async (req, res) => {
  try {
    const ghCreds = extractGitHubCreds(req);
    const connected = Boolean(ghCreds.token && ghCreds.owner && ghCreds.repo);
    if (IS_VERCEL && !connected) return res.status(503).json({ error: 'ربط GitHub غير مكتمل' });
    const files = connected ? (await readGitHubCatalog(ghCreds)).files : readFilesData();
    const index = files.findIndex((f) => f.id === req.params.id);

    if (index === -1) {
      return res.status(404).json({ error: 'المادة غير موجودة' });
    }

    const removed = files[index];
    const revision = req.get('x-material-revision') || materialRevision(removed);
    if (revision !== materialRevision(removed)) return res.status(409).json({ error: materialConflict().message });
    files.splice(index, 1);

    let ghSync = null;
    if (connected) {
      ghSync = await syncFilesJsonToGitHub({
        ...ghCreds,
        content: files,
        message: `حذف مادة: ${removed.title}`,
        transformLatest: latest => {
          const current = latest.find(f => f.id === req.params.id);
          if (!current || materialRevision(current) !== revision) throw materialConflict();
          return latest.filter(f => f.id !== req.params.id);
        }
      });
      if (!ghSync.success) return res.status(ghSync.statusCode === 409 ? 409 : 502).json({ error: ghSync.error });
    } else if (!writeFilesData(files)) {
      return res.status(500).json({ error: 'تعذر حفظ حذف المادة' });
    }

    // حذف الملفات المحلية إن كانت موجودة في uploads (خارج بيئة Vercel للقراءة فقط)
    if (!IS_VERCEL) {
      [removed.htmlFile, removed.pdfFile, removed.filename].forEach((file) => {
        if (typeof file === 'string' && /^(?:\/uploads\/|uploads\/)?[A-Za-z0-9_.-]+$/.test(file)) {
          try {
            const safeName = path.basename(file);
            if (files.some(item => JSON.stringify(item).includes(safeName))) return;
            const fullPath = path.join(UPLOADS_DIR, safeName);
            if (fs.existsSync(fullPath)) {
              fs.unlinkSync(fullPath);
            }
          } catch (e) {
            console.warn('Failed to unlink local file:', e.message);
          }
        }
      });
    }

    res.json({
      message: (ghSync && ghSync.success)
        ? 'تم حذف المادة وتحديث مستودع GitHub بنجاح!'
        : 'تم حذف المادة بنجاح',
      file: removed,
      githubSynced: Boolean(ghSync && ghSync.success),
    });
  } catch (err) {
    console.error('Delete error:', err);
    res.status(500).json({ error: err.message || 'حدث خطأ أثناء حذف المادة' });
  }
});

// ──────────────────────────────────────────────
// مسارات المستجدات والاستفتاءات (Posts & Polls)
// ──────────────────────────────────────────────
const ALLOWED_POST_TYPES = new Set(['working', 'teaser', 'completed', 'poll']);
const voteAttempts = new Map();

function checkVoteRateLimit(req, res, next) {
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown').split(',')[0].trim();
  const now = Date.now();
  const windowMs = 10 * 60 * 1000;
  const entry = voteAttempts.get(ip) || { count: 0, resetAt: now + windowMs };
  if (now > entry.resetAt) {
    entry.count = 0;
    entry.resetAt = now + windowMs;
  }
  if (entry.count >= 15) {
    return res.status(429).json({ error: 'تم إرسال محاولات تصويت كثيرة، يرجى الانتظار قليلاً' });
  }
  entry.count += 1;
  voteAttempts.set(ip, entry);
  next();
}

const MAX_POST_DATA_IMAGE_BYTES = 180 * 1024; // 180KB حد أقصى صارم لصور base64 المضغوطة

function isSafePostImageUrl(rawUrl) {
  if (rawUrl === undefined || rawUrl === null || rawUrl === '') return { valid: true, value: '' };
  if (typeof rawUrl !== 'string') return { valid: false, value: '' };
  const trimmed = rawUrl.trim();
  if (!trimmed) return { valid: true, value: '' };
  if (/[\s<>"'`]/.test(trimmed)) {
    return { valid: false, value: '' };
  }
  if (/^data:image\/(jpeg|webp);base64,/i.test(trimmed)) {
    if (trimmed.length > MAX_POST_DATA_IMAGE_BYTES) {
      return { valid: false, value: '' };
    }
    const commaIdx = trimmed.indexOf(',');
    const mimePrefix = trimmed.slice(0, commaIdx + 1).toLowerCase();
    const b64Part = trimmed.slice(commaIdx + 1);
    if (!b64Part || !/^[A-Za-z0-9+/]+=*$/.test(b64Part)) {
      return { valid: false, value: '' };
    }
    return { valid: true, value: mimePrefix + b64Part };
  }
  if (trimmed.length > 500) {
    return { valid: false, value: '' };
  }
  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//') || trimmed.includes('..')) {
      return { valid: false, value: '' };
    }
    return { valid: true, value: trimmed };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') {
      return { valid: false, value: '' };
    }
    return { valid: true, value: parsed.toString() };
  } catch {
    return { valid: false, value: '' };
  }
}

const ALLOWED_POST_MEDIA_KINDS = new Set(['general', 'lecture', 'series']);

// Keep post content and engagement in the same versioned document so an
// administrator edit cannot overwrite a concurrent vote or like.
async function readPostStateSnapshot(stateId, redisKey, empty) {
  if (isHybridStorageEnabled()) {
    if (!hasSupabaseStorageConfig()) throw new Error('Supabase post storage unavailable');
    const query = new URLSearchParams({ key: `eq.${scopedStateId(stateId)}`, select: 'value,updated_at' });
    const response = await fetch(`${SUPABASE_REST_URL}/rest/v1/${SUPABASE_STATE_TABLE}?${query}`, {
      headers: getSupabaseRequestHeaders({ Accept: 'application/json' })
    });
    if (!response.ok) throw new Error('Post storage read failed');
    const rows = await response.json();
    if (!Array.isArray(rows) || rows.length > 1) throw new Error('Invalid post snapshot');
    if (rows.length) {
      if (!Number.isFinite(Date.parse(rows[0].updated_at))) throw new Error('Invalid post version');
      return { value: rows[0].value, version: rows[0].updated_at };
    }
    const legacy = await readUpstashJsonValue(redisKey);
    return { value: legacy.found ? legacy.value : empty, version: null };
  }
  if (hasRedisConfig()) {
    const raw = await analyticsCommand(['GET', redisKey]);
    return { value: raw === null ? empty : JSON.parse(raw), raw };
  }
  if (IS_VERCEL) throw new Error('Persistent post storage unavailable');
  const local = stateId === 'posts' ? memoryPosts : stateId === 'post_votes' ? memoryPostVotes : memoryPostLikes;
  return { value: JSON.parse(JSON.stringify(local)), local: true };
}

// Coalesce simultaneous public requests within this instance. Never retain a
// completed result or reuse it for administration, backups or writes.
let pendingPublicPosts;
function readPublicPosts() {
  if (!pendingPublicPosts) {
    const pending = readPostsDataAsync().finally(() => {
      if (pendingPublicPosts === pending) pendingPublicPosts = null;
    });
    pendingPublicPosts = pending;
  }
  return pendingPublicPosts;
}

async function mutatePosts(apply) {
  try {
    return await commitPostMutation(apply);
  } finally {
    pendingPublicPosts = null;
  }
}

async function commitPostMutation(apply) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const snapshot = await readPostStateSnapshot('posts', POSTS_REDIS_KEY, []);
    if (!Array.isArray(snapshot.value)) throw new Error('Invalid posts data');
    const result = await apply(snapshot.value);
    if (result?.unchanged) return result;
    if (snapshot.local) {
      memoryPosts = snapshot.value;
      return result;
    }
    if (isHybridStorageEnabled()) {
      const version = await commitVersionedSupabaseState('posts', snapshot, snapshot.value);
      if (!version) continue;
      if (hasRedisConfig()) {
        try {
          await analyticsCommand(['EVAL', REFRESH_SAVES_COPY, 3, `${REDIS_KEY_PREFIX}:posts-copy-version`,
            POSTS_REDIS_KEY, HYBRID_CACHE_PREFIX + 'posts', String(Date.parse(version)),
            JSON.stringify(snapshot.value), JSON.stringify(snapshot.value), String(HYBRID_CACHE_TTL_SECONDS)]);
        } catch (err) { console.warn('Posts copy refresh failed:', err.message); }
      }
      return result;
    }
    const version = snapshot.raw === null ? 'missing' : crypto.createHash('sha1').update(snapshot.raw).digest('hex');
    const reply = await analyticsCommand(['EVAL', COMMIT_STATS, 1, POSTS_REDIS_KEY, version, JSON.stringify(snapshot.value)]);
    if (Array.isArray(reply) && reply[0] === 1) return result;
    if (!Array.isArray(reply) || reply[0] !== 0) throw new Error('Invalid posts commit');
  }
  throw new Error('Too many concurrent post updates');
}

async function loadPostParticipants(post, kind) {
  const field = kind === 'vote' ? '_voters' : '_likers';
  if (!Array.isArray(post[field])) {
    const snapshot = await readPostStateSnapshot(kind === 'vote' ? 'post_votes' : 'post_likes',
      kind === 'vote' ? POST_VOTES_REDIS_KEY : POST_LIKES_REDIS_KEY, {});
    if (!snapshot.value || typeof snapshot.value !== 'object' || Array.isArray(snapshot.value)) throw new Error('Invalid participants');
    const existing = snapshot.value[post.id];
    if (existing !== undefined && !Array.isArray(existing)) throw new Error('Invalid participant list');
    post[field] = existing ? [...existing] : [];
  }
  return post[field];
}

function sanitizePublicPost(post, forAdmin = false) {
  if (!post || typeof post !== 'object') return null;
  const mediaKind = ALLOWED_POST_MEDIA_KINDS.has(post.mediaKind) ? post.mediaKind : 'general';
  const imageUrl = String(post.imageUrl || '');
  return {
    id: String(post.id || ''),
    type: ALLOWED_POST_TYPES.has(post.type) ? post.type : 'working',
    title: String(post.title || ''),
    body: String(post.body || ''),
    mediaKind,
    speaker: String(post.speaker || ''),
    duration: String(post.duration || ''),
    episodesCount: String(post.episodesCount || ''),
    progress: (post.type === 'working' && typeof post.progress === 'number') ? post.progress : null,
    imageUrl: (post.type === 'teaser' || post.type === 'working' || post.type === 'completed')
      ? (!forAdmin && /^data:image\//i.test(imageUrl) ? `/api/posts/${encodeURIComponent(post.id)}/image` : imageUrl)
      : '',
    options: post.type === 'poll' && Array.isArray(post.options)
      ? post.options.map(opt => ({
          id: String(opt.id || ''),
          text: String(opt.text || ''),
          votes: Math.max(0, Number(opt.votes) || 0)
        }))
      : [],
    pollClosed: Boolean(post.pollClosed),
    pinned: Boolean(post.pinned),
    featured: Boolean(post.featured),
    materialId: String(post.materialId || ''),
    likes: Math.max(0, Number(post.likes) || 0),
    createdAt: String(post.createdAt || new Date().toISOString()),
    completedAt: post.type === 'completed' ? String(post.completedAt || '') : ''
  };
}

function sortPostsList(posts) {
  return [...posts].sort((a, b) => {
    const pinDiff = (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0);
    if (pinDiff !== 0) return pinDiff;
    return new Date(b.completedAt || b.createdAt).getTime() - new Date(a.completedAt || a.createdAt).getTime();
  });
}

function validateAndBuildPost(rawBody, existingPost = null) {
  const input = rawBody && typeof rawBody === 'object' ? rawBody : {};
  const type = typeof input.type === 'string' ? input.type.trim() : (existingPost ? existingPost.type : '');
  if (!ALLOWED_POST_TYPES.has(type)) {
    return { error: 'نوع المنشور غير صالح' };
  }

  const title = typeof input.title === 'string' ? input.title.trim() : (existingPost ? existingPost.title : '');
  if (!title || title.length < 2 || title.length > 150) {
    return { error: 'عنوان المنشور مطلوب (بين ٢ و١٥٠ حرفاً)' };
  }

  const rawText = input.body !== undefined ? input.body : (existingPost ? existingPost.body : '');
  const body = typeof rawText === 'string' ? rawText.trim().slice(0, 2000) : '';

  let progress = null;
  if (type === 'working') {
    const rawProgress = input.progress !== undefined ? input.progress : (existingPost ? existingPost.progress : null);
    if (rawProgress !== null && rawProgress !== undefined && rawProgress !== '') {
      const num = Number(rawProgress);
      if (!Number.isFinite(num) || num < 0 || num > 100) {
        return { error: 'نسبة الإنجاز يجب أن تكون رقماً بين 0 و 100' };
      }
      progress = Math.round(num);
    }
  }

  let imageUrl = '';
  if (type === 'teaser' || type === 'working' || type === 'completed') {
    const rawImg = input.imageUrl !== undefined ? input.imageUrl : (existingPost ? existingPost.imageUrl : '');
    const imgCheck = isSafePostImageUrl(rawImg);
    if (!imgCheck.valid) {
      return { error: 'رابط الصورة غير صالح (يُسمح فقط بروابط https:// أو المسارات المحلية الآمنة)' };
    }
    imageUrl = imgCheck.value;
  }

  let options = [];
  if (type === 'poll') {
    const rawOptions = input.options !== undefined ? input.options : (existingPost ? existingPost.options : []);
    if (!Array.isArray(rawOptions) || rawOptions.length < 2 || rawOptions.length > 5) {
      return { error: 'الاستفتاء يتطلب من خيارين إلى ٥ خيارات' };
    }
    const existingOptMap = new Map(
      (existingPost && Array.isArray(existingPost.options) ? existingPost.options : [])
        .map(o => [String(o.id), Math.max(0, Number(o.votes) || 0)])
    );
    const seenIds = new Set();
    for (const opt of rawOptions) {
      const text = typeof opt === 'string' ? opt.trim() : (opt && typeof opt.text === 'string' ? opt.text.trim() : '');
      if (!text || text.length > 120) {
        return { error: 'نص كل خيار في الاستفتاء يجب أن يكون بين ١ و١٢٠ حرفاً' };
      }
      let optId = (opt && typeof opt === 'object' && typeof opt.id === 'string' && opt.id.trim()) ? opt.id.trim() : crypto.randomUUID();
      if (seenIds.has(optId)) optId = crypto.randomUUID();
      seenIds.add(optId);
      const preservedVotes = existingOptMap.has(optId) ? existingOptMap.get(optId) : 0;
      options.push({ id: optId, text, votes: preservedVotes });
    }
  }

  const rawKind = input.mediaKind !== undefined ? input.mediaKind : (existingPost ? existingPost.mediaKind : 'general');
  const mediaKind = (type !== 'poll' && typeof rawKind === 'string' && ALLOWED_POST_MEDIA_KINDS.has(rawKind.trim()))
    ? rawKind.trim()
    : 'general';
  const rawSpeaker = input.speaker !== undefined ? input.speaker : (existingPost ? existingPost.speaker : '');
  const speaker = (type !== 'poll' && typeof rawSpeaker === 'string') ? rawSpeaker.trim().slice(0, 100) : '';
  const rawDuration = input.duration !== undefined ? input.duration : (existingPost ? existingPost.duration : '');
  const duration = (type !== 'poll' && typeof rawDuration === 'string') ? rawDuration.trim().slice(0, 40) : '';
  const rawEpisodesCount = input.episodesCount !== undefined ? input.episodesCount : (existingPost ? existingPost.episodesCount : '');
  const episodesCount = (type !== 'poll' && typeof rawEpisodesCount === 'string') ? rawEpisodesCount.trim().slice(0, 40) : '';

  const pollClosed = type === 'poll'
    ? Boolean(input.pollClosed !== undefined ? input.pollClosed : (existingPost ? existingPost.pollClosed : false))
    : false;
  const pinned = Boolean(input.pinned !== undefined ? input.pinned : (existingPost ? existingPost.pinned : false));
  const published = input.published !== undefined ? input.published === true : (existingPost ? existingPost.published !== false : true);
  const featured = input.featured !== undefined ? input.featured === true : (existingPost ? Boolean(existingPost.featured) : false);
  const materialId = input.materialId !== undefined ? input.materialId : (existingPost ? existingPost.materialId || '' : '');
  if (typeof materialId !== 'string' || (materialId && !getMaterialById(materialId))) {
    return { error: 'المادة المرتبطة غير موجودة في المكتبة' };
  }

  return {
    post: {
      id: existingPost ? existingPost.id : crypto.randomUUID(),
      type,
      title,
      body,
      mediaKind,
      speaker,
      duration,
      episodesCount,
      progress,
      imageUrl,
      options,
      pollClosed,
      pinned,
      published,
      featured: published && featured,
      materialId,
      likes: existingPost ? Math.max(0, Number(existingPost.likes) || 0) : 0,
      createdAt: existingPost ? existingPost.createdAt : new Date().toISOString(),
      completedAt: type === 'completed'
        ? (existingPost?.type === 'completed' && existingPost.completedAt ? existingPost.completedAt : new Date().toISOString())
        : ''
    }
  };
}

/** GET /api/posts/:id/image - إرجاع صورة المنشور كملف ثنائي مباشر أو شعار الموقع */
app.get('/api/posts/:id/image', async (req, res) => {
  const sendFallbackLogo = () => {
    const logoPath = path.join(PUBLIC_DIR, 'assets', 'logo.jpg');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.setHeader('Content-Type', 'image/jpeg');
    if (fs.existsSync(logoPath)) {
      return res.sendFile(logoPath);
    }
    return res.status(404).end();
  };

  try {
    const id = String(req.params.id || '').trim();
    if (!id) return sendFallbackLogo();

    const posts = await readPublicPosts();
    const post = posts.find(p => p && p.id === id && p.published !== false);
    if (!post || !post.imageUrl || typeof post.imageUrl !== 'string') {
      return sendFallbackLogo();
    }

    const imgCheck = isSafePostImageUrl(post.imageUrl);
    if (!imgCheck.valid || !imgCheck.value) {
      return sendFallbackLogo();
    }
    const imgUrl = imgCheck.value;

    const dataMatch = imgUrl.match(/^data:(image\/(?:jpeg|webp));base64,([A-Za-z0-9+/]+=*)$/i);
    if (dataMatch) {
      const mimeType = dataMatch[1].toLowerCase();
      const buf = Buffer.from(dataMatch[2], 'base64');
      if (!buf.length) return sendFallbackLogo();
      res.setHeader('Content-Type', mimeType);
      res.setHeader('Cache-Control', 'public, max-age=3600');
      return res.send(buf);
    }

    if (imgUrl.startsWith('/')) {
      const relPath = imgUrl.replace(/^\/+/, '');
      const resolvedPath = path.resolve(PUBLIC_DIR, relPath);
      if (!resolvedPath.startsWith(path.resolve(PUBLIC_DIR) + path.sep) || !fs.existsSync(resolvedPath)) {
        return sendFallbackLogo();
      }
      res.setHeader('Cache-Control', 'public, max-age=3600');
      return res.sendFile(resolvedPath);
    }

    if (/^https:\/\//i.test(imgUrl)) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      try {
        const imgRes = await fetch(imgUrl, { signal: controller.signal });
        if (!imgRes.ok) return sendFallbackLogo();
        const contentType = (imgRes.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
        if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(contentType)) return sendFallbackLogo();

        const maxImageBytes = 5 * 1024 * 1024;
        const contentLength = Number(imgRes.headers.get('content-length'));
        if (Number.isFinite(contentLength) && contentLength > maxImageBytes) return sendFallbackLogo();
        if (!imgRes.body) return sendFallbackLogo();

        const reader = imgRes.body.getReader();
        const chunks = [];
        let totalBytes = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          totalBytes += value.byteLength;
          if (totalBytes > maxImageBytes) {
            await reader.cancel();
            return sendFallbackLogo();
          }
          chunks.push(Buffer.from(value));
        }
        const buf = Buffer.concat(chunks, totalBytes);
        if (!buf.length) return sendFallbackLogo();
        res.setHeader('Content-Type', contentType);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400');
        res.setHeader('Vercel-CDN-Cache-Control', 'public, s-maxage=604800, stale-while-revalidate=86400');
        return res.send(buf);
      } catch {
        return sendFallbackLogo();
      } finally {
        clearTimeout(timer);
      }
    }

    return sendFallbackLogo();
  } catch (err) {
    console.error('GET /api/posts/:id/image error:', err);
    return sendFallbackLogo();
  }
});

/** GET /api/posts - جلب المنشورات مرتّبة (المثبّت أولاً ثم الأحدث) */
app.get('/api/posts', async (req, res) => {
  try {
    const posts = await readPublicPosts();
    const sorted = sortPostsList(posts.filter(post => post.published !== false)).map(post => sanitizePublicPost(post)).filter(Boolean);
    // Public content can be shared briefly at the edge. Admin reads use a
    // separate authenticated route, and browsers revalidate on each visit.
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=15');
    if (req.query.featured === '1') {
      const featured = sorted.find(post => post.featured) ||
        sorted.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0];
      return res.json(featured ? [featured] : []);
    }
    res.json(sorted);
  } catch (err) {
    console.error('GET /api/posts error:', err);
    res.status(500).json({ error: 'تعذر جلب المستجدات' });
  }
});

app.get('/api/admin/posts', requireAdmin, async (req, res) => {
  try {
    const posts = await readPostsDataAsync();
    res.json(sortPostsList(posts).map(post => ({ ...sanitizePublicPost(post, true), published: post.published !== false })));
  } catch (err) {
    console.error('GET /api/admin/posts error:', err);
    res.status(500).json({ error: 'تعذر جلب المنشورات' });
  }
});

/** POST /api/admin/posts - إضافة منشور جديد (للمدير) */
app.post('/api/admin/posts', requireAdmin, async (req, res) => {
  try {
    const result = validateAndBuildPost(req.body, null);
    if (result.error) {
      return res.status(400).json({ error: result.error });
    }
    result.post._voters = [];
    result.post._likers = [];
    await mutatePosts(posts => {
      if (result.post.featured) posts.forEach(post => { post.featured = false; });
      posts.unshift(result.post);
    });
    res.status(201).json({ success: true, post: sanitizePublicPost(result.post) });
  } catch (err) {
    console.error('POST /api/admin/posts error:', err);
    res.status(500).json({ error: 'حدث خطأ أثناء إنشاء المنشور' });
  }
});

/** PUT /api/admin/posts/:id - تعديل منشور قائم (للمدير) */
app.put('/api/admin/posts/:id', requireAdmin, async (req, res) => {
  try {
    const id = String(req.params.id || '').trim();
    const result = await mutatePosts(posts => {
      const idx = posts.findIndex(p => p.id === id);
      if (idx === -1) return { unchanged: true, status: 404, error: 'المنشور غير موجود' };
      const built = validateAndBuildPost(req.body, posts[idx]);
      if (built.error) return { unchanged: true, status: 400, error: built.error };
      for (const field of ['_voters', '_likers']) if (Array.isArray(posts[idx][field])) built.post[field] = posts[idx][field];
      if (built.post.featured) posts.forEach(post => { post.featured = false; });
      posts[idx] = built.post;
      return built;
    });
    if (result.error) return res.status(result.status).json({ error: result.error });
    res.json({ success: true, post: sanitizePublicPost(result.post) });
  } catch (err) {
    console.error('PUT /api/admin/posts/:id error:', err);
    res.status(500).json({ error: 'حدث خطأ أثناء تعديل المنشور' });
  }
});

/** DELETE /api/admin/posts/:id - حذف منشور (للمدير) */
app.delete('/api/admin/posts/:id', requireAdmin, async (req, res) => {
  try {
    const id = String(req.params.id || '').trim();
    const removed = await mutatePosts(posts => {
      const idx = posts.findIndex(p => p.id === id);
      if (idx === -1) return { unchanged: true };
      posts.splice(idx, 1);
      return { removed: true };
    });
    if (!removed.removed) {
      return res.status(404).json({ error: 'المنشور غير موجود' });
    }
    res.json({ success: true, message: 'تم حذف المنشور بنجاح' });
  } catch (err) {
    console.error('DELETE /api/admin/posts/:id error:', err);
    res.status(500).json({ error: 'حدث خطأ أثناء حذف المنشور' });
  }
});

/** POST /api/posts/:id/vote - التصويت في استفتاء مفتوح */
app.post('/api/posts/:id/vote', checkVoteRateLimit, async (req, res) => {
  try {
    const id = String(req.params.id || '').trim();
    const optionId = String((req.body && req.body.optionId) || '').trim();
    if (!optionId) {
      return res.status(400).json({ error: 'يرجى اختيار أحد خيارات الاستفتاء' });
    }

    const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown').split(',')[0].trim();
    const rawVisitorId = (req.body && typeof req.body.visitorId === 'string') ? req.body.visitorId.trim().slice(0, 80) : '';
    const cleanVisitorId = /^[A-Za-z0-9_-]{8,80}$/.test(rawVisitorId) ? rawVisitorId : '';
    const actorKey = cleanVisitorId || ip;
    const voterFingerprint = crypto.createHmac('sha256', SESSION_SECRET).update(`${actorKey}:${id}`).digest('hex');

    const result = await mutatePosts(async posts => {
      const post = posts.find(p => p.id === id && p.published !== false);
      if (!post) return { unchanged: true, status: 404, error: 'الاستفتاء غير موجود' };
      if (post.type !== 'poll') return { unchanged: true, status: 400, error: 'هذا المنشور ليس استفتاءً' };
      if (post.pollClosed) return { unchanged: true, status: 403, error: 'تم إغلاق التصويت في هذا الاستفتاء' };
      const option = Array.isArray(post.options) && post.options.find(o => o.id === optionId);
      if (!option) return { unchanged: true, status: 400, error: 'خيار التصويت غير صالح' };
      const voters = await loadPostParticipants(post, 'vote');
      if (voters.includes(voterFingerprint)) return { unchanged: true, status: 409, alreadyVoted: true,
        error: 'لقد قمت بالتصويت في هذا الاستفتاء مسبقاً', post: sanitizePublicPost(post) };
      voters.push(voterFingerprint);
      option.votes = (Number(option.votes) || 0) + 1;
      return { post: sanitizePublicPost(post) };
    });
    if (result.error) return res.status(result.status).json(result);

    res.json({
      success: true,
      votedOptionId: optionId,
      post: result.post
    });
  } catch (err) {
    console.error('POST /api/posts/:id/vote error:', err);
    res.status(500).json({ error: 'حدث خطأ أثناء تسجيل التصويت' });
  }
});

/** GET /api/admin/youtube-thumb - جلب صورة غلاف فيديو أو قائمة تشغيل يوتيوب للمدير */
app.get('/api/admin/youtube-thumb', requireAdmin, async (req, res) => {
  try {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl || rawUrl.length > 500) {
      return res.status(400).json({ error: 'يرجى إدخال رابط يوتيوب صالح' });
    }

    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return res.status(400).json({ error: 'صيغة الرابط غير صالحة' });
    }

    if (parsed.protocol !== 'https:') {
      return res.status(400).json({ error: 'يُسمح بروابط https فقط' });
    }

    const host = parsed.hostname.toLowerCase();
    const allowedHosts = new Set([
      'youtube.com',
      'www.youtube.com',
      'm.youtube.com',
      'music.youtube.com',
      'youtu.be',
      'www.youtu.be'
    ]);
    if (!allowedHosts.has(host)) {
      return res.status(400).json({ error: 'يُسمح بنطاقات يوتيوب الرسمية فقط' });
    }

    let videoId = '';
    const pathParts = parsed.pathname.split('/').filter(Boolean);
    if (host === 'youtu.be' || host === 'www.youtu.be') {
      videoId = pathParts[0] || '';
    } else if (parsed.pathname === '/watch') {
      videoId = (parsed.searchParams.get('v') || '').trim();
    } else if (pathParts[0] === 'shorts' || pathParts[0] === 'live') {
      videoId = pathParts[1] || '';
    }

    if (videoId) {
      if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) {
        return res.status(400).json({ error: 'معرّف فيديو يوتيوب غير صالح' });
      }
      const maxresUrl = `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`;
      const hqUrl = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
      const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`;

      const checkMaxres = async () => {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 3500);
        try {
          const r = await fetch(maxresUrl, { method: 'HEAD', signal: ctrl.signal });
          clearTimeout(t);
          return r.ok ? maxresUrl : hqUrl;
        } catch {
          clearTimeout(t);
          return hqUrl;
        }
      };

      const fetchTitleSafe = async () => {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 4000);
        try {
          const r = await fetch(oembedUrl, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
          clearTimeout(t);
          if (!r.ok) return '';
          const d = await r.json();
          return (d && typeof d.title === 'string') ? d.title.trim() : '';
        } catch {
          clearTimeout(t);
          return '';
        }
      };

      const fetchDurationSafe = async () => {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 4000);
        try {
          const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;
          const r = await fetch(watchUrl, {
            signal: ctrl.signal,
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
              'Accept-Language': 'en-US,en;q=0.9'
            }
          });
          clearTimeout(t);
          if (!r.ok) return '';
          const html = await r.text();
          let totalSec = 0;
          const secMatch = html.match(/"lengthSeconds"\s*:\s*"(\d+)"/);
          if (secMatch && secMatch[1]) {
            totalSec = parseInt(secMatch[1], 10);
          } else {
            const msMatch = html.match(/"approxDurationMs"\s*:\s*"(\d+)"/);
            if (msMatch && msMatch[1]) {
              totalSec = Math.round(parseInt(msMatch[1], 10) / 1000);
            }
          }
          if (!Number.isFinite(totalSec) || totalSec <= 0) return '';
          const hrs = Math.floor(totalSec / 3600);
          const mins = Math.floor((totalSec % 3600) / 60);
          const secs = totalSec % 60;
          if (hrs > 0) {
            return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
          }
          return `${mins}:${String(secs).padStart(2, '0')}`;
        } catch {
          clearTimeout(t);
          return '';
        }
      };

      const [thumbnailUrl, title, duration] = await Promise.all([checkMaxres(), fetchTitleSafe(), fetchDurationSafe()]);
      return res.json({
        thumbnailUrl,
        title,
        duration,
        source: 'youtube-video'
      });
    }

    const listId = (parsed.searchParams.get('list') || '').trim();
    if ((parsed.pathname === '/playlist' || listId) && /^[A-Za-z0-9_-]{10,100}$/.test(listId)) {
      const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(parsed.toString())}&format=json`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4000);
      try {
        const oembedRes = await fetch(oembedUrl, {
          signal: controller.signal,
          headers: { Accept: 'application/json' }
        });
        clearTimeout(timer);
        if (!oembedRes.ok) {
          return res.status(404).json({ error: 'تعذر جلب غلاف قائمة التشغيل من يوتيوب' });
        }
        const oembedData = await oembedRes.json();
        const thumbCheck = isSafePostImageUrl(oembedData && oembedData.thumbnail_url);
        if (!thumbCheck.valid || !thumbCheck.value) {
          return res.status(404).json({ error: 'لم يتم العثور على صورة غلاف صالحة للقائمة' });
        }
        return res.json({
          thumbnailUrl: thumbCheck.value,
          title: typeof oembedData.title === 'string' ? oembedData.title.trim() : '',
          source: 'youtube-oembed'
        });
      } catch (fetchErr) {
        clearTimeout(timer);
        const msg = fetchErr && fetchErr.name === 'AbortError'
          ? 'انتهت مهلة الاتصال بيوتيوب (٤ ثوانٍ)'
          : 'تعذر الاتصال بخدمة يوتيوب حالياً';
        return res.status(502).json({ error: msg });
      }
    }

    return res.status(400).json({ error: 'الرابط لا يشير إلى فيديو أو قائمة تشغيل يوتيوب صالحة' });
  } catch (err) {
    console.error('GET /api/admin/youtube-thumb error:', err);
    res.status(500).json({ error: 'حدث خطأ أثناء معالجة رابط يوتيوب' });
  }
});

/** GET /api/admin/proxy-yt-thumb - بروكسي صورة يوتيوب المصغّرة للمدير لتجنب قيود CORS على Canvas */
app.get('/api/admin/proxy-yt-thumb', requireAdmin, async (req, res) => {
  try {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl || rawUrl.length > 500) {
      return res.status(400).json({ error: 'رابط الصورة غير صالح' });
    }

    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return res.status(400).json({ error: 'صيغة رابط الصورة غير صالحة' });
    }

    if (parsed.protocol !== 'https:') {
      return res.status(400).json({ error: 'يُسمح بروابط https فقط' });
    }

    const allowedImgHosts = new Set(['i.ytimg.com', 'img.youtube.com', 'i9.ytimg.com']);
    if (!allowedImgHosts.has(parsed.hostname.toLowerCase())) {
      return res.status(400).json({ error: 'يُسمح بنطاقات صور يوتيوب الرسمية فقط' });
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const imgRes = await fetch(parsed.toString(), { signal: controller.signal });
      clearTimeout(timer);
      if (!imgRes.ok) {
        return res.status(404).json({ error: 'تعذر جلب صورة يوتيوب' });
      }
      const contentType = (imgRes.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (!contentType.startsWith('image/')) {
        return res.status(400).json({ error: 'الاستجابة ليست صورة صالحة' });
      }
      const arrayBuf = await imgRes.arrayBuffer();
      const buf = Buffer.from(arrayBuf);
      if (!buf.length) {
        return res.status(404).json({ error: 'الصورة فارغة' });
      }
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'private, max-age=3600');
      return res.send(buf);
    } catch (fetchErr) {
      clearTimeout(timer);
      const msg = fetchErr && fetchErr.name === 'AbortError'
        ? 'انتهت مهلة جلب الصورة'
        : 'تعذر الاتصال بخادم صور يوتيوب';
      return res.status(502).json({ error: msg });
    }
  } catch (err) {
    console.error('GET /api/admin/proxy-yt-thumb error:', err);
    res.status(500).json({ error: 'حدث خطأ أثناء جلب الصورة' });
  }
});

/** POST /api/posts/:id/like - تبديل الإعجاب (❤️) على منشور */
app.post('/api/posts/:id/like', checkVoteRateLimit, async (req, res) => {
  try {
    const id = String(req.params.id || '').trim();
    const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown').split(',')[0].trim();
    const rawVisitorId = (req.body && typeof req.body.visitorId === 'string') ? req.body.visitorId.trim().slice(0, 80) : '';
    const cleanVisitorId = /^[A-Za-z0-9_-]{8,80}$/.test(rawVisitorId) ? rawVisitorId : '';
    const actorKey = cleanVisitorId || ip;
    const likerFingerprint = crypto.createHmac('sha256', SESSION_SECRET).update(`${actorKey}:${id}:like`).digest('hex');

    const result = await mutatePosts(async posts => {
      const post = posts.find(p => p.id === id && p.published !== false);
      if (!post) return { unchanged: true, error: 'المنشور غير موجود' };
      const likers = await loadPostParticipants(post, 'like');
      const existing = likers.indexOf(likerFingerprint);
      const liked = existing === -1;
      if (liked) likers.push(likerFingerprint);
      else likers.splice(existing, 1);
      post.likes = Math.max(0, (Number(post.likes) || 0) + (liked ? 1 : -1));
      return { liked, likes: post.likes };
    });
    if (result.error) return res.status(404).json({ error: result.error });
    res.json(result);
  } catch (err) {
    console.error('POST /api/posts/:id/like error:', err);
    res.status(500).json({ error: 'حدث خطأ أثناء تسجيل الإعجاب' });
  }
});

// ──────────────────────────────────────────────
// صفحة 404 المخصصة ومعالجة المسارات غير الموجودة
// ──────────────────────────────────────────────
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'المسار المطلوب غير موجود' });
});

app.use((req, res) => {
  const notFoundPath = path.join(PUBLIC_DIR, '404.html');
  if (fs.existsSync(notFoundPath)) {
    return res.status(404).sendFile(notFoundPath);
  }
  res.status(404).send('الصفحة غير موجودة');
});

// ──────────────────────────────────────────────
// معالجة الأخطاء العامة
// ──────────────────────────────────────────────
app.use((err, req, res, next) => {
  console.error('خطأ غير متوقع:', err.message);
  res.status(500).json({ error: 'حدث خطأ داخلي في الخادم' });
});

// ──────────────────────────────────────────────
// تشغيل وتصدير الخادم (متوافق مع Vercel والبيئات السحابية)
// ──────────────────────────────────────────────
if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`✅ خادم مُذَكِّر يعمل على المنفذ ${PORT}`);
    console.log(`📂 الملفات الثابتة: ${PUBLIC_DIR}`);
    console.log(`📤 التخزين: Google Drive والملفات المحلية`);
  });
}

module.exports = app;

