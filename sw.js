/**
 * sw.js — Service Worker for Baby Tracker PWA
 *
 * Strategy:
 *  - On install: cache all app shell files so the app works offline.
 *  - On fetch: serve from cache first (app shell), fall back to network.
 *    For API calls to the Google Apps Script backend, always try the network
 *    and fall back gracefully (the app handles the failure in JS).
 *
 * To update the app: increment CACHE_VERSION below and redeploy.
 * The old cache will be deleted automatically.
 */

const CACHE_VERSION = 'baby-tracker-v1';

// Files to cache for offline use
const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  // External CDN resources are cached on first load
  'https://cdn.jsdelivr.net/npm/chart.js@4.4.0/dist/chart.umd.min.js',
  'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js',
  'https://fonts.googleapis.com/css2?family=Nunito:wght@400;600;700;800&display=swap'
];

/* -------------------------------------------------------------------------
   INSTALL — cache app shell
   ------------------------------------------------------------------------- */
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_VERSION).then(cache => {
      // Cache what we can; don't fail install if a CDN resource is unavailable
      return Promise.allSettled(
        APP_SHELL.map(url => cache.add(url).catch(() => null))
      );
    })
  );
  // Activate immediately (don't wait for old SW to die)
  self.skipWaiting();
});

/* -------------------------------------------------------------------------
   ACTIVATE — delete old caches
   ------------------------------------------------------------------------- */
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        keys
          .filter(key => key !== CACHE_VERSION)
          .map(key => caches.delete(key))
      )
    )
  );
  // Take control of all clients immediately
  self.clients.claim();
});

/* -------------------------------------------------------------------------
   FETCH — serve from cache, fall back to network
   ------------------------------------------------------------------------- */
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);

  // For Google Apps Script API calls: always use the network.
  // If the network fails, the JS in index.html handles it gracefully.
  if (url.hostname === 'script.google.com') {
    event.respondWith(
      fetch(event.request).catch(() =>
        new Response(JSON.stringify({ error: 'offline' }), {
          headers: { 'Content-Type': 'application/json' }
        })
      )
    );
    return;
  }

  // For Google Fonts (CSS): network first, fall back to cache
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    event.respondWith(
      fetch(event.request)
        .then(res => {
          const clone = res.clone();
          caches.open(CACHE_VERSION).then(c => c.put(event.request, clone));
          return res;
        })
        .catch(() => caches.match(event.request))
    );
    return;
  }

  // For everything else (app shell + CDN scripts): cache first, network fallback
  event.respondWith(
    caches.match(event.request).then(cached => {
      if (cached) return cached;

      // Not in cache: fetch from network and cache the result
      return fetch(event.request).then(res => {
        // Only cache successful, non-opaque responses
        if (res && res.status === 200 && res.type !== 'opaque') {
          const clone = res.clone();
          caches.open(CACHE_VERSION).then(c => c.put(event.request, clone));
        }
        return res;
      }).catch(() => {
        // Network failed and not in cache: return a simple offline message
        // for navigation requests
        if (event.request.mode === 'navigate') {
          return caches.match('./index.html');
        }
        return new Response('Offline', { status: 503 });
      });
    })
  );
});
