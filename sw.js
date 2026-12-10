/* bejewel service worker — app-shell precache + offline fallback */
'use strict';

var CACHE_NAME = 'bejewel-shell-20261209c';
var TAG = '20261209c';

var SHELL = [
  './',
  './index.html?v=' + TAG,
  './style.css?v=' + TAG,
  './engine.js?v=' + TAG,
  './audio.js?v=' + TAG,
  './script.js?v=' + TAG,
  './highscores.js?v=' + TAG,
  './manifest.webmanifest',
  './icon-192.png?v=' + TAG,
  './icon-512.png?v=' + TAG,
  './icon-maskable-512.png?v=' + TAG,
  './apple-touch-icon.png?v=' + TAG,
  './favicon.png?v=' + TAG
];

function precacheFonts(cache) {
  var cssUrl = 'https://fonts.googleapis.com/css2?family=Press+Start+2P&display=swap';
  return fetch(cssUrl, { credentials: 'omit' })
    .then(function (res) { return res.ok ? res.text() : ''; })
    .then(function (css) {
      if (!css) return null;
      var urls = css.match(/url\((https:\/\/fonts\.gstatic\.com[^)]+)\)/g) || [];
      return Promise.all(urls.map(function (u) {
        var m = u.match(/url\(([^)]+)\)/);
        return m ? cache.add(new Request(m[1], { credentials: 'omit' })).catch(function () {}) : null;
      }));
    })
    .catch(function () {});
}

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(function (cache) { return cache.addAll(SHELL); })
      .then(function (cache) { return precacheFonts(cache); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys()
      .then(function (keys) {
        return Promise.all(keys.map(function (k) {
          return k === CACHE_NAME ? null : caches.delete(k);
        }));
      })
      .then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;

  var url = new URL(req.url);
  var sameOrigin = url.origin === self.location.origin;
  var isFont = url.hostname === 'fonts.gstatic.com';
  if (!sameOrigin && !isFont) return;

  // Navigations: network first, fall back to cached shell.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then(function (res) {
          var copy = res.clone();
          caches.open(CACHE_NAME).then(function (cache) { cache.put('./index.html?v=' + TAG, copy); });
          return res;
        })
        .catch(function () {
          return caches.match(req).then(function (hit) { return hit || caches.match('./'); });
        })
    );
    return;
  }

  // Everything else: cache first, then network (cache fresh 200s).
  event.respondWith(
    caches.match(req).then(function (hit) {
      if (hit) return hit;
      return fetch(req)
        .then(function (res) {
          if (res && (res.status === 200 || res.type === 'basic' || res.type === 'cors')) {
            var copy = res.clone();
            caches.open(CACHE_NAME).then(function (cache) { cache.put(req, copy); });
          }
          return res;
        })
        .catch(function () { return hit; });
    })
  );
});