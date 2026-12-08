// 加到主畫面用：網頁一律先從網路取得最新版本，沒有網路時才用上次存下的畫面（不快取任何報名資料）
var CACHE = 'wcp-shell-v3', SHELL = ['./', './index.html', './register.html', './my.html', './legacy-api.js', './catalog.js', './wcp-pages.js', './extras-home.js', './extras-register.js', './extras-my.js', './config.js', './manifest.webmanifest', './icon-192.png'];
self.addEventListener('install', function (e) { e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); })); });
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) { return Promise.all(ks.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); })); }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return; // 資料庫與後台函式不經過這裡
  // 網頁本身（.html）每次都向伺服器確認有沒有新版，更新後重新整理就會看到
  var req = e.request.mode === 'navigate' || /\.html$/.test(u.pathname) || /\/$/.test(u.pathname) ? new Request(e.request, { cache: 'no-cache' }) : e.request;
  e.respondWith(fetch(req).then(function (r) {
    if (r.ok && SHELL.some(function (p) { return u.pathname.endsWith(p.replace('./', '/')) ; })) { var copy = r.clone(); caches.open(CACHE).then(function (c) { c.put(e.request, copy); }); }
    return r;
  }).catch(function () { return caches.match(e.request).then(function (m) { return m || caches.match('./index.html'); }); }));
});
