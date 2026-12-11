// 課程報名狀態控制（設計稿「課程報名狀態控制」12/11，配色沿用總控台現有狀態色）
// - 課程頁：課名旁的狀態標籤可點開選單（只列現在能做的事），工具列只放一顆隨狀態改變的主要按鈕
//   草稿→開放報名、報名中→停止報名、截止→重新開放報名、進行中（或截止）→結案；取消課程收在選單裡
// - 按下不會馬上生效：標題下方先出現說明（學員端影響、已報名／通知、可否復原、風險），再按一次確定
// - 總覽分頁最下方：狀態變更紀錄（誰、何時、原狀態 → 新狀態；依時間自動切換的不列）
// - 課程列表卡片：右側「⋯」快速操作，確認也在卡片內完成
// - 依時間自動切換不變：過了報名截止時間＝截止，第一個單元當天起＝進行中
(function () {
  'use strict';
  var A = window.WCP_ADMIN;
  if (!A || !window.st) return;
  var S = window.st;
  function e(s) { return window.esc(s); }
  function rpc(fn, args) { return A.rpc(fn, args || {}); }
  function num(n) { return Number(n || 0).toLocaleString('en-US'); }

  var TONE = { draft: ['#eceff2', '#44505c'], open: ['#faeeda', '#8a4d00'], closed: ['#efe9e1', '#5c4a3a'], running: ['#e6f1fb', '#0c447c'],
    done: ['#eaf3de', '#27500a'], cancelled: ['#fcebeb', '#a32d2d'] };
  var LABEL = { draft: '草稿', open: '報名中', closed: '截止', running: '進行中', done: '結案', cancelled: '已取消' };
  var ICON = { draft: '<path d="M4 20h4L19 9l-4-4L4 16v4z"/>', open: '<path d="M5 12l4 4 10-10"/>', closed: '<path d="M6 11h12v9H6z"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    running: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>', done: '<path d="M4 6h16v4H4z"/><path d="M6 10v9h12v-9M10 14h4"/>', cancelled: '<path d="M6 6l12 12M18 6 6 18"/>' };
  function ic(k, sz) { return '<svg width="' + (sz || 16) + '" height="' + (sz || 16) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICON[k] || '') + '</svg>'; }
  var WD = '日一二三四五六';
  function mdw(tp) { // 'YYYY-MM-DD HH:mm' → '12/31（四）23:30'
    if (!tp) return '';
    var d = new Date(tp.slice(0, 10) + 'T00:00:00');
    return Number(tp.slice(5, 7)) + '/' + Number(tp.slice(8, 10)) + '（' + WD[d.getDay()] + '）' + tp.slice(11, 16);
  }
  function nowTp() { return window.WCP_tp(new Date().toISOString()); }
  function daysLeft(tp) { var a = new Date(nowTp().slice(0, 10) + 'T00:00:00'), b = new Date(tp.slice(0, 10) + 'T00:00:00'); return Math.round((b - a) / 86400000); }
  function firstDate(c, sessions) {
    if (sessions) return sessions.map(function (x) { return x.date; }).filter(String).sort()[0] || '';
    return c.first_date || '';
  }

  /* ---------- 各狀態可以做的事 ---------- */
  var MENU = { draft: ['publish', 'cancel'], open: ['stop', 'extend', 'cancel'], closed: ['reopen', 'finish', 'cancel'], running: ['finish'], done: [], cancelled: [] };
  var PRIMARY = { draft: 'publish', open: 'stop', closed: 'reopen', running: 'finish' };
  var ACT = {
    publish: { label: '開放報名', desc: '學員端立即出現，可開始報名', tone: 'open', risk: '一般', solid: true },
    stop: { label: '停止報名', desc: '提前截止，已報名的人不受影響', tone: 'open', risk: '中' },
    extend: { label: '延長截止時間', desc: '維持報名中，只改截止時間', tone: 'open', risk: '一般', date: true },
    reopen: { label: '重新開放報名', desc: '截止後再收報名', tone: 'open', risk: '中', solid: true, date: true },
    finish: { label: '結案', desc: '課程結束後鎖定，只能查閱', tone: 'done', risk: '高' },
    cancel: { label: '取消課程', desc: '停課並通知已報名的人', tone: 'cancelled', risk: '高', danger: true }
  };
  function needsDate(k, c) {
    if (k === 'extend') return true;
    if (k === 'reopen') return !!c.reg_close_at && c.reg_close_at <= nowTp();
    return false;
  }
  // 確認提示的三行說明
  function explain(k, c, n) {
    var R = n ? num(n.registered) : '—', W = n ? num(n.waitlisted) : '—', I = n ? Number(n.invited) || 0 : 0;
    var invite = I ? '已收到開課通知的 ' + num(I) + ' 人' : '開課通知信';
    switch (k) {
      case 'publish': return { t: '確定開放報名？', who: '學員端會立即出現這門課，可開始報名；過了截止時間自動截止。', ppl: '開課通知要另外到「通知中心」寄出。', undo: '可以，之後可停止報名' };
      case 'stop': return { t: '確定停止報名？', who: '學員端立即顯示「報名已截止」，不能再報名。', ppl: '已報名 ' + R + ' 人、候補 ' + W + ' 人不受影響；' + invite + '裡的報名按鈕會顯示已截止，不另寄信。', undo: '可以，隨時可重新開放' };
      case 'extend': return { t: '延長報名截止時間', who: '維持報名中，只改截止時間。', ppl: '不另寄信；' + invite + '裡的報名按鈕跟著延到新的截止時間。', undo: '可以，隨時可再修改' };
      case 'reopen': return { t: '重新開放報名', who: needsDate(k, c) ? '原截止時間已過，請設定新的截止時間；學員可以再報名。' : '學員可以再報名，截止時間維持 ' + mdw(c.reg_close_at) + '。', ppl: '已報名 ' + R + ' 人不受影響；' + invite + '的報名按鈕恢復有效。要不要寄提醒，可到通知中心決定。', undo: '可以，可再停止報名' };
      case 'finish': return { t: '確定結案？', who: '結案後不能再修改報名、簽到或問卷，紀錄仍可查閱與匯出。', ppl: '不寄信；請先確認簽到、問卷、時數都已完成。', undo: '不可自行復原' };
      case 'cancel': return { t: '確定取消課程？', who: '學員端顯示停課，課程從列表移除。', ppl: '已報名 ' + R + ' 人、候補 ' + W + ' 人。確定後會開啟「寫一封通知」寄給已報名的人：先看預覽與收件人，由你決定寄出。', undo: '不可復原' };
    }
    return { t: '', who: '', ppl: '', undo: '' };
  }
  function defaultClose(c, first) {
    var now = nowTp(), cur = c.reg_close_at || '';
    var base = cur && cur > now ? cur : now;
    var d = new Date(base.slice(0, 10) + 'T00:00:00'); d.setDate(d.getDate() + 7);
    var s = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    if (first && s >= first) { var f = new Date(first + 'T00:00:00'); f.setDate(f.getDate() - 1); s = f.getFullYear() + '-' + String(f.getMonth() + 1).padStart(2, '0') + '-' + String(f.getDate()).padStart(2, '0'); }
    return s + 'T23:30';
  }
  function confirmHtml(where, k, c, n, first) {
    var a = ACT[k], x = explain(k, c, n), t = TONE[a.tone], fg = a.danger ? '#a32d2d' : t[1], bg = a.danger ? '#fcebeb' : t[0];
    var undoBad = x.undo.indexOf('不可') === 0;
    var date = needsDate(k, c)
      ? '<label class="cs-date">新的截止時間 <input type="datetime-local" id="cs-close-' + (where === 'c' ? 'c' : 'l') + '" value="' + e(defaultClose(c, first)) + '"' + (first ? ' max="' + e(first) + 'T00:00"' : '') + '></label>' : '';
    return '<div class="cs-cf" style="--fg:' + fg + ';--bg:' + bg + '" role="alertdialog" aria-label="' + e(x.t) + '">' +
      '<div class="cs-cf-h"><b>' + e(x.t) + '</b><span class="cs-risk">風險：' + e(a.risk) + '</span></div>' +
      '<dl class="cs-cf-g"><dt>學員端</dt><dd>' + e(x.who) + '</dd><dt>已報名／通知</dt><dd>' + e(x.ppl) + '</dd>' +
        '<dt>可否復原</dt><dd style="font-weight:700;color:' + (undoBad ? '#a32d2d' : '#27500a') + '">' + e(x.undo) + '</dd></dl>' + date +
      '<div class="cs-cf-b"><button class="btn" data-act="csNo">先不要</button><button class="btn primary cs-ok" data-act="csGo" data-k="' + k + '" data-w="' + where + '">' +
        e(k === 'cancel' ? '確定取消課程' : k === 'finish' ? '確定結案' : k === 'stop' ? '確定停止' : k === 'publish' ? '確定開放' : k === 'extend' ? '儲存' : '確定重新開放') + '</button></div></div>';
  }
  function menuHtml(st0, where) {
    var items = MENU[st0] || [];
    if (!items.length) return '<div class="cs-menu" role="menu"><div class="cs-menu-n">這個狀態沒有可做的動作</div></div>';
    return '<div class="cs-menu" role="menu"><div class="cs-menu-n">現在可以做的事</div>' + items.map(function (k) {
      return '<button role="menuitem" data-act="csAsk" data-k="' + k + '" data-w="' + where + '"' + (ACT[k].danger ? ' class="danger"' : '') + '><b>' + e(ACT[k].label) + '</b><small>' + e(ACT[k].desc) + '</small></button>';
    }).join('') + '<div class="cs-menu-f">自動：截止時間到 → 截止；第一次上課當天 → 進行中</div></div>';
  }
  function subText(c) {
    var s = c.status, cl = c.reg_close_at || '';
    if (s === 'draft') return '學員看不到';
    if (s === 'open') { if (!cl) return '未設截止時間'; var dl = daysLeft(cl); return (dl > 0 ? '還有 ' + dl + ' 天・' : dl === 0 ? '今天・' : '') + mdw(cl) + ' 截止'; }
    if (s === 'closed') return c.saved_status === 'closed' && cl > nowTp() ? '已停止報名' : (cl ? mdw(cl) + ' 已截止' : '已截止');
    if (s === 'running') return '上課中';
    if (s === 'done') return '只能查閱';
    if (s === 'cancelled') return '已停課';
    return '';
  }

  /* ---------- 課程頁 ---------- */
  function loadInfo(cid, force) {
    if (!force && S.csInfo && S.csInfo.cid === cid) return;
    S.csInfo = { cid: cid, d: null };
    rpc('admin_lg_status_info', { p_course: cid }).then(function (d) {
      if (S.csInfo && S.csInfo.cid === cid) { S.csInfo.d = d; if (S.view === 'course') window.renderCourse(); }
    }, function () { /* 讀不到就不顯示人數與紀錄 */ });
  }
  function logHtml() {
    var d = S.csInfo && S.csInfo.d; if (!d) return '';
    var rows = (d.log || []).map(function (l) {
      var what;
      if (!l.from) what = '建立課程（' + (LABEL[l.to] || l.to) + '）';
      else if (l.from !== l.to) what = '<span class="cs-lg-s">' + e(LABEL[l.from] || l.from) + ' → <b>' + e(LABEL[l.to] || l.to) + '</b></span>';
      else what = '截止時間 ' + e(mdw(l.close_from) || '未設') + ' → <b>' + e(mdw(l.close_to) || '未設') + '</b>';
      return '<div class="cs-lg-r"><span class="cs-lg-t">' + e(l.at) + '</span><span class="cs-lg-a">' + e(l.actor) + '</span><span class="cs-lg-w">' + what + '</span></div>';
    }).join('');
    return '<div class="card cs-lg"><div class="cs-lg-h"><h2>狀態變更紀錄</h2><span class="small muted">依時間自動截止、開始上課不另列</span></div>' +
      (rows || '<p class="muted small" style="margin:0">還沒有紀錄。</p>') + '</div>';
  }
  var renderCourse0 = window.renderCourse;
  window.renderCourse = function () {
    renderCourse0.apply(this, arguments);
    var d = S.detail; if (!d) return;
    var c = d.course, cid = c.course_id, s0 = c.status;
    if (S.csCid !== cid) { S.csCid = cid; S.csAsk = null; S.csMenu = false; }
    loadInfo(cid);
    var n = S.csInfo && S.csInfo.d, first = firstDate(c, d.sessions);
    // 狀態標籤 → 可點的選單
    var chip = document.querySelector('.ch2-t .chip2');
    if (chip) {
      var t = TONE[s0] || TONE.draft;
      var wrap = document.createElement('span'); wrap.className = 'cs-pw';
      wrap.innerHTML = '<button class="cs-pill" data-act="csMenu" data-w="c" aria-haspopup="menu" aria-expanded="' + (S.csMenu === 'c') + '" style="background:' + t[0] + ';color:' + t[1] + '">' +
        ic(s0) + '<b>' + e(LABEL[s0] || s0) + '</b><span>・' + e(subText(c)) + '</span><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>' +
        (S.csMenu === 'c' ? menuHtml(s0, 'c') : '');
      chip.replaceWith(wrap);
    }
    // 工具列：一顆隨狀態改變的主要按鈕（取代原本的「發布」「結案」）
    var bar = document.querySelector('.topbar2');
    if (bar) {
      bar.querySelectorAll('[data-act="publishCourse"],[data-act="finish"]').forEach(function (b) { b.remove(); });
      var pk = PRIMARY[s0];
      if (pk) {
        var a = ACT[pk], tt = TONE[a.tone];
        var btn = document.createElement('button');
        btn.className = 'btn cs-prim' + (a.solid ? ' solid' : '');
        btn.setAttribute('data-act', 'csAsk'); btn.setAttribute('data-k', pk); btn.setAttribute('data-w', 'c');
        btn.style.setProperty('--fg', tt[1]);
        btn.innerHTML = ic(pk === 'publish' || pk === 'reopen' ? 'open' : pk === 'stop' ? 'closed' : 'done') + e(a.label);
        var ed = bar.querySelector('[data-act="editDraft"]');
        if (ed) { ed.classList.remove('primary'); bar.insertBefore(btn, ed); } else bar.appendChild(btn);
      }
    }
    // 確認提示：標題區下方
    var head = document.querySelector('.ch2');
    if (head && S.csAsk && S.csAsk.w === 'c') head.insertAdjacentHTML('afterend', confirmHtml('c', S.csAsk.k, c, n, first));
    // 總覽最下方：狀態變更紀錄
    if ((S.tab || 'overview') === 'overview') {
      var body = document.querySelector('.mod-body'), h = logHtml();
      if (body && h) body.insertAdjacentHTML('beforeend', h);
    }
  };

  /* ---------- 課程列表卡片 ---------- */
  var renderList0 = window.renderList;
  window.renderList = function () {
    var r = renderList0.apply(this, arguments);
    S.csCid = null;
    var byId = {}; (S.courses || []).forEach(function (c) { byId[c.course_id] = c; });
    document.querySelectorAll('article.cl2[data-open]').forEach(function (art) {
      var cid = art.getAttribute('data-open'), c = byId[cid]; if (!c) return;
      var items = MENU[c.status] || [];
      if (items.length) {
        var w = 'l:' + cid;
        var box = document.createElement('div'); box.className = 'cs-lw';
        box.innerHTML = '<button class="cs-more" data-act="csMenu" data-w="' + e(w) + '" aria-label="' + e(c.title) + ' 的快速操作" aria-haspopup="menu" aria-expanded="' + (S.csMenu === w) + '">' +
          '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg></button>' +
          (S.csMenu === w ? menuHtml(c.status, w) : '');
        art.appendChild(box);
      }
      if (S.csAsk && S.csAsk.w === 'l:' + cid) {
        art.insertAdjacentHTML('beforeend', confirmHtml('l:' + cid, S.csAsk.k, c, S.csAsk.n, c.first_date || ''));
        art.classList.add('cs-asking');
      }
    });
    return r;
  };
  function rerender() { if (S.view === 'list') window.renderList(); else if (S.view === 'course') window.renderCourse(); }

  /* ---------- 執行 ---------- */
  function courseOf(w) {
    if (w === 'c') return S.detail && S.detail.course;
    var cid = String(w).slice(2);
    return (S.courses || []).filter(function (c) { return c.course_id === cid; })[0];
  }
  function go(k, w) {
    var c = courseOf(w); if (!c || S.csBusy) return;
    var cid = c.course_id, close = '';
    if (needsDate(k, c)) {
      var inp = document.getElementById('cs-close-' + (w === 'c' ? 'c' : 'l'));
      close = inp && inp.value ? inp.value.replace('T', ' ') : '';
      if (!close) { window.toast('請設定新的截止時間'); return; }
    }
    S.csBusy = true;
    var done = function (msg) {
      S.csBusy = false; S.csAsk = null; S.csMenu = false; window.toast(msg);
      if (S.view === 'course') { S.csInfo = null; window.openCourse(cid); } else window.loadList();
    };
    var fail = function (er) { S.csBusy = false; window.showError(er); };
    if (k === 'publish') {
      window.call('api_publish', window.getToken(), cid).then(function () { done('已開放報名'); }, function (er) {
        S.csBusy = false;
        if (er && er.details) {  // 缺必要欄位：沿用原本的做法，打開編輯畫面標出要補的地方
          var open = function () { S.form = window.formFromDetail(S.detail); S.formErrors = er.details; S.view = 'form'; window.render(); };
          if (S.view === 'course') open(); else window.call('api_getCourse', window.getToken(), cid).then(function (d) { S.detail = d; open(); }, window.showError);
        } else window.showError(er);
      });
      return;
    }
    if (k === 'finish') { window.call('api_finish', window.getToken(), cid).then(function () { done('已結案'); }, fail); return; }
    rpc('admin_lg_status', { p_course: cid, p_action: k, p_close: close }).then(function () {
      if (k !== 'cancel') { done(k === 'stop' ? '已停止報名' : k === 'extend' ? '截止時間已改為 ' + mdw(close) : '已重新開放報名'); return; }
      S.csBusy = false; S.csAsk = null; S.csMenu = false;
      window.toast('已取消課程');
      openNotice(c, w);
    }, fail);
  }
  // 取消後開「寫一封通知」寄給已報名的人（通知中心的寫信視窗，先預覽再寄）
  function openNotice(c, w) {
    var fire = function () {
      var b = document.createElement('button');
      b.setAttribute('data-act', 'ncWrite'); b.setAttribute('data-c', c.course_id); b.setAttribute('data-s', 'registered'); b.style.display = 'none';
      document.body.appendChild(b); b.click(); b.remove();
      if (S.ncw) {
        var fd = w === 'c' ? firstDate(c, S.detail && S.detail.sessions) : (c.first_date || '');
        var when = fd ? '（原訂 ' + Number(fd.slice(5, 7)) + '/' + Number(fd.slice(8, 10)) + '（' + WD[new Date(fd + 'T00:00:00').getDay()] + '）上課）' : '';
        S.ncw.subject = '停課通知：' + c.title;
        S.ncw.full = true;  // 完整信件：不附上課資訊
        S.ncw.body = '各位學員您好：\n\n很抱歉通知您，「' + c.title + '」' + when + '因故取消，不會開課。\n您不需要另外取消報名；造成不便，敬請見諒。後續若重新開課，會再另行通知。\n\n教學部 師資培育中心';
        var r = document.createElement('button'); r.setAttribute('data-act', 'ncwSeg'); r.setAttribute('data-v', 'registered'); r.style.display = 'none';
        document.body.appendChild(r); r.click(); r.remove();
      }
    };
    fire();
    if (w === 'c') {
      S.detail.course = Object.assign({}, S.detail.course, { status: 'cancelled', saved_status: 'cancelled' });  // 寫信視窗留著原本的課程資料
      loadInfo(c.course_id, true); window.renderCourse();
    } else S.csReload = true;  // 寫信視窗關掉後再重新讀列表（課程會從列表移除）
  }
  setInterval(function () { if (S.csReload && !S.ncw) { S.csReload = false; if (S.view === 'list') window.loadList(); } }, 1000);

  document.addEventListener('click', function (ev) {
    var t = ev.target;
    var b = t.closest && t.closest('[data-act^="cs"]');
    if (!b) {
      // 卡片內的確認區與選單：點了不要打開課程
      if (t.closest && t.closest('.cs-cf, .cs-lw')) { ev.stopPropagation(); return; }
      if (S.csMenu && !(t.closest && t.closest('.cs-menu'))) { S.csMenu = false; rerender(); }
      return;
    }
    if (b.disabled) return;
    ev.preventDefault(); ev.stopPropagation();
    var act = b.getAttribute('data-act'), w = b.getAttribute('data-w'), k = b.getAttribute('data-k');
    switch (act) {
      case 'csMenu': S.csMenu = S.csMenu === w ? false : w; rerender(); break;
      case 'csAsk': {
        S.csMenu = false; S.csAsk = { k: k, w: w, n: null };
        if (w !== 'c') {  // 列表：讀人數後再顯示說明
          var cid = String(w).slice(2);
          rpc('admin_lg_status_info', { p_course: cid }).then(function (d) { if (S.csAsk && S.csAsk.w === w) { S.csAsk.n = d; rerender(); } }, function () { /* 略過 */ });
        }
        rerender();
        var cf = document.querySelector('.cs-cf'); if (cf) { cf.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); var ok = cf.querySelector('.cs-ok'); if (ok) ok.focus({ preventScroll: true }); }
        break;
      }
      case 'csNo': S.csAsk = null; rerender(); break;
      case 'csGo': go(k, w); break;
    }
  }, true);
  document.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Escape' || S.ncw) return;
    if (S.csMenu || S.csAsk) { S.csMenu = false; S.csAsk = null; rerender(); }
  }, true);
  // 卡片內輸入框：按鍵不要觸發卡片
  document.addEventListener('keydown', function (ev) { if (ev.target.closest && ev.target.closest('.cs-cf')) ev.stopPropagation(); }, false);

  /* ---------- 樣式（沿用總控台現有配色） ---------- */
  var css = document.createElement('style');
  css.textContent =
    '.cs-pw{position:relative;display:inline-flex}' +
    '.cs-pill{display:inline-flex;align-items:center;gap:6px;min-height:36px;padding:4px 12px 4px 10px;border:0;border-radius:999px;font:inherit;font-size:14px;cursor:pointer}' +
    '.cs-pill b{font-weight:700}.cs-pill span{font-weight:400}.cs-pill:focus-visible{outline:2px solid currentColor;outline-offset:2px}' +
    '.cs-menu{position:absolute;top:calc(100% + 6px);left:0;z-index:30;width:320px;background:#fff;border-radius:14px;box-shadow:0 10px 30px rgba(60,40,20,.18),inset 0 0 0 1px #eadfce;padding:6px;text-align:left}' +
    '.cs-lw .cs-menu{left:auto;right:0}' +
    '.cs-menu-n{font-size:12px;color:#6b6257;padding:8px 10px 4px}.cs-menu-f{border-top:1px solid #f0e8dc;margin-top:4px;padding:8px 10px;font-size:12px;color:#6b6257}' +
    '.cs-menu button{display:block;width:100%;text-align:left;border:0;background:transparent;border-radius:10px;padding:9px 10px;min-height:44px;cursor:pointer;font:inherit;color:#2d2620}' +
    '.cs-menu button:hover,.cs-menu button:focus-visible{background:#f7f1e8}.cs-menu button b{display:block;font-size:14px}.cs-menu button small{display:block;font-size:12px;color:#6b6257;margin-top:2px}' +
    '.cs-menu button.danger b{color:#a32d2d}' +
    '.btn.cs-prim{box-shadow:inset 0 0 0 1.5px var(--fg);color:var(--fg);background:#fff;font-weight:700}.btn.cs-prim.solid{background:var(--fg);color:#fff}' +
    '.cs-cf{margin:12px 0 4px;padding:14px 16px;border-radius:14px;background:var(--bg);box-shadow:inset 0 0 0 1.5px var(--fg);font-size:14px;line-height:1.7;color:#2d2620;flex-basis:100%;cursor:auto}' +
    '.cs-cf-h{display:flex;flex-wrap:wrap;align-items:center;gap:8px}.cs-cf-h b{font-size:15px}' +
    '.cs-risk{font-size:12px;font-weight:700;padding:1px 8px;border-radius:999px;background:#fff;color:var(--fg);box-shadow:inset 0 0 0 1px var(--fg)}' +
    '.cs-cf-g{display:grid;grid-template-columns:92px minmax(0,1fr);gap:2px 10px;margin:6px 0 0}.cs-cf-g dt{color:#5c4a3a}.cs-cf-g dd{margin:0}' +
    '.cs-date{display:inline-flex;align-items:center;gap:8px;margin-top:8px;flex-wrap:wrap}.cs-date input{font:inherit;font-size:14px;padding:6px 8px;border:1px solid #cbbfae;border-radius:8px;background:#fff}' +
    '.cs-cf-b{display:flex;justify-content:flex-end;gap:8px;margin-top:10px}.cs-cf .btn{min-height:40px}.cs-cf .btn.cs-ok,.cs-cf .btn.cs-ok:hover{background:var(--fg);color:#fff;font-weight:700;box-shadow:none}' +
    '.cs-lw{position:relative;align-self:flex-start}' +
    '.cs-more{width:40px;height:40px;border-radius:10px;border:0;background:#fff;box-shadow:inset 0 0 0 1px #eadfce;color:#5c4a3a;cursor:pointer;display:inline-flex;align-items:center;justify-content:center}' +
    '.cs-more:hover,.cs-more:focus-visible{background:#f7f1e8}' +
    'article.cl2.cs-asking{cursor:auto}' +
    '.cs-lg-h{display:flex;align-items:baseline;gap:12px;flex-wrap:wrap;margin-bottom:6px}.cs-lg-h h2{margin:0;font-size:17px}' +
    '.cs-lg-r{display:flex;gap:14px;flex-wrap:wrap;padding:8px 0;border-top:1px solid #f0e8dc;font-size:14px}.cs-lg-t{color:#6b6257;min-width:128px}.cs-lg-a{min-width:72px}';
  document.head.appendChild(css);
})();
