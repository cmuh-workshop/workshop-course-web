// 舊頁面的網址：舊系統是同一個網址加 ?page=xxx，新平台是各自的檔案
(function () {
  var FILES = { home: 'index.html', register: 'register.html', course: 'register.html', my: 'my.html', admin: 'admin.html',
    checkin: 'checkin.html', qr: 'qr.html', live: 'live.html', survey: 'survey.html', lecturer: 'lecturer.html', preconfirm: 'preconfirm.html', board: 'board.html', join: 'join.html' };
  // 舊網址的參數名 → 頁面用的短名稱（與舊系統 Router.ALIASES 相同）
  var ALIASES = { cid: 'c', sid: 's', session: 's', mode: 'm', key: 'k', tok: 't' };
  window.wcpPageUrl = function (page, params) {
    var f = FILES[page] || 'index.html', q = [];
    Object.keys(params || {}).forEach(function (k) { q.push(encodeURIComponent(k) + '=' + encodeURIComponent(params[k])); });
    return f + (q.length ? '?' + q.join('&') : '');
  };
  // 舊樣式的連結（index.html?page=qr&session=…）轉到對應的檔案
  var here = location.pathname.split('/').pop() || 'index.html', sp = new URLSearchParams(location.search), pg = sp.get('page');
  if (here === 'index.html' && pg && FILES[pg] && FILES[pg] !== 'index.html') {
    sp.delete('page');
    location.replace(FILES[pg] + (sp.toString() ? '?' + sp.toString() : '') + location.hash);
  }
  // 頁面主區塊的 data-s、data-m、data-t…（舊系統由伺服器填入）改由網址參數填入
  window.wcpFillApp = function () {
    var app = document.getElementById('app'); if (!app) return;
    var p = {};
    new URLSearchParams(location.search).forEach(function (v, k) { p[k] = v; });
    Object.keys(ALIASES).forEach(function (k) { if (p[k] !== undefined && p[ALIASES[k]] === undefined) p[ALIASES[k]] = p[k]; });
    [].forEach.call(app.attributes, function (a) {
      var k = a.name.replace(/^data-/, '');
      if (a.name.indexOf('data-') === 0 && k !== 'base' && a.value === '' && p[k] !== undefined) app.setAttribute(a.name, p[k]);
    });
  };
})();
