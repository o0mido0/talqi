/* تلقي — ملف الخدمة: بيفتح التطبيق بسرعة وبيفضل شغال لو النت قطع */
var CACHE = 'talqi-v10';
var SHELL = ['./', 'index.html', 'app.css?v=7', 'app.js?v=15', 'db.js?v=7', 'config.js', 'font.css',
  'icon.svg', 'icon-192.png', 'icon-512.png', 'manifest.webmanifest'];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) {
      return Promise.all(SHELL.map(function (u) {
        return c.add(new Request(u, { cache: 'reload' })).catch(function () {});
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== location.origin) return;

  var isDoc = req.mode === 'navigate' || (req.headers.get('accept') || '').indexOf('text/html') > -1;
  var isData = /\.json$/.test(url.pathname);
  var isImg = /\.(png|jpe?g|webp|svg)$/i.test(url.pathname);

  if (isDoc) {
    /* بنخزّن صفحة المتجر الأساسية بس، عشان صفحة تانية زي لوحة التحكم
       ما تبقش هي واجهة التطبيق وقت ما النت يقطع */
    var isShell = (url.pathname === '/' || /\/index\.html$/.test(url.pathname));
    e.respondWith(
      fetch(req).then(function (r) {
        if (isShell) {
          var copy = r.clone();
          caches.open(CACHE).then(function (c) { c.put('index.html', copy); });
        }
        return r;
      }).catch(function () {
        return caches.match('index.html').then(function (r) { return r || caches.match('./'); });
      })
    );
    return;
  }

  if (isData) {
    e.respondWith(
      fetch(req).then(function (r) {
        var copy = r.clone();
        caches.open(CACHE).then(function (c) { c.put(url.pathname, copy); });
        return r;
      }).catch(function () { return caches.match(url.pathname); })
    );
    return;
  }

  if (isImg) {
    e.respondWith(
      caches.match(req).then(function (hit) {
        if (hit) return hit;
        return fetch(req).then(function (r) {
          var copy = r.clone();
          caches.open(CACHE).then(function (c) { c.put(req, copy); });
          return r;
        });
      })
    );
    return;
  }

  e.respondWith(
    caches.match(req).then(function (hit) {
      var net = fetch(req).then(function (r) {
        var copy = r.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); });
        return r;
      }).catch(function () { return hit; });
      return hit || net;
    })
  );
});
