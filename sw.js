/**
 * 樂器調音器 Service Worker（支援完整無網路離線使用、字體與 22 份 CC0 真實樂器取樣快取）
 */

const CACHE_NAME = 'violin-tuner-pwa-v1.7.0';
const FONT_CACHE_NAME = 'violin-tuner-fonts-v1';

const APP_SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/styles.css',
  './js/music.js',
  './js/yin.js',
  './js/storage.js',
  './js/samples-manifest.js',
  './js/audio-engine.js',
  './js/app.js',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  // CC0 真實樂器長音取樣（VSCO 2 CE / VCSL，總計 ~897 KB）
  './samples/violin_G3.mp3',
  './samples/violin_E4.mp3',
  './samples/violin_A4.mp3',
  './samples/violin_E5.mp3',
  './samples/viola_C.mp3',
  './samples/viola_G.mp3',
  './samples/viola_D.mp3',
  './samples/viola_A.mp3',
  './samples/cello_C.mp3',
  './samples/cello_G.mp3',
  './samples/cello_D.mp3',
  './samples/cello_A.mp3',
  './samples/flute_A3.mp3',
  './samples/flute_A4.mp3',
  './samples/clarinet_F3.mp3',
  './samples/clarinet_Bb3.mp3',
  './samples/clarinet_F4.mp3',
  './samples/oboe_F3.mp3',
  './samples/oboe_Bb3.mp3',
  './samples/oboe_F4.mp3',
  './samples/sax_Bb2.mp3',
  './samples/sax_Bb3.mp3',
];

const FONT_ORIGINS = new Set([
  'https://fonts.googleapis.com',
  'https://fonts.gstatic.com',
]);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME && key !== FONT_CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);

  if (FONT_ORIGINS.has(url.origin)) {
    event.respondWith(
      caches.open(FONT_CACHE_NAME).then((cache) =>
        cache.match(event.request).then((cached) => {
          const networkFetch = fetch(event.request)
            .then((response) => {
              if (response && (response.status === 200 || response.type === 'opaque')) {
                cache.put(event.request, response.clone());
              }
              return response;
            })
            .catch(() => cached);
          return cached || networkFetch;
        })
      )
    );
    return;
  }

  if (url.origin !== self.location.origin) return;

  event.respondWith(
    caches.match(event.request, { ignoreSearch: true }).then((cached) => {
      if (cached) return cached;
      return fetch(event.request)
        .then((response) => {
          if (!response || response.status !== 200 || response.type !== 'basic') {
            return response;
          }
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          return response;
        })
        .catch(() => caches.match('./index.html'));
    })
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});
