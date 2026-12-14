// 共用寄信流程（第二部分，2026-12-13）：其餘 5 個寄信入口改用同一個確認框「① 收件人 → ② 預覽內容 → ③ 確認寄出」
//  上課通知信（rcfAsk）、出席確認信（pcwAtAsk）、立即寄出出席確認（pcwAsk send）、講師準備問卷（lpwSend）、通知中心寫信（ncwAsk）
// 各面板原本的寄送程式不變：確認框按下「確定寄出」後，才觸發原本的寄出按鈕
(function () {
  'use strict';
  var A = window.WCP_ADMIN;
  if (!A || !window.st || !window.wcpAsk) return;
  var S = window.st;
  function e(s) { return window.esc(s); }
  function fire(act, attrs) {  // 觸發面板原本的按鈕（放進畫面才收得到點擊）
    var b = document.createElement('button'); b.setAttribute('data-act', act); b.hidden = true;
    Object.keys(attrs || {}).forEach(function (k) { b.setAttribute(k, attrs[k]); });
    document.body.appendChild(b); b.click(); b.remove();
  }
  function ready(pv) { return pv && pv.html ? Promise.resolve({ html: pv.html, subject: pv.subject }) : null; }
  var going = false;
  window.addEventListener('click', function (ev) {
    if (going) return;
    var b = ev.target.closest && ev.target.closest('[data-act]'); if (!b || b.disabled) return;
    var act = b.getAttribute('data-act'), v = b.getAttribute('data-v'), opt = null, run = null;
    if (act === 'rcfAsk' && v === '1') {
      var to = (S.regs || []).filter(function (r) { return S.regSel && S.regSel[r.reg_id] && r.status !== 'cancelled' && r.email; });
      opt = { title: '寄出上課通知信給 ' + to.length + ' 人？', body: '一人一封，寄出後無法收回。信裡有「查看或取消報名」與「加入行事曆」。', names: to.map(function (r) { return r.name; }), ok: '確定寄出',
        preview: function () { return ready(S.rcf && S.rcf.pv) || Promise.reject({ message: '預覽還在載入，請稍候再按一次' }); } };
      run = function () { fire('rcfSend'); };
    } else if (act === 'pcwAtAsk' && v === '1') {
      var at = (S.regs || []).filter(function (r) { return S.regSel && S.regSel[r.reg_id] && r.status === 'registered' && r.email && !r.pre; });
      opt = { title: '寄出出席確認信給 ' + at.length + ' 人？', body: '一人一封，信裡有「我會出席／無法出席」按鈕；已回覆的人不寄。', names: at.map(function (r) { return r.name; }), ok: '確定寄出',
        preview: function () { return ready(S.atw && S.atw.pv) || Promise.reject({ message: '預覽還在載入，請稍候再按一次' }); } };
      run = function () { fire('pcwAtSend'); };
    } else if (act === 'pcwAsk' && v === 'send') {
      var info = S.pcw && S.pcw.info, n = info && info.stats ? Number(info.stats.unsent) || 0 : 0, cid = S.detail && S.detail.course.course_id;
      var un = (S.regs || []).filter(function (r) { return r.status === 'registered' && r.email && !r.pre && !(r.mails || []).some(function (m) { return m.kind === 'preconfirm'; }); });
      opt = { title: '現在寄出出席確認給 ' + n + ' 位？', body: '寄給還沒寄過、還沒回覆的正取學員，一人一封。', names: un.length === n ? un.map(function (r) { return r.name; }) : null, ok: '確定寄出',
        preview: function () { return A.mailFn({ action: 'pre_preview', course_id: cid, remind: false }); } };
      run = function () { fire('pcwSend'); };
    } else if (act === 'lpwSend') {
      var w = S.lpw; if (!w) return;
      var lec = (S.lecDash || []).filter(function (r) { return w.pick[r.lecturer_id]; });
      opt = { title: '寄出講師準備問卷給 ' + lec.length + ' 位講師？', body: '每位講師一封，信裡有填寫連結（各自的題目）。', names: lec.map(function (r) { return r.name || (r.lecturer && r.lecturer.name) || r.lecturer_id; }), namesLabel: '顯示收件講師', ok: '確定寄出',
        preview: function () { return ready(w.pv && w.pv[w.cur]) || Promise.reject({ message: '請先在面板右側載入一位講師的預覽' }); } };
      run = function () { fire('lpwSend'); };
    } else if (act === 'ncwAsk' && v === '1') {
      var nw = S.ncw; if (!nw) return;
      opt = { title: '寄出這封通知？', body: (nw.when === 'at' && nw.at ? '會在 ' + e(nw.at.replace('T', ' ')) + ' 開始寄。' : '') + '一人一封，寄送中可在通知中心暫停。收件人數以面板上「寄給 N 人」為準。', ok: '確定寄出',
        preview: function () { return nw.pvHtml ? Promise.resolve({ html: nw.pvHtml, subject: nw.pvSub }) : Promise.reject({ message: '預覽還在載入，請稍候再按一次' }); } };
      if (nw.seg === 'emps') {  // 指定人員：確認框列出實際會收到的人
        var ok = (nw.emps || []).filter(function (x) { return x.found && x.email; });
        if (!ok.length) { window.showError && window.showError({ message: '指定人員裡沒有可寄的人（名冊查不到或沒有信箱）' }); ev.preventDefault(); ev.stopImmediatePropagation(); return; }
        opt.title = '寄出這封通知給 ' + ok.length + ' 位指定人員？';
        opt.names = ok.map(function (x) { return x.emp_id + ' ' + (x.name || ''); }); opt.namesLabel = '收件人';
      }
      run = function () { nw.ask = true; fire('ncwSend'); };
    }
    if (!opt) return;
    ev.preventDefault(); ev.stopPropagation(); ev.stopImmediatePropagation();
    window.wcpAsk(opt, function () { going = true; try { run(); } finally { going = false; } });
  }, true);
})();
