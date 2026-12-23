// 學員視角預覽（12/22）：網址帶 preview=1 時，這一頁變成唯讀預覽
// - 登入資料只放在記憶體（不影響這台電腦上真正的登入）
// - 會寫入資料的動作（報名、取消、送出、報到、儲存…）一律攔下，不會送到伺服器
// - 頁面上方顯示「預覽中・唯讀」；頁內連結自動帶著 preview=1
(function () {
  'use strict';
  var q; try { q = new URLSearchParams(location.search); } catch (e) { return; }
  if (q.get('preview') !== '1') return;
  window.WCP_PREVIEW = true;

  // 1. 登入資料只放在記憶體
  var mem = {};
  var shim = {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null; },
    setItem: function (k, v) { mem[k] = String(v); },
    removeItem: function (k) { delete mem[k]; },
    clear: function () { mem = {}; },
    key: function (i) { return Object.keys(mem)[i] || null; },
    get length() { return Object.keys(mem).length; }
  };
  ['localStorage', 'sessionStorage'].forEach(function (n) {
    try { Object.defineProperty(window, n, { configurable: true, get: function () { return shim; } }); } catch (e) { /* 舊瀏覽器：照原樣 */ }
  });

  // 2. 攔下會寫入資料的請求
  var WRITE_RPC = /(submit|save|register|cancel|scan|walkin|respond|release|swap_set|_note|reopen|_ack|ack_|join$|_set$|upload|delete|send|keep|approve|confirm_send)/i;
  var WRITE_ACT = /^(register|cancel|cancel_req|cancel_req_withdraw|inquiry_send|alt_email|set_alt_email|email|pin|ack|respond|submit)/i;
  var READ_OK = /(login_link_use|tokenme|_get$|_form$|form_get|_view$|_mine$|_info$|_status$|_swaps$|_fac$|_card$|open_courses|test_courses|osce_timer$|osce_issues$|osce_live$)/i;
  function blocked(url, init) {
    var u = String(url || ''), m = /\/rest\/v1\/rpc\/([a-z0-9_]+)/i.exec(u);
    if (m) return !READ_OK.test(m[1]) && WRITE_RPC.test(m[1]);
    if (/\/functions\/v1\/learner/.test(u)) {
      try { var b = JSON.parse((init && init.body) || '{}'); return WRITE_ACT.test(String(b.action || '')); } catch (e) { return false; }
    }
    if (/\/rest\/v1\//.test(u) && init && /^(POST|PATCH|DELETE|PUT)$/i.test(init.method || '')) return true;
    return false;
  }
  var f0 = window.fetch;
  window.fetch = function (url, init) {
    if (blocked(url && url.url ? url.url : url, init)) {
      note('預覽中：這個動作不會送出');
      return Promise.resolve(new Response(JSON.stringify({ ok: false, code: 'PREVIEW', message: '預覽中，不會送出（唯讀）' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }));
    }
    return f0.apply(this, arguments);
  };

  // 3. 頁面上方的提示，頁內連結帶著 preview=1
  var bar;
  function note(t) { if (bar) { bar.lastChild.textContent = t; clearTimeout(note.t); note.t = setTimeout(function () { bar.lastChild.textContent = ''; }, 3000); } }
  function mount() {
    bar = document.createElement('div');
    bar.setAttribute('role', 'status');
    bar.style.cssText = 'position:sticky;top:0;z-index:9999;background:#5b4a78;color:#fff;font:600 13px/1.4 system-ui,sans-serif;padding:6px 12px;display:flex;gap:10px;align-items:center';
    bar.innerHTML = '<span>👁 學員視角預覽・唯讀（不會寫入任何資料）</span><span style="margin-left:auto;font-weight:400"></span>';
    document.body.insertBefore(bar, document.body.firstChild);
  }
  if (document.body) mount(); else document.addEventListener('DOMContentLoaded', mount);
  document.addEventListener('click', function (ev) {
    var a = ev.target.closest && ev.target.closest('a[href]'); if (!a) return;
    try {
      var u = new URL(a.getAttribute('href'), location.href);
      if (u.origin !== location.origin || u.searchParams.get('preview') === '1') return;
      u.searchParams.set('preview', '1'); a.setAttribute('href', u.pathname + u.search + u.hash);
    } catch (e) { /* 忽略 */ }
  }, true);
})();
