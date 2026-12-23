// Facilitator 回報收件匣＋個人 QR 管理（承辦總控台・學員出席頁，現場卡鐘下方）
// 開著課程時每 15 秒檢查新回報：有新的未讀就跳提醒、右下角顯示數量（在其他分頁也看得到）
(function () {
  'use strict';
  var S = window.st, A = window.WCP_ADMIN;
  if (!S || !A) return;
  var I = { cid: '', list: null, facs: null, reply: {}, seen: {}, busy: 0, showDone: false };
  var ST = { open: '待處理', doing: '處理中', done: '已解決' };
  function e(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function t(s) { if (!s) return ''; var d = new Date(new Date(s).getTime() + 8 * 3600000); return ('0' + d.getUTCHours()).slice(-2) + ':' + ('0' + d.getUTCMinutes()).slice(-2); }
  var css = '#ib-card .ib-it{border:1px solid #eadfcd;border-radius:14px;padding:10px 12px;margin:8px 0;background:#fff}#ib-card .ib-it.u{border-color:#c0392b;box-shadow:0 0 0 2px #fbe0dc}' +
    '#ib-card .ib-h{display:flex;gap:6px;align-items:center;flex-wrap:wrap;font-size:14px}#ib-card .tg{border-radius:8px;padding:1px 8px;font-size:12px;font-weight:700}' +
    '#ib-card .tg.open{background:#fde2dd;color:#9b2c1f}#ib-card .tg.doing{background:#fff1cf;color:#7a5200}#ib-card .tg.done{background:#dff0e4;color:#1f5f3a}#ib-card .tg.ur{background:#c0392b;color:#fff}' +
    '#ib-card .ib-m{margin:6px 0 0;padding:7px 10px;border-radius:10px;font-size:14px;white-space:pre-wrap}#ib-card .ib-m.fac{background:#f6f1e8}#ib-card .ib-m.admin{background:#e8f1ee;border-left:4px solid #2f7d5b}' +
    '#ib-card .ib-m small{display:block;color:#7a6a58;font-size:12px}#ib-card .ib-r{display:flex;gap:6px;margin-top:8px;flex-wrap:wrap}#ib-card .ib-r input{flex:1;min-width:200px}' +
    '#ib-float{position:fixed;right:18px;bottom:18px;z-index:60;background:#c0392b;color:#fff;border:0;border-radius:24px;padding:12px 18px;font:inherit;font-weight:700;box-shadow:0 6px 18px rgba(0,0,0,.2);cursor:pointer}';
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
  function unread() { return (I.list || []).filter(function (x) { return x.unread_admin && x.status !== 'done'; }); }
  function load(cid) {
    return A.rpc('admin_osce_issues', { p_course: cid }).then(function (L) {
      if (I.cid !== cid) return;
      var fresh = (L || []).filter(function (x) { return x.unread_admin && !I.seen[x.id + ':' + x.updated_at]; });
      fresh.forEach(function (x) { I.seen[x.id + ':' + x.updated_at] = 1; });
      if (I.list && fresh.length) window.toast('📨 Facilitator 新回報：' + fresh.map(function (x) { return x.room + ' ' + (x.who || '') + (x.urgent ? '（緊急）' : ''); }).join('、'), 8000);
      I.list = L || []; paint(); floatBtn();
    }, function () { /* 舊版資料庫 */ });
  }
  function loadFacs() {
    if (!window.wcpFacKeys) return;
    window.wcpFacKeys().then(function (L) { I.facs = L || []; paint(); }, function () { /* 略過 */ });
  }
  function floatBtn() {
    var n = unread().length, b = document.getElementById('ib-float');
    document.title = (n ? '(' + n + ') ' : '') + document.title.replace(/^\(\d+\) /, '');
    var onCard = S.tab === 'attend' && document.getElementById('ib-card');
    if (!n || onCard) { if (b) b.remove(); return; }
    var h = '<button id="ib-float">📨 Facilitator 回報 ' + n + ' 則未讀</button>';
    if (b) b.outerHTML = h; else document.body.insertAdjacentHTML('beforeend', h);
  }
  function html() {
    var L = I.list || [], open = L.filter(function (x) { return x.status !== 'done'; }), done = L.filter(function (x) { return x.status === 'done'; });
    var item = function (x) {
      return '<div class="ib-it' + (x.unread_admin && x.status !== 'done' ? ' u' : '') + '"><div class="ib-h"><span class="tg ' + x.status + '">' + ST[x.status] + '</span>' + (x.urgent ? '<span class="tg ur">緊急</span>' : '') +
        '<b>' + e(x.room) + ' ' + e(x.who || '') + '</b><span>・' + e(x.cat) + '</span><span class="muted">・' + t(x.created_at) + '</span></div>' +
        x.msgs.map(function (m) { return '<div class="ib-m ' + m.side + '"><small>' + (m.side === 'admin' ? '承辦人' : e(m.who || 'Facilitator')) + '・' + t(m.at) + '</small>' + e(m.body) + '</div>'; }).join('') +
        '<div class="ib-r"><input type="text" data-ibr="' + x.id + '" value="' + e(I.reply[x.id] || '') + '" placeholder="回覆 ' + e(x.who || 'Facilitator') + '（對方手機 15 秒內看到）">' +
        '<button class="btn sm primary" data-ib="reply" data-id="' + x.id + '">回覆</button>' +
        (x.status !== 'doing' && x.status !== 'done' ? '<button class="btn sm" data-ib="doing" data-id="' + x.id + '">處理中</button>' : '') +
        (x.status !== 'done' ? '<button class="btn sm" data-ib="done" data-id="' + x.id + '">已解決</button>' : '<button class="btn sm ghost" data-ib="open" data-id="' + x.id + '">重新開啟</button>') + '</div></div>';
    };
    var facs = I.facs ? '<details style="margin-top:6px"><summary class="small" style="cursor:pointer">Facilitator 個人 QR 與到位（' + I.facs.filter(function (f) { return f.seen_at; }).length + ' / ' + I.facs.length + ' 已打開過）</summary>' +
      '<table class="tbl"><thead><tr><th>診間</th><th>Facilitator</th><th>最近打開</th><th></th></tr></thead><tbody>' + I.facs.map(function (f) {
        return '<tr><td>' + e(f.room) + '</td><td>' + e(f.name || '（未填）') + '</td><td>' + (f.seen_at ? t(f.seen_at) : '<span class="muted">尚未</span>') + '</td>' +
          '<td><button class="btn sm ghost" data-ib="rekey" data-room="' + e(f.room) + '" data-name="' + e(f.name) + '">名牌遺失：作廢重發</button></td></tr>';
      }).join('') + '</tbody></table><p class="small muted" style="margin:4px 0 0">名牌背面印的是個人 QR（在分組卡片按「識別證」列印）。作廢後舊名牌立即失效，請重印這位的名牌。</p></details>' : '';
    return '<section class="card stack" id="ib-card"><div class="row" style="justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">' +
      '<h2 style="font-size:16px;margin:0">📨 Facilitator 回報' + (open.length ? '<small style="font-weight:400;font-size:13px">　未解決 ' + open.length + ' 則' + (unread().length ? '・未讀 ' + unread().length : '') + '</small>' : '') + '</h2>' +
      '<span class="small muted">每 15 秒自動更新</span></div>' +
      (L.length ? open.map(item).join('') + (done.length ? '<button class="btn sm ghost" data-ib="showdone">' + (I.showDone ? '收合已解決' : '顯示已解決 ' + done.length + ' 則') + '</button>' + (I.showDone ? done.map(item).join('') : '') : '')
        : '<p class="small muted" style="margin:0">目前沒有回報。Facilitator 在自己的頁面（掃名牌上的個人 QR）按「回報問題給承辦人」，就會出現在這裡。</p>') +
      facs + '</section>';
  }
  function paint() {
    if (S.view !== 'course' || !S.detail || S.tab !== 'attend' || I.list == null) return;
    var anchor = document.getElementById('kt-card') || document.getElementById('os-card'); if (!anchor) return;
    var a = document.activeElement; if (a && a.getAttribute && a.getAttribute('data-ibr')) return;  // 正在打字時不重畫
    var old = document.getElementById('ib-card'), h = html();
    if (old) old.outerHTML = h; else anchor.insertAdjacentHTML('afterend', h);
    floatBtn();
  }
  function upd(id, body, status) {
    return A.rpc('admin_osce_issue_update', { p_id: +id, p_body: body || '', p_status: status || null }).then(function () { I.reply[id] = ''; return load(I.cid); }, window.showError);
  }
  var renderCourse0 = window.renderCourse;
  window.renderCourse = function () {
    var r = renderCourse0.apply(this, arguments);
    try {
      if (S.detail) { var cid = S.detail.course.course_id; if (I.cid !== cid) { I.cid = cid; I.list = null; I.facs = null; I.seen = {}; load(cid); } paint(); if (S.tab === 'attend' && !I.facs) setTimeout(loadFacs, 1500); }
      floatBtn();
    } catch (er) { if (window.console) console.warn('Facilitator 回報', er); }
    return r;
  };
  setInterval(function () { if (S.view === 'course' && I.cid && document.visibilityState !== 'hidden') load(I.cid); }, 15000);
  setInterval(function () { if (S.view === 'course' && S.tab === 'attend' && I.list != null && !document.getElementById('ib-card')) paint(); }, 1000);
  document.addEventListener('input', function (ev) { var id = ev.target.getAttribute && ev.target.getAttribute('data-ibr'); if (id) I.reply[id] = ev.target.value; });
  document.addEventListener('keydown', function (ev) {
    var id = ev.target.getAttribute && ev.target.getAttribute('data-ibr');
    if (id && ev.key === 'Enter' && !ev.isComposing) { ev.preventDefault(); if ((I.reply[id] || '').trim()) upd(id, I.reply[id]); }
  });
  document.addEventListener('click', function (ev) {
    var f = ev.target.closest && ev.target.closest('#ib-float');
    if (f) { S.tab = 'attend'; window.renderCourse(); setTimeout(function () { var c = document.getElementById('ib-card'); if (c) c.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 400); return; }
    var b = ev.target.closest && ev.target.closest('[data-ib]'); if (!b) return;
    ev.preventDefault(); ev.stopPropagation();
    var a = b.getAttribute('data-ib'), id = b.getAttribute('data-id');
    if (a === 'showdone') { I.showDone = !I.showDone; paint(); return; }
    if (a === 'reply') { var body = (I.reply[id] || '').trim(); if (!body) { window.toast('請先輸入回覆內容'); return; } upd(id, body); return; }
    if (a === 'doing' || a === 'done' || a === 'open') { upd(id, '', a); return; }
    if (a === 'rekey') {
      var room = b.getAttribute('data-room'), nm = b.getAttribute('data-name');
      window.wcpAsk({ title: '作廢 ' + e(room) + ' ' + e(nm) + ' 的個人 QR？', body: '舊名牌上的 QR 會立即失效，系統發一把新的。請到分組卡片按「識別證」重印這位 Facilitator 的名牌。', ok: '作廢並重發', danger: true }, function () {
        A.rpc('admin_osce_fac_rekey', { p_course: I.cid, p_room: room }).then(function (L) { I.facs = L || []; paint(); if (window.wcpFacKeys) window.wcpFacKeys(); window.toast('已作廢並重發，請重印名牌'); }, window.showError);
      });
    }
  }, true);
})();
