/* Service Worker do Buscador V2 — permite instalar como App (PWA) e consultar agências offline. */
const CACHE_NAME = 'buscador-v2-cache-v10';

const APP_SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/estilo.css',
  './css/eventos.css',
  './css/pausas.css',
  './css/tema-claro.css',
  './js/data-core.js',
  './js/horarios.js',
  './js/app.js',
  './js/eventos.js',
  './js/pausas.js',
  './js/tela-ativa.js',
  './js/pwa.js',
  './img/icon-192.png',
  './img/icon-512.png',
  './audio/alarme.mp3'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Nunca intercepta chamadas externas (Supabase, CDN etc.) nem músicas grandes (natal/anonovo)
  const isLargeMusic = url.pathname.endsWith('/natal.mp3') || url.pathname.endsWith('/anonovo.mp3');
  if (url.origin !== self.location.origin || isLargeMusic) {
    return;
  }

  // Network-first: sempre busca a versão mais recente publicada no Netlify; cai para o cache se estiver offline
  event.respondWith(
    fetch(req)
      .then(response => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(req, copy)).catch(() => {});
        }
        return response;
      })
      .catch(() => caches.match(req).then(cached => cached || caches.match('./index.html')))
  );
});
