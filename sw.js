/**
 * 樂器調音器 Service Worker（支援完整無網路離線使用與字體快取）
 * - App Shell（HTML / CSS / JS / 圖示）：安裝時預先快取，離線優先讀取。
 * - Google Fonts（Cinzel / Playfair Display / Noto Serif TC / Noto Sans TC）：
 *   連網開啟時自動快取樣式與字體檔，離線重開仍保持古典襯線字體；
 *   若尚未快取字體即離線，則依 CSS fallback 顯示 Georgia / Songti TC 襯線體。
 * - 新版就緒時不強制中斷調音，交由前端提示「點此更新」。
 */

const CACHE_NAME = 'violin-tuner-pwa-v1.4.1';
const FONT_CACHE_NAME = 'violin-tuner-fonts-v1';

const APP_SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/styles.css',
  './js/music.js',
  './js/yin.js',
  './js/storage.js',
  './js/audio-engine.js',
  './js/app.js',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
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

  // Google Fonts 樣式與字體檔：快取優先＋背景更新，支援離線呈現古典襯線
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

  // 同源 App Shell：離線優先，失敗時退回首頁確保不出現空白頁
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
