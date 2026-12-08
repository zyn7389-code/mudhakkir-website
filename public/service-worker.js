/**
 * مُذَكِّر - Service Worker للعمل كتطبيق ويب تقدمي (PWA)
 * Cache-First للأصول الثابتة، وNetwork-First للصفحات والمواد التفاعلية
 * مع استبعاد مسارات الإدارة وطلبات التعديل تماماً للأمان.
 */

const CACHE_NAME = 'mudhakkir-pwa-v50';
const INTERACTIVE_HTML_REVALIDATE_MS = 24 * 60 * 60 * 1000;
const INTERACTIVE_CACHE_TIME_HEADER = 'X-Mudhakkir-Cached-At';
const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/library.html',
  '/about.html',
  '/item.html',
  '/reader.html',
  '/speaker.html',
  '/404.html',
  '/manifest.json',
  '/css/style.css',
  '/js/common.js',
  '/js/main.js',
  '/js/library.js',
  '/js/item.js',
  '/js/reader.js',
  '/js/reader-tools.js',
  '/js/speaker.js',
  '/assets/icon-192.png',
  '/assets/icon-512.png',
  '/assets/logo.jpg',
  '/assets/default-cover.svg',
  '/assets/default-speaker.svg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

const APP_SHELL_PAGES = new Set([
  '/',
  '/index.html',
  '/library.html',
  '/about.html',
  '/item.html',
  '/reader.html',
  '/speaker.html',
  '/404.html'
]);

function isRenderHtmlRequest(pathname) {
  return pathname.startsWith('/api/render-html/');
}

function isLocalInteractiveHtmlRequest(pathname) {
  if (pathname.startsWith('/uploads/') && pathname.endsWith('.html')) return true;
  return pathname.endsWith('.html') && !APP_SHELL_PAGES.has(pathname);
}

function isAdminOrUnsafeRequest(request) {
  if (request.method !== 'GET') return true;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return true;
  const p = url.pathname.toLowerCase();
  if (isRenderHtmlRequest(p)) return false;
  return (
    p.startsWith('/admin') ||
    p.startsWith('/api/') ||
    p.endsWith('.pdf') ||
    p.startsWith('/pdfs/') ||
    p.startsWith('/library-pdfs/')
  );
}

function isStaticAsset(pathname) {
  if (pathname.endsWith('.js') || pathname.endsWith('.css') || pathname.endsWith('.html')) return false;
  return (
    pathname.startsWith('/fonts/') ||
    pathname.startsWith('/assets/') ||
    pathname === '/manifest.json'
  );
}

self.addEventListener('fetch', (event) => {
  if (isAdminOrUnsafeRequest(event.request)) {
    return;
  }

  const url = new URL(event.request.url);

  const lowerPath = url.pathname.toLowerCase();

  // ملفات HTML المحلية ذات أسماء UUID لا تتغير؛ احتفظ بها في كاش المتصفح بعد أول تنزيل.
  if (isLocalInteractiveHtmlRequest(lowerPath)) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(event.request);
        if (cached) return cached;
        const response = await fetch(event.request);
        if (response && response.ok) {
          try { await cache.put(event.request, response.clone()); } catch {}
        }
        return response;
      }).catch(() => Response.error())
    );
    return;
  }

  // ملفات Google Drive قد تتغير؛ أعد التحقق مرة كل 24 ساعة، لا في كل زيارة.
  if (isRenderHtmlRequest(lowerPath)) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(event.request);
        const cachedAt = Number(cached && cached.headers.get(INTERACTIVE_CACHE_TIME_HEADER));
        if (
          cached &&
          Number.isFinite(cachedAt) &&
          cachedAt > 0 &&
          Date.now() - cachedAt < INTERACTIVE_HTML_REVALIDATE_MS
        ) {
          return cached;
        }

        try {
          const response = await fetch(event.request);
          if (response && response.ok) {
            const headers = new Headers(response.headers);
            headers.set(INTERACTIVE_CACHE_TIME_HEADER, String(Date.now()));
            const cacheableResponse = new Response(response.clone().body, {
              status: response.status,
              statusText: response.statusText,
              headers
            });
            try { await cache.put(event.request, cacheableResponse); } catch {}
          }
          return response;
        } catch (error) {
          if (cached) return cached;
          throw error;
        }
      })
    );
    return;
  }

  // Stale-While-Revalidate لملفات CSS و JS (باستثناء service-worker.js)
  if ((lowerPath.endsWith('.css') || lowerPath.endsWith('.js')) && lowerPath !== '/service-worker.js') {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(event.request).then((cached) => {
          const networkPromise = fetch(event.request).then((res) => {
            if (res && res.ok) {
              cache.put(event.request, res.clone());
            }
            return res;
          }).catch(() => cached);
          if (cached) {
            event.waitUntil(networkPromise);
            return cached;
          }
          return networkPromise;
        })
      )
    );
    return;
  }

  // Cache-First للأصول الثابتة
  if (isStaticAsset(url.pathname)) {
    event.respondWith(
      caches.match(event.request).then((cached) => {
        if (cached) return cached;
        return fetch(event.request).then((res) => {
          if (res && res.status === 200) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return res;
        });
      })
    );
    return;
  }

  // Network-First للصفحات العامة والمواد التفاعلية
  event.respondWith(
    fetch(event.request)
      .then((res) => {
        if (res && res.ok) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return res;
      })
      .catch(() => caches.match(event.request))
  );
});
