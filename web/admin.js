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
  var session = null, me = null, courses = null, cur = null, st = { filter: 'all', tab: 'regs', regFilter: 'active', q: '', ask: '', msg: '', err: '' };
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
      ? '<a class="bar-link" href="index.html" target="_blank" rel="noopener">學員報名頁 ↗</a><span class="who">' + esc(me.name || me.email) + '</span><button type="button" class="bar-btn" data-act="logout">登出</button>'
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
    $main.innerHTML = '<div class="adm-head"><h1 class="hc-title">課程</h1><span class="sp"></span><button type="button" class="btn primary" data-act="new">＋ 開新課程</button></div>' +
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
    $main.innerHTML = '<a class="back" href="#">‹ 回課程列表</a>' + headHtml(c) + actionsHtml(c) + msgHtml() + tabs +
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
        ((c.sessions || []).length > 1 ? '<th>單元</th>' : '') + '<th></th></tr></thead><tbody>' + rows.map(function (r, i) {
          var t = tp(r.created_at), asking = st.ask === 'cancel:' + r.reg_id;
          return '<tr class="' + esc(r.status) + '"><td>' + (i + 1) + '</td><td><b>' + esc(r.name) + '</b>' + (r.in_staff ? '' : ' <span class="tag warn" title="全院名冊中查不到這個員工代號">名冊外</span>') + '</td>' +
            '<td>' + esc(r.emp_id) + '</td><td>' + esc(r.unit) + '</td><td class="mail">' + esc(r.email) + (r.alt_email ? '<br><small>' + esc(r.alt_email) + '</small>' : '') + '</td>' +
            '<td><span class="st ' + esc(r.status) + '">' + esc(REG_STATUS[r.status]) + (r.status === 'waitlisted' && r.waitlist_no ? ' ' + r.waitlist_no : '') + '</span></td>' +
            '<td>' + (t ? t.m + '/' + t.d + ' ' + t.hm : '') + '</td>' +
            ((c.sessions || []).length > 1 ? '<td>' + esc((r.session_ids || []).map(function (s) { return sname[s] || s; }).join('、')) + '</td>' : '') +
            '<td>' + (r.status === 'cancelled' ? '<small class="muted">' + esc(r.cancel_reason) + '</small>'
              : asking ? '<span class="ask-inline">確定取消？<button type="button" class="btn sm" data-act="no">不要</button><button type="button" class="btn sm danger" data-act="do-cancel" data-v="' + esc(r.reg_id) + '">取消報名</button></span>'
              : '<button type="button" class="btn sm ghost" data-act="ask-cancel" data-v="' + esc(r.reg_id) + '">代為取消</button>') + '</td></tr>' +
            (r.needs ? '<tr class="needs"><td></td><td colspan="8">特殊需求：' + esc(r.needs) + '</td></tr>' : '');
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
      }) };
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
    document.querySelectorAll('.srow').forEach(function (row) {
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
      sessions: draft.sessions.filter(function (s) { return s.session_id || s.date || s.title; }) };
    var btn = form.querySelector('button[type=submit]'); btn.disabled = true; btn.textContent = '儲存中…';
    st.err = ''; st.msg = '';
    rpc('admin_save_course', { p: p }).then(function (d) {
      draft = null; st.msg = '已儲存'; st.tab = 'edit';
      courses = null;
      if (location.hash !== '#c/' + d.course_id) { location.hash = '#c/' + d.course_id; return; }
      return loadCourse(d.course_id);
    }, function (e) { st.err = e.message; btn.disabled = false; btn.textContent = '儲存'; render(); window.scrollTo(0, 0); });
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
    if (h.indexOf('#c/') === 0) { var id = decodeURIComponent(h.slice(3)); if (!cur || cur.course_id !== id) { cur = null; st.tab = 'regs'; st.q = ''; st.regFilter = 'active'; } render(); loadCourse(id).catch(fail); }
    else if (h === '#new') { st.msg = ''; st.err = ''; render(); }
    else { st.msg = ''; st.err = ''; render(); loadCourses().then(render, fail); }
  }
  function fail(e) { st.err = e.message; if (/登入/.test(e.message)) { me = null; } render(); }
  function boot() {
    if (!session) { me = null; render(); return Promise.resolve(); }
    return rpc('admin_me').then(function (d) { me = d; onRoute(); }, function (e) { me = null; authErr = e.message; render(); });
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
        st.ask = ''; st.msg = d && d.ok ? '已取消' + (d.promoted_reg_id ? '，候補第一位已自動遞補' : '') : (d && d.message) || '取消失敗';
        return loadCourse(cur.course_id);
      }, fail);
    }
    else if (act === 'csv') exportCsv(cur);
    else if (act === 's-add') { readSessions(); draft.sessions.push({ session_id: '', title: '', date: '', start_time: '', end_time: '', hours: '', venue: '' }); render(); }
    else if (act === 's-del') { readSessions(); draft.sessions.splice(+v, 1); render(); }
    else if (act === 's-up') { readSessions(); var i = +v, x = draft.sessions[i]; draft.sessions[i] = draft.sessions[i - 1]; draft.sessions[i - 1] = x; render(); }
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
