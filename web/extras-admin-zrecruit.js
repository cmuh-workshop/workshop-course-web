// 12/21 課程頁「招生」分頁：寄給還沒報名的人
// - 上方：上課族群（符合資格人數、已通知人數）
// - 報名連結與 QR（從學員報名搬過來）
// - 寄信：只對還沒報名的人（上課族群、名單與群組、指定人員）；寄出那一刻重新計算，已報名的人自動略過
// - 招生信的寄信紀錄
// - 只有「報名中」可以寄；草稿可以先預覽、寄測試信；截止後只能看紀錄
// 報名後的通知（已報名的人）在 學員報名 › 寄信；時間與自動信在 通知排程。
(function () {
  'use strict';
  var A = window.WCP_ADMIN;
  if (!A || !window.st) return;
  var S = window.st;
  function e(s) { return window.esc(s == null ? '' : String(s)); }
  function num(n) { return Number(n || 0).toLocaleString('en-US'); }
  if (window.TABS && !window.TABS.some(function (t) { return t[0] === 'recruit'; })) {
    var oi = window.TABS.map(function (t) { return t[0]; }).indexOf('overview');
    window.TABS.splice(oi + 1, 0, ['recruit', '招生']);
  }

  // 招生摘要（概況用）
  var R = { cid: '', d: null, at: 0 };
  function loadNc(cid) {
    if (R.cid === cid && Date.now() - R.at < 60000) return;
    R = { cid: cid, d: R.cid === cid ? R.d : null, at: Date.now() };
    A.rpc('admin_nc_course', { p_course: cid }).then(function (d) { if (R.cid !== cid) return; R.d = d; if (S.view === 'course' && S.tab === 'overview') ovPaint(); }, function () { /* 略過 */ });
  }

  function statusLine(c) {
    if (c.status === 'draft') return ['warn', '草稿：開放報名後才能寄招生信。現在可以先選對象、預覽、寄測試信給自己。'];
    if (c.status !== 'open' || (c.reg_close_at && new Date(c.reg_close_at) < new Date())) return ['mute', '報名已截止：不能再寄招生信，下方保留招生信的寄信紀錄。要通知已報名的人，請到「學員報名 › 寄信」。'];
    return ['ok', '報名中：寄給還沒報名的人。已報名的人寄出時會自動略過；寄過開課通知的人會自動改寄「報名提醒」。'];
  }

  function paint() {
    if (S.view !== 'course' || !S.detail || S.tab !== 'recruit') return;
    var body = document.querySelector('.mod-body'); if (!body) return;
    var d = S.detail, c = d.course, ncs = document.getElementById('ncs');
    if (ncs) ncs.remove();
    var sl = statusLine(c), links = '';
    try { links = typeof window.regLinksCard === 'function' ? window.regLinksCard(d) : ''; } catch (er) { links = ''; }
    var mail = window.wcpMailPage ? window.wcpMailPage('recruit') : '';
    body.innerHTML = '<div id="rc-wrap"><div class="rc-st ' + sl[0] + '">' + e(sl[1]) + '</div>' + links + mail + '</div>';
    if (ncs) body.insertAdjacentElement('afterbegin', ncs);
    if (window.wcpMailBind) window.wcpMailBind();
  }

  var renderCourse0 = window.renderCourse;
  window.renderCourse = function () {
    var r = renderCourse0.apply(this, arguments);
    try {
      if (S.detail && S.tab === 'recruit') { var y = window.scrollY; paint(); window.scrollTo(0, y); }
      if (S.detail && S.tab === 'overview') { loadNc(S.detail.course.course_id); ovPaint(); }
    } catch (er) { if (window.console) console.warn('招生分頁', er); }
    return r;
  };

  // 概況：招生進度一行（報名中才顯示）
  function ovPaint() {
    if (S.view !== 'course' || !S.detail || S.tab !== 'overview') return;
    var x = R.d, c = S.detail.course, old = document.getElementById('rc-ov');
    if (old) old.remove();
    if (!x || c.status !== 'open' || !x.label) return;
    var left = Math.max(0, Number(x.base || 0) - Number(x.invited || 0) - Number(x.registered || 0));
    var h = '<div id="rc-ov" class="rc-ov"><b>招生</b><span>上課族群 ' + e(x.label) + ' ' + num(x.base) + ' 人・已通知 <b>' + num(x.invited) + '</b>・正取 ' + num(x.registered) + ' / ' + num(x.capacity) +
      (x.invited ? '' : '・<b class="w">還沒寄開課通知</b>') + '</span><button class="btn sm' + (x.invited ? '' : ' primary') + '" data-act="rcGo">前往招生</button></div>';
    var body = document.querySelector('.mod-body'); if (!body) return;
    var anchor = document.getElementById('pp-wrap') || document.getElementById('cq-course');
    if (anchor) anchor.insertAdjacentHTML('afterend', h); else body.insertAdjacentHTML('afterbegin', h);
    void left;
  }

  // 招生分頁裡「寄開課通知／提醒未報名」改用寄信頁（同一個入口），不另開舊的寫通知視窗
  window.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-act]'); if (!b || !S.detail) return;
    var act = b.getAttribute('data-act');
    if (act === 'rcGo') { ev.preventDefault(); ev.stopPropagation(); var t = document.querySelector('[data-tab=recruit]'); if (t) t.click(); return; }
    if (act === 'ncWrite' && S.tab === 'recruit') {
      ev.preventDefault(); ev.stopPropagation();
      S.mpPre = { group: 'unreg', todo: true }; paint();
      var s = document.querySelector('.mp'); if (s) s.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
  }, true);

  var css = document.createElement('style');
  css.textContent = [
    '.mod-recruit{--mod:#a65a2a;--mod-soft:#f6e9df;--mod-tint:#f6e9df;--mod-ink:#7a3f1a}',
    '#rc-wrap{display:flex;flex-direction:column;gap:14px}',
    '.rc-st{border-radius:12px;padding:10px 14px;font-size:15px}.rc-st.ok{background:#e6efe3;color:#2f6b3a}.rc-st.warn{background:#faefd9;color:#86560a}.rc-st.mute{background:#f2eee8;color:#5e5750}',
    // 招生分頁不放「匯出給 CFD」（那是已報名的資料，在學員報名 › 資料匯入匯出）；學員報名不放招生的寄信按鈕
    '.mod-recruit #ncs [data-act=ncCfdAsk],.mod-recruit #ncs [data-act=ncCfd]{display:none}',
    '.mod-recruit #ncs [data-act=ncWrite][data-s=registered],.mod-recruit #ncs .t:has([data-act=ncBm]),.mod-recruit #wcp-bmp{display:none !important}',
    '.mod-reg #ncs [data-act=ncWrite]{display:none}',
    '.rc-ov{display:flex;flex-wrap:wrap;gap:10px;align-items:center;background:#fff;border:1px solid #ddd5cb;border-radius:14px;padding:10px 14px;margin:12px 0;font-size:15px}',
    '.rc-ov>b{color:#a65a2a;font-size:16px}.rc-ov span{flex:1;min-width:240px}.rc-ov .w{color:#86560a}'
  ].join('\n');
  document.head.appendChild(css);
})();
