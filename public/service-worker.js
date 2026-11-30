/**
 * مُذَكِّر - Service Worker للعمل كتطبيق ويب تقدمي (PWA)
 * Cache-First للأصول الثابتة، وNetwork-First للصفحات والمواد التفاعلية
 * مع استبعاد مسارات الإدارة وطلبات التعديل تماماً للأمان.
 */

const CACHE_NAME = 'mudhakkir-pwa-v8';
const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/library.html',
  '/item.html',
  '/reader.html',
  '/pdf-reader.html',
  '/speaker.html',
  '/404.html',
  '/manifest.json',
  '/css/style.css',
  '/js/common.js',
  '/js/main.js',
  '/js/library.js',
  '/js/item.js',
  '/js/reader.js',
  '/js/pdf-reader.js',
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

function isAdminOrUnsafeRequest(request) {
  if (request.method !== 'GET') return true;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return true;
  const p = url.pathname;
  return (
    p.startsWith('/admin') ||
    p.startsWith('/api/verify-admin') ||
    p.startsWith('/api/admin-config') ||
    p.startsWith('/api/github-') ||
    p.startsWith('/api/stats/admin') ||
    p.startsWith('/api/auth/')
  );
}

function isStaticAsset(pathname) {
  if (pathname.endsWith('.js') || pathname.endsWith('.html')) return false;
  return (
    pathname.startsWith('/css/') ||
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
