// 共用的「寄信／取消前確認框」（防呆盤點 12/18 前第 ② 項）
// - 取代瀏覽器內建的 confirm()：內建瀏覽器會自動按取消，且無法列出收件人
// - window.wcpAsk({ title, body, names, more, ok, danger }, onOk)
//   names：收件人姓名清單（可展開查看）；more：額外說明（例如會遞補誰）
// - window.wcpNamesHtml(names) 給其他畫面內的確認區塊共用
(function () {
  'use strict';
  function e(s) { return window.esc ? window.esc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  window.wcpNamesHtml = function (names, label) {
    names = (names || []).filter(Boolean);
    if (!names.length) return '';
    return '<details class="wa-names"><summary>' + e(label || '顯示收件人') + '（' + names.length + ' 位）</summary><div>' +
      names.map(function (n, i) { return '<span>' + (i + 1) + '. ' + e(n) + '</span>'; }).join('') + '</div></details>';
  };

  var cur = null;
  function close() { var el = document.getElementById('wa-ov'); if (el) el.remove(); cur = null; document.removeEventListener('keydown', onKey, true); }
  function onKey(ev) { if (ev.key === 'Escape') { ev.preventDefault(); close(); } }
  window.wcpAsk = function (o, onOk) {
    close();
    cur = { onOk: onOk };
    var html = '<div class="wa-ov" id="wa-ov" role="dialog" aria-modal="true" aria-labelledby="wa-t"><div class="wa-card">' +
      '<h2 id="wa-t">' + e(o.title || '確定要執行嗎？') + '</h2>' +
      (o.body ? '<p class="wa-body">' + o.body + '</p>' : '') +
      (o.more ? '<div class="wa-more">' + o.more + '</div>' : '') +
      window.wcpNamesHtml(o.names, o.namesLabel) +
      '<div class="wa-act"><button class="btn" data-wa="no">再看看</button><button class="btn primary' + (o.danger ? ' wa-danger' : '') + '" data-wa="ok">' + e(o.ok || '確定') + '</button></div>' +
      '</div></div>';
    document.body.insertAdjacentHTML('beforeend', html);
    document.addEventListener('keydown', onKey, true);
    var ok = document.querySelector('#wa-ov [data-wa="ok"]'); if (ok) ok.focus();
  };
  document.addEventListener('click', function (ev) {
    if (!cur) return;
    var ov = document.getElementById('wa-ov'); if (!ov) return;
    var b = ev.target.closest && ev.target.closest('[data-wa]');
    if (!b) { if (ev.target === ov) { ev.preventDefault(); close(); } return; }
    ev.preventDefault(); ev.stopPropagation();
    var fn = cur.onOk; var yes = b.getAttribute('data-wa') === 'ok';
    close();
    if (yes && fn) fn();
  }, true);

  var css = document.createElement('style');
  css.textContent =
    '.wa-ov{position:fixed;inset:0;background:rgba(32,27,22,.42);display:flex;align-items:center;justify-content:center;z-index:9999;padding:16px}' +
    '.wa-card{background:#fff;border-radius:16px;max-width:520px;width:100%;padding:20px 22px;box-shadow:0 12px 40px rgba(0,0,0,.25);display:flex;flex-direction:column;gap:12px;max-height:86vh;overflow:auto}' +
    '.wa-card h2{margin:0;font-size:20px;line-height:1.4;color:#201b16}' +
    '.wa-body{margin:0;font-size:16px;line-height:1.7;color:#2d2620}' +
    '.wa-more{font-size:15px;line-height:1.7;background:#fff6e0;color:#5c3800;border-radius:12px;padding:10px 14px;box-shadow:inset 0 0 0 1.5px #f0b45a}' +
    '.wa-names{font-size:15px;background:#f7f3ee;border-radius:12px;padding:8px 14px}.wa-names summary{cursor:pointer;font-weight:700;color:#2d2620}' +
    '.wa-names div{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:4px 12px;margin-top:8px;max-height:220px;overflow:auto;color:#2d2620}' +
    '.wa-act{display:flex;justify-content:flex-end;gap:8px;margin-top:4px}.wa-act .btn{min-height:42px}.wa-danger{background:#a32d2d!important;color:#fff!important}';
  document.head.appendChild(css);
})();
