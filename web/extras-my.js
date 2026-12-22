// 我的學習專區（舊系統版面）加上的新功能：
//  ⑥ 下一堂課：「加入行事曆」按鈕
//  ⑧ 即將上課每一筆：簡短進度（報名 › 確認信 › 上課提醒 › 上課 › 時數）
//  ⑨ 從通知信按鈕登入（網址帶 tok，3 天內有效）時顯示提示
(function () {
  'use strict';
  var css = document.createElement('style');
  css.textContent =
    '.my-ics{margin-left:8px;background:#fff!important;color:#0c447c!important;box-shadow:inset 0 0 0 1.5px #c9dcef!important}' +
    '.my-steps{display:block;font-size:12px;font-weight:700;color:#8a8780;margin-top:4px;white-space:normal;line-height:1.6}' +
    '.my-steps .ok{color:#3d7a5e}.my-steps .nx{color:#a65f00}' +
    '.my-osce{display:flex;flex-direction:column;gap:2px;background:#fdf0d8;border:1.5px solid #e6c08a;color:#5a3a10;border-radius:14px;padding:12px 16px;margin:0 0 12px;text-decoration:none}.my-osce b{font-size:16px}.my-osce span{font-size:14px}' +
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
    if (d && st.tab === 'home') osceCard();
    if (flag && d && st.tab === 'home') {
      var bb = app.querySelector('.brandbar');
      if (bb && !app.querySelector('.my-linked')) bb.insertAdjacentHTML('afterend', '<div class="my-linked" role="status">✓ 已從通知信的按鈕登入（3 天內有效）</div>');
    }
  };
  // ⑩ 有分組演練的課（例：臨床教練工作坊）：我的分組與動線
  // 12/22 修正：換人登入（登出再登入、從信件連結登入）時要重新讀取，失敗時下次畫面更新再試
  var OS = null, OS_WHO = '';
  function osceCard() {
    var who = ''; try { var m = JSON.parse(localStorage.getItem('wcp_me') || '{}') || {}; who = (m.emp_id || '') + '|' + (m.ltoken || ''); } catch (e) { /* 忽略 */ }
    if (who !== OS_WHO) { OS = null; OS_WHO = who; }
    if (OS === null) {
      OS = []; if (!WCP_API.pub_osceMine) return;
      WCP_API.pub_osceMine().then(function (l) { OS = l || []; if (OS.length) render(); }, function () { OS = null; OS_WHO = ''; });
      return;
    }
    if (!OS.length || app.querySelector('.my-osce, .my-osce-btn')) return;
    // 12/22：放進該課程的「下一堂課」卡片按鈕列（和「查看當天課程」並排）；畫面上沒有這門課的卡片時才另外顯示一張
    var bb = app.querySelector('.brandbar'), rest = [];
    OS.forEach(function (x) {
      var c = (d.courses || []).filter(function (y) { return y.course_id === x.course_id; })[0] || {};
      var href = 'osce.html?k=' + encodeURIComponent(x.key), txt = x.locked && x.g ? '第 ' + x.g + ' 組' : '分組尚未公布';
      var day = c.reg_id && app.querySelector('.mx-acts [data-day="' + (window.CSS && CSS.escape ? CSS.escape(c.reg_id) : c.reg_id) + '"]');
      if (day) {
        day.parentNode.insertAdjacentHTML('beforeend', '<a class="mx-btn pri my-osce-btn" href="' + esc(href) + '">🧭 我的分組與動線（' + esc(txt) + '）</a>');
        if (x.locked && x.g) day.classList.replace('pri', 'soft');
      } else rest.push({ x: x, c: c, href: href });
    });
    if (bb && rest.length) bb.insertAdjacentHTML('afterend', rest.map(function (r) {
      return '<a class="my-osce" href="' + esc(r.href) + '"><b>🧭 ' + esc(r.c.title || '分組演練') + '：我的分組與動線</b><span>' +
        (r.x.locked && r.x.g ? '第 ' + r.x.g + ' 組・兩個時段的診間與每一輪的角色 ›' : '分組尚未公布，公布後可在這裡查看 ›') + '</span></a>';
    }).join(''));
  }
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
      else showLogin({ message: (e && e.message) || '登入連結已失效（超過 3 天），請用員工代號與姓名登入' });
    });
  }
})();
