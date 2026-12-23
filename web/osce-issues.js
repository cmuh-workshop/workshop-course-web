// Facilitator 頁：回報問題給承辦人（分類、緊急、雙向對話、處理狀態）＋到位記錄
// 用法：OSCE_ISSUES.mount(容器元素, key)
(function () {
  'use strict';
  var CFG = window.APP_CONFIG || {};
  var CATS = ['系統操作問題', '學員分組及角色', '診間及輪次', '評核紀錄', '教學流程', '臨時行政協助', '其他'];
  var ST = { open: '待處理', doing: '處理中', done: '已解決' };
  var css = '.fi{margin:0 0 14px}.fi-btn{width:100%;display:flex;justify-content:space-between;align-items:center;gap:8px;border:1.5px solid #b9a98f;background:#fffaf1;border-radius:14px;padding:12px 14px;font:inherit;font-weight:700;color:#2b2116;cursor:pointer}' +
    '.fi-dot{background:#c0392b;color:#fff;border-radius:10px;padding:1px 8px;font-size:13px}.fi-box{border:1px solid #e3d8c6;border-radius:14px;background:#fff;padding:12px 14px;margin-top:8px}' +
    '.fi-box select,.fi-box textarea,.fi-box input[type=text]{width:100%;box-sizing:border-box;font:inherit;font-size:16px;padding:8px 10px;border:1px solid #cdbfa8;border-radius:10px;margin:4px 0 8px}' +
    '.fi-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.fi-go{background:#a14f2b;color:#fff;border:0;border-radius:10px;padding:10px 16px;font:inherit;font-weight:700;cursor:pointer}.fi-go[disabled]{opacity:.5}' +
    '.fi-it{border-top:1px solid #efe7da;padding:10px 0}.fi-h{display:flex;gap:6px;align-items:center;flex-wrap:wrap;font-size:14px}.fi-tag{border-radius:8px;padding:1px 8px;font-size:12px;font-weight:700}' +
    '.fi-tag.open{background:#fde2dd;color:#9b2c1f}.fi-tag.doing{background:#fff1cf;color:#7a5200}.fi-tag.done{background:#dff0e4;color:#1f5f3a}.fi-tag.u{background:#c0392b;color:#fff}' +
    '.fi-m{margin:6px 0 0;padding:8px 10px;border-radius:10px;font-size:15px;white-space:pre-wrap}.fi-m.fac{background:#f6f1e8}.fi-m.admin{background:#e8f1ee;border-left:4px solid #2f7d5b}.fi-m small{display:block;color:#7a6a58;font-size:12px}' +
    '.fi-err{color:#b3261e;font-size:14px;margin:4px 0}';
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function t(s) { var d = new Date(new Date(s).getTime() + 8 * 3600000); return ('0' + d.getUTCHours()).slice(-2) + ':' + ('0' + d.getUTCMinutes()).slice(-2); }
  function rpc(fn, a) {
    return fetch(CFG.url + '/rest/v1/rpc/' + fn, { method: 'POST', headers: { apikey: CFG.key, Authorization: 'Bearer ' + CFG.key, 'Content-Type': 'application/json' }, body: JSON.stringify(a || {}) })
      .then(function (r) { return r.json(); });
  }
  function mount(el, key) {
    if (!document.getElementById('fi-css')) { var st = document.createElement('style'); st.id = 'fi-css'; st.textContent = css; document.head.appendChild(st); }
    var S = { open: false, list: [], unread: {}, busy: false, err: '', draft: { cat: '', urgent: false, body: '' }, reply: {} };
    function paint() {
      var nUn = Object.keys(S.unread).length, focus = document.activeElement && el.contains(document.activeElement) ? document.activeElement.getAttribute('data-fi') : null;
      if (focus && !S.open) focus = null;
      var html = '<div class="fi"><button class="fi-btn" data-fi="tog"><span>🙋 回報問題給承辦人' + (S.list.length ? '<small style="font-weight:400;color:#7a6a58">　已回報 ' + S.list.length + ' 則</small>' : '') + '</span>' +
        (nUn ? '<span class="fi-dot">承辦人已回覆 ' + nUn + '</span>' : '<span>' + (S.open ? '▲' : '▼') + '</span>') + '</button>';
      if (S.open) {
        html += '<div class="fi-box"><b>新回報</b>' +
          '<select data-fi="cat"><option value="">選擇問題類型</option>' + CATS.map(function (c) { return '<option' + (c === S.draft.cat ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select>' +
          '<textarea data-fi="body" rows="3" maxlength="1000" placeholder="例：第 3 組少一位學員，要如何調整角色？">' + esc(S.draft.body) + '</textarea>' +
          '<div class="fi-row"><label style="display:inline-flex;gap:6px;align-items:center"><input type="checkbox" data-fi="urgent"' + (S.draft.urgent ? ' checked' : '') + '>緊急，需要現場協助</label>' +
          '<span style="flex:1"></span><button class="fi-go" data-fi="send"' + (S.busy ? ' disabled' : '') + '>' + (S.busy ? '送出中…' : '送出') + '</button></div>' +
          (S.err ? '<div class="fi-err">' + esc(S.err) + '</div>' : '') +
          S.list.map(function (it) {
            return '<div class="fi-it"><div class="fi-h"><span class="fi-tag ' + it.status + '">' + ST[it.status] + '</span>' + (it.urgent ? '<span class="fi-tag u">緊急</span>' : '') +
              '<b>' + esc(it.cat) + '</b><span style="color:#7a6a58">' + t(it.created_at) + '</span></div>' +
              it.msgs.map(function (m) { return '<div class="fi-m ' + m.side + '"><small>' + (m.side === 'admin' ? '承辦人' : '我') + '・' + t(m.at) + '</small>' + esc(m.body) + '</div>'; }).join('') +
              (it.status !== 'done' ? '<div class="fi-row" style="margin-top:6px"><input type="text" data-fi="r" data-id="' + it.id + '" value="' + esc(S.reply[it.id] || '') + '" placeholder="補充說明" style="flex:1;margin:0"><button class="fi-go" data-fi="rsend" data-id="' + it.id + '">送出</button></div>' : '') +
              '</div>';
          }).join('') + '</div>';
      }
      html += '</div>';
      el.innerHTML = html;
      if (focus) { var f = el.querySelector('[data-fi="' + focus + '"]'); if (f) { f.focus(); if (f.setSelectionRange && f.value) f.setSelectionRange(f.value.length, f.value.length); } }
    }
    function load() {
      return rpc('wcp_osce_issues', { p_key: key }).then(function (d) {
        if (!d || !d.ok) return;
        S.list = d.issues || [];
        S.list.forEach(function (it) { if (it.unread_fac) S.unread[it.id] = 1; });
        if (S.open) S.unread = {};
        // 正在打字時不重畫，避免游標跳走
        var a = document.activeElement; if (a && el.contains(a) && (a.tagName === 'TEXTAREA' || a.tagName === 'INPUT')) return;
        paint();
      }, function () { /* 網路不穩：下次再取 */ });
    }
    el.addEventListener('input', function (ev) {
      var f = ev.target.getAttribute('data-fi');
      if (f === 'body') S.draft.body = ev.target.value;
      if (f === 'r') S.reply[ev.target.getAttribute('data-id')] = ev.target.value;
    });
    el.addEventListener('change', function (ev) {
      var f = ev.target.getAttribute('data-fi');
      if (f === 'cat') S.draft.cat = ev.target.value;
      if (f === 'urgent') S.draft.urgent = ev.target.checked;
    });
    el.addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-fi]'); if (!b) return;
      var f = b.getAttribute('data-fi');
      if (f === 'tog') { S.open = !S.open; if (S.open) S.unread = {}; paint(); if (S.open) load(); return; }
      if (f === 'send') {
        if (!S.draft.body.trim()) { S.err = '請寫下問題內容'; paint(); return; }
        S.busy = true; S.err = ''; paint();
        rpc('wcp_osce_issue_new', { p_key: key, p_cat: S.draft.cat || '其他', p_urgent: S.draft.urgent, p_body: S.draft.body }).then(function (d) {
          S.busy = false;
          if (!d || !d.ok) { S.err = (d && d.message) || '送出失敗，請再試一次'; paint(); return; }
          S.draft = { cat: '', urgent: false, body: '' }; load();
        }, function () { S.busy = false; S.err = '網路不穩，送出失敗，請再試一次（內容已保留）'; paint(); });
        return;
      }
      if (f === 'rsend') {
        var id = b.getAttribute('data-id'), body = (S.reply[id] || '').trim(); if (!body) return;
        b.disabled = true;
        rpc('wcp_osce_issue_reply', { p_key: key, p_id: +id, p_body: body }).then(function (d) {
          if (!d || !d.ok) { S.err = (d && d.message) || '送出失敗'; paint(); return; }
          S.reply[id] = ''; load();
        }, function () { b.disabled = false; S.err = '網路不穩，送出失敗，請再試一次'; paint(); });
      }
    });
    paint(); load();
    rpc('wcp_osce_fac_ping', { p_key: key }).catch(function () { /* 略過 */ });
    setInterval(function () { if (document.visibilityState !== 'hidden') load(); }, 15000);
    setInterval(function () { if (document.visibilityState !== 'hidden') rpc('wcp_osce_fac_ping', { p_key: key }).catch(function () {}); }, 120000);
  }
  window.OSCE_ISSUES = { mount: mount };
})();
