// 課程頁「下一步」待辦卡＋學員報名分頁拆成四區（2026-12-13）
// - 下一步：在「概況」與「學員報名」最上方，列出這門課現在要處理的事，每項一顆按鈕直達
// - 學員報名分成四區：名單／出席確認／寄信／匯入與新增，一次只看一件事
// （檔名以 z 開頭，確保在其他 extras 之後載入，包住它們已經包好的 regTab、pcwPanel）
(function () {
  'use strict';
  var A = window.WCP_ADMIN;
  if (!A || !window.st) return;
  var S = window.st;
  function e(s) { return window.esc(s); }

  /* ---------- 下一步待辦卡 ---------- */
  var NX = { cid: '', vac: null, ev: null, at: 0 };
  function nxLoad(cid) {
    if (NX.cid === cid && Date.now() - NX.at < 60000) return;
    NX = { cid: cid, vac: NX.cid === cid ? NX.vac : null, ev: NX.cid === cid ? NX.ev : null, at: Date.now() };
    A.rpc('admin_vacancies').then(function (v) { if (NX.cid !== cid) return; NX.vac = (v || []).filter(function (x) { return x.course_id === cid; })[0] || false; repaint(); }, function () { NX.vac = false; });
    A.rpc('admin_events_feed').then(function (f) { if (NX.cid !== cid) return; NX.ev = ((f && f.items) || []).filter(function (x) { return x.course_id === cid; }); repaint(); }, function () { NX.ev = []; });
  }
  function repaint() { if (S.view === 'course' && (S.tab === 'overview' || S.tab === 'reg')) { var y = window.scrollY; window.renderCourse(); window.scrollTo(0, y); } }
  function nxItems(c) {
    var regs = S.regs || [], out = [];
    var preOn = window.preNeeded_ && window.preNeeded_(c);
    var live = regs.filter(function (r) { return r.status === 'registered' || r.status === 'pending' || r.status === 'waitlisted'; });
    var pend = regs.filter(function (r) { return r.status === 'pending'; });
    if (pend.length) out.push(['warn', pend.length + ' 位待審核', '審核通過才會成為正取並收到報名成功信。', 'nxPend', '去審核']);
    var no = preOn ? regs.filter(function (r) { return r.status === 'registered' && r.pre === 'no'; }) : [];
    if (no.length) out.push(['bad', no.length + ' 位回無法出席，還是正取', no.slice(0, 5).map(function (r) { return r.name; }).join('、') + '：名額還佔著，要取消並遞補候補嗎？', 'nxNo', '去處理']);
    if (NX.vac) out.push(['warn', NX.vac.n + ' 個空位可遞補', (NX.vac.within48 ? '距離開課約 ' + NX.vac.hours_left + ' 小時，系統不自動遞補。' : '有空位也有候補。') + '會轉正：' + (NX.vac.names || []).join('、'), 'nxVac', '遞補候補…']);
    var noMail = live.filter(function (r) { return !r.email && !r.alt_email; });
    if (noMail.length) out.push(['warn', noMail.length + ' 位沒有信箱', noMail.slice(0, 5).map(function (r) { return r.name; }).join('、') + '：收不到任何通知信。', 'nxMail', '從名冊補上信箱']);
    var fail = regs.filter(function (r) { return r.status !== 'cancelled' && (r.mails || []).some(function (m) { return m.status === 'failed'; }); });
    if (fail.length) out.push(['bad', fail.length + ' 位有寄送失敗的信', fail.slice(0, 5).map(function (r) { return r.name; }).join('、') + '：名單上標紅色的那幾位。', 'nxFail', '看名單']);
    if (preOn) {
      // 只算已經寄過出席確認信、還沒回覆的人（還沒寄就不算待辦）
      var none = regs.filter(function (r) { return r.status === 'registered' && !r.pre && (r.mails || []).some(function (m) { return m.kind === 'preconfirm' && m.status === 'sent'; }); });
      if (none.length) out.push(['info', none.length + ' 位收到出席確認信還沒回覆', '可以在「出席確認」補寄給還沒回覆的人。', 'nxPre', '前往出席確認']);
    }
    if (NX.ev && NX.ev.length) out.push(['info', NX.ev.length + ' 則報名異動還沒看', NX.ev.slice(0, 3).map(function (x) { return (x.name || '') + '：' + ({ self_cancel: '自行取消', pre_no_cancel: '回無法出席已取消', pre_no: '回無法出席', promoted: '候補轉正' }[x.kind] || x.kind); }).join('、'), 'nxSeen', '知道了']);
    return out;
  }
  function nxCard(c) {
    if (!S.regs) return '';
    nxLoad(c.course_id);
    var items = nxItems(c);
    if (!items.length) return '<div class="nx2 calm">✓ 這門課目前沒有待處理的事</div>';
    return '<div class="nx2"><div class="nx2-h"><b>下一步</b><span>' + items.length + ' 件事要處理</span></div>' + items.map(function (x) {
      return '<div class="nx2-r ' + x[0] + '"><div class="t"><b>' + e(x[1]) + '</b><span>' + e(x[2]) + '</span></div><button class="btn sm' + (x[0] === 'info' ? '' : ' primary') + '" data-act="' + x[3] + '">' + e(x[4]) + '</button></div>';
    }).join('') + '</div>';
  }

  /* ---------- 學員報名四區 ---------- */
  var AREAS = [['list', '名單'], ['pre', '出席確認'], ['mail', '寄信'], ['add', '匯入與新增']];
  function areaOf() {
    if (S.regEdit && S.regEdit.mode === 'add') return 'add';
    if (S.regImport) return 'add';
    if (S.regEdit) return 'list';
    return S.regArea || 'list';
  }
  var regTab0 = window.regTab;
  window.regTab = function () {
    if (!S.regs || !S.detail) return regTab0.apply(this, arguments);
    var c = S.detail.course, all = S.regs, a = areaOf();
    var preOn = window.preNeeded_ && window.preNeeded_(c);
    var sel = S.regSel || {}, selRows = all.filter(function (r) { return sel[r.reg_id]; });
    var live = all.filter(function (r) { return r.status !== 'cancelled'; }).length;
    var noneN = preOn ? all.filter(function (r) { return r.status === 'registered' && !r.pre && (r.mails || []).some(function (m) { return m.kind === 'preconfirm' && m.status === 'sent'; }); }).length : 0;
    var tabs = '<div class="ra2" role="tablist" aria-label="學員報名">' + AREAS.map(function (x) {
      var badge = x[0] === 'list' ? live : x[0] === 'pre' && noneN ? noneN + ' 未回覆' : x[0] === 'mail' && selRows.length ? '已勾選 ' + selRows.length : '';
      return '<button role="tab" aria-selected="' + (a === x[0]) + '" class="' + (a === x[0] ? 'on' : '') + '" data-act="raSet" data-v="' + x[0] + '">' + x[1] + (badge !== '' ? '<small>' + e(badge) + '</small>' : '') + '</button>';
    }).join('') + '</div>';
    var undo = window.wcpUndoBar ? window.wcpUndoBar(c) : '';
    if (a === 'pre') return tabs + (window.pcwPanel ? window.pcwPanel(c, all) : '');
    if (a === 'mail') {
      return tabs + undo + '<div class="ra2-tip">' + (selRows.length ? '下方的信會寄給你在「名單」勾選的 <b>' + selRows.length + '</b> 位（' + e(selRows.slice(0, 6).map(function (r) { return r.name; }).join('、')) + (selRows.length > 6 ? ' 等' : '') + '）。'
        : '還沒有勾選收件人時，依下方卡片的設定寄送；要寄給特定幾位，先到「名單」勾選。') + '</div>' + window.noticeCard(selRows);
    }
    if (a === 'add') {
      var form = window.regForm(), imp = window.importCard();
      return tabs + undo + (form || imp ? form + imp :
        '<div class="card ra2-add"><h2>新增報名者</h2><p class="muted">從這裡加入不是線上報名的人。新增後會出現在「名單」。</p><div class="row">' +
          '<button class="btn primary" data-act="regAdd">＋ 手動新增一位</button><button class="btn" data-act="regImport">⇪ 匯入一份名單</button>' +
          '<button class="btn" data-act="regFill" title="依全院名冊補上空白的單位、職類；信箱改為院內信箱">從全院名冊補齊資料</button></div></div>');
    }
    // 名單：其他區的卡片先收起來
    var keep = { regForm: window.regForm, importCard: window.importCard, pcwPanel: window.pcwPanel, noticeCard: window.noticeCard };
    window.importCard = function () { return ''; };
    window.noticeCard = function () { return ''; };
    window.pcwPanel = function (cc) { return window.wcpUndoBar ? window.wcpUndoBar(cc) : ''; };
    if (!(S.regEdit && S.regEdit.mode !== 'add')) window.regForm = function () { return ''; };
    var h;
    try { h = regTab0.apply(this, arguments); } finally { Object.keys(keep).forEach(function (k) { window[k] = keep[k]; }); }
    return tabs + h;
  };

  /* ---------- 放上「下一步」 ---------- */
  var renderCourse0 = window.renderCourse;
  window.renderCourse = function () {
    renderCourse0.apply(this, arguments);
    if (!S.detail || (S.tab !== 'overview' && S.tab !== 'reg')) return;
    if (S.tab === 'reg' && S.regs) {
      // 「通知」列與「報名連結與宣傳」屬於寄信區：其他區先收起來，寄信區放在分區列下面
      var ncs = document.getElementById('ncs'), lk = null;
      document.querySelectorAll('.fold-head strong').forEach(function (x) { if (/報名連結與宣傳/.test(x.textContent)) lk = x.closest('.card') || x.parentNode.parentNode.parentNode; });
      var tabsEl = document.querySelector('.ra2'), inMail = areaOf() === 'mail';
      [ncs && (ncs.closest('.card') || ncs), lk].forEach(function (n) {
        if (!n) return;
        if (!inMail) { n.style.display = 'none'; return; }
        n.style.display = '';
        var anchor = document.querySelector('.ra2-tip') || tabsEl;
        if (anchor && n.compareDocumentPosition(anchor) & Node.DOCUMENT_POSITION_FOLLOWING) anchor.insertAdjacentElement('afterend', n);
      });
    }
    var body = document.querySelector('.mod-body'); if (!body) return;
    var old = document.getElementById('nx2-wrap'); if (old) old.remove();
    if (S.tab === 'overview') {  // 概況：「現在要處理」放最上面，「通知」列移到頁底
      var nc = document.getElementById('ncs'), box = nc && (nc.closest('.card') || nc);
      if (box && box.parentNode === body && body.lastElementChild !== box) body.appendChild(box);
      return;
    }
    var h = nxCard(S.detail.course); if (!h) return;
    var panel = body.querySelector(':scope > .wcp-panel');
    (panel || body).insertAdjacentHTML(panel ? 'afterend' : 'afterbegin', '<div id="nx2-wrap">' + h + '</div>');
  };

  // 概況「現在要處理」：把下一步的其他待辦併進「學員報名」卡，不再另外放一塊
  if (typeof window.ovTodo === 'function') {
    var ovTodo0 = window.ovTodo;
    window.ovTodo = function (d) {
      var out = ovTodo0.apply(this, arguments);
      if (!S.regs || !d || !d.course) return out;
      nxLoad(d.course.course_id);
      var have = out.reg.map(function (x) { return x.t; }).join('|');
      nxItems(d.course).forEach(function (x) {
        if (x[3] === 'nxPend' || x[3] === 'nxNo' || x[3] === 'nxPre') return;  // 原本卡片已經有待審核、無法出席、未回覆
        if (x[3] === 'nxSeen') return;  // 報名異動是「知道就好」，不算待辦件數，改放在卡片底部（見 evLine）
        out.reg.push({ t: x[1], s: x[2], b: x[4], a: 'data-act="' + x[3] + '"', solid: x[0] !== 'info' });
      });
      return out;
    };
  }
  // 學員報名卡底部：最近異動（不算進待辦件數）
  function evLine() {
    var ev = NX.ev || []; if (!ev.length) return '';
    var K = { self_cancel: '自行取消', pre_no_cancel: '回無法出席已取消', pre_no: '回無法出席', promoted: '候補轉正' };
    return '<div class="ov2-ev"><span>📣 最近異動 <b>' + ev.length + '</b> 則：' + e(ev.slice(0, 3).map(function (x) { return (x.name || '') + ' ' + (K[x.kind] || x.kind); }).join('、')) + (ev.length > 3 ? ' 等' : '') + '</span>' +
      '<button class="btn sm ghost" data-act="nxSeen">知道了</button></div>';
  }
  var ovCard1 = window.ovCard, ovCalm1 = window.ovCalm;
  if (ovCard1) window.ovCard = function (mod, title, items, foot) { return ovCard1.call(this, mod, title, items, mod === 'reg' ? (foot || '') + evLine() : foot); };
  if (ovCalm1) window.ovCalm = function (mod, title, msg, detail, actions, foot) { return ovCalm1.call(this, mod, title, msg, detail, actions, mod === 'reg' ? (foot || '') + evLine() : foot); };
  // 跳到要處理的地方：捲過去並閃一下，已經在同一區時也看得出按鈕有作用
  function flash() {
    var sels = arguments, tries = 0;
    (function go() {
      var el = null;
      for (var i = 0; i < sels.length && !el; i++) el = document.querySelector(sels[i]);
      if (!el) { if (++tries < 15) setTimeout(go, 150); return; }
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.classList.remove('nx2-flash'); void el.offsetWidth; el.classList.add('nx2-flash');
    })();
  }
  function goReg(area, after) {
    S.regArea = area; S.regEdit = null; S.regImport = null;
    if (S.tab !== 'reg') { var t = document.querySelector('[data-tab=reg]'); if (t) { t.click(); if (after) setTimeout(after, 50); return; } }
    window.renderCourse(); if (after) after();
  }
  document.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-act]'); if (!b) return;
    var act = b.getAttribute('data-act'), c = S.detail && S.detail.course;
    // 從名單的按鈕跳到對應的區（不擋原本的處理）
    if (act === 'regAdd' || act === 'regImport') { S.regArea = 'add'; return; }
    if (act === 'ntJump') { ev.preventDefault(); ev.stopPropagation(); goReg('mail', function () { window.scrollTo(0, 0); }); return; }
    if (['raSet', 'nxPend', 'nxNo', 'nxVac', 'nxMail', 'nxFail', 'nxPre', 'nxSeen'].indexOf(act) < 0 || !c) return;
    ev.preventDefault(); ev.stopPropagation();
    if (act === 'raSet') { S.regArea = b.getAttribute('data-v'); S.regEdit = null; S.regImport = null; window.renderCourse(); return; }
    if (act === 'nxPend') { S.regSt = 'pending'; goReg('list', function () { flash('.rg2'); }); return; }
    if (act === 'nxFail') { S.regSt = ''; goReg('list', function () { flash('.rg2'); }); return; }
    if (act === 'nxNo') { goReg('pre', function () { flash('.pcw-list', '.pcw-rep'); }); return; }
    if (act === 'nxPre') { goReg('pre', function () { flash('.pcw-rep'); }); return; }
    if (act === 'nxSeen') {
      A.rpc('admin_events_seen', { p_ids: (NX.ev || []).map(function (x) { return Number(x.id); }) }).then(function () { NX.ev = []; repaint(); }, window.showError);
      return;
    }
    if (act === 'nxMail') {
      A.rpc('admin_fill_blank_emails', { p_course: c.course_id }).then(function (r) {
        window.toast('已補上 ' + (r.filled || 0) + ' 位的院內信箱' + ((r.left || []).length ? '；' + r.left.join('、') + ' 名冊也沒有信箱，請個別聯絡' : ''), 8000);
        if (window.loadRegs) window.loadRegs();
      }, window.showError);
      return;
    }
    if (act === 'nxVac') {
      var v = NX.vac; if (!v) return;
      window.wcpAsk({ title: '遞補 ' + v.n + ' 位候補？', body: '課程：' + e(v.title) + '（' + e(v.first_txt) + ' 開課，約 ' + e(v.hours_left) + ' 小時後）',
        more: '會依序轉正，並寄轉正通知信：<b>' + (v.names || []).map(e).join('、') + '</b>', ok: '確定遞補' }, function () {
        A.rpc('admin_fill_vacancy', { p_course: c.course_id }).then(function (r) {
          window.toast('已遞補 ' + ((r && r.promoted) || 0) + ' 位，轉正通知信已排入寄送'); NX.vac = null; NX.at = 0; if (window.loadRegs) window.loadRegs();
        }, window.showError);
      });
    }
  }, true);

  // 出席確認區的「會出席／無法出席／未回覆」數字：篩選後切到「名單」，才看得到篩出來的人
  window.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-act="regPre"]'); if (!b) return;
    if (S.tab === 'reg' && areaOf() === 'pre' && b.getAttribute('data-v')) { S.regArea = 'list'; setTimeout(function () { var t = document.querySelector('.rg2-list,.rg2'); if (t) t.scrollIntoView({ block: 'start' }); }, 60); }
  }, true);

  var css = document.createElement('style');
  css.textContent =
    '.nx2{background:#fff;border-radius:16px;padding:12px 16px;margin:0 0 16px;box-shadow:inset 0 0 0 1.5px #f0c98a;display:flex;flex-direction:column;gap:8px}' +
    '.nx2.calm{box-shadow:inset 0 0 0 1.5px #cfe3c0;color:#2f6b3a;font-weight:700;font-size:15px;flex-direction:row}' +
    '.nx2-h{display:flex;gap:10px;align-items:baseline}.nx2-h b{font-size:18px;color:#7a4a00}.nx2-h span{font-size:14px;color:#5e5750}' +
    '.nx2-r{display:flex;flex-wrap:wrap;align-items:center;gap:12px;padding:8px 10px;border-radius:12px;background:#faf8f5}' +
    '.nx2-r.bad{background:#fdeeee}.nx2-r.warn{background:#fff6e0}.nx2-r .t{flex:1;min-width:240px;display:flex;flex-direction:column}.nx2-r .t b{font-size:16px}.nx2-r .t span{font-size:14px;color:#5e5750}' +
    '.nx2-r.bad .t b{color:#a33a3a}.nx2-r.warn .t b{color:#86560a}' +
    '.ra2{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 16px;border-bottom:2px solid #e3ece8;padding-bottom:0}' +
    '.ra2 button{border:0;background:none;font:inherit;font-size:16px;font-weight:700;color:#5e5750;padding:10px 16px;border-radius:10px 10px 0 0;cursor:pointer;margin-bottom:-2px;border-bottom:3px solid transparent}' +
    '.ra2 button.on{color:#1f5b55;border-bottom-color:#1f5b55;background:#f3f7f5}.ra2 button small{margin-left:6px;font-size:13px;font-weight:700;background:#e3ece8;color:#1f5b55;border-radius:999px;padding:1px 8px}' +
    '.ov2-ev{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:8px;padding-top:8px;border-top:1px dashed rgba(0,0,0,.12);font-size:14px}.ov2-ev span{flex:1;min-width:200px}' +
    '@keyframes nx2f{0%{box-shadow:0 0 0 0 rgba(166,90,42,.55)}100%{box-shadow:0 0 0 14px rgba(166,90,42,0)}}.nx2-flash{animation:nx2f 1s ease-out 2;border-radius:14px}' +
    '.ra2-tip{background:#f3f7f5;border-radius:12px;padding:10px 14px;margin:0 0 12px;font-size:15px}.ra2-add p{margin:4px 0 12px}';
  document.head.appendChild(css);
})();
