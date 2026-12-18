/**
 * مُذَكِّر - Service Worker للعمل كتطبيق ويب تقدمي (PWA)
 * Cache-First للأصول الثابتة والمواد التفاعلية، وNetwork-First للصفحات العامة
 * مع استبعاد مسارات الإدارة وطلبات التعديل تماماً للأمان.
 */

const CACHE_NAME = 'mudhakkir-pwa-v61';
const READER_ROTATION = '/js/reader-rotate.js?v=5';
const STATIC_ASSETS = [
  READER_ROTATION,
  '/',
  '/library.html',
  '/about.html',
  '/updates.html',
  '/reader.html',
  '/404.html',
  '/manifest.json',
  '/js/install.js?v=1',
  '/css/style.css?v=20261216-light',
  '/js/wird.js?v=2',
  '/css/wird.css?v=2',
  '/js/common.js?v=20261216-rotate5',
  '/js/main.js?v=20261216-delivery',
  '/js/library.js?v=20261216-light',
  '/js/reader.js?v=20261216-light',
  '/js/reader-tools.js',
  '/assets/brand-320.jpg',
  '/assets/default-cover.svg',
  '/assets/default-speaker.svg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => Promise.allSettled(STATIC_ASSETS.map(async asset => {
      if ((asset.includes('?v=') || asset.startsWith('/assets/')) && await cache.match(asset)) return;
      await cache.add(asset);
    })))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k.startsWith('mudhakkir-pwa-') && k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

const APP_SHELL_PAGES = new Set([
  '/',
  '/index.html',
  '/library.html',
  '/about.html',
  '/updates.html',
  '/item.html',
  '/pdf-reader.html',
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
const SERVICE_WORKER_CACHED_AT_HEADER = 'X-Mudhakkir-SW-Cached-At';
const RENDERED_HTML_CACHE_TTL_MS = 60 * 60 * 1000;

function storedAtForInteractiveResponse(response) {
  const savedAt = Number(response.headers.get(SERVICE_WORKER_CACHED_AT_HEADER));
  if (Number.isFinite(savedAt) && savedAt > 0) return savedAt;
  const responseDate = Date.parse(response.headers.get('Date') || '');
  return Number.isFinite(responseDate) ? responseDate : 0;
}

function isInteractiveCacheFresh(pathname, response) {
  const storedAt = storedAtForInteractiveResponse(response);
  if (!storedAt) return false;
  const maxAge = isRenderHtmlRequest(pathname)
    ? RENDERED_HTML_CACHE_TTL_MS
    : 365 * 24 * 60 * 60 * 1000;
  return Date.now() - storedAt < maxAge;
}

function responseWithServiceWorkerCacheTime(response, savedAt = Date.now()) {
  const headers = new Headers(response.headers);
  headers.set(SERVICE_WORKER_CACHED_AT_HEADER, String(savedAt));
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

function stripServiceWorkerCacheMetadata(response) {
  const headers = new Headers(response.headers);
  headers.delete(SERVICE_WORKER_CACHED_AT_HEADER);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

async function fetchAndCacheInteractive(request, cache, cached) {
  let refreshRequest = request;
  const etag = cached && cached.headers.get('ETag');
  if (etag) {
    const headers = new Headers(request.headers);
    headers.set('If-None-Match', etag);
    refreshRequest = new Request(request, { headers });
  }

  const response = await fetch(refreshRequest);
  if (response.status === 304 && cached) {
    const refreshed = responseWithServiceWorkerCacheTime(cached, Date.now());
    await cache.put(request, refreshed.clone());
    return stripServiceWorkerCacheMetadata(refreshed);
  }

  if (response && response.status === 200) {
    await cache.put(request, responseWithServiceWorkerCacheTime(response.clone()));
  }
  return response;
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
    pathname.startsWith('/images/avatars/') ||
    pathname === '/manifest.json'
  );
}

self.addEventListener('fetch', (event) => {
  if (isAdminOrUnsafeRequest(event.request)) {
    return;
  }

  const url = new URL(event.request.url);

  // Reader files can exceed 1 MB. Reuse fresh cached copies instead of downloading
  // the whole document again on every visit; refresh only after their cache lifetime.
  const lowerPath = url.pathname.toLowerCase();
  // Previously saved documents may still reference a clipped reader. Reuse
  // the small updated script without re-downloading their full HTML.
  if (lowerPath === '/js/reader-rotate.js' && ['1','2','3','4'].includes(url.searchParams.get('v'))) {
    event.respondWith(caches.open(CACHE_NAME).then(async cache => {
      const fixed = await cache.match(READER_ROTATION);
      if (fixed) return fixed;
      try {
        const response = await fetch(READER_ROTATION);
        if (response.ok) {
          event.waitUntil(cache.put(READER_ROTATION, response.clone()));
          return response;
        }
      } catch {}
      return (await cache.match(event.request)) || fetch(event.request);
    }));
    return;
  }
  if (isRenderHtmlRequest(lowerPath) || isLocalInteractiveHtmlRequest(lowerPath)) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(event.request);
        if (cached && isInteractiveCacheFresh(lowerPath, cached)) {
          return stripServiceWorkerCacheMetadata(cached);
        }

        const refresh = fetchAndCacheInteractive(event.request, cache, cached && cached.clone());
        if (cached) {
          event.waitUntil(refresh.catch(() => {}));
          return stripServiceWorkerCacheMetadata(cached);
        }
        return refresh;
      })
    );
    return;
  }

  // Stale-While-Revalidate لملفات CSS و JS (باستثناء service-worker.js)
  if ((lowerPath.endsWith('.css') || lowerPath.endsWith('.js')) && lowerPath !== '/service-worker.js') {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(event.request).then((cached) => {
          // Share versioned assets across pages, retaining periodic revalidation.
          if (cached && url.searchParams.has('v') &&
              Date.now() - storedAtForInteractiveResponse(cached) < 86400000) return cached;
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
      .catch(async () => {
        const cached = await caches.match(event.request);
        if (cached) return cached;
        if (lowerPath === '/index.html') return caches.match('/');
        return Response.error();
      })
  );
});
