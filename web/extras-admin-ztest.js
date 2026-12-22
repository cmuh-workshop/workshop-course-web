// 12/22 通用：學員視角預覽＋測試課程
// - 課程頁工具列「👁 學員視角預覽」：依這門課有開的功能列出學員會看到的頁面，唯讀（preview.js 攔下所有寫入）
//   正式課程只有「訪客」；測試課程可選虛構學員（每次開啟發一個一次性登入連結）
// - 「複製課程」多一個選項「複製成測試課程」：資料庫標記測試課程，信件一律只寄承辦人
// - 測試課程頂端提示列：清除測試資料、刪除測試課程（都會先確認，稽核紀錄保留）
(function () {
  'use strict';
  var A = window.WCP_ADMIN;
  if (!A || !window.st) return;
  var S = window.st;
  function e(s) { return window.esc(s == null ? '' : String(s)); }
  var T = { ids: null, who: {}, osce: {} };
  function loadIds() { return A.rpc('wcp_test_courses').then(function (v) { T.ids = Array.isArray(v) ? v : []; }, function () { T.ids = []; }); }
  loadIds();
  function cur() { return S.detail && S.detail.course; }
  function isTest(c) { return !!(c && T.ids && T.ids.indexOf(c.course_id) >= 0); }
  function site(p) { return new URL(p, location.href).href; }

  // ---------- 預覽 ----------
  function steps(c) {
    var d = S.detail, out = [], id = encodeURIComponent(c.course_id), who = S.zv && S.zv.who;
    out.push({ k: 'reg', t: '報名頁', u: site('register.html?cid=' + id), tok: true });
    if (who) out.push({ k: 'my', t: '學習專區', u: site('my.html'), tok: true });
    if (d.links && d.links.preconfirm) out.push({ k: 'pre', t: '出席確認單', u: site('preconfirm.html?cid=' + id), tok: true });
    (d.sessions || []).slice(0, 1).forEach(function (s) { out.push({ k: 'sv', t: '課後問卷', u: site('survey.html?session=' + encodeURIComponent(s.session_id)) }); });
    var o = T.osce[c.course_id];
    if (o && o.cfg && o.cfg.on && o.cfg.locked) {
      var w = who && (T.who[c.course_id] || []).filter(function (x) { return x.reg_id === who; })[0];
      if (w && w.key && w.g) {
        out.push({ k: 'osce', t: '分組動線', u: site('osce.html?k=' + w.key) });
        out.push({ k: 'form', t: '記錄表', u: site('form.html?k=' + w.key + '&s=0&r=0') });
      }
      if (isTest(c)) {
        var rooms = o.cfg.rooms || {}, r0 = Object.keys(rooms).sort(function (a, b) { return (rooms[a].ord || 0) - (rooms[b].ord || 0); })[0];
        if (r0 && rooms[r0].key) out.push({ k: 'fac', t: 'Facilitator（' + r0 + '）', u: site('fac.html?k=' + rooms[r0].key) });
      }
    }
    return out;
  }
  function panel() {
    var c = cur(), z = S.zv; if (!c || !z) return '';
    var list = steps(c); if (!list.some(function (x) { return x.k === z.step; })) z.step = list[0].k;
    var people = isTest(c) ? (T.who[c.course_id] || []) : [];
    var who = '<select id="zv-who" aria-label="以誰的身分預覽"><option value="">訪客（還沒報名的人）</option>' +
      people.map(function (p) { return '<option value="' + e(p.reg_id) + '"' + (z.who === p.reg_id ? ' selected' : '') + '>' + e(p.name) + (p.g ? '（第 ' + p.g + ' 組 ' + p.p + ' 號）' : '') + '</option>'; }).join('') + '</select>';
    return '<div class="card zv" id="zv"><div class="zv-h"><h2>👁 學員視角預覽</h2><span class="zv-ro">唯讀・不會寫入資料</span><span class="sp"></span>' +
      '<label class="zv-l">身分 ' + who + '</label>' +
      '<span class="zv-dev"><button class="' + (z.dev === 'm' ? 'on' : '') + '" data-act="zvDev" data-v="m">手機</button><button class="' + (z.dev === 'd' ? 'on' : '') + '" data-act="zvDev" data-v="d">電腦</button></span>' +
      '<button class="btn sm" data-act="zvClose">關閉</button></div>' +
      (isTest(c) ? '' : '<p class="zv-n">正式課程只能用「訪客」身分預覽。要看學員登入後的畫面，請「複製課程 → 複製成測試課程」，用虛構學員預覽。</p>') +
      '<div class="zv-steps">' + list.map(function (x, i) { return '<button class="' + (z.step === x.k ? 'on' : '') + '" data-act="zvStep" data-v="' + x.k + '">' + (i + 1) + '. ' + e(x.t) + '</button>'; }).join('') + '</div>' +
      '<div class="zv-stage ' + (z.dev === 'd' ? 'd' : 'm') + '"><iframe id="zv-frame" title="學員視角預覽" src="about:blank"></iframe></div>' +
      '<p class="zv-n">只顯示「現在」的狀態。想看上課當天或課後的畫面，請在測試課程把日期改成今天或昨天。</p></div>';
  }
  function go() {
    var c = cur(), z = S.zv, f = document.getElementById('zv-frame'); if (!c || !z || !f) return;
    var st = steps(c).filter(function (x) { return x.k === z.step; })[0]; if (!st) return;
    var u = new URL(st.u); u.searchParams.set('preview', '1');
    if (st.tok && z.who && isTest(c)) {
      // 一次性登入連結：每次載入都重新發一個
      A.rpc('admin_preview_who', { p_course: c.course_id, p_reg: z.who }).then(function (v) {
        var t = (v || [])[0]; if (t && t.tok) u.searchParams.set('tok', t.tok); f.src = u.href;
      }, function () { f.src = u.href; });
    } else f.src = u.href;
  }
  function open() {
    var c = cur(); if (!c) return;
    S.zv = S.zv && S.zv.cid === c.course_id ? S.zv : { cid: c.course_id, who: '', step: 'reg', dev: 'm' };
    var jobs = [T.ids ? null : loadIds(), A.rpc('admin_osce_get', { p_course: c.course_id }).then(function (d) { T.osce[c.course_id] = d; }, function () { /* 沒開分組演練 */ })];
    Promise.all(jobs).then(function () {
      if (!isTest(c)) return;
      return A.rpc('admin_preview_who', { p_course: c.course_id, p_reg: null }).then(function (v) { T.who[c.course_id] = v || []; });
    }).then(function () { draw(); window.renderCourse(); });
  }

  // ---------- 課程頁：按鈕、提示列、預覽面板 ----------
  var rc0 = window.renderCourse;
  window.renderCourse = function () {
    rc0.apply(this, arguments);
    var c = cur(); if (!c) return;
    var bar = document.querySelector('.topbar2');
    if (bar && !bar.querySelector('[data-act="zvOpen"]')) {
      var ref = bar.querySelector('[data-act="copyCourse"]'), b = document.createElement('button');
      b.className = 'btn ghost' + (S.zv && S.zv.cid === c.course_id ? ' on' : ''); b.setAttribute('data-act', 'zvOpen'); b.textContent = '👁 學員視角預覽';
      if (ref) bar.insertBefore(b, ref); else bar.appendChild(b);
    }
    var body = document.querySelector('.mod-body'); if (!body) return;
    var top = '';
    if (S.ztAsk === 'copy') top += '<div class="card zt-ask"><b>複製課程</b><span class="sp"></span>' +
      '<button class="btn sm" data-act="ztCopyNew">複製成新課程</button><button class="btn sm primary" data-act="ztCopyTest">複製成測試課程</button><button class="btn sm ghost" data-act="ztX">取消</button>' +
      '<p class="zv-n" style="flex-basis:100%">測試課程：只複製設定與場次，不複製任何報名者，改建 8 位虛構學員（醫師、醫事各半）；信件一律只寄給承辦人；不公開、不計入統計。</p></div>';
    if (isTest(c)) top += '<div class="zt-bar">🧪 測試課程：信件只寄給承辦人・不出現在課程列表・不計入統計<span class="sp"></span>' +
      (S.ztAsk === 'clear' ? '<span>清除報到、問卷、出席確認、評量與寄信紀錄（保留設定與虛構學員）？</span><button class="btn sm primary" data-act="ztClearOk">確定清除</button><button class="btn sm ghost" data-act="ztX">取消</button>'
        : S.ztAsk === 'del' ? '<span>刪除這門測試課程與所有虛構學員、測試資料？無法復原。</span><button class="btn sm danger" data-act="ztDelOk">確定刪除</button><button class="btn sm ghost" data-act="ztX">取消</button>'
        : '<button class="btn sm" data-act="ztClear">清除測試資料</button><button class="btn sm ghost" data-act="ztDel">刪除測試課程</button>') + '</div>';
    if (top) body.insertAdjacentHTML('afterbegin', top);
    if (!S.zv || S.zv.cid !== c.course_id) draw();
  };
  // 預覽放在右側抽屜（不跟著課程頁每 15 秒重新整理，iframe 不會一直重載）
  function draw() {
    var dw = document.getElementById('zv-drawer'), c = cur();
    if (!S.zv || !c || S.zv.cid !== c.course_id) { if (dw) dw.remove(); return; }
    if (!dw) { dw = document.createElement('div'); dw.id = 'zv-drawer'; document.body.appendChild(dw); }
    dw.className = S.zv.dev === 'd' ? 'wide' : '';
    dw.innerHTML = panel(); go();
  }
  document.addEventListener('change', function (ev) {
    if (ev.target && ev.target.id === 'zv-who' && S.zv) { S.zv.who = ev.target.value; draw(); }
  }, true);
  document.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-act]'); if (!b) return;
    var a = b.getAttribute('data-act'), c = cur();
    if (a === 'copyCourse' && !S.ztPass && c) { ev.preventDefault(); ev.stopImmediatePropagation(); if (isTest(c)) { window.toast('測試課程不能再複製'); return; } S.ztAsk = 'copy'; window.renderCourse(); return; }
    if (['zvOpen', 'zvClose', 'zvStep', 'zvDev', 'ztCopyNew', 'ztCopyTest', 'ztX', 'ztClear', 'ztClearOk', 'ztDel', 'ztDelOk'].indexOf(a) < 0 || !c) return;
    ev.preventDefault(); ev.stopImmediatePropagation();
    var v = b.getAttribute('data-v');
    if (a === 'zvOpen') { if (S.zv && S.zv.cid === c.course_id) { S.zv = null; draw(); } else open(); return; }
    if (a === 'zvClose') { S.zv = null; draw(); return; }
    if (a === 'zvStep') { S.zv.step = v; draw(); return; }
    if (a === 'zvDev') { S.zv.dev = v; draw(); return; }
    if (a === 'ztX') { S.ztAsk = ''; window.renderCourse(); return; }
    if (a === 'ztCopyNew') {  // 原本的複製課程
      S.ztAsk = ''; window.renderCourse(); S.ztPass = true;
      var o = document.querySelector('.topbar2 [data-act="copyCourse"]'); if (o) o.click(); S.ztPass = false; return;
    }
    if (a === 'ztCopyTest') {
      b.disabled = true;
      A.rpc('admin_test_create', { p_course: c.course_id, p_n: 8 }).then(function (r) {
        S.ztAsk = ''; window.toast('已建立測試課程 ' + r.course_id); return loadIds().then(function () { window.openCourse(r.course_id); });
      }, function (er) { b.disabled = false; window.showError(er); });
      return;
    }
    if (a === 'ztClear' || a === 'ztDel') { S.ztAsk = a === 'ztClear' ? 'clear' : 'del'; window.renderCourse(); return; }
    if (a === 'ztClearOk') {
      A.rpc('admin_test_clear', { p_course: c.course_id }).then(function () { S.ztAsk = ''; window.toast('已清除測試資料'); window.openCourse(c.course_id); }, window.showError);
      return;
    }
    if (a === 'ztDelOk') {
      A.rpc('admin_test_delete', { p_course: c.course_id }).then(function () {
        S.ztAsk = ''; S.zv = null; window.toast('已刪除測試課程'); loadIds(); if (window.goList) window.goList(); else location.reload();
      }, window.showError);
    }
  }, true);

  var css = document.createElement('style');
  css.textContent =
    '#zv-drawer{position:fixed;top:0;right:0;bottom:0;width:min(560px,96vw);z-index:900;background:#fff;box-shadow:-8px 0 28px rgba(0,0,0,.16);overflow:auto;padding:14px}#zv-drawer .card{box-shadow:none;border:0;padding:0}' +
    '#zv-drawer.wide{width:min(1180px,96vw)}#zv-drawer .zv-stage.d iframe{width:100%}#zv-drawer .zv-stage{padding:8px}#zv-drawer .zv-stage iframe{height:calc(100vh - 230px);min-height:520px}' +
    '.zt-bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;background:#eeeaf4;color:#3c2f57;border:1px solid #cfc6e3;border-radius:14px;padding:10px 14px;margin:0 0 12px;font-size:14px;font-weight:600}.zt-bar .sp{flex:1}' +
    '.zt-ask{display:flex;flex-wrap:wrap;gap:8px;align-items:center}.zt-ask .sp{flex:1}' +
    '.zv-h{display:flex;flex-wrap:wrap;gap:10px;align-items:center}.zv-h h2{margin:0}.zv-h .sp{flex:1}.zv-ro{font-size:13px;color:#5b4a78;background:#eeeaf4;border-radius:999px;padding:2px 10px;font-weight:700}' +
    '.zv-l{font-size:14px}.zv-l select{margin-left:4px}.zv-dev{display:inline-flex;border:1px solid #ddd5cb;border-radius:999px;overflow:hidden}.zv-dev button{all:unset;cursor:pointer;padding:5px 12px;font-size:13px}.zv-dev button.on{background:#5b4a78;color:#fff}' +
    '.zv-steps{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0}.zv-steps button{all:unset;cursor:pointer;padding:6px 12px;border-radius:999px;background:#f2eee8;font-size:14px}.zv-steps button.on{background:#5b4a78;color:#fff}' +
    '.zv-stage{display:flex;justify-content:center;background:#f2eee8;border-radius:14px;padding:12px}.zv-stage iframe{border:0;background:#fff;border-radius:18px;box-shadow:0 2px 10px rgba(0,0,0,.08);height:720px}' +
    '.zv-stage.m iframe{width:390px;max-width:100%}.zv-stage.d iframe{width:100%;border-radius:8px}.zv-n{font-size:13px;color:#5e5750;margin:8px 0 0}';
  document.head.appendChild(css);
})();
