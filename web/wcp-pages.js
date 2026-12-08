// 舊頁面的網址：舊系統是同一個網址加 ?page=xxx，新平台是各自的檔案
(function () {
  var FILES = { home: 'index.html', register: 'register.html', course: 'register.html', my: 'my.html', admin: 'admin.html' };
  window.wcpPageUrl = function (page, params) {
    var f = FILES[page] || 'index.html', q = [];
    Object.keys(params || {}).forEach(function (k) { q.push(encodeURIComponent(k) + '=' + encodeURIComponent(params[k])); });
    return f + (q.length ? '?' + q.join('&') : '');
  };
})();
