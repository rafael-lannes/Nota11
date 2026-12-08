/**
 * Nota 11 - Service Worker (PWA Offline-First & Fast Asset Cache)
 * - Cache-First para assets pesados e estáveis (vendor/, icones/, imagens locais)
 * - Network-First com fallback offline para HTML, CSS e JS da aplicação
 * - Requisições externas (Supabase, IGDB, HLTB, capas remotas) passam direto pela rede
 */
const CACHE_STATIC = 'nota11-static-v1.5.15';
const CACHE_SHELL = 'nota11-shell-v1.5.15';

const PRECACHE_URLS = [
  './',
  './index.html',
  './manifest.json',
  './app.png',
  './css/tailwind.min.css',
  './css/styles.css?v=1.3.9',
  './css/mobile.css?v=1.0.2',
  './vendor/vue.global.prod.js',
  './vendor/lucide.min.js',
  './vendor/supabase.min.js',
  './vendor/html-to-image.min.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_STATIC)
      .then((cache) => cache.addAll(PRECACHE_URLS).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  const validCaches = new Set([CACHE_STATIC, CACHE_SHELL]);
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => !validCaches.has(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Apenas recursos da mesma origem (nunca intercepta Supabase, IGDB, HLTB ou proxy /api/)
  if (url.origin !== self.location.origin || url.pathname.includes('/api/')) {
    return;
  }

  const isHeavyStatic =
    url.pathname.includes('/vendor/') ||
    url.pathname.includes('/icones/') ||
    url.pathname.endsWith('.png') ||
    url.pathname.endsWith('.ico') ||
    url.pathname.endsWith('.webp');

  if (isHeavyStatic) {
    // Cache-First com atualização em segundo plano
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => {
          if (res && res.ok) {
            const clone = res.clone();
            caches.open(CACHE_STATIC).then((cache) => cache.put(req, clone));
          }
          return res;
        });
      })
    );
    return;
  }

  // Network-First para index.html, css/ e js/ (sempre pega atualizações do GitHub Pages)
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok) {
          const clone = res.clone();
          caches.open(CACHE_SHELL).then((cache) => cache.put(req, clone));
        }
        return res;
      })
      .catch(() => caches.match(req).then((cached) => cached || caches.match('./index.html')))
  );
});
