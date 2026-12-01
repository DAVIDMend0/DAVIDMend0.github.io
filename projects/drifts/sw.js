// Service worker: lets DRIFTS open instantly and keep working with no signal.
//
// How updates work: the app always opens from the cache (fast), then quietly
// downloads the newest files in the background. Visitors see your changes the
// NEXT time they open the app. Bump CACHE_VERSION when you add, rename or remove
// files, so old copies get cleaned out.
const CACHE_VERSION = 'drifts-v16';   // DRIFTS v7 (this folder)
const CACHE_PREFIX = 'drifts-v';
const APP_CACHE = `${CACHE_VERSION}-app`;
const CDN_CACHE = `${CACHE_VERSION}-cdn`;

// The face-detection engine and model (~19 MB) get their own cache, named after the
// MediaPipe version, so ordinary app updates don't download them again.
// Change ENGINE_CACHE only when replacing the files in vendor/mediapipe.
const ENGINE_CACHE = 'drifts-engine-mediapipe-1.2.3';
const ENGINE_FILES = [
  'vendor/mediapipe/vision_bundle.js',
  'vendor/mediapipe/wasm/vision_wasm_internal.js',
  'vendor/mediapipe/wasm/vision_wasm_internal.wasm',
  'vendor/mediapipe/face_landmarker.task'
];

const APP_FILES = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/base.css',
  'css/layout.css',
  'css/cards.css',
  'css/controls.css',
  'css/navigation.css',
  'css/lockout.css',
  'css/trips.css',
  'css/ats.css',
  'css/garage.css',
  'css/header.css',
  'css/scoring.css',
  'css/sheet.css',
  'css/drivemode.css',
  'css/devmode.css',
  'css/preflight.css',
  'logo.webp',
  'js/state.js',
  'js/audio.js',
  'js/ui.js',
  'js/sensors.js',
  'js/session.js',
  'js/wheel.js',
  'js/ats.js',
  'js/ble.js',
  'js/trips.js',
  'js/scoring.js',
  'js/vision.js',
  'js/fusion.js',
  'js/devmode.js',
  'js/maintenance.js',
  'js/gps.js',
  'js/settings.js',
  'js/sheet.js',
  'js/sos.js',
  'js/drivemode.js',
  'js/facecheck.js',
  'js/garage-backup.js',
  'js/main.js',
  'js/pwa.js',
  'portfolio-wrapper.js',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png',
  'icons/favicon-32.png'
];

// Third-party files that never change at a pinned version: safe to keep forever.
const CDN_HOSTS = ['cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', (event) => {
  event.waitUntil(Promise.all([
    // cache: 'reload' skips the browser's HTTP cache, so a new deploy always stores the new files
    caches.open(APP_CACHE).then((cache) => cache.addAll(APP_FILES.map((f) => new Request(f, { cache: 'reload' })))),
    // Engine: only fetch what isn't stored yet. A failure here doesn't block the app;
    // the files are cached on first use instead.
    caches.open(ENGINE_CACHE).then(async (cache) => {
      for (const f of ENGINE_FILES) {
        if (!(await cache.match(f))) await cache.add(new Request(f, { cache: 'reload' }));
      }
    }).catch((err) => console.warn('DRIFTS: face engine not cached yet', err))
  ]).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        // Only this build's old caches: versions/v6-offline/ has its own worker and caches (drifts6-*)
        keys.filter((k) => k.startsWith(CACHE_PREFIX) && !k.startsWith(CACHE_VERSION) && k !== ENGINE_CACHE).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // MediaPipe + fonts: cache first (they are pinned, so they never change)
  if (CDN_HOSTS.includes(url.hostname)) {
    event.respondWith(cacheFirst(req, CDN_CACHE));
    return;
  }

  // Face engine + model: always from the cache once stored (they only change with the version)
  if (url.origin === self.location.origin && url.pathname.includes('/vendor/mediapipe/')) {
    event.respondWith(cacheFirst(req, ENGINE_CACHE));
    return;
  }

  // Our own files: serve the cached copy now, refresh it in the background
  if (url.origin === self.location.origin) {
    event.respondWith(staleWhileRevalidate(req, event));
  }
});

async function cacheFirst(req, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok || res.type === 'opaque') cache.put(req, res.clone());
  return res;
}

async function staleWhileRevalidate(req, event) {
  const cache = await caches.open(APP_CACHE);
  const hit = await cache.match(req, { ignoreSearch: true });
  // 'no-cache' = always check the server for a newer copy (GitHub Pages caches files for 10 min).
  // Page navigations can't be copied with new options, so they're rebuilt from the URL.
  const fresh = req.mode === 'navigate'
    ? new Request(req.url, { cache: 'no-cache', credentials: 'same-origin' })
    : new Request(req, { cache: 'no-cache' });
  const network = fetch(fresh)
    .then((res) => {
      if (res.ok) cache.put(req, res.clone());
      return res;
    })
    .catch(() => null);
  if (hit) {
    event.waitUntil(network);
    return hit;
  }
  const res = await network;
  if (res) return res;
  // Offline and never cached: fall back to the app itself for page loads
  if (req.mode === 'navigate') return (await cache.match('index.html')) || Response.error();
  return Response.error();
}
