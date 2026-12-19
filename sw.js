/* Pay & Loan Lab — service worker (offline app shell)
 * Same-origin requests: network first, then cache (so online visitors always get
 * the latest deploy and offline visitors still get the cached calculators).
 * External requests (Google Analytics, etc.) pass straight through and are never cached.
 */
var CACHE_NAME = 'pll-v1';
var APP_SHELL = [
  './',
  './index.html',
  './style.css?v=20261219a',
  './app.js?v=20261219a',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      return cache.addAll(APP_SHELL.map(function (url) { return new Request(url, { cache: 'reload' }); }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE_NAME; }).map(function (k) {
        return caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') { return; }

  var url;
  try { url = new URL(req.url); } catch (e) { return; }
  // External requests (Google Analytics, etc.): network passthrough, no caching.
  if (url.origin !== self.location.origin) { return; }

  event.respondWith(
    fetch(req).then(function (res) {
      if (res && res.ok) {
        var copy = res.clone();
        caches.open(CACHE_NAME).then(function (c) { c.put(req, copy); });
      }
      return res;
    }).catch(function () {
      return caches.match(req, { ignoreSearch: true }).then(function (cached) {
        if (cached) { return cached; }
        if (req.mode === 'navigate') { return caches.match('./index.html'); }
        return new Response('', { status: 504, statusText: 'Offline' });
      });
    })
  );
});
