// 我的學習專區（舊系統版面）加上的新功能：
//  ⑥ 下一堂課：「加入行事曆」按鈕
//  ⑧ 即將上課每一筆：簡短進度（報名 › 確認信 › 上課提醒 › 上課 › 時數）
//  ⑨ 從通知信按鈕登入（網址帶 tok，3 天內有效、只能用一次）時顯示提示
(function () {
  'use strict';
  var css = document.createElement('style');
  css.textContent =
    '.my-ics{margin-left:8px;background:#fff!important;color:#0c447c!important;box-shadow:inset 0 0 0 1.5px #c9dcef!important}' +
    '.my-steps{display:block;font-size:12px;font-weight:700;color:#8a8780;margin-top:4px;white-space:normal;line-height:1.6}' +
    '.my-steps .ok{color:#3d7a5e}.my-steps .nx{color:#a65f00}' +
    '.my-linked{display:inline-flex;gap:8px;align-items:center;background:#1f6b33;color:#fff;border-radius:12px;padding:8px 14px;font-weight:700;font-size:14px;margin:0 0 10px}';
  document.head.appendChild(css);

  function md2(ymd) { var p = String(ymd || '').slice(0, 10).split('-'); return p.length === 3 ? (+p[1]) + '/' + (+p[2]) : ''; }
  function minusDays(ymd, n) {
    var p = String(ymd).slice(0, 10).split('-'), d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] - n));
    return d.toISOString().slice(0, 10);
  }

  // ⑥ 下一堂課加「加入行事曆」（用舊系統原本的 downloadIcs）
  var _next = nextCard;
  nextCard = function () {
    var h = _next(), u = uniqUpcoming()[0], c = u && courseOf(u.course_id);
    if (!h || !c || c.status !== 'registered') return h;
    return h.replace(/<\/div><\/div><\/div>$/, '<button class="mx-btn my-ics" data-my-ics="' + esc(c.reg_id) + '">📅 加入行事曆</button></div></div></div>');
  };
  // ⑧ 即將上課每一筆的簡短進度
  var _up = upRow;
  upRow = function (u) {
    var h = _up(u), c = courseOf(u.course_id);
    if (!c || u.status !== 'registered') return h;
    var today = d.now.slice(0, 10), rd = (u.remind_days || []).slice().sort(function (a, b) { return b - a; });
    var steps = ['<span class="ok">✓ 報名</span>'];
    if (u.mail_sent_at) steps.push('<span class="ok">✓ 確認信</span>');
    if (rd.length) {
      var on = minusDays(u.date, rd[0]);
      steps.push(on <= today ? '<span class="ok">✓ 上課提醒</span>' : '<span class="nx">提醒 ' + md2(on) + '</span>');
    }
    steps.push(u.date === today ? '<span class="nx">今天上課</span>' : '上課', '時數');
    return h.replace('</small></span>', '</small><span class="my-steps">' + steps.join('　›　') + '</span></span>');
  };
  // ⑨ 從通知信按鈕登入後的提示
  var _render = render;
  render = function () {
    _render();
    var flag = ''; try { flag = sessionStorage.getItem('wcp-linked') || ''; } catch (e) { /* 忽略 */ }
    if (flag && d && st.tab === 'home') {
      var bb = app.querySelector('.brandbar');
      if (bb && !app.querySelector('.my-linked')) bb.insertAdjacentHTML('afterend', '<div class="my-linked" role="status">✓ 已從通知信的按鈕登入（3 天內有效、只能用一次）</div>');
    }
  };
  app.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-my-ics]'); if (!b) return;
    ev.stopPropagation();
    var c = d.courses.filter(function (x) { return x.reg_id === b.dataset.myIcs; })[0];
    if (c) downloadIcs(c);
  }, true);

  // 通知信按鈕：my.html?tok=… → 換回身分後重新整理（網址上不留通行碼）
  var tok = new URLSearchParams(location.search).get('tok');
  if (tok) {
    history.replaceState(null, '', location.pathname);
    app.innerHTML = bar() + '<div class="empty">正在為您登入…</div>';
    WCP_API.pub_tokenMe(tok).then(function (r) {
      var cur = getMe();
      setMe(Object.assign(cur, { emp_id: r.emp_id, name: r.name, email: r.email || cur.email || '', login: true, ltoken: r.token, needEmail: false,
        verified: !!r.verified, unit: r.unit || cur.unit || '', title: r.title || '', job: r.job || '' }));
      try { sessionStorage.setItem('wcp-linked', '1'); } catch (e) { /* 忽略 */ }
      me = getMe(); load();
    }, function (e) {
      if (loggedIn() && getMe().ltoken) { toast('信件連結已失效，沿用目前的登入'); me = getMe(); load(); }
      else showLogin({ message: (e && e.message) || '登入連結已失效（超過 3 天或已使用過），請用員工代號與姓名登入' });
    });
  }
})();
