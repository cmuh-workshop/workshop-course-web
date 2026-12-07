// 工作坊課程平台：學員端（課程清單與月曆、篩選、即時名額、課程頁、報名、登入與信件一鍵登入、我的報名時間軸、加到主畫面）
// config.js 由部署流程產生：window.APP_CONFIG = { url, key }（只含可公開的專案網址與 publishable key）
(function () {
  'use strict';
  var CFG = window.APP_CONFIG || {};
  var TYPES = [['all', '全部課程', 'n'], ['lecture', '面授課程', 'b'], ['online', '線上課程', 'g'], ['workshop', '工作坊', 'a']];
  var MODE_TEXT = { onsite: '實體', online: '線上直播', async: '線上自學', hybrid: '混合' };
  var STATUS_TEXT = { registered: '已報名', waitlisted: '候補中', pending: '待審核', cancelled: '已取消' };
  var WD = ['日', '一', '二', '三', '四', '五', '六'];
  var $main = document.getElementById('main'), $bar = document.getElementById('barright');
  var courses = null, mine = null, curType = 'all', me = null, cap = null, ask = '';
  var f = { month: '', cert: '', open: false, q: '', view: 'list', cm: '' }; // 篩選與檢視（只記在這個分頁）
  var changed = {}; // 即時名額：最近有變動的課程 { course_id: { dir: -1|1, at } }
  try { curType = sessionStorage.getItem('wcp-type') || 'all'; Object.assign(f, JSON.parse(sessionStorage.getItem('wcp-f') || '{}')); } catch (e) { /* 部分瀏覽器不允許 */ }
  function keepF() { try { sessionStorage.setItem('wcp-f', JSON.stringify(f)); } catch (e) { /* 忽略 */ } }
  try { me = JSON.parse(localStorage.getItem('wcp-me') || 'null'); } catch (e) { me = null; }

  /* ---------- 工具 ---------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function taipei(iso) {
    if (!iso) return null;
    var d = new Date(iso);
    if (isNaN(d)) return null;
    var p = {};
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
      .formatToParts(d).forEach(function (x) { p[x.type] = x.value; });
    return { m: +p.month, d: +p.day, hm: (p.hour === '24' ? '00' : p.hour) + ':' + p.minute };
  }
  function md(ymd) { var p = String(ymd || '').split('-'); return p.length === 3 ? (+p[1]) + '/' + (+p[2]) : ''; }
  function dayText(ymd) {
    var p = String(ymd || '').split('-');
    return p.length === 3 ? (+p[1]) + '/' + (+p[2]) + '（' + WD[new Date(+p[0], +p[1] - 1, +p[2]).getDay()] + '）' : '日期待定';
  }
  function saveMe(v) {
    me = v;
    try { if (v) localStorage.setItem('wcp-me', JSON.stringify(v)); else localStorage.removeItem('wcp-me'); } catch (e) { /* 只在本次有效 */ }
  }
  function headers() {
    var h = { apikey: CFG.key, 'Content-Type': 'application/json' };
    if (/^eyJ/.test(CFG.key || '')) h.Authorization = 'Bearer ' + CFG.key; // 舊式 anon key 需同時放在 Authorization
    return h;
  }
  function rpc(fn) {
    return fetch(CFG.url + '/rest/v1/rpc/' + fn, { method: 'POST', headers: headers(), body: '{}' }).then(function (r) {
      if (!r.ok) throw new Error('伺服器回應 ' + r.status);
      return r.json();
    });
  }
  // 學員後台函式：失敗時丟出 { code, message }
  function learner(action, data) {
    var body = Object.assign({ action: action }, data || {});
    if (me && me.token && action !== 'login' && action !== 'captcha' && action !== 'link') body.token = me.token;
    return fetch(CFG.url + '/functions/v1/learner', { method: 'POST', headers: headers(), body: JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { return { ok: false, code: 'HTTP', message: '伺服器回應 ' + r.status }; }); })
      .then(function (d) {
        if (d && d.ok) return d;
        if (d && d.code === 'LOGIN_REQUIRED') { saveMe(null); mine = null; renderBar(); }
        throw d || { code: 'UNKNOWN', message: '操作失敗' };
      });
  }
  function errText(e) { return esc((e && e.message) || '連線失敗，請稍後再試'); }
  var toastTimer = null;
  function toast(msg) {
    var el = document.getElementById('toast');
    if (!el) { el = document.createElement('div'); el.id = 'toast'; el.className = 'toast-fix'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.textContent = msg; el.classList.add('on');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { el.classList.remove('on'); }, 2600);
  }
  // 加入行事曆：在瀏覽器產生 .ics 檔（台北時間、開課前 30 分鐘提醒）
  function icsEsc(x) { return String(x || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n'); }
  function buildIcs(uid, title, venue, sessions, url) {
    var stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
    var L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//CMUH CFD//Workshop Course//ZH', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
      'BEGIN:VTIMEZONE', 'TZID:Asia/Taipei', 'BEGIN:STANDARD', 'DTSTART:19700101T000000', 'TZOFFSETFROM:+0800', 'TZOFFSETTO:+0800', 'TZNAME:CST', 'END:STANDARD', 'END:VTIMEZONE'];
    (sessions || []).forEach(function (x, i) {
      if (!x.date) return;
      var day = x.date.replace(/-/g, ''), sub = x.title && x.title !== title ? '（' + x.title + '）' : '';
      L.push('BEGIN:VEVENT', 'UID:' + uid + '-' + (x.session_id || i) + '@cmuh-workshop', 'DTSTAMP:' + stamp);
      if (x.start_time) {
        L.push('DTSTART;TZID=Asia/Taipei:' + day + 'T' + x.start_time.replace(':', '') + '00', 'DTEND;TZID=Asia/Taipei:' + day + 'T' + (x.end_time || x.start_time).replace(':', '') + '00');
      } else {
        var n = new Date(Date.UTC(+day.slice(0, 4), +day.slice(4, 6) - 1, +day.slice(6, 8) + 1)).toISOString().slice(0, 10).replace(/-/g, '');
        L.push('DTSTART;VALUE=DATE:' + day, 'DTEND;VALUE=DATE:' + n);
      }
      L.push('SUMMARY:' + icsEsc(title + sub));
      if (x.venue || venue) L.push('LOCATION:' + icsEsc(x.venue || venue));
      L.push('DESCRIPTION:' + icsEsc('教學部 師資培育中心課程：' + url), 'URL:' + url,
        'BEGIN:VALARM', 'TRIGGER:-PT30M', 'ACTION:DISPLAY', 'DESCRIPTION:' + icsEsc('上課提醒'), 'END:VALARM', 'END:VEVENT');
    });
    L.push('END:VCALENDAR');
    return L.join('\r\n') + '\r\n';
  }
  function download(name, text, type) {
    var blob = new Blob([text], { type: type }), a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 800);
  }
  function siteUrl(hash) { return location.origin + location.pathname + (hash || ''); }

  /* ---------- 上方列 ---------- */
  function renderBar() {
    $bar.innerHTML = '<a class="bar-link" href="#my">我的報名</a>' +
      (me ? '<span class="who">' + esc(me.name) + '</span><button type="button" class="bar-btn" data-act="logout">登出</button>'
          : '<button type="button" class="bar-btn" data-act="go-login">登入</button>');
  }

  /* ---------- 課程清單 ---------- */
  function count(t) { return t === 'all' ? courses.length : courses.filter(function (c) { return c.course_type === t; }).length; }
  function tabsHtml() {
    return '<div class="hc-tabs" role="tablist">' + TYPES.map(function (t) {
      var on = t[0] === curType;
      return '<button type="button" role="tab" class="' + t[2] + (on ? ' on' : '') + '" data-type="' + t[0] + '" aria-selected="' + on + '">' +
        esc(t[1]) + (courses ? '<b>' + count(t[0]) + '</b>' : '') + '</button>';
    }).join('') + '</div>';
  }
  function calHtml(ymd) {
    var p = String(ymd || '').split('-');
    if (p.length !== 3) return '<div class="hc-cal"><div class="m">日期</div><div class="d" style="font-size:22px;padding:10px 0">待定</div><div class="w">&nbsp;</div></div>';
    return '<div class="hc-cal"><div class="m">' + (+p[1]) + ' 月</div><div class="d">' + (+p[2]) + '</div><div class="w">週' +
      WD[new Date(+p[0], +p[1] - 1, +p[2]).getDay()] + '</div></div>';
  }
  function myReg(cid) {
    return (mine || []).filter(function (r) { return r.course_id === cid && r.status !== 'cancelled'; })[0];
  }
  function goBtn(c) {
    var m = myReg(c.course_id), href = '#c/' + encodeURIComponent(c.course_id);
    if (m) return '<a class="hc-go done" href="#my">' + (m.status === 'waitlisted' ? '候補中' : '✓ 已報名') + '<small>前往查看 ›</small></a>';
    if (c.window === 'not_open') { var o = taipei(c.reg_open_at); return '<a class="hc-go off" href="' + href + '">' + (o ? o.m + '/' + o.d + ' 開放' : '尚未開放') + '</a>'; }
    if (c.window === 'closed') return '<a class="hc-go off" href="' + href + '">報名截止</a>';
    if (c.seats_left <= 0) return c.waitlist_on ? '<a class="hc-go" href="' + href + '">登記候補</a>' : '<a class="hc-go off" href="' + href + '">名額已滿</a>';
    return '<a class="hc-go" href="' + href + '">我要報名</a>';
  }
  function whenText(c, s0) {
    var place = (s0 && s0.venue) || c.venue || MODE_TEXT[c.mode] || '';
    return (s0 && s0.start_time ? s0.start_time + '–' + s0.end_time : '') + (place ? (s0 && s0.start_time ? '．' : '') + place : '');
  }
  function certText(c) { return c.cert_item ? c.cert_item + (c.cert_hours ? '．' + Number(c.cert_hours) + ' 小時' : '') : ''; }
  function quotaHtml(c) {
    var left = Math.max(0, c.seats_left), full = c.seats_left <= 0, low = !full && c.capacity && left <= Math.max(3, c.capacity * 0.1);
    var close = taipei(c.reg_close_at), ch = changed[c.course_id];
    var note = ch ? (ch.dir < 0 ? (full ? '剛額滿' : low ? '快額滿・剛有人報名' : '剛有人報名') : '有名額釋出') : '';
    return '<div class="hc-quota' + (full ? ' full' : low ? ' low' : '') + '" data-q="' + esc(c.course_id) + '"><div class="k">剩餘名額</div><b>' + esc(left) + '</b><small> / ' + esc(c.capacity) + '</small>' +
      '<div class="p' + (note ? ' hot' : '') + '">' + (note ? esc(note) : close ? '報名至 ' + close.m + '/' + close.d + ' ' + close.hm : '即日起報名') + '</div></div>';
  }
  function lecNames(c) { return (c.lecturers || []).map(function (l) { return l.name; }).join('、'); }
  function cardHtml(c) {
    var ss = c.sessions && c.sessions.length ? c.sessions : [{ date: c.first_date }], s0 = ss[0];
    var t = TYPES.filter(function (x) { return x[0] === c.course_type; })[0], cert = certText(c), lec = lecNames(c);
    return '<div class="hc-card' + (myReg(c.course_id) ? ' mine' : '') + (changed[c.course_id] ? ' flash' : '') + '" role="listitem" data-card="' + esc(c.course_id) + '">' + calHtml(s0.date) +
      '<div>' + (t ? '<div class="hc-type ' + t[2] + '">' + esc(t[1]) + '</div>' : '') +
        '<a class="hc-name" href="#c/' + encodeURIComponent(c.course_id) + '">' + esc(c.title) + '</a><div class="hc-when">' + esc(whenText(c, s0) || '時間地點待公告') + '</div>' +
        (ss.length > 1 ? '<div class="hc-more">共 ' + ss.length + ' 次：' + esc(ss.map(function (x) { return md(x.date); }).join('、')) + '</div>' : '') +
        (lec ? '<div class="hc-more">講師：' + esc(lec) + '</div>' : '') +
        (cert ? '<span class="hc-cert">' + esc(cert) + '</span>' : '') + '</div>' +
      quotaHtml(c) + '<div data-go="' + esc(c.course_id) + '">' + goBtn(c) + '</div></div>';
  }
  /* ---------- 篩選：月份、認證類別、只看還能報名、關鍵字 ---------- */
  function ymOf(d) { return String(d || '').slice(0, 7); }
  function canReg(c) { return c.window === 'open' && (c.seats_left > 0 || c.waitlist_on); }
  function byType() { return (courses || []).filter(function (c) { return curType === 'all' || c.course_type === curType; }); }
  function filtered() {
    var q = f.q.trim().toLowerCase();
    return byType().filter(function (c) {
      if (f.month && !(c.sessions || []).some(function (x) { return ymOf(x.date) === f.month; })) return false;
      if (f.cert && c.cert_item !== f.cert) return false;
      if (f.open && !canReg(c)) return false;
      return !q || [c.title, c.venue, c.description, lecNames(c), c.cert_item].join(' ').toLowerCase().indexOf(q) >= 0;
    });
  }
  function fbarHtml() {
    var months = {}, certs = {};
    byType().forEach(function (c) { (c.sessions || []).forEach(function (x) { if (x.date) months[ymOf(x.date)] = 1; }); if (c.cert_item) certs[c.cert_item] = 1; });
    var ms = Object.keys(months).sort(), cs = Object.keys(certs).sort();
    if (f.month && !months[f.month]) ms.push(f.month);
    var mtxt = function (ym) { var p = ym.split('-'); return (+p[1]) + ' 月'; };
    return '<div class="fbar"><div class="mp" role="group" aria-label="依月份篩選"><button type="button" class="' + (f.month ? '' : 'on') + '" data-f="month" data-v="">全部月份</button>' +
      ms.map(function (m) { return '<button type="button" class="' + (f.month === m ? 'on' : '') + '" data-f="month" data-v="' + m + '">' + mtxt(m) + '</button>'; }).join('') + '</div>' +
      (cs.length ? '<select id="fcert" aria-label="認證類別"><option value="">全部認證類別</option>' + cs.map(function (x) { return '<option' + (f.cert === x ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join('') + '</select>' : '') +
      '<label class="fopen"><input type="checkbox" id="fopen"' + (f.open ? ' checked' : '') + '> 只看還能報名</label>' +
      '<input type="search" id="fq" placeholder="搜尋課程名稱、講師、地點" value="' + esc(f.q) + '" aria-label="搜尋課程">' +
      '<div class="seg" role="group" aria-label="檢視方式"><button type="button" class="' + (f.view === 'list' ? 'on' : '') + '" data-f="view" data-v="list">清單</button>' +
        '<button type="button" class="' + (f.view === 'cal' ? 'on' : '') + '" data-f="view" data-v="cal">月曆</button></div></div>';
  }
  /* ---------- 月曆 ---------- */
  function todayYmd() { var t = new Date(Date.now() + 8 * 3600000); return t.toISOString().slice(0, 10); }
  function calMonth(list) {
    if (f.month) return f.month;
    if (f.cm) return f.cm;
    var up = [];
    list.forEach(function (c) { (c.sessions || []).forEach(function (x) { if (x.date && x.date >= todayYmd()) up.push(x.date); }); });
    up.sort();
    return ymOf(up[0] || todayYmd());
  }
  function calendarHtml(list) {
    var ym = calMonth(list), y = +ym.slice(0, 4), m = +ym.slice(5, 7), first = new Date(y, m - 1, 1), days = new Date(y, m, 0).getDate();
    var ev = {};
    list.forEach(function (c) {
      var t = TYPES.filter(function (x) { return x[0] === c.course_type; })[0] || TYPES[0];
      (c.sessions || []).forEach(function (x) {
        if (ymOf(x.date) !== ym) return;
        (ev[x.date] = ev[x.date] || []).push({ c: c, s: x, cls: t[2] });
      });
    });
    var cells = [], i, today = todayYmd();
    for (i = 0; i < first.getDay(); i++) cells.push('<div class="cc o"></div>');
    for (i = 1; i <= days; i++) {
      var d = ym + '-' + (i < 10 ? '0' : '') + i, es = ev[d] || [];
      cells.push('<div class="cc' + (d === today ? ' t' : '') + (es.length ? ' has' : '') + '"><span class="n">' + i + '</span>' + es.map(function (e) {
        var mr = myReg(e.c.course_id), left = Math.max(0, e.c.seats_left);
        return '<a class="ev ' + e.cls + (mr ? ' mine' : '') + '" href="#c/' + encodeURIComponent(e.c.course_id) + '" title="' + esc(e.c.title) + '">' +
          '<span class="tm">' + esc(e.s.start_time || '') + '</span> <span class="tt">' + esc(e.c.title.replace(/^【[^】]*】/, '')) + '</span>' +
          (mr ? ' ✓' : canReg(e.c) && left <= 5 ? '<span class="lf">・剩 ' + left + '</span>' : '') + '</a>';
      }).join('') + '</div>');
    }
    var agenda = Object.keys(ev).sort().map(function (d) {
      return ev[d].map(function (e) {
        return '<a class="ag" href="#c/' + encodeURIComponent(e.c.course_id) + '"><b>' + esc(dayText(d)) + '</b><span>' + esc(e.s.start_time ? e.s.start_time + '–' + e.s.end_time : '') + '</span>' +
          '<span class="t">' + esc(e.c.title) + '</span>' + (myReg(e.c.course_id) ? '<span class="st registered">已報名</span>' : '') + '</a>';
      }).join('');
    }).join('');
    return '<div class="calv"><div class="cal-hd"><button type="button" class="nav" data-f="cm" data-v="-1" aria-label="上個月">‹</button><b>' + y + ' 年 ' + m + ' 月</b>' +
      '<button type="button" class="nav" data-f="cm" data-v="1" aria-label="下個月">›</button><span class="sp"></span><button type="button" class="nav today" data-f="cm" data-v="0">本月</button></div>' +
      '<div class="cgrid">' + WD.map(function (w) { return '<div class="wd">' + w + '</div>'; }).join('') + cells.join('') + '</div>' +
      '<div class="agenda">' + (agenda || '<div class="muted" style="padding:10px 4px">這個月沒有符合條件的課程</div>') + '</div></div>';
  }
  function listView() {
    var list = courses ? filtered() : null;
    var name = (TYPES.filter(function (t) { return t[0] === curType; })[0] || TYPES[0])[1];
    var any = f.month || f.cert || f.open || f.q.trim();
    $main.innerHTML = noteHtml() + installHtml() + '<h1 class="hc-title tl-row">報名中的課程 <span class="live" title="名額每 15 秒自動更新">名額即時更新</span></h1>' + tabsHtml() +
      (courses ? fbarHtml() : '') +
      (!list ? '<div class="hc-empty">載入中…</div>'
        : f.view === 'cal' ? calendarHtml(list)
        : !list.length ? '<div class="hc-empty">' + (any ? '沒有符合條件的課程。<button type="button" class="link" data-f="clear">清除篩選</button>' : '目前沒有報名中的' + esc(curType === 'all' ? '課程' : name)) + '</div>'
        : '<div class="hc-list" role="list">' + list.map(cardHtml).join('') + '</div>');
  }
  function noteHtml() { return '<div class="note-test">這是新系統的測試版本，畫面上的課程與名冊都是示範資料。正式報名請使用原本的報名網址。</div>'; }

  /* ---------- 登入（含圖形驗證碼） ---------- */
  var loginErr = '', needEmail = false, loginBusy = false;
  function loginHtml(title) {
    return '<section class="panel" id="login"><h2>' + esc(title || '登入後報名') + '</h2>' +
      '<p class="muted">請輸入員工代號與姓名。系統會用全院名冊確認身分，並帶入您的院內信箱。</p>' +
      '<form id="loginForm" class="form" autocomplete="on">' +
        '<label>員工代號<input name="emp_id" required autocomplete="username" inputmode="latin" value="' + esc(stash.emp_id || '') + '"></label>' +
        '<label>姓名<input name="name" required autocomplete="name" value="' + esc(stash.name || '') + '"></label>' +
        (needEmail ? '<label class="wide">信箱<small>名冊中查不到您的代號，請填寫可收信的信箱</small><input name="email" type="email" required value="' + esc(stash.email || '') + '"></label>' : '') +
        '<div class="cap wide"><label>驗證碼<small>請輸入圖片中的 4 位數字</small><input name="cap_answer" required inputmode="numeric" maxlength="4" autocomplete="off"></label>' +
          '<span class="cap-img" aria-live="polite">' + (cap ? cap.svg : '<span class="muted">載入中…</span>') + '</span>' +
          '<button type="button" class="link" data-act="cap-new">換一組</button></div>' +
        (loginErr ? '<div class="err wide" role="alert">' + esc(loginErr) + '</div>' : '') +
        '<div class="wide"><button class="btn primary" type="submit"' + (loginBusy ? ' disabled' : '') + '>' + (loginBusy ? '登入中…' : '登入') + '</button></div>' +
      '</form></section>';
  }
  var stash = {};
  var capLoading = false;
  function newCaptcha() {
    cap = null; capLoading = true;
    var el = document.querySelector('.cap-img'); if (el) el.innerHTML = '<span class="muted">載入中…</span>';
    return learner('captcha').then(function (d) { capLoading = false; cap = d; var x = document.querySelector('.cap-img'); if (x) x.innerHTML = d.svg; },
      function (e) { capLoading = false; var x = document.querySelector('.cap-img'); if (x) x.innerHTML = '<span class="err">' + errText(e) + '</span>'; });
  }
  function doLogin(form) {
    var f = new FormData(form);
    stash = { emp_id: f.get('emp_id'), name: f.get('name'), email: f.get('email') || '' };
    loginBusy = true; loginErr = ''; route();
    learner('login', { emp_id: stash.emp_id, name: stash.name, email: stash.email, cap_id: cap && cap.id, cap_answer: f.get('cap_answer') })
      .then(function (d) {
        saveMe({ token: d.token, emp_id: d.emp_id, name: d.name, email: d.email, unit: d.unit, title: d.title, job: d.job, verified: d.verified });
        loginBusy = false; needEmail = false; stash = {}; cap = null; // 驗證碼用過即作廢
        renderBar(); loadMine().then(route);
      }, function (e) {
        loginBusy = false; loginErr = (e && e.message) || '登入失敗';
        if (e && e.code === 'NEED_EMAIL') needEmail = true;
        route(); newCaptcha();
      });
  }

  /* ---------- 課程頁＋報名 ---------- */
  var regState = {}; // { busy, err, done }
  function sideHtml(c, m) {
    var left = Math.max(0, c.seats_left), full = c.seats_left <= 0, pct = c.capacity ? Math.min(100, Math.round((c.capacity - left) / c.capacity * 100)) : 0;
    var close = taipei(c.reg_close_at), ch = changed[c.course_id];
    var main = m ? '<a class="btn primary" href="#my">' + (m.status === 'waitlisted' ? '候補中・查看' : '✓ 已報名・查看') + '</a>'
      : canReg(c) ? '<a class="btn primary" href="#reg" data-act="to-reg">' + (full ? '登記候補' : '我要報名') + '</a>'
      : '<span class="btn primary" aria-disabled="true" style="opacity:.6">' + (c.window === 'not_open' ? '尚未開放' : c.window === 'closed' ? '報名已截止' : '名額已滿') + '</span>';
    return '<section class="panel side-q" id="liveq" data-side="' + esc(c.course_id) + '"><div class="sq-h"><b>剩餘名額</b><span class="live">即時</span></div>' +
      '<div class="qbig' + (full ? ' full' : '') + '"><b>' + left + '</b><small> / ' + esc(c.capacity) + '</small>' +
      '<div class="bar2" aria-hidden="true"><i style="width:' + pct + '%"></i></div>' +
      '<small>' + (ch ? '<span class="hot">' + (ch.dir < 0 ? '剛有人報名' : '有名額釋出') + '</span>・' : '') + (close ? '報名至 ' + close.m + '/' + close.d + ' ' + close.hm : '即日起報名') + '</small></div>' +
      '<div class="btns">' + main + '<button type="button" class="btn" data-act="ics-course">📅 加入行事曆</button>' +
      '<div class="share"><button type="button" class="btn ghost" data-act="copy-link">🔗 複製連結</button><button type="button" class="btn ghost" data-act="mail-share">✉ 分享給同仁</button></div></div></section>';
  }
  function courseView(id) {
    var c = (courses || []).filter(function (x) { return x.course_id === id; })[0];
    if (!courses) { $main.innerHTML = '<div class="hc-empty">載入中…</div>'; return; }
    if (!c) { $main.innerHTML = '<a class="back" href="#">‹ 回課程清單</a><div class="hc-empty">找不到這門課程，可能已結束或尚未公開。</div>'; return; }
    var ss = c.sessions || [], t = TYPES.filter(function (x) { return x[0] === c.course_type; })[0], cert = certText(c), m = myReg(c.course_id);
    var head = '<div class="hc-card detail chd">' + calHtml(ss[0] && ss[0].date) +
      '<div>' + (t ? '<div class="hc-type ' + t[2] + '">' + esc(t[1]) + '</div>' : '') + '<h1 class="hc-name">' + esc(c.title) + '</h1>' +
        '<div class="hc-when">' + esc(whenText(c, ss[0]) || '時間地點待公告') + '</div>' + (cert ? '<span class="hc-cert">' + esc(cert) + '</span>' : '') + '</div></div>';
    var sess = '<section class="panel"><h2>上課時間</h2>' + (ss.length ? ss.map(function (s, i) {
      return '<div class="srow2"><b>' + esc(dayText(s.date)) + '</b><span>' + esc(s.start_time ? s.start_time + '–' + s.end_time : '時間待定') +
        (s.title ? ' ' + esc(s.title) : ss.length > 1 ? ' 第 ' + (i + 1) + ' 次' : '') + '<br><small class="muted">' + esc(s.venue || c.venue || MODE_TEXT[c.mode] || '') + '</small></span>' +
        '<span class="muted">' + (s.hours ? Number(s.hours) + ' 小時' : '') + '</span></div>';
    }).join('') : '<p class="muted">時間待公告</p>') + '</section>';
    var lecs = (c.lecturers || []).length ? '<section class="panel"><h2>講師</h2>' + c.lecturers.map(function (l) {
      return '<div class="lec"><div class="av" aria-hidden="true">' + esc(String(l.name || '').slice(0, 1)) + '</div><div><b>' + esc(l.name) + '</b>' +
        (l.title ? ' <span class="lt">' + esc(l.title) + '</span>' : '') + (l.bio ? '<p>' + esc(l.bio) + '</p>' : '') + '</div></div>';
    }).join('') + '</section>' : '';
    var desc = c.description ? '<section class="panel"><h2>課程說明</h2><p class="pre">' + esc(c.description) + '</p></section>' : '';
    $main.innerHTML = '<a class="back" href="#">‹ 回課程清單</a><div class="cpage">' + head + '<aside class="cpside">' + sideHtml(c, m) + '</aside>' +
      '<div class="cpmain">' + sess + lecs + desc + '<div id="reg">' + regBlock(c, m) + '</div></div></div>';
    if (!me && !cap && !capLoading && canReg(c) && !m) newCaptcha();
  }
  function regBlock(c, m) {
    if (regState.done && regState.done.course_id === c.course_id) {
      var d = regState.done;
      return '<section class="panel ok" role="status"><h2>' + (d.status === 'waitlisted' ? '已登記候補（第 ' + esc(d.waitlist_no) + ' 位）' : '報名成功') + '</h2>' +
        '<p>' + (d.status === 'waitlisted' ? '有名額釋出時會依序遞補，遞補成功會出現在「我的報名」。' : '請記得上課時間；課程異動會通知您的信箱。') + '</p>' +
        '<a class="btn" href="#my">查看我的報名</a></section>';
    }
    if (m) return '<section class="panel ok"><h2>您已' + esc(STATUS_TEXT[m.status]) + '這門課</h2><a class="btn" href="#my">查看我的報名</a></section>';
    if (c.window === 'not_open') { var o = taipei(c.reg_open_at); return '<section class="panel"><h2>尚未開放報名</h2><p>' + (o ? o.m + '/' + o.d + ' ' + o.hm + ' 開放報名' : '開放時間待公告') + '</p></section>'; }
    if (c.window === 'closed') return '<section class="panel"><h2>報名已截止</h2></section>';
    if (c.seats_left <= 0 && !c.waitlist_on) return '<section class="panel"><h2>名額已滿</h2></section>';
    if (!me) return loginHtml(c.seats_left <= 0 ? '登入後登記候補' : '登入後報名');
    var ss = c.sessions || [];
    return '<section class="panel"><h2>' + (c.seats_left <= 0 ? '登記候補' : '填寫報名') + '</h2>' +
      '<p class="muted">報名人：<b>' + esc(me.name) + '</b>（' + esc(me.emp_id) + '）' + (me.unit ? '．' + esc(me.unit) : '') +
        ' <button type="button" class="link" data-act="logout">不是我</button></p>' +
      '<form id="regForm" class="form" data-cid="' + esc(c.course_id) + '">' +
        (ss.length > 1 ? '<fieldset class="wide"><legend>參加的單元</legend>' + ss.map(function (s) {
          return '<label class="chk"><input type="checkbox" name="sid" value="' + esc(s.session_id) + '" checked> ' + esc(dayText(s.date)) + ' ' + esc(s.title || ('第 ' + s.seq + ' 次')) + '</label>';
        }).join('') + '</fieldset>' : '') +
        '<label>院內信箱<input name="email" type="email" required value="' + esc(me.email || '') + '"></label>' +
        '<label>個人信箱<small>選填，通知會同時寄一份</small><input name="alt_email" type="email"></label>' +
        '<label class="wide">特殊需求<small>選填，例如飲食、無障礙</small><textarea name="needs" rows="2" maxlength="500"></textarea></label>' +
        (regState.err ? '<div class="err wide" role="alert">' + esc(regState.err) + '</div>' : '') +
        '<div class="wide"><button class="btn primary" type="submit"' + (regState.busy ? ' disabled' : '') + '>' +
          (regState.busy ? '送出中…' : c.seats_left <= 0 ? '登記候補' : '確認報名') + '</button></div>' +
      '</form></section>';
  }
  function doRegister(form) {
    var f = new FormData(form), cid = form.getAttribute('data-cid');
    var sids = f.getAll('sid');
    if (form.querySelector('[name=sid]') && !sids.length) { regState = { err: '請至少選一個單元' }; route(); return; }
    regState = { busy: true }; route();
    learner('register', { course_id: cid, session_ids: sids.length ? sids : null, email: f.get('email'), alt_email: f.get('alt_email'),
      needs: f.get('needs'), unit: [me.unit, me.title].filter(Boolean).join(' '), job: me.job || '' })
      .then(function (d) {
        regState = { done: { course_id: cid, status: d.status, waitlist_no: d.waitlist_no } };
        return Promise.all([loadCourses(), loadMine()]);
      }, function (e) { regState = { err: (e && e.message) || '報名失敗' }; })
      .then(route);
  }

  /* ---------- 我的報名：時間軸 ---------- */
  var linkState = ''; // 'busy'｜'' ；信件一鍵登入
  function stepsOf(r) {
    var ss = r.sessions || [], dates = ss.map(function (x) { return x.date; }).filter(Boolean).sort(), today = todayYmd();
    var t = taipei(r.created_at), mt = taipei(r.mail_sent_at);
    var started = dates.length && dates[0] <= today, ended = dates.length && dates[dates.length - 1] < today;
    var steps = [];
    if (r.status === 'waitlisted') {
      steps.push({ s: 'done', b: '候補登記', t: (t ? t.m + '/' + t.d + ' ' + t.hm : '') + (mt ? '・已寄通知' : '') });
      steps.push({ s: 'now', b: '等待遞補', t: '目前第 ' + (r.waitlist_no || '–') + ' 位，有名額會立即寄信通知' });
    } else {
      steps.push({ s: 'done', b: '報名成功', t: (t ? t.m + '/' + t.d + ' ' + t.hm : '') + (mt ? '・已寄確認信' : '') });
    }
    // 上課提醒（承辦人有開啟時）：顯示會在哪一天寄
    var rd = (r.remind_days || []).slice().sort(function (a, b) { return b - a; });
    if (r.status === 'registered' && rd.length && dates.length) {
      var nextD = dates.filter(function (x) { return x >= today; })[0] || dates[dates.length - 1];
      var p = nextD.split('-'), sendOn = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] - rd[0])).toISOString().slice(0, 10);
      steps.push({ s: sendOn <= today ? 'done' : '', b: '上課提醒', t: (sendOn <= today ? '已寄提醒信' : md(sendOn) + ' 會寄提醒信') + (rd.length > 1 ? '，前 1 天再提醒' : '') });
    }
    // 上課：已報名時，還沒開始＝下一步（橘框）、上課期間＝進行中、全部上完＝完成
    steps.push({ s: r.status === 'waitlisted' ? '' : ended ? 'done' : 'now', b: started && !ended ? '上課中' : '上課',
      t: dates.length ? dates.map(md).join('、') + (dates.length > 1 ? ' 共 ' + dates.length + ' 次' : '') : '日期待公告' });
    steps.push({ s: ended ? 'now' : '', b: '認證時數', t: r.cert_hours ? Number(r.cert_hours) + ' 小時（出席後登錄）' : '出席後登錄' });
    return steps;
  }
  function myCard(r) {
    var ss = r.sessions || [], s0 = ss[0] || {}, asking = ask === r.reg_id, t = TYPES.filter(function (x) { return x[0] === r.course_type; })[0];
    var steps = stepsOf(r);
    return '<div class="mycard">' +
      '<div class="top">' + calHtml(s0.date) + '<div class="mt"><span class="st ' + esc(r.status) + '">' + esc(r.status === 'waitlisted' ? '候補第 ' + (r.waitlist_no || '–') + ' 位' : STATUS_TEXT[r.status] || r.status) + '</span>' +
        (t ? ' <span class="hc-type ' + t[2] + ' sm">' + esc(t[1]) + '</span>' : '') +
        '<a class="my-title" href="#c/' + encodeURIComponent(r.course_id) + '">' + esc(r.title) + '</a>' +
        '<div class="hc-when sm">' + esc(ss.map(function (x) { return md(x.date); }).filter(Boolean).join('、')) + ' ' + esc(s0.start_time ? s0.start_time + '–' + s0.end_time : '') +
          (s0.venue || r.venue ? '・' + esc(s0.venue || r.venue) : '') + '</div></div></div>' +
      '<ol class="tl n' + steps.length + '">' + steps.map(function (x) {
        return '<li class="' + x.s + '"><span class="d">' + (x.s === 'done' ? '✓' : '') + '</span><b>' + esc(x.b) + '</b><span>' + esc(x.t) + '</span></li>';
      }).join('') + '</ol>' +
      '<div class="acts">' + (r.status === 'registered' ? '<button type="button" class="btn sm" data-act="ics-reg" data-reg="' + esc(r.reg_id) + '">📅 加入行事曆</button>' : '') +
        '<a class="btn sm" href="#c/' + encodeURIComponent(r.course_id) + '">課程頁</a><span class="sp"></span>' +
        (asking ? '' : '<button type="button" class="btn sm ghost" data-act="ask-cancel" data-reg="' + esc(r.reg_id) + '">' + (r.status === 'waitlisted' ? '取消候補' : '取消報名') + '</button>') + '</div>' +
      (asking ? '<div class="ask" role="alert">確定取消這門課的' + (r.status === 'waitlisted' ? '候補' : '報名') + '？取消後名額會讓給候補的同仁。' +
        '<span class="sp"></span><button type="button" class="btn" data-act="no-cancel">不取消</button>' +
        '<button type="button" class="btn danger" data-act="do-cancel" data-reg="' + esc(r.reg_id) + '">確定取消</button></div>' : '') +
      '</div>';
  }
  function myView() {
    if (linkState === 'busy') { $main.innerHTML = '<h1 class="hc-title">我的報名</h1><div class="hc-empty"><span class="spin" aria-hidden="true"></span>正在為您登入…</div>'; return; }
    if (!me) { $main.innerHTML = '<h1 class="hc-title">我的報名</h1>' + loginHtml('登入查看我的報名'); if (!cap && !capLoading) newCaptcha(); return; }
    if (!mine) { $main.innerHTML = '<h1 class="hc-title">我的報名</h1><div class="hc-empty">載入中…</div>'; return; }
    var active = mine.filter(function (r) { return r.status !== 'cancelled'; }), gone = mine.filter(function (r) { return r.status === 'cancelled'; });
    function goneRow(r) {
      var s0 = (r.sessions || [])[0] || {};
      return '<div class="my-row gone"><div class="my-main"><span class="st cancelled">已取消</span><a class="my-title" href="#c/' + encodeURIComponent(r.course_id) + '">' + esc(r.title) + '</a>' +
        '<div class="muted">' + esc(dayText(s0.date)) + '</div></div></div>';
    }
    $main.innerHTML = '<h1 class="hc-title">我的報名</h1>' +
      '<p class="muted">' + esc(me.name) + '（' + esc(me.emp_id) + '）' + (me.verified ? '' : '．未在全院名冊中，請承辦人協助確認') + '</p>' +
      (myErr ? '<div class="err" role="alert">' + esc(myErr) + '</div>' : '') +
      (active.length ? active.map(myCard).join('') : '<div class="hc-empty">目前沒有報名的課程。<a href="#">去看看報名中的課程 ›</a></div>') +
      (gone.length ? '<h2 class="sub">已取消</h2><div class="my-list">' + gone.map(goneRow).join('') + '</div>' : '');
  }
  // 通知信的一鍵登入連結：#my/k=…
  function takeMailLink() {
    var m = /^#my\/k=([A-Za-z0-9_-]{20,64})$/.exec(location.hash || '');
    if (!m) return false;
    history.replaceState(null, '', location.pathname + location.search + '#my');
    linkState = 'busy'; route();
    learner('link', { k: m[1] }).then(function (d) {
      saveMe({ token: d.token, emp_id: d.emp_id, name: d.name, email: d.email, unit: d.unit, title: d.title, job: d.job, verified: d.verified });
      linkState = ''; renderBar(); toast('已從信件連結登入');
      return loadMine().then(route);
    }, function (e) {
      linkState = ''; loginErr = (e && e.message) || '登入連結已失效，請用員工代號與姓名登入';
      if (me) { loginErr = ''; toast('信件連結已失效，沿用目前的登入'); }
      route();
    });
    return true;
  }
  var myErr = '';
  function doCancel(regId) {
    myErr = '';
    learner('cancel', { reg_id: regId }).then(function () { ask = ''; return Promise.all([loadMine(), loadCourses()]); },
      function (e) { ask = ''; myErr = (e && e.message) || '取消失敗'; }).then(route);
  }

  /* ---------- 路由與事件 ---------- */
  function route() {
    var h = location.hash || '';
    if (h.indexOf('#c/') === 0) courseView(decodeURIComponent(h.slice(3)));
    else if (h.indexOf('#my') === 0) myView();
    else listView();
  }
  function loadCourses() {
    return rpc('open_courses').then(function (list) { courses = Array.isArray(list) ? list : []; snapshot(); },
      function (e) { courses = courses || []; $main.innerHTML = '<div class="hc-empty err">課程清單暫時讀不到，請稍後重新整理。（' + esc(e.message) + '）</div>'; throw e; });
  }
  function loadMine() {
    if (!me) { mine = null; return Promise.resolve(); }
    return learner('mine').then(function (d) { mine = d.list || []; }, function () { mine = mine || []; });
  }

  /* ---------- 即時名額：每 15 秒更新，只換掉名額與按鈕，不打斷正在填的表單 ---------- */
  var lastSeats = {};
  function snapshot() { (courses || []).forEach(function (c) { lastSeats[c.course_id] = c.seats_left; }); }
  function liveUpdate() {
    var h = location.hash || '';
    if (h.indexOf('#c/') === 0) {
      var id = decodeURIComponent(h.slice(3)), c = (courses || []).filter(function (x) { return x.course_id === id; })[0], el = document.getElementById('liveq');
      if (c && el) el.outerHTML = sideHtml(c, myReg(c.course_id));
      return;
    }
    if (h.indexOf('#my') === 0) return;
    if (f.view === 'cal') { rerenderKeepFocus(); return; }
    document.querySelectorAll('[data-card]').forEach(function (card) {
      var id = card.getAttribute('data-card'), c = (courses || []).filter(function (x) { return x.course_id === id; })[0];
      if (!c) return;
      var q = card.querySelector('[data-q]'), g = card.querySelector('[data-go]');
      if (q) q.outerHTML = quotaHtml(c);
      if (g) g.innerHTML = goBtn(c);
      card.classList.toggle('flash', !!changed[id]);
    });
  }
  function poll() {
    if (document.hidden || (location.hash || '').indexOf('#my') === 0) return;
    rpc('open_courses').then(function (list) {
      if (!Array.isArray(list)) return;
      var now = Date.now();
      list.forEach(function (c) {
        var o = lastSeats[c.course_id];
        if (o !== undefined && o !== c.seats_left) changed[c.course_id] = { dir: c.seats_left < o ? -1 : 1, at: now };
      });
      Object.keys(changed).forEach(function (k) { if (now - changed[k].at > 90000) delete changed[k]; });
      courses = list; snapshot(); liveUpdate();
    }, function () { /* 下次再試 */ });
  }
  setInterval(poll, 15000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) poll(); });
  function rerenderKeepFocus() {
    var a = document.activeElement, id = a && a.id, pos = a && a.selectionStart;
    route();
    var el = id && document.getElementById(id);
    if (el) { el.focus(); try { if (pos != null) el.setSelectionRange(pos, pos); } catch (e) { /* 忽略 */ } }
  }

  /* ---------- 加到手機主畫面 ---------- */
  var installEvt = null;
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); installEvt = e; if (!location.hash || location.hash === '#') listView(); });
  function installHtml() {
    var standalone = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone;
    var hide = false; try { hide = localStorage.getItem('wcp-pwa-x') === '1'; } catch (e) { /* 忽略 */ }
    var mobile = window.matchMedia && matchMedia('(pointer: coarse)').matches;
    var ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
    if (standalone || hide || !mobile || (!installEvt && !ios)) return '';
    return '<div class="pwa"><span>📱 把報名網站加到手機主畫面，下次一點就開</span><span class="sp"></span>' +
      (installEvt ? '<button type="button" class="pwa-go" data-act="install">加到主畫面</button>' : '<span class="ios">點瀏覽器下方的「分享」，再選「加入主畫面」</span>') +
      '<button type="button" class="pwa-x" data-act="install-x" aria-label="不再顯示">×</button></div>';
  }
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(function () { /* 不影響使用 */ });
  }

  /* ---------- 事件 ---------- */
  function curCourse() { var h = location.hash || ''; return h.indexOf('#c/') === 0 ? (courses || []).filter(function (x) { return x.course_id === decodeURIComponent(h.slice(3)); })[0] : null; }
  window.addEventListener('hashchange', function () {
    regState = {}; ask = ''; myErr = ''; loginErr = '';
    if (takeMailLink()) return;
    route(); window.scrollTo(0, 0);
  });
  document.addEventListener('click', function (ev) {
    var t = ev.target.closest('[data-type],[data-act],[data-f]'); if (!t) return;
    var act = t.getAttribute('data-act'), ff = t.getAttribute('data-f'), v = t.getAttribute('data-v');
    if (t.hasAttribute('data-type')) {
      curType = t.getAttribute('data-type'); f.month = '';
      try { sessionStorage.setItem('wcp-type', curType); } catch (e) { /* 忽略 */ }
      keepF(); listView();
    } else if (ff === 'month') { f.month = v; keepF(); listView(); }
    else if (ff === 'view') { f.view = v; keepF(); listView(); }
    else if (ff === 'cm') {
      var base = calMonth(courses ? filtered() : []), y = +base.slice(0, 4), mo = +base.slice(5, 7) - 1 + (+v);
      if (v === '0') { f.cm = todayYmd().slice(0, 7); } else { var d = new Date(y, mo, 1); f.cm = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); }
      f.month = ''; keepF(); listView();
    }
    else if (ff === 'clear') { f.month = ''; f.cert = ''; f.open = false; f.q = ''; keepF(); listView(); }
    else if (act === 'cap-new') newCaptcha();
    else if (act === 'logout') { saveMe(null); mine = null; regState = {}; cap = null; renderBar(); route(); newCaptcha(); }
    else if (act === 'go-login') { if (location.hash !== '#my') location.hash = '#my'; else route(); }
    else if (act === 'ask-cancel') { ask = t.getAttribute('data-reg'); myView(); }
    else if (act === 'no-cancel') { ask = ''; myView(); }
    else if (act === 'do-cancel') { t.disabled = true; t.textContent = '取消中…'; doCancel(t.getAttribute('data-reg')); }
    else if (act === 'to-reg') {
      ev.preventDefault(); var r = document.getElementById('reg');
      if (r) { r.scrollIntoView({ behavior: 'smooth', block: 'start' }); var inp = r.querySelector('input'); if (inp) setTimeout(function () { inp.focus({ preventScroll: true }); }, 400); }
    }
    else if (act === 'ics-course') { var c = curCourse(); if (c) download(c.course_id + '.ics', buildIcs(c.course_id, c.title, c.venue, c.sessions, siteUrl('#c/' + c.course_id)), 'text/calendar'); }
    else if (act === 'ics-reg') {
      var r2 = (mine || []).filter(function (x) { return x.reg_id === t.getAttribute('data-reg'); })[0];
      if (r2) download(r2.course_id + '.ics', buildIcs(r2.reg_id, r2.title, r2.venue, r2.sessions, siteUrl('#my')), 'text/calendar');
    }
    else if (act === 'copy-link') {
      var c2 = curCourse(); if (!c2) return;
      var url = siteUrl('#c/' + encodeURIComponent(c2.course_id));
      (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(function () { toast('已複製課程連結'); },
        function () { window.prompt('請複製這個連結', url); });
    }
    else if (act === 'mail-share') {
      var c3 = curCourse(); if (!c3) return;
      var ss = c3.sessions || [], when = ss.map(function (x) { return dayText(x.date) + (x.start_time ? ' ' + x.start_time + '–' + x.end_time : ''); }).join('、');
      var body = '推薦一門師資培育中心的課程給你：\n\n' + c3.title + '\n時間：' + (when || '待公告') + '\n地點：' + (c3.venue || MODE_TEXT[c3.mode] || '待公告') +
        (certText(c3) ? '\n認證：' + certText(c3) : '') + '\n\n報名：' + siteUrl('#c/' + encodeURIComponent(c3.course_id));
      location.href = 'mailto:?subject=' + encodeURIComponent('【課程推薦】' + c3.title) + '&body=' + encodeURIComponent(body);
    }
    else if (act === 'install' && installEvt) { installEvt.prompt(); installEvt.userChoice.then(function () { installEvt = null; listView(); }); }
    else if (act === 'install-x') { try { localStorage.setItem('wcp-pwa-x', '1'); } catch (e) { /* 忽略 */ } listView(); }
  });
  document.addEventListener('change', function (ev) {
    if (ev.target.id === 'fcert') { f.cert = ev.target.value; keepF(); listView(); }
    else if (ev.target.id === 'fopen') { f.open = ev.target.checked; keepF(); listView(); }
  });
  // 關鍵字搜尋：中文輸入法組字中不重畫
  var composing = false;
  document.addEventListener('compositionstart', function (e) { if (e.target.id === 'fq') composing = true; });
  document.addEventListener('compositionend', function (e) { if (e.target.id === 'fq') { composing = false; f.q = e.target.value; keepF(); rerenderKeepFocus(); } });
  document.addEventListener('input', function (e) { if (e.target.id === 'fq' && !composing && !e.isComposing) { f.q = e.target.value; keepF(); rerenderKeepFocus(); } });
  document.addEventListener('submit', function (ev) {
    if (ev.target.id === 'loginForm') { ev.preventDefault(); doLogin(ev.target); }
    else if (ev.target.id === 'regForm') { ev.preventDefault(); doRegister(ev.target); }
  });

  renderBar();
  if (!CFG.url || !CFG.key) {
    $main.innerHTML = '<div class="hc-empty err">網站設定尚未完成（缺少連線設定），請聯絡承辦人。</div>';
    return;
  }
  var viaLink = takeMailLink();
  if (!viaLink) route();
  Promise.all([loadCourses(), viaLink ? Promise.resolve() : loadMine()]).then(function () { if (!linkState) route(); }, function () { /* 錯誤已顯示 */ });
})();
