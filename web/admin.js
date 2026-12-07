// 工作坊課程平台：承辦人總控台（登入、課程列表、開課與編輯、報名名單）
// 登入用 Supabase 帳號（Auth REST）；資料一律經資料庫的 admin_ 函式（函式內檢查承辦人身分）。
(function () {
  'use strict';
  var CFG = window.APP_CONFIG || {};
  var $main = document.getElementById('main'), $bar = document.getElementById('barright');
  var TYPES = { lecture: '面授課程', online: '線上課程', workshop: '工作坊' };
  var MODES = { onsite: '實體', online: '線上直播', async: '線上自學', hybrid: '混合' };
  var STATUS = { draft: '草稿', open: '報名中', closed: '已截止', running: '進行中', done: '已結束', cancelled: '已取消' };
  var REG_STATUS = { registered: '已報名', waitlisted: '候補中', pending: '待審核', cancelled: '已取消' };
  var CERT_ITEMS = { teaching: ['教學技巧(基礎)', '課程設計(基礎)', '輔導技巧', 'AI應用類課程', '教學技巧', '教學能力提升-其他'],
    general: ['01.病人安全', '02.醫療品質', '04.醫學倫理', '05.醫事法規', '06.感染管制', '09.資訊素養', '10.因應醫療環境變化概念課程'] };
  var WD = ['日', '一', '二', '三', '四', '五', '六'];
  var session = null, me = null, courses = null, cur = null, st = { filter: 'all', tab: 'regs', regFilter: 'active', q: '', ask: '', msg: '', err: '', open: {} };
  var mail = { ov: null, fn: null, log: null, more: false, f: { kind: '', status: '', course_id: '' }, kind: 'reg_ok', pv: null, busy: '', note: '', noteErr: '' };
  try { session = JSON.parse(localStorage.getItem('wcp-admin') || 'null'); } catch (e) { session = null; }

  /* ---------- 工具 ---------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function tp(iso) {
    if (!iso) return null;
    var d = new Date(iso); if (isNaN(d)) return null;
    var p = {};
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
      .formatToParts(d).forEach(function (x) { p[x.type] = x.value; });
    var hh = p.hour === '24' ? '00' : p.hour;
    return { ymd: p.year + '-' + p.month + '-' + p.day, m: +p.month, d: +p.day, hm: hh + ':' + p.minute, local: p.year + '-' + p.month + '-' + p.day + 'T' + hh + ':' + p.minute };
  }
  function dayText(ymd) {
    var p = String(ymd || '').split('-');
    return p.length === 3 ? (+p[1]) + '/' + (+p[2]) + '（' + WD[new Date(+p[0], +p[1] - 1, +p[2]).getDay()] + '）' : '日期待定';
  }
  function hm(t) { return String(t || '').slice(0, 5); }
  function saveSession(s) {
    session = s;
    try { if (s) localStorage.setItem('wcp-admin', JSON.stringify(s)); else localStorage.removeItem('wcp-admin'); } catch (e) { /* 只在本次有效 */ }
  }
  function authFetch(path, body, method, token) {
    var h = { apikey: CFG.key, 'Content-Type': 'application/json' };
    if (token) h.Authorization = 'Bearer ' + token;
    return fetch(CFG.url + '/auth/v1/' + path, { method: method || 'POST', headers: h, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (d) {
          if (!r.ok) throw new Error(authMsg(d));
          return d;
        });
      });
  }
  function authMsg(d) {
    var m = (d && (d.msg || d.error_description || d.message || d.error)) || '';
    if (/invalid login|invalid_grant/i.test(m)) return '信箱或密碼不正確';
    if (/not confirmed/i.test(m)) return '信箱尚未確認，請先到院內信箱點確認連結';
    if (/already registered|already exists/i.test(m)) return '這個信箱已經建立過帳號，請直接登入或用「忘記密碼」';
    if (/at least|weak|short/i.test(m)) return '密碼太簡單，請至少 10 個字元並混合英數字';
    if (/rate limit|too many/i.test(m)) return '嘗試次數太多，請稍後再試';
    return m || '操作失敗，請稍後再試';
  }
  function keep(d) { saveSession({ access_token: d.access_token, refresh_token: d.refresh_token, expires_at: Date.now() + (d.expires_in || 3600) * 1000 }); }
  function token() {
    if (!session) return Promise.reject(new Error('請先登入'));
    if (session.expires_at - Date.now() > 60000) return Promise.resolve(session.access_token);
    return authFetch('token?grant_type=refresh_token', { refresh_token: session.refresh_token })
      .then(function (d) { keep(d); return d.access_token; }, function (e) { saveSession(null); me = null; throw new Error('登入已逾時，請重新登入'); });
  }
  function rpc(fn, args) {
    return token().then(function (t) {
      return fetch(CFG.url + '/rest/v1/rpc/' + fn, { method: 'POST', headers: { apikey: CFG.key, Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' },
        body: JSON.stringify(args || {}) });
    }).then(function (r) {
      return r.json().catch(function () { return null; }).then(function (d) {
        if (!r.ok) throw new Error((d && d.message) || ('伺服器回應 ' + r.status));
        return d;
      });
    });
  }
  // 呼叫後台函式 mail（寄信設定：連結院內信箱、預覽、測試信）
  function fnCall(body) {
    return token().then(function (t) {
      return fetch(CFG.url + '/functions/v1/mail', { method: 'POST', headers: { apikey: CFG.key, Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' },
        body: JSON.stringify(body) });
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (!r.ok && !('ok' in d)) throw new Error('寄信服務回應 ' + r.status + '，請稍後再試');
        return d;
      });
    });
  }
  function redirectUrl() { return location.origin + location.pathname; }

  /* ---------- 登入、建立帳號、忘記密碼、設定新密碼 ---------- */
  var authView = 'login', authErr = '', authNote = '';
  function authHtml() {
    var form;
    if (authView === 'signup') {
      form = '<h1 class="hc-title">建立承辦人帳號</h1><p class="muted">第一次使用請用院內信箱建立帳號。系統會寄確認信到院內信箱，點信中的連結後即可登入。只有承辦人清單內的信箱有總控台權限。</p>' +
        '<form class="form one" id="signupForm"><label>院內信箱<input name="email" type="email" required autocomplete="username" value="103620@tool.caaumed.org.tw"></label>' +
        '<label>設定密碼<small>至少 10 個字元，混合英文與數字</small><input name="pw" type="password" required minlength="10" autocomplete="new-password"></label>' +
        '<label>再輸入一次<input name="pw2" type="password" required minlength="10" autocomplete="new-password"></label>' +
        '<button class="btn primary" type="submit">建立帳號並寄確認信</button></form>';
    } else if (authView === 'forgot') {
      form = '<h1 class="hc-title">忘記密碼</h1><p class="muted">輸入院內信箱，系統會寄一封重設密碼的信。</p>' +
        '<form class="form one" id="forgotForm"><label>院內信箱<input name="email" type="email" required autocomplete="username" value="103620@tool.caaumed.org.tw"></label>' +
        '<button class="btn primary" type="submit">寄送重設密碼信</button></form>';
    } else if (authView === 'newpw') {
      form = '<h1 class="hc-title">設定新密碼</h1>' +
        '<form class="form one" id="newpwForm"><label>新密碼<small>至少 10 個字元，混合英文與數字</small><input name="pw" type="password" required minlength="10" autocomplete="new-password"></label>' +
        '<label>再輸入一次<input name="pw2" type="password" required minlength="10" autocomplete="new-password"></label>' +
        '<button class="btn primary" type="submit">儲存新密碼</button></form>';
    } else {
      form = '<h1 class="hc-title">承辦人登入</h1>' +
        '<form class="form one" id="loginForm"><label>院內信箱<input name="email" type="email" required autocomplete="username" value="103620@tool.caaumed.org.tw"></label>' +
        '<label>密碼<input name="pw" type="password" required autocomplete="current-password"></label>' +
        '<button class="btn primary" type="submit">登入</button></form>';
    }
    var links = authView === 'login'
      ? '<button type="button" class="link" data-act="auth" data-v="signup">第一次使用：建立帳號</button><button type="button" class="link" data-act="auth" data-v="forgot">忘記密碼</button>'
      : authView === 'newpw' ? '' : '<button type="button" class="link" data-act="auth" data-v="login">‹ 回到登入</button>';
    return '<section class="panel auth">' + form +
      (authErr ? '<div class="err" role="alert">' + esc(authErr) + '</div>' : '') +
      (authNote ? '<div class="okmsg" role="status">' + esc(authNote) + '</div>' : '') +
      '<div class="auth-links">' + links + '</div></section>';
  }
  function submitAuth(form) {
    var f = new FormData(form), email = String(f.get('email') || '').trim().toLowerCase(), pw = String(f.get('pw') || '');
    authErr = ''; authNote = '';
    var btn = form.querySelector('button[type=submit]'); btn.disabled = true; btn.textContent = '處理中…';
    var p;
    if (form.id === 'loginForm') {
      p = authFetch('token?grant_type=password', { email: email, password: pw }).then(function (d) { keep(d); return boot(); });
    } else if (form.id === 'signupForm') {
      if (pw !== f.get('pw2')) { authErr = '兩次輸入的密碼不一樣'; render(); return; }
      p = authFetch('signup?redirect_to=' + encodeURIComponent(redirectUrl()), { email: email, password: pw })
        .then(function () { authView = 'login'; authNote = '確認信已寄到 ' + email + '。請到院內信箱點信中的連結（也看一下垃圾郵件匣），回來後即可登入。'; });
    } else if (form.id === 'forgotForm') {
      p = authFetch('recover?redirect_to=' + encodeURIComponent(redirectUrl()), { email: email })
        .then(function () { authView = 'login'; authNote = '若此信箱已建立帳號，重設密碼信已寄出，請到院內信箱點信中的連結。'; });
    } else if (form.id === 'newpwForm') {
      if (pw !== f.get('pw2')) { authErr = '兩次輸入的密碼不一樣'; render(); return; }
      p = token().then(function (t) { return authFetch('user', { password: pw }, 'PUT', t); })
        .then(function () { authView = 'login'; authNote = '新密碼已儲存。'; return boot(); });
    }
    p.then(render, function (e) { authErr = e.message; render(); });
  }
  // 信中連結回來時，網址的 # 後面帶著登入資訊（確認信箱或重設密碼）
  function takeLinkTokens() {
    var h = location.hash.replace(/^#/, '');
    if (h.indexOf('mail') === 0) return; // 連結院內信箱後回來的網址，交給寄信設定頁處理
    if (h.indexOf('access_token=') < 0 && h.indexOf('error=') < 0) return;
    var q = {}; h.split('&').forEach(function (kv) { var i = kv.indexOf('='); if (i > 0) q[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1).replace(/\+/g, ' ')); });
    history.replaceState(null, '', location.pathname);
    if (q.error) { authErr = q.error_description || '連結已失效，請重新申請'; return; }
    keep({ access_token: q.access_token, refresh_token: q.refresh_token, expires_in: +q.expires_in || 3600 });
    if (q.type === 'recovery') authView = 'newpw';
    else if (q.type === 'signup') authNote = '信箱已確認。';
  }

  /* ---------- 上方列 ---------- */
  function renderBar() {
    $bar.innerHTML = me && me.is_admin
      ? '<nav class="bar-nav"><a href="#"' + (/^#(mail)/.test(location.hash) ? '' : ' class="on"') + '>課程</a><a href="#mail"' + (/^#mail/.test(location.hash) ? ' class="on"' : '') + '>寄信設定' +
        (mail.ov && (mail.ov.token_error || +mail.ov.failed) ? '<i class="dot" aria-label="需要處理"></i>' : '') + '</a></nav>' +
        '<a class="bar-link" href="index.html" target="_blank" rel="noopener">學員報名頁 ↗</a><span class="who">' + esc(me.name || me.email) + '</span><button type="button" class="bar-btn" data-act="logout">登出</button>'
      : session ? '<button type="button" class="bar-btn" data-act="logout">登出</button>' : '';
  }

  /* ---------- 課程列表 ---------- */
  var FILTERS = [['all', '全部'], ['draft', '草稿'], ['open', '報名中'], ['closed', '已截止'], ['running', '進行中'], ['done', '已結束']];
  function calHtml(ymd) {
    var p = String(ymd || '').split('-');
    if (p.length !== 3) return '<div class="hc-cal sm"><div class="m">日期</div><div class="d" style="font-size:18px;padding:8px 0">待定</div><div class="w">&nbsp;</div></div>';
    return '<div class="hc-cal sm"><div class="m">' + (+p[1]) + ' 月</div><div class="d">' + (+p[2]) + '</div><div class="w">週' + WD[new Date(+p[0], +p[1] - 1, +p[2]).getDay()] + '</div></div>';
  }
  function stChip(s) { return '<span class="cst ' + esc(s) + '">' + esc(STATUS[s] || s) + '</span>'; }
  function listView() {
    if (!courses) { $main.innerHTML = '<div class="hc-empty">載入中…</div>'; return; }
    var cnt = function (k) { return k === 'all' ? courses.length : courses.filter(function (c) { return c.status === k; }).length; };
    var open = courses.filter(function (c) { return c.status === 'open'; });
    var regs = open.reduce(function (n, c) { return n + (+c.reg_count || 0); }, 0);
    var list = courses.filter(function (c) { return st.filter === 'all' || c.status === st.filter; });
    $main.innerHTML = mailBanner() + '<div class="adm-head"><h1 class="hc-title">課程</h1><span class="sp"></span><button type="button" class="btn primary" data-act="new">＋ 開新課程</button></div>' +
      '<div class="kpis"><div class="kp"><div class="l">報名中課程</div><b>' + open.length + '</b><small>門</small></div>' +
        '<div class="kp"><div class="l">報名中課程的報名人數</div><b>' + regs + '</b><small>人</small></div>' +
        '<div class="kp"><div class="l">草稿</div><b>' + cnt('draft') + '</b><small>門</small></div></div>' +
      '<div class="fpills">' + FILTERS.map(function (f) {
        return '<button type="button" class="fp' + (st.filter === f[0] ? ' on' : '') + '" data-act="filter" data-v="' + f[0] + '">' + f[1] + ' <b>' + cnt(f[0]) + '</b></button>';
      }).join('') + '</div>' +
      (list.length ? '<div class="clist">' + list.map(function (c) {
        return '<a class="crow" href="#c/' + encodeURIComponent(c.course_id) + '">' + calHtml(c.first_date) +
          '<div class="cmain"><div class="cmeta">' + stChip(c.status) + '<span class="cid">' + esc(c.course_id) + '</span><span>' + esc(TYPES[c.course_type] || '') + '</span>' +
            (+c.session_count > 1 ? '<span>共 ' + c.session_count + ' 次</span>' : '') + '</div>' +
          '<div class="cname">' + esc(c.title) + '</div></div>' +
          '<div class="cnum"><b>' + esc(c.reg_count) + '</b><small> / ' + esc(c.capacity) + '</small><div class="l">報名人數' + (+c.wait_count ? '．候補 ' + c.wait_count : '') + '</div></div></a>';
      }).join('') + '</div>' : '<div class="hc-empty">沒有' + (st.filter === 'all' ? '' : esc(STATUS[st.filter])) + '課程</div>');
  }

  /* ---------- 單一課程 ---------- */
  function headHtml(c) {
    var ss = c.sessions || [], s0 = ss[0] || {}, close = tp(c.reg_close_at);
    var f = function (k, cls, main, sub) { return '<div class="hf ' + cls + '"><div class="k">' + k + '</div><div class="v">' + main + '</div>' + (sub ? '<div class="s">' + sub + '</div>' : '') + '</div>'; };
    return '<div class="chead">' + calHtml(s0.date) + '<div class="ch-main"><div class="cmeta">' + stChip(c.status) + '<span class="cid">' + esc(c.course_id) + '</span><span>' + esc(TYPES[c.course_type] || '') + '</span></div>' +
      '<h1 class="cname big">' + esc(c.title) + '</h1>' +
      '<div class="hfs">' +
        f('日期', 'f1', ss.length ? esc(dayText(s0.date)) : '待定', ss.length > 1 ? '共 ' + ss.length + ' 次' : '') +
        f('時間', 'f2', s0.start_time ? esc(hm(s0.start_time) + '–' + hm(s0.end_time)) : '待定', '') +
        f('地點', 'f3', esc(s0.venue || c.venue || MODES[c.mode] || '待定'), '') +
        f('報名截止', 'f4', close ? close.m + '/' + close.d + ' ' + close.hm : '未設定', '') +
        f('課程認證', 'f5', esc(c.cert_item || '未設定'), c.cert_hours ? Number(c.cert_hours) + ' 小時' : '') +
      '</div></div></div>';
  }
  function actionsHtml(c) {
    var b = function (v, t, cls) { return '<button type="button" class="btn ' + (cls || '') + '" data-act="ask-status" data-v="' + v + '">' + t + '</button>'; };
    var out = '';
    if (c.status === 'draft') out = b('open', '發布（開放報名）', 'primary');
    else if (c.status === 'open') out = b('closed', '停止報名');
    else if (c.status === 'closed') out = b('open', '重新開放報名') + b('running', '標示為進行中');
    else if (c.status === 'running') out = b('done', '結案');
    if (c.status === 'open' || c.status === 'closed') out += b('draft', '改回草稿', 'ghost');
    var ask = '';
    if (st.ask && st.ask.indexOf('status:') === 0) {
      var v = st.ask.slice(7), txt = { open: '發布後學員就能在報名頁看到並報名。確定發布？', closed: '停止後學員不能再報名，已報名的不受影響。確定停止？',
        running: '標示為進行中後不會再開放報名。確定？', done: '結案後課程列為已結束。確定結案？', draft: '改回草稿後報名頁不再顯示這門課（已有人報名時不能改）。確定？' }[v];
      ask = '<div class="ask" role="alert">' + esc(txt) + '<span class="sp"></span><button type="button" class="btn" data-act="no">取消</button>' +
        '<button type="button" class="btn primary" data-act="do-status" data-v="' + v + '">確定</button></div>';
    }
    return '<div class="cact">' + out + '</div>' + ask;
  }
  function courseView(id) {
    if (!cur || cur.course_id !== id) { $main.innerHTML = '<a class="back" href="#">‹ 回課程列表</a><div class="hc-empty">載入中…</div>'; return; }
    var c = cur;
    var tabs = '<div class="ctabs"><button type="button" class="ct' + (st.tab === 'regs' ? ' on' : '') + '" data-act="tab" data-v="regs">報名名單 <b>' +
      c.registrations.filter(function (r) { return r.status !== 'cancelled'; }).length + '</b></button>' +
      '<button type="button" class="ct' + (st.tab === 'edit' ? ' on' : '') + '" data-act="tab" data-v="edit">課程設定</button></div>';
    $main.innerHTML = '<a class="back" href="#">‹ 回課程列表</a>' + mailBanner() + headHtml(c) + actionsHtml(c) + msgHtml() + tabs +
      (st.tab === 'edit' ? editorHtml(c) : regsHtml(c));
  }
  function msgHtml() {
    return (st.err ? '<div class="err" role="alert">' + esc(st.err) + '</div>' : '') + (st.msg ? '<div class="okmsg" role="status">' + esc(st.msg) + '</div>' : '');
  }

  /* ---------- 報名名單 ---------- */
  function regsHtml(c) {
    var all = c.registrations || [];
    var by = function (s) { return all.filter(function (r) { return r.status === s; }).length; };
    var q = st.q.trim().toLowerCase();
    var rows = all.filter(function (r) {
      if (st.regFilter === 'active' && r.status === 'cancelled') return false;
      if (st.regFilter !== 'active' && st.regFilter !== 'all' && r.status !== st.regFilter) return false;
      return !q || [r.name, r.emp_id, r.unit, r.email].join(' ').toLowerCase().indexOf(q) >= 0;
    });
    var sname = {}; (c.sessions || []).forEach(function (s, i) { sname[s.session_id] = (c.sessions.length > 1 ? '第' + (i + 1) + '次' : ''); });
    var F = [['active', '有效', by('registered') + by('waitlisted') + by('pending')], ['registered', '已報名', by('registered')], ['waitlisted', '候補', by('waitlisted')], ['cancelled', '已取消', by('cancelled')]];
    return '<section class="panel">' +
      '<div class="rtools"><div class="fpills">' + F.map(function (f) {
        return '<button type="button" class="fp' + (st.regFilter === f[0] ? ' on' : '') + '" data-act="rfilter" data-v="' + f[0] + '">' + f[1] + ' <b>' + f[2] + '</b></button>';
      }).join('') + '</div><span class="sp"></span>' +
      '<input type="search" id="rq" placeholder="搜尋姓名、代號、單位、信箱" value="' + esc(st.q) + '" aria-label="搜尋報名名單">' +
      '<button type="button" class="btn" data-act="csv"' + (all.length ? '' : ' disabled') + '>匯出 CSV</button></div>' +
      (rows.length ? '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>#</th><th>姓名</th><th>員工代號</th><th>單位</th><th>信箱</th><th>狀態</th><th>報名時間</th>' +
        ((c.sessions || []).length > 1 ? '<th>單元</th>' : '') + '<th>通知信</th><th></th></tr></thead><tbody>' + rows.map(function (r, i) {
          var t = tp(r.created_at), asking = st.ask === 'cancel:' + r.reg_id, ncol = (c.sessions || []).length > 1 ? 9 : 8;
          return '<tr class="' + esc(r.status) + '"><td>' + (i + 1) + '</td><td><b>' + esc(r.name) + '</b>' + (r.in_staff ? '' : ' <span class="tag warn" title="全院名冊中查不到這個員工代號">名冊外</span>') + '</td>' +
            '<td>' + esc(r.emp_id) + '</td><td>' + esc(r.unit) + '</td><td class="mail">' + esc(r.email) + (r.alt_email ? '<br><small>' + esc(r.alt_email) + '</small>' : '') + '</td>' +
            '<td><span class="st ' + esc(r.status) + '">' + esc(REG_STATUS[r.status]) + (r.status === 'waitlisted' && r.waitlist_no ? ' ' + r.waitlist_no : '') + '</span></td>' +
            '<td>' + (t ? t.m + '/' + t.d + ' ' + t.hm : '') + '</td>' +
            ((c.sessions || []).length > 1 ? '<td>' + esc((r.session_ids || []).map(function (s) { return sname[s] || s; }).join('、')) + '</td>' : '') +
            '<td>' + regMailsCell(r) + '</td>' +
            '<td>' + (r.status === 'cancelled' ? '<small class="muted">' + esc(r.cancel_reason) + '</small>'
              : asking ? '<span class="ask-inline">確定取消？<button type="button" class="btn sm" data-act="no">不要</button><button type="button" class="btn sm danger" data-act="do-cancel" data-v="' + esc(r.reg_id) + '">取消報名</button></span>'
              : '<button type="button" class="btn sm ghost" data-act="ask-cancel" data-v="' + esc(r.reg_id) + '">代為取消</button>') + '</td></tr>' +
            regMailsRow(r, ncol) +
            (r.needs ? '<tr class="needs"><td></td><td colspan="' + ncol + '">特殊需求：' + esc(r.needs) + '</td></tr>' : '');
        }).join('') + '</tbody></table></div>' : '<div class="hc-empty">' + (all.length ? '沒有符合條件的報名' : '還沒有人報名') + '</div>') +
      '</section>';
  }
  function exportCsv(c) {
    var head = ['報名編號', '姓名', '員工代號', '單位', '職類', '院內信箱', '個人信箱', '狀態', '候補序號', '報名時間', '單元', '特殊需求', '取消原因', '在名冊中'];
    var sname = {}; (c.sessions || []).forEach(function (s) { sname[s.session_id] = (s.date || '') + ' ' + (s.title || ''); });
    var lines = [head].concat((c.registrations || []).map(function (r) {
      var t = tp(r.created_at);
      return [r.reg_id, r.name, r.emp_id, r.unit, r.job_category, r.email, r.alt_email, REG_STATUS[r.status], r.waitlist_no || '', t ? t.ymd + ' ' + t.hm : '',
        (r.session_ids || []).map(function (s) { return sname[s] || s; }).join('；'), r.needs, r.cancel_reason, r.in_staff ? '是' : '否'];
    })).map(function (row) {
      return row.map(function (v) {
        var s = String(v == null ? '' : v);
        if (/^[=+\-@]/.test(s)) s = "'" + s; // 避免試算表把內容當公式
        return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      }).join(',');
    });
    var blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = c.course_id + '-報名名單.csv';
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  /* ---------- 課程設定（新增／編輯） ---------- */
  var draft = null; // 編輯中的場次清單
  function editorHtml(c) {
    c = c || { title: '', course_type: 'workshop', mode: 'onsite', capacity: 40, waitlist_on: true, cert_category: '', sessions: [] };
    if (!draft || draft.cid !== (c.course_id || '')) {
      draft = { cid: c.course_id || '', sessions: (c.sessions && c.sessions.length ? c.sessions : [{}]).map(function (s) {
        return { session_id: s.session_id || '', title: s.title || '', date: s.date || '', start_time: hm(s.start_time), end_time: hm(s.end_time), hours: s.hours == null ? '' : s.hours, venue: s.venue || '' };
      }), lecturers: (c.lecturers || []).map(function (l) { return { name: l.name || '', title: l.title || '', bio: l.bio || '' }; }) };
    }
    // 重畫表單（新增／刪除／移動場次）時，沿用畫面上已填但尚未儲存的內容
    var v = Object.assign({}, c, draft.f || {});
    var ro = draft.f ? { local: draft.f.reg_open_at } : tp(c.reg_open_at), rc = draft.f ? { local: draft.f.reg_close_at } : tp(c.reg_close_at);
    c = v;
    var opt = function (map, v) { return Object.keys(map).map(function (k) { return '<option value="' + k + '"' + (k === v ? ' selected' : '') + '>' + map[k] + '</option>'; }).join(''); };
    var items = (CERT_ITEMS.teaching.concat(CERT_ITEMS.general)).map(function (x) { return '<option value="' + esc(x) + '">'; }).join('');
    return '<section class="panel"><form class="form" id="courseForm">' +
      '<label class="wide">課程名稱<input name="title" required maxlength="120" value="' + esc(c.title) + '"></label>' +
      '<label>課程類型<select name="course_type">' + opt(TYPES, c.course_type) + '</select></label>' +
      '<label>上課形式<select name="mode">' + opt(MODES, c.mode) + '</select></label>' +
      '<label>名額<input name="capacity" type="number" min="0" max="2000" required value="' + esc(c.capacity) + '"></label>' +
      '<label class="chk2"><input type="checkbox" name="waitlist_on"' + (c.waitlist_on ? ' checked' : '') + '> 額滿後開放候補</label>' +
      '<label>開放報名<small>空白＝發布後立即開放</small><input name="reg_open_at" type="datetime-local" value="' + (ro ? ro.local : '') + '"></label>' +
      '<label>報名截止<input name="reg_close_at" type="datetime-local" value="' + (rc ? rc.local : '') + '"></label>' +
      '<label class="wide">地點<small>各場次沒填地點時用這裡</small><input name="venue" maxlength="120" value="' + esc(c.venue || '') + '"></label>' +
      '<label class="wide">線上會議連結<small>只給已報名者，不會出現在公開報名頁</small><input name="online_url" maxlength="500" value="' + esc(c.online_url || '') + '"></label>' +
      '<label class="wide">課程說明<textarea name="description" rows="3" maxlength="2000">' + esc(c.description || '') + '</textarea></label>' +
      '<label>認證類別<select name="cert_category"><option value="">未設定</option>' + opt({ teaching: '教學能力提升', general: '一般醫學' }, c.cert_category) + '</select></label>' +
      '<label>認證項目<small>與教學系統的課程類別名稱一致</small><input name="cert_item" list="certItems" maxlength="60" value="' + esc(c.cert_item || '') + '"><datalist id="certItems">' + items + '</datalist></label>' +
      '<label>認證時數<small>空白＝各場次時數合計</small><input name="cert_hours" type="number" min="0" step="0.5" value="' + esc(c.cert_hours == null ? '' : c.cert_hours) + '"></label>' +
      '<label>教學系統課號<small>選填，日後時數回傳認證系統時對應用</small><input name="elearning_course_no" maxlength="40" value="' + esc(c.elearning_course_no || '') + '"></label>' +
      '<fieldset class="wide sessions"><legend>場次</legend>' + draft.sessions.map(function (s, i) {
        return '<div class="srow" data-i="' + i + '"><span class="sno">' + (i + 1) + '</span>' +
          '<label>日期<input type="date" data-f="date" value="' + esc(s.date) + '"></label>' +
          '<label>開始<input type="time" data-f="start_time" value="' + esc(s.start_time) + '"></label>' +
          '<label>結束<input type="time" data-f="end_time" value="' + esc(s.end_time) + '"></label>' +
          '<label>時數<input type="number" min="0" step="0.5" data-f="hours" value="' + esc(s.hours) + '"></label>' +
          '<label class="grow">單元名稱<small>選填</small><input data-f="title" maxlength="80" value="' + esc(s.title) + '"></label>' +
          '<label class="grow">地點<small>選填</small><input data-f="venue" maxlength="120" value="' + esc(s.venue) + '"></label>' +
          '<span class="sbtn">' + (i > 0 ? '<button type="button" class="btn sm ghost" data-act="s-up" data-v="' + i + '" aria-label="上移">↑</button>' : '') +
            (draft.sessions.length > 1 ? '<button type="button" class="btn sm ghost" data-act="s-del" data-v="' + i + '">刪除</button>' : '') + '</span></div>';
      }).join('') + '<button type="button" class="btn" data-act="s-add">＋ 新增場次</button></fieldset>' +
      '<fieldset class="wide sessions"><legend>講師<small>（選填，顯示在學員課程頁；只放文字，不放照片）</small></legend>' + draft.lecturers.map(function (l, i) {
        return '<div class="srow lrow" data-l="' + i + '"><span class="sno">' + (i + 1) + '</span>' +
          '<label>姓名<input data-lf="name" maxlength="40" value="' + esc(l.name) + '"></label>' +
          '<label class="grow">職稱<small>例：內科部 主治醫師</small><input data-lf="title" maxlength="80" value="' + esc(l.title) + '"></label>' +
          '<label class="grow wide2">簡介<small>選填，一兩句即可</small><textarea data-lf="bio" rows="2" maxlength="500">' + esc(l.bio) + '</textarea></label>' +
          '<span class="sbtn"><button type="button" class="btn sm ghost" data-act="l-del" data-v="' + i + '">刪除</button></span></div>';
      }).join('') + (draft.lecturers.length < 10 ? '<button type="button" class="btn" data-act="l-add">＋ 新增講師</button>' : '') + '</fieldset>' +
      '<div class="wide"><button class="btn primary" type="submit">' + (c.course_id ? '儲存設定' : '建立草稿') + '</button>' +
        (c.course_id ? '' : ' <a class="btn ghost" href="#">取消</a>') + '</div>' +
      '</form></section>';
  }
  function readSessions() {
    var form = document.getElementById('courseForm');
    if (form) {
      draft.f = {};
      new FormData(form).forEach(function (val, k) { draft.f[k] = val; });
      draft.f.waitlist_on = !!form.querySelector('[name=waitlist_on]').checked;
    }
    document.querySelectorAll('.lrow').forEach(function (row) {
      var l = draft.lecturers[+row.getAttribute('data-l')];
      row.querySelectorAll('[data-lf]').forEach(function (inp) { l[inp.getAttribute('data-lf')] = inp.value; });
    });
    document.querySelectorAll('.srow[data-i]').forEach(function (row) {
      var s = draft.sessions[+row.getAttribute('data-i')];
      row.querySelectorAll('[data-f]').forEach(function (inp) { s[inp.getAttribute('data-f')] = inp.value; });
    });
  }
  function toIso(local) { return local ? local + ':00+08:00' : ''; }
  function saveCourse(form) {
    readSessions();
    var f = new FormData(form);
    var p = { course_id: draft.cid || null, title: f.get('title'), course_type: f.get('course_type'), mode: f.get('mode'), capacity: f.get('capacity'),
      waitlist_on: !!f.get('waitlist_on'), reg_open_at: toIso(f.get('reg_open_at')), reg_close_at: toIso(f.get('reg_close_at')),
      venue: f.get('venue'), online_url: f.get('online_url'), description: f.get('description'), cert_category: f.get('cert_category'),
      cert_item: f.get('cert_item'), cert_hours: f.get('cert_hours'), elearning_course_no: f.get('elearning_course_no'),
      sessions: draft.sessions.filter(function (s) { return s.session_id || s.date || s.title; }),
      lecturers: draft.lecturers.filter(function (l) { return String(l.name || '').trim(); }) };
    var btn = form.querySelector('button[type=submit]'); btn.disabled = true; btn.textContent = '儲存中…';
    st.err = ''; st.msg = '';
    rpc('admin_save_course', { p: p }).then(function (d) {
      draft = null; st.msg = '已儲存'; st.tab = 'edit';
      courses = null;
      if (location.hash !== '#c/' + d.course_id) { location.hash = '#c/' + d.course_id; return; }
      return loadCourse(d.course_id);
    }, function (e) { st.err = e.message; btn.disabled = false; btn.textContent = '儲存'; render(); window.scrollTo(0, 0); });
  }

  /* ---------- 寄信設定 ---------- */
  var KIND = { reg_ok: '報名成功', waitlist: '候補登記', promoted: '候補轉正取', cancelled: '取消報名', test: '測試信' };
  var MST = { queued: '等待寄出', sending: '寄送中', sent: '已寄出', failed: '寄送失敗', held: '未寄出', skipped: '不需寄出' };
  function whenText(iso) {
    var t = tp(iso); if (!t) return '';
    var today = tp(new Date().toISOString());
    return (t.ymd === today.ymd ? '今天 ' : t.m + '/' + t.d + ' ') + t.hm;
  }
  // 各頁上方的提醒：授權失效、尚未啟用、有寄送失敗
  function mailBanner() {
    var o = mail.ov; if (!o || /^#mail/.test(location.hash)) return '';
    if (o.token_error) return '<a class="mbanner bad" href="#mail"><b>通知信暫停寄出</b><span>' + esc(o.token_error) + '</span><span class="go">前往寄信設定 ›</span></a>';
    if (!o.linked || !o.enabled) return '<a class="mbanner" href="#mail"><b>報名通知信尚未啟用</b><span>連結院內信箱並寄一封測試信後，就能開始自動寄出。</span><span class="go">前往設定 ›</span></a>';
    if (+o.failed) return '<a class="mbanner bad" href="#mail"><b>有 ' + o.failed + ' 封通知信寄送失敗</b><span>可在寄信紀錄查看原因並重寄。</span><span class="go">查看 ›</span></a>';
    return '';
  }
  function mailView() {
    var o = mail.ov;
    if (!o) { $main.innerHTML = '<a class="back" href="#">‹ 回課程列表</a><div class="hc-empty">載入中…</div>'; return; }
    var fnOk = mail.fn && mail.fn.configured;
    var health = o.token_error ? '<span class="cst cancelled">需要處理</span>' : o.linked && o.enabled ? '<span class="cst open">運作正常</span>'
      : o.linked ? '<span class="cst closed">尚未開始寄送</span>' : '<span class="cst draft">尚未連結</span>';
    var state = o.linked
      ? '<span class="k">目前寄件方式</span><b>院內 365 信箱</b><span class="s">' + esc(o.sender) +
        (o.token_error ? '' : '・授權有效' + (o.token_ok_at ? '（' + whenText(o.token_ok_at) + ' 確認）' : '')) + '</span>'
      : '<span class="k">目前寄件方式</span><b>尚未連結</b><span class="s">連結院內信箱後，報名通知信會從您的院內信箱寄出。</span>';
    var step = function (done, title, body) {
      return '<li class="' + (done ? 'done' : '') + '"><span class="no">' + (done ? '✓' : '') + '</span><div class="b"><div class="t">' + title + '</div>' + body + '</div></li>';
    };
    var s1 = step(o.linked && !o.token_error, '連結院內信箱',
      (o.linked ? '<p class="muted">' + whenText(o.linked_at) + ' 已連結 ' + esc(o.sender) + '。</p>' : '<p class="muted">用院內帳號登入微軟並按「接受」，完成後會自動回到這一頁。</p>') +
      (o.token_error ? '<div class="err" role="alert">' + esc(o.token_error) + '</div>' : '') +
      (mail.fn && !fnOk ? '<div class="err" role="alert">還沒在 Supabase 設定應用程式的用戶端密碼（MS_CLIENT_SECRET），請先照操作說明完成設定。</div>' : '') +
      '<div class="row"><button type="button" class="btn ' + (o.linked && !o.token_error ? '' : 'primary') + '" data-act="m-link"' + (mail.busy === 'link' ? ' disabled' : '') + '>' +
        (mail.busy === 'link' ? '前往微軟登入…' : o.linked ? '重新連結' : '連結院內信箱 ↗') + '</button>' +
        (o.linked ? (st.ask === 'unlink' ? '<span class="ask-inline">解除後通知信會暫停寄出。確定？<button type="button" class="btn sm" data-act="no">不要</button><button type="button" class="btn sm danger" data-act="m-unlink">解除連結</button></span>'
          : '<button type="button" class="btn ghost" data-act="ask-unlink">解除連結</button>') : '') + '</div>' +
      '<p class="hint">若微軟畫面顯示「需要系統管理員核准」，請截圖給資訊室。</p>');
    var kinds = ['reg_ok', 'waitlist', 'promoted', 'cancelled'];
    var s2 = step(!!o.test_sent_at, '預覽信件並寄測試信給自己',
      '<p class="muted">' + (o.test_sent_at ? whenText(o.test_sent_at) + ' 已寄出測試信。' : '寄一封到您的院內信箱，確認收件匣收得到、樣式正確。') + '</p>' +
      '<div class="fpills">' + kinds.map(function (k) { return '<button type="button" class="fp' + (mail.kind === k ? ' on' : '') + '" data-act="m-kind" data-v="' + k + '">' + KIND[k] + '</button>'; }).join('') + '</div>' +
      '<div class="pv">' + (mail.pv ? '<div class="pv-subj">主旨：' + esc(mail.pv.subject) + '</div><iframe title="信件預覽" sandbox="" id="pvframe"></iframe>' : '<div class="hc-empty">預覽載入中…</div>') + '</div>' +
      '<div class="row"><button type="button" class="btn ' + (o.linked && !o.test_sent_at ? 'primary' : '') + '" data-act="m-test"' + (!o.linked || mail.busy === 'test' ? ' disabled' : '') + '>' +
        (mail.busy === 'test' ? '寄送中…' : '寄「' + KIND[mail.kind] + '」測試信給我') + '</button>' + (o.linked ? '' : '<span class="muted">先完成第 1 步</span>') + '</div>');
    var s3 = step(o.enabled, '開始寄送通知信',
      '<p class="muted">' + (o.enabled ? '報名成功、候補、候補轉正取、取消報名時，會自動寄信給學員（' + whenText(o.enabled_at) + ' 開始）。'
        : '開始後，學員報名或取消時會立即收到通知信；寄失敗的每分鐘自動重試，最多 3 次。') + '</p>' +
      '<div class="row">' + (o.enabled ? '<button type="button" class="btn ghost" data-act="m-enable" data-v="0">暫停寄送</button>'
        : '<button type="button" class="btn ' + (o.linked ? 'primary' : '') + '" data-act="m-enable" data-v="1"' + (o.linked ? '' : ' disabled') + '>開始寄送</button>') + '</div>');
    $main.innerHTML = '<a class="back" href="#">‹ 回課程列表</a>' +
      '<div class="adm-head"><h1 class="hc-title">寄信設定</h1>' + health + '</div>' +
      (mail.note ? '<div class="' + (mail.noteErr ? 'err' : 'okmsg') + '" role="status">' + esc(mail.note) + '</div>' : '') +
      '<section class="panel mset"><div class="mstate">' + state + '</div><ol class="msteps">' + s1 + s2 + s3 + '</ol></section>' +
      '<section class="panel"><div class="adm-head"><h2 class="sec-t">寄信紀錄</h2><span class="sp"></span><span class="muted small" id="mlive"></span></div><div id="mlog"></div></section>';
    fillPreview(); renderMailLog();
  }
  function fillPreview() {
    var f = document.getElementById('pvframe');
    if (f && mail.pv) { f.srcdoc = mail.pv.html; }
  }
  function renderMailLog() {
    var box = document.getElementById('mlog'); if (!box || !mail.ov) return;
    var o = mail.ov, f = mail.f;
    var kp = function (l, n, cls, v) { return '<button type="button" class="kp mk' + (cls ? ' ' + cls : '') + (f.status === v ? ' on' : '') + '" data-act="m-fstatus" data-v="' + v + '"><div class="l">' + l + '</div><b>' + n + '</b><small>封</small></button>'; };
    var sel = function (name, map, val) {
      return '<select data-mf="' + name + '" aria-label="篩選">' + Object.keys(map).map(function (k) { return '<option value="' + esc(k) + '"' + (k === val ? ' selected' : '') + '>' + esc(map[k]) + '</option>'; }).join('') + '</select>';
    };
    var courseMap = { '': '全部課程' }; (o.courses || []).forEach(function (c) { courseMap[c.course_id] = c.course_id + ' ' + c.title; });
    var rows = mail.log;
    box.innerHTML = '<div class="kpis k4">' + kp('今天寄出', o.sent_today, '', 'sent') + kp('等待寄出', o.queued, '', 'queued') + kp('寄送失敗', o.failed, +o.failed ? 'bad' : '', 'failed') + kp('未寄出（當時尚未啟用）', o.held, '', 'held') + '</div>' +
      '<div class="rtools">' + sel('kind', { '': '全部類型', reg_ok: '報名成功', waitlist: '候補登記', promoted: '候補轉正取', cancelled: '取消報名', test: '測試信' }, f.kind) +
        sel('status', { '': '全部狀態', sent: '已寄出', queued: '等待寄出', failed: '寄送失敗', held: '未寄出', skipped: '不需寄出' }, f.status) + sel('course_id', courseMap, f.course_id) +
        '<span class="sp"></span>' + (+o.failed ? '<button type="button" class="btn" data-act="m-retry-all">失敗的全部重寄（' + o.failed + '）</button>' : '') + '</div>' +
      (!rows ? '<div class="hc-empty">載入中…</div>' : rows.length ? '<div class="tbl-wrap"><table class="tbl mtbl"><thead><tr><th>建立時間</th><th>類型</th><th>收件人</th><th>課程</th><th>狀態</th><th></th></tr></thead><tbody>' +
        rows.map(function (m) {
          return '<tr class="m-' + esc(m.status) + '"><td>' + esc(whenText(m.created_at)) + '</td><td>' + esc(KIND[m.kind] || m.kind) +
            (m.kind === 'test' && m.extra && m.extra.label ? '<br><small class="muted">' + esc(m.extra.label) + '</small>' : '') +
            (m.kind === 'cancelled' && m.extra && m.extra.by_admin ? '<br><small class="muted">承辦人代取消</small>' : '') + '</td>' +
            '<td><b>' + esc(m.to_name) + '</b><br><small class="mail">' + esc(m.to_email) + '</small></td>' +
            '<td>' + (m.course_id ? '<a href="#c/' + encodeURIComponent(m.course_id) + '">' + esc(m.course_title || m.course_id) + '</a>' : '<span class="muted">—</span>') + '</td>' +
            '<td>' + mstChip(m) + (m.last_error ? '<div class="merr">' + esc(m.last_error) + '</div>' : '') + '</td>' +
            '<td>' + (m.status === 'failed' || m.status === 'held' ? '<button type="button" class="btn sm" data-act="m-retry" data-v="' + m.mail_id + '">' + (m.status === 'held' ? '寄出' : '重寄') + '</button>' : '') + '</td></tr>';
        }).join('') + '</tbody></table></div>' + (mail.more ? '<div class="more"><button type="button" class="btn ghost" data-act="m-more">載入更多</button></div>' : '')
        : '<div class="hc-empty">沒有符合條件的寄信紀錄</div>');
    var live = document.getElementById('mlive'); if (live) live.textContent = '自動更新中・' + tp(new Date().toISOString()).hm;
  }
  function mstChip(m) {
    var extra = m.status === 'sent' && m.sent_at ? ' ' + whenText(m.sent_at) : m.status === 'queued' && +m.attempts ? '（第 ' + (+m.attempts + 1) + ' 次）' : '';
    return '<span class="mst ' + esc(m.status) + '">' + esc(MST[m.status] || m.status) + esc(extra) + '</span>';
  }
  function loadMailOv() { return rpc('admin_mail_overview').then(function (d) { mail.ov = d; }); }
  function loadMailLog(append) {
    var p = { kind: mail.f.kind, status: mail.f.status, course_id: mail.f.course_id, limit: 50 };
    if (append && mail.log && mail.log.length) p.before = mail.log[mail.log.length - 1].mail_id;
    return rpc('admin_mail_log', { p: p }).then(function (d) {
      d = d || []; mail.log = append ? (mail.log || []).concat(d) : d; mail.more = d.length === 50;
    });
  }
  function loadPreview() {
    var k = mail.kind;
    return fnCall({ action: 'preview', kind: k, name: (me && me.name) || '' }).then(function (d) {
      if (k === mail.kind && d && d.html) { mail.pv = d; if (/^#mail/.test(location.hash)) { var f = document.getElementById('pvframe'); if (f) { f.srcdoc = d.html; f.previousSibling.textContent = '主旨：' + d.subject; } else mailView(); } }
    }, function () { /* 預覽失敗不影響其他功能 */ });
  }
  function openMail() {
    var h = decodeURIComponent(location.hash.replace(/^#mail\/?/, ''));
    if (h === 'linked') { mail.note = '已連結院內信箱。下一步：寄一封測試信給自己。'; mail.noteErr = false; history.replaceState(null, '', location.pathname + '#mail'); }
    else if (h.indexOf('error=') === 0) { mail.note = h.slice(6); mail.noteErr = true; history.replaceState(null, '', location.pathname + '#mail'); }
    mail.busy = ''; mail.log = null;
    mailView();
    Promise.all([loadMailOv(), loadMailLog(), fnCall({ action: 'status' }).then(function (d) { mail.fn = d; }, function () { mail.fn = null; })])
      .then(function () { renderBar(); mailView(); }, fail);
    if (!mail.pv) loadPreview();
  }
  // 停在寄信設定頁時每 10 秒更新紀錄與數字（分頁在背景時暫停）
  setInterval(function () {
    if (!me || !me.is_admin || !/^#mail/.test(location.hash) || document.hidden || mail.busy) return;
    if (document.activeElement && document.activeElement.tagName === 'SELECT') return;
    Promise.all([loadMailOv(), loadMailLog()]).then(function () { renderBar(); renderMailLog(); }, function () { /* 下次再試 */ });
  }, 10000);

  // 報名名單：每人的收信紀錄
  function regMailsCell(r) {
    var ms = r.mails || [];
    if (!ms.length) return '<span class="muted small">—</span>';
    return '<button type="button" class="mchips" data-act="r-mails" data-v="' + esc(r.reg_id) + '" aria-expanded="' + (st.open[r.reg_id] ? 'true' : 'false') + '">' +
      ms.map(function (m) { return '<span class="mc ' + esc(m.status) + '" title="' + esc(KIND[m.kind] + '・' + (MST[m.status] || '')) + '">' + esc(KIND[m.kind]) + '</span>'; }).join('') + '</button>';
  }
  function regMailsRow(r, cols) {
    if (!st.open[r.reg_id]) return '';
    return '<tr class="mrow"><td></td><td colspan="' + cols + '"><ul class="mtl">' + (r.mails || []).map(function (m) {
      return '<li><b>' + esc(KIND[m.kind]) + '</b>' + mstChip(m) + '<span class="muted small">建立 ' + esc(whenText(m.created_at)) + '</span>' +
        (m.last_error ? '<span class="merr">' + esc(m.last_error) + '</span>' : '') +
        (m.status === 'failed' || m.status === 'held' ? '<button type="button" class="btn sm" data-act="m-retry" data-v="' + m.mail_id + '">' + (m.status === 'held' ? '寄出' : '重寄') + '</button>' : '') + '</li>';
    }).join('') + '</ul></td></tr>';
  }

  /* ---------- 路由 ---------- */
  function render() {
    renderBar();
    if (!me || !me.is_admin) {
      if (me && !me.is_admin) {
        $main.innerHTML = '<section class="panel auth"><h1 class="hc-title">沒有總控台權限</h1><p>目前登入的是 ' + esc(me.email) +
          '，不在承辦人清單內。請改用承辦人的院內信箱登入。</p><button type="button" class="btn" data-act="logout">登出</button></section>';
      } else $main.innerHTML = authHtml();
      return;
    }
    var h = location.hash || '';
    if (/^#mail/.test(h)) { mailView(); return; }
    if (h === '#new') {
      $main.innerHTML = '<a class="back" href="#">‹ 回課程列表</a><h1 class="hc-title">開新課程</h1><p class="muted">先建立草稿，確認內容後再按「發布」開放報名。</p>' + msgHtml() + editorHtml(null);
    } else if (h.indexOf('#c/') === 0) courseView(decodeURIComponent(h.slice(3)));
    else listView();
  }
  function loadCourses() { return rpc('admin_courses').then(function (d) { courses = d || []; }); }
  function loadCourse(id) { return rpc('admin_course', { p_course: id }).then(function (d) { cur = d; if (!d) st.err = '找不到這門課程'; render(); }); }
  function onRoute() {
    st.ask = ''; draft = null;
    var h = location.hash || '';
    if (!me || !me.is_admin) { render(); return; }
    if (/^#mail/.test(h)) { renderBar(); openMail(); return; }
    if (h.indexOf('#c/') === 0) { var id = decodeURIComponent(h.slice(3)); if (!cur || cur.course_id !== id) { cur = null; st.tab = 'regs'; st.q = ''; st.regFilter = 'active'; } render(); loadCourse(id).catch(fail); }
    else if (h === '#new') { st.msg = ''; st.err = ''; render(); }
    else { st.msg = ''; st.err = ''; render(); loadCourses().then(render, fail); }
  }
  function fail(e) { st.err = e.message; if (/登入/.test(e.message)) { me = null; } render(); }
  function boot() {
    if (!session) { me = null; render(); return Promise.resolve(); }
    return rpc('admin_me').then(function (d) {
      me = d; onRoute();
      if (d && d.is_admin && !/^#mail/.test(location.hash)) loadMailOv().then(render, function () { /* 提醒載入失敗不影響總控台 */ });
    }, function (e) { me = null; authErr = e.message; render(); });
  }

  /* ---------- 事件 ---------- */
  window.addEventListener('hashchange', onRoute);
  document.addEventListener('click', function (ev) {
    var t = ev.target.closest('[data-act]'); if (!t) return;
    var act = t.getAttribute('data-act'), v = t.getAttribute('data-v');
    if (act === 'auth') { authView = v; authErr = ''; authNote = ''; render(); }
    else if (act === 'logout') {
      var tk = session && session.access_token;
      saveSession(null); me = null; courses = null; cur = null; authView = 'login'; render();
      if (tk) authFetch('logout', null, 'POST', tk).catch(function () { /* 已在本機登出 */ });
    }
    else if (act === 'filter') { st.filter = v; listView(); }
    else if (act === 'new') { location.hash = '#new'; }
    else if (act === 'tab') { st.tab = v; st.msg = ''; st.err = ''; draft = null; render(); }
    else if (act === 'rfilter') { st.regFilter = v; render(); }
    else if (act === 'no') { st.ask = ''; render(); }
    else if (act === 'ask-status') { st.ask = 'status:' + v; render(); }
    else if (act === 'do-status') {
      t.disabled = true; st.err = ''; st.msg = '';
      rpc('admin_set_status', { p_course: cur.course_id, p_status: v })
        .then(function () { st.ask = ''; st.msg = '狀態已更新為「' + STATUS[v] + '」'; return loadCourse(cur.course_id); }, fail);
    }
    else if (act === 'ask-cancel') { st.ask = 'cancel:' + v; render(); }
    else if (act === 'do-cancel') {
      t.disabled = true; st.err = ''; st.msg = '';
      rpc('admin_cancel_registration', { p_reg: v, p_reason: '承辦人取消' }).then(function (d) {
        st.ask = ''; st.msg = d && d.ok ? '已取消' + (d.promoted_reg_id ? '，候補第一位已自動遞補' : '') + (mail.ov && mail.ov.enabled ? '；通知信已排入寄送' : '') : (d && d.message) || '取消失敗';
        loadMailOv().catch(function () { /* 略過 */ });
        return loadCourse(cur.course_id);
      }, fail);
    }
    else if (act === 'csv') exportCsv(cur);
    else if (act === 'r-mails') { st.open[v] = !st.open[v]; render(); }
    else if (act === 'm-kind') { mail.kind = v; mail.pv = null; mailView(); loadPreview(); }
    else if (act === 'm-link') {
      mail.busy = 'link'; mail.note = ''; mailView();
      fnCall({ action: 'auth_start' }).then(function (d) {
        if (d && d.ok && d.url) { location.href = d.url; return; }
        mail.busy = ''; mail.note = (d && d.message) || '無法開始連結'; mail.noteErr = true; mailView();
      }, function (e) { mail.busy = ''; mail.note = e.message; mail.noteErr = true; mailView(); });
    }
    else if (act === 'ask-unlink') { st.ask = 'unlink'; mailView(); }
    else if (act === 'm-unlink') { st.ask = ''; mailDo(rpc('admin_mail_unlink'), '已解除連結，通知信暫停寄出。'); }
    else if (act === 'm-enable') { mailDo(rpc('admin_mail_enable', { p_on: v === '1' }), v === '1' ? '已開始寄送通知信。' : '已暫停寄送。之後的通知信會記為「未寄出」，可在紀錄中補寄。'); }
    else if (act === 'm-test') {
      mail.busy = 'test'; mail.note = ''; mailView();
      fnCall({ action: 'test', kind: mail.kind, name: (me && me.name) || '' }).then(function (d) {
        mail.busy = '';
        if (d && d.ok) { mail.note = '測試信已寄到 ' + d.to + '，請到收件匣確認（也看一下垃圾郵件匣）。'; mail.noteErr = false; }
        else { mail.note = '測試信沒有寄出：' + ((d && d.message) || '請稍後再試'); mail.noteErr = true; }
        return Promise.all([loadMailOv(), loadMailLog()]).then(function () { renderBar(); mailView(); });
      }).catch(function (e) { mail.busy = ''; mail.note = e.message; mail.noteErr = true; mailView(); });
    }
    else if (act === 'm-fstatus') { mail.f.status = mail.f.status === v ? '' : v; mail.log = null; renderMailLog(); loadMailLog().then(renderMailLog, fail); }
    else if (act === 'm-more') { t.disabled = true; loadMailLog(true).then(renderMailLog, fail); }
    else if (act === 'm-retry' || act === 'm-retry-all') {
      t.disabled = true;
      rpc('admin_mail_retry', { p_ids: act === 'm-retry' ? [+v] : null }).then(function (d) {
        var msg = '已重新排入 ' + ((d && d.count) || 0) + ' 封，幾秒內寄出。';
        if (/^#mail/.test(location.hash)) { mail.note = msg; mail.noteErr = false; return Promise.all([loadMailOv(), loadMailLog()]).then(function () { renderBar(); mailView(); }); }
        st.msg = msg; return loadCourse(cur.course_id);
      }).catch(function (e) { if (/^#mail/.test(location.hash)) { mail.note = e.message; mail.noteErr = true; mailView(); } else fail(e); });
    }
    else if (act === 's-add') { readSessions(); draft.sessions.push({ session_id: '', title: '', date: '', start_time: '', end_time: '', hours: '', venue: '' }); render(); }
    else if (act === 'l-add') { readSessions(); draft.lecturers.push({ name: '', title: '', bio: '' }); render(); }
    else if (act === 'l-del') { readSessions(); draft.lecturers.splice(+v, 1); render(); }
    else if (act === 's-del') { readSessions(); draft.sessions.splice(+v, 1); render(); }
    else if (act === 's-up') { readSessions(); var i = +v, x = draft.sessions[i]; draft.sessions[i] = draft.sessions[i - 1]; draft.sessions[i - 1] = x; render(); }
  });
  function mailDo(p, okText) {
    mail.note = '';
    return p.then(function () { mail.note = okText; mail.noteErr = false; return Promise.all([loadMailOv(), loadMailLog()]); })
      .then(function () { renderBar(); mailView(); }, function (e) { mail.note = e.message; mail.noteErr = true; mailView(); });
  }
  document.addEventListener('change', function (ev) {
    var k = ev.target.getAttribute && ev.target.getAttribute('data-mf'); if (!k) return;
    mail.f[k] = ev.target.value; mail.log = null; renderMailLog(); loadMailLog().then(renderMailLog, fail);
  });
  document.addEventListener('submit', function (ev) {
    var id = ev.target.id;
    if (/^(loginForm|signupForm|forgotForm|newpwForm)$/.test(id)) { ev.preventDefault(); submitAuth(ev.target); }
    else if (id === 'courseForm') { ev.preventDefault(); saveCourse(ev.target); }
  });
  // 名單搜尋：中文輸入法組字中不重畫，組完字再篩選
  var composing = false;
  document.addEventListener('compositionstart', function (e) { if (e.target.id === 'rq') composing = true; });
  document.addEventListener('compositionend', function (e) { if (e.target.id === 'rq') { composing = false; st.q = e.target.value; rerenderKeepFocus(); } });
  document.addEventListener('input', function (e) { if (e.target.id === 'rq' && !composing && !e.isComposing) { st.q = e.target.value; rerenderKeepFocus(); } });
  function rerenderKeepFocus() {
    var pos = document.getElementById('rq').selectionStart;
    render();
    var el = document.getElementById('rq'); if (el) { el.focus(); try { el.setSelectionRange(pos, pos); } catch (e) { /* 忽略 */ } }
  }

  if (!CFG.url || !CFG.key) { $main.innerHTML = '<div class="hc-empty err">網站設定尚未完成（缺少連線設定）。</div>'; return; }
  takeLinkTokens();
  if (authView === 'newpw') render(); else boot();
})();
