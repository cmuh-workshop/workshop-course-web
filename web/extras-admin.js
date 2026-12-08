// 舊版面總控台的新功能（設計圖 4、5、6 v2、7）：舊頁面的程式不改，這裡替換或包住舊頁面的全域函式。
// - 課程列表：近 30 天報名、需要注意（圖 4 ⑩）
// - 課程頁：寄公告信、變更紀錄（圖 5 ⑪）；總覽的通知信、上課提醒（圖 5 ⑫⑬）
// - 學員報名：目前報名人數卡、即時更新、新版名單（圖 6 v2）
// - 寄信設定：院內 365 信箱、上課提醒開關（圖 7 ⑰）
// - 尚未轉換的分頁（出席、問卷、講師頁、匯出）顯示「轉換中」
(function () {
  'use strict';
  var A = window.WCP_ADMIN, API = window.WCP_API;
  if (!A || !window.st) return;
  var S = window.st;
  function $(id) { return document.getElementById(id); }
  function e(s) { return window.esc(s); }
  function ago(at) {
    if (!at) return '';
    var p = String(at).match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})/); if (!p) return at;
    var t = Date.UTC(+p[1], +p[2] - 1, +p[3], +p[4] - 8, +p[5]), m = Math.round((Date.now() - t) / 60000);
    return m < 1 ? '剛剛' : m < 60 ? m + ' 分鐘前' : m < 1440 ? Math.floor(m / 60) + ' 小時前' : String(at).slice(5, 16).replace('-', '/');
  }

  /* ---------- 樣式 ---------- */
  var css = document.createElement('style');
  css.textContent = [
    '[data-act="sheet"]{display:none}',
    '.svp a.btn[href=""],.svp a.btn:not([href]),[data-act="svCompare"],[data-act="svAi"]{display:none}',
    '.wcp-soon{border:1px dashed var(--line);background:#fffdf8}',
    '.wcp-soon h2{font-size:16px;margin:0 0 6px}',
    // 列表：近 30 天報名、需要注意
    '.wd2{display:grid;grid-template-columns:1.2fr 1fr;gap:14px;margin:0 0 14px}',
    '.wd2>div{background:var(--md-surface-container-low);border-radius:22px;padding:16px 20px;min-height:110px}',
    '.wd2 h3{margin:0;font-size:15px;display:flex;gap:8px;align-items:center}.wd2 h3 .sp{flex:1}.wd2 h3 small{font-weight:500;color:var(--muted);font-size:12px}',
    '.wd2-bars{display:flex;align-items:flex-end;gap:3px;height:64px;margin-top:12px;border-bottom:1px solid var(--line)}',
    '.wd2-bars i{flex:1;background:#a65f00;border-radius:3px 3px 0 0;min-height:1px;opacity:.85}.wd2-bars i.z{background:var(--line);opacity:1}',
    '.wd2-al{margin:8px 0 0;padding:0;list-style:none;font-size:14px;line-height:1.9}.wd2-al b{color:#a65f00}.wd2-al button{all:unset;cursor:pointer}.wd2-al button:hover{text-decoration:underline}',
    '.wd2-n{display:inline-block;min-width:18px;padding:0 6px;border-radius:999px;background:#b3261e;color:#fff;font-size:12px;text-align:center}',
    '@media(max-width:760px){.wd2{grid-template-columns:1fr}}',
    // 課程頁工具列
    '.wcp-panel h2{font-size:16px;margin:0}.wcp-panel textarea{min-height:140px}',
    '.wcp-au{font-size:13px;border-top:1px solid var(--line);padding:8px 0;display:grid;grid-template-columns:110px 1fr;gap:10px}.wcp-au b{font-weight:600}',
    '.ov-line{font-size:13px;font-weight:700;margin-top:6px}.ov-line.ok{color:#27500a}.ov-line.bad{color:#b3261e}.ov-line.info{color:#0c447c}',
    // 名單 v2
    '.rg2-top{display:grid;grid-template-columns:1.6fr 1fr 1fr 1fr;gap:12px}',
    '.rg2-now{background:#fff;border:2px solid #cfe3cf;border-radius:22px;padding:16px 18px}',
    '.rg2-now .h{display:flex;align-items:center;gap:8px;font-weight:700;font-size:14px}.rg2-now .h .sp{flex:1}',
    '.rg2-tag{display:inline-block;border-radius:999px;padding:1px 9px;font-size:11px;font-weight:700;background:#e3f1e3;color:#27500a}',
    '.rg2-tag.open{background:#faeeda;color:#8a4d00}.rg2-tag.full{background:#fdecea;color:#b3261e}',
    '.rg2-big{display:flex;align-items:baseline;gap:6px;margin:6px 0 4px}.rg2-big b{font-size:34px;color:#1e6b3a;line-height:1}.rg2-big span{color:var(--muted)}.rg2-big .pct{margin-left:auto;font-size:13px}',
    '.rg2-bar{height:8px;border-radius:99px;background:#e6efe6;overflow:hidden}.rg2-bar i{display:block;height:100%;background:#2e8b57;border-radius:99px}',
    '.rg2-left{display:flex;justify-content:space-between;align-items:center;font-size:13px;margin-top:8px;color:#0c447c;font-weight:600}',
    '.rg2-live{font-size:12px;color:#27500a;margin-top:6px;font-weight:600}.rg2-live.flash{animation:rg2f 1.6s ease}@keyframes rg2f{0%{background:#e3f6e3}100%{background:transparent}}',
    '.rg2-k{background:#fff;border:1px solid var(--line);border-radius:22px;padding:16px 18px;cursor:pointer;text-align:left;font:inherit}',
    '.rg2-k.on{border-color:#8a4d00;box-shadow:0 0 0 2px #faeeda}.rg2-k .l{font-size:13px;color:var(--muted)}.rg2-k b{display:block;font-size:26px;margin-top:6px}.rg2-k b small{font-size:13px;font-weight:500;margin-left:2px}',
    '@media(max-width:860px){.rg2-top{grid-template-columns:1fr 1fr}.rg2-now{grid-column:1/-1}}',
    '.rg2 td{padding-top:12px;padding-bottom:12px;vertical-align:middle}.rg2 tbody tr{height:68px}',
    '.rg2 .who b{display:block;font-size:15px;color:#201b16}.rg2 .who span{display:block;font-size:12px;color:#8a7f74;margin-top:2px}',
    '.rg2 .uj b{display:block;font-weight:500}.rg2 .uj span{display:block;font-size:12px;color:#8a7f74}',
    '.rg2 .em{font-size:13px;color:#51453a}',
    '.rs{display:inline-block;border-radius:999px;padding:2px 10px;font-size:12px;font-weight:700;white-space:nowrap}',
    '.rs.registered{background:#fdf0d8;color:#8a4d00}.rs.pending{background:#e6f1fb;color:#0c447c}.rs.waitlisted{background:#efe9e1;color:#5c4a3a}.rs.cancelled{background:#eee;color:#888}',
    '.mc{display:inline-block;border-radius:999px;padding:1px 7px;font-size:11px;font-weight:600;margin:1px 3px 1px 0;white-space:nowrap;background:#eef6ee;color:#27500a}',
    '.mc.q{background:#e6f1fb;color:#0c447c}.mc.h{background:#f2f0ec;color:#6b6257}.mc.f{background:#fdecea;color:#b3261e}.mc.n{background:#efeaf9;color:#5b3fa8}',
    '.rg2 tr.mfail td{background:#fff5f4}',
    '.rg2 .acts{white-space:nowrap;text-align:right}.rg2 .acts .btn{background:#fff;border:1px solid var(--line)}',
    '.rg2 .lnk-x{all:unset;cursor:pointer;color:#b3261e;font-size:13px;margin-left:10px;opacity:.75}.rg2 .lnk-x:hover{opacity:1;text-decoration:underline}',
    // 寄信設定
    '.wm-rem{display:flex;gap:18px;flex-wrap:wrap;margin-top:6px}.wm-rem label{display:flex;gap:6px;align-items:center;font-weight:600;cursor:pointer}',
  ].join('\n');
  document.head.appendChild(css);

  /* ---------- 登出時一併登出新平台 ---------- */
  var clear0 = window.clearToken;
  window.clearToken = function () { A.logout(); clear0(); };

  /* ---------- 登入頁：第一次使用（建立帳號）與忘記密碼 ---------- */
  var renderLogin0 = window.renderLogin;
  window.renderLogin = function () {
    renderLogin0.apply(this, arguments);
    var f = document.getElementById('login-form');
    if (f) f.insertAdjacentHTML('beforeend', '<p class="small" style="text-align:center;margin:0"><a href="admin-new.html">第一次使用：建立帳號</a>　．　<a href="admin-new.html">忘記密碼</a></p>' +
      '<p class="small muted" style="text-align:center;margin:0">帳號是承辦人的院內信箱（只填員工代號也可以）</p>');
  };
  if (S.view === 'login') window.render();

  /* ---------- 寄信類型名稱（新平台的信） ---------- */
  Object.assign(window.MAIL_TYPE, { reg_ok: '報名成功', waitlist: '候補登記', promoted: '候補轉正取', cancelled: '取消報名', test: '測試信', reminder: '上課提醒', notice: '課程公告' });
  var MAIL_CHIP = { reg_ok: '報名成功', waitlist: '候補通知', promoted: '遞補成功', cancelled: '取消通知', reminder: '上課提醒', notice: '課程公告' };

  /* ---------- 課程列表：近 30 天報名、需要注意（圖 4 ⑩） ---------- */
  var dash = null, dashAt = 0;
  function loadDash() {
    if (Date.now() - dashAt < 20000) return;
    dashAt = Date.now();
    A.rpc('admin_dashboard').then(function (d) { dash = d; if (S.view === 'list') window.renderList(); }, function () { /* 不擋列表 */ });
  }
  function dashHtml() {
    if (!dash) { loadDash(); return ''; }
    var daily = dash.daily || [], max = Math.max.apply(null, daily.map(function (x) { return x.n; }).concat([1]));
    var tot = daily.reduce(function (n, x) { return n + x.n; }, 0), w7 = daily.slice(-7).reduce(function (n, x) { return n + x.n; }, 0), today = daily.length ? daily[daily.length - 1].n : 0;
    var bars = daily.map(function (x) { return '<i class="' + (x.n ? '' : 'z') + '" style="height:' + (x.n ? Math.max(6, Math.round(x.n * 100 / max)) : 1) + '%" title="' + e(String(x.d).slice(5).replace('-', '/') + '：' + x.n + ' 人') + '"></i>'; }).join('');
    var ICON = { almost: '🔥', waitlist: '⏳', closing: '⏰', draft_soon: '📝' }, al = dash.alerts || [];
    return '<div class="wd2"><div><h3>近 30 天報名<span class="sp"></span><small>共 ' + tot + ' 人・近 7 天 ' + w7 + ' 人・今天 ' + today + ' 人</small></h3><div class="wd2-bars">' + bars + '</div></div>' +
      '<div><h3>需要注意 ' + (al.length ? '<span class="wd2-n">' + al.length + '</span>' : '') + '</h3>' +
      (al.length ? '<ul class="wd2-al">' + al.slice(0, 5).map(function (a) {
        return '<li>' + (ICON[a.kind] || '・') + ' <button data-open="' + e(a.course_id) + '">' + e(a.title) + '</button> <b>' + e(a.text) + '</b></li>'; }).join('') + '</ul>'
        : '<p class="small muted" style="margin:10px 0 0">目前沒有需要特別注意的課程。</p>') + '</div></div>';
  }
  var listKpis0 = window.listKpis;
  window.listKpis = function (all) { return listKpis0(all) + dashHtml(); };
  var loadList0 = window.loadList;
  window.loadList = function () { dashAt = 0; loadDash(); return loadList0.apply(this, arguments); };

  /* ---------- 寄信設定（圖 7） ---------- */
  window.mailCard = function () {
    var m = S.mailCfg;
    var head = function (right) {
      return '<div class="mail2-h"><h2>寄信設定</h2><span class="small muted">課程通知信由院內 365 信箱寄出、寄送狀況</span><span class="sp"></span>' + (right || '') +
        '<button class="btn sm" data-act="mailCfgReload">重新整理</button></div>';
    };
    if (!m) return '<div class="card stack mail2">' + head() + '<p class="muted">讀取中…</p></div>';
    if (m.err) return '<div class="card stack mail2">' + head() + '<p class="error-text">' + e(m.err) + '</p></div>';
    var rem = '<div class="card stack mail2" style="margin-top:12px"><h3 style="margin:0">上課提醒</h3>' +
      '<div class="small muted">開課前自動寄提醒信給已報名的學員（台灣時間 09:00 左右）。臨時異動請到課程頁按「寄公告信」。</div>' +
      '<div class="wm-rem"><label><input type="checkbox" class="wcp-rem" data-d="3"' + (m.remind_d3 ? ' checked' : '') + '>課前 3 天提醒</label>' +
      '<label><input type="checkbox" class="wcp-rem" data-d="1"' + (m.remind_d1 ? ' checked' : '') + '>課前 1 天提醒</label></div></div>';
    if (!m.linked) {
      var step = function (cls, num, title, body) { return '<div class="mail2-st ' + cls + '"><div class="num">' + (cls === 'done' ? '✓' : num) + '</div><b>' + title + '</b>' + body + '</div>'; };
      return '<div class="card stack mail2">' + head('<span class="mail2-chip fb">尚未連結院內信箱，通知信暫不寄出</span>') +
        '<div class="mail2-steps3">' +
        step('done', 1, '應用程式設定', '<span>院內 Microsoft 365 應用程式與密鑰已設定。</span>') +
        step('now', 2, '連結院內信箱', '<span>用院內帳號登入微軟並按「接受」，完成後會回到這個頁面。若畫面顯示需要系統管理員核准，請截圖給資訊室。</span>' +
          '<button class="btn primary" data-act="wcpMsLink">連結院內信箱 ↗</button>') +
        step('', 3, '寄測試信並開始寄送', '<span>到 Outlook 確認測試信在收件匣，再按「開始寄送」。</span>') + '</div></div>' + rem;
    }
    var on = m.enabled, a = m.activity || { upcoming: [], recent: [] };
    var hero = '<div class="mail2-hero ' + (on ? 'ms' : 'gm') + '"><div class="ic">✉</div><div class="tx">' +
      '<div class="t"><span class="mail2-dot"></span>' + (on ? '院內 365 信箱寄信中' : '已連結院內信箱，目前暫停寄送') + '</div>' +
      '<div class="s">寄件人：' + e(m.sender) + (m.linked_at ? '．' + e(window.mailWhen(m.linked_at)) + ' 連結' : '') +
      (on ? '．學員收到的寄件人會顯示這個信箱的名字' : '．暫停期間的信會保留，開始寄送後不會補寄舊信') + '</div>' +
      (m.token_error ? '<div class="s" style="color:#b3261e;font-weight:700">⚠ 院內信箱授權失效：' + e(m.token_error) + '。請按「解除連結」後重新連結。</div>' : '') +
      (S.msTested ? '<div class="s" style="color:#27500a;font-weight:700">✓ 測試信已寄到 ' + e(S.msTested) + '，請到 Outlook 收件匣確認</div>' : '') +
      '</div><button class="btn" data-act="msTest">寄測試信</button></div>';
    var k = function (l, n, c, sub) { return '<div class="mail2-k"><div class="l">' + l + '</div><b style="color:' + c + '">' + n + '</b><small>' + sub + '</small></div>'; };
    var kp = '<div class="mail2-kp">' + k('今天已寄', a.today_sent || 0, '#0f5c4a', '封') +
      k('排程中', a.queued || 0, '#0c447c', '封' + (a.next_at ? '．最近 ' + e(window.mailWhen(a.next_at, true)) : '')) +
      k('暫存未寄', m.held || 0, m.held ? '#8a5a00' : '#b8ad9e', '封．暫停寄送期間') +
      k('寄送失敗', a.failed || 0, a.failed ? '#b3261e' : '#b8ad9e', '封' + (a.failed ? '．<button class="btn sm" data-act="retryMails">全部重寄</button>' : '')) + '</div>';
    var up = (a.upcoming || []).map(function (u) {
      return '<div class="mail2-row"><span class="when">' + e(window.mailWhen(u.at, true)) + '</span><span class="what">' + window.mailWhat(u) + '</span><span class="n">' + e(u.n) + ' 封</span></div>';
    }).join('') || '<div class="mail2-empty">目前沒有排隊中的信</div>';
    var rec = (a.recent || []).map(function (r) {
      return '<div class="mail2-row"><span class="when r">' + e(window.mailWhen(r.at, true)) + '</span><span class="what">' + window.mailWhat(r) + '</span><span class="mail2-chip ms">365．' + r.ms + ' 封</span></div>';
    }).join('') || '<div class="mail2-empty">近兩週沒有寄出的信</div>';
    var two = '<div class="mail2-two"><div class="mail2-box"><h3>接下來要寄</h3>' + up + '<div class="small muted" style="margin-top:6px">上課提醒每天 09:00 左右排入並寄出。</div></div>' +
      '<div class="mail2-box"><h3>最近寄出</h3>' + rec + '</div></div>';
    var ask = S.mailAsk === 'unlink' ? '<div class="mail2-ask" role="alert">⚠ 解除連結後通知信會暫停寄出；要再寄信需重新登入微軟連結一次。<span class="sp"></span><button class="btn" data-act="mailAskNo">取消</button><button class="btn primary go" data-act="mailAskGo" data-v="unlink">確定解除</button></div>' : '';
    var foot = '<div class="mail2-foot"><span class="small muted">寄送</span><span class="mail2-seg">' +
      '<button class="btn' + (on ? ' on seg-on' : '') + '" data-act="wcpMailOn" data-v="1">' + (on ? '● ' : '') + '開始寄送</button>' +
      '<button class="btn' + (!on ? ' on seg-on' : '') + '" data-act="wcpMailOn" data-v="0">' + (!on ? '● ' : '') + '暫停寄送</button></span>' +
      '<span class="sp"></span><button class="btn ghost linkish" data-act="mailAsk" data-v="unlink">解除連結</button></div>';
    return '<div class="card stack mail2">' + head() + hero + kp + two + foot + ask + '</div>' + rem;
  };

  /* ---------- 尚未轉換的分頁 ---------- */
  function soon(title, what) {
    return '<div class="card wcp-soon"><h2>' + title + '．轉換中</h2><p class="small muted" style="margin:0">' + what +
      '這部分正在轉換到新平台，這段期間請繼續使用舊系統處理。</p></div>';
  }
  window.loadExport = function () { window.renderCourse(); };
  // 出席分頁的連結：舊系統是「網址?page=qr」，新平台由 index.html 轉到對應的檔案
  window.siteBase = function () { return location.href.split('#')[0].split('?')[0].replace(/[^/]*$/, ''); };
  window.exportTab = function () {
    var d = S.detail, dates = d.sessions.map(function (s) { return s.date; }).filter(String).sort();
    var from = S.evFrom || dates[0] || '', to = S.evTo || dates[dates.length - 1] || '';
    var h = function (t) { return '<h2 style="font-size:16px;margin:0">' + t + '</h2>'; };
    return '<div class="card stack">' + h('時數清冊') +
        '<p class="small muted" style="margin:0">這門課每位報名者每個單元一列：員工代號、姓名、單位、職類、課程、單元、日期、認證類別、單元時數、簽到簽退時間、在場分鐘、是否符合（在場達 80%）、核給時數、問卷是否已填。未到的人也會列出，核給 0 小時。</p>' +
        '<div><button class="btn primary" data-act="roster">下載時數清冊（CSV）</button></div></div>' +
      '<div class="card stack">' + h('評鑑匯出') +
        '<p class="small muted" style="margin:0">下載一份 Excel：「課程清單」（各單元報名、出席、符合人數、出席率、問卷回收率、滿意度平均）、「出席與時數」（同時數清冊）、「個人時數彙總」（每人核給時數合計）。取消勾選「只含這門課」可匯出起訖日期間的所有課程。</p>' +
        '<div class="row"><label class="f" style="max-width:180px"><span>起日</span><input type="date" id="ev-from" value="' + e(from) + '"></label>' +
        '<label class="f" style="max-width:180px"><span>迄日</span><input type="date" id="ev-to" value="' + e(to) + '"></label>' +
        '<label class="toggle"><input type="checkbox" id="ev-only"' + (S.evAll ? '' : ' checked') + '>只含這門課</label></div>' +
        '<div><button class="btn primary" data-act="wcpEvExport">下載評鑑匯出（Excel）</button></div></div>' +
      '<div class="card stack">' + h('結案報告') +
        '<p class="small muted" style="margin:0">下載一份 Word 檔：課程基本資料（日期、地點、講師、認證、報名人數）、各單元出席與時數、課後問卷回收率與滿意度、意見標籤統計、講師回覆。可在 Word 裡再編修。</p>' +
        '<div><button class="btn primary" data-act="wcpClosing">下載結案報告（Word）</button></div></div>';
  };
  window.svAiCard = function () { return ''; };  // AI 整理意見：轉換後再開放
  // 課後問卷填寫期間：承辦人可設定整個單元的開放與截止時間（空白開放時間＝單元開始時）
  var surveyTab0 = window.surveyTab;
  window.surveyTab = function () {
    var html = surveyTab0.apply(this, arguments), t = S.sv;
    if (!t || S.svEdit) return html;
    var dt = function (v) { return v ? String(v).replace(' ', 'T') : ''; };
    var row = '<div class="row sv-win" style="align-items:flex-end;gap:10px">' +
      '<label class="f" style="max-width:230px"><span>開放填寫</span><input type="datetime-local" id="sv-open" value="' + e(dt(t.open_at)) + '"></label>' +
      '<label class="f" style="max-width:230px"><span>截止</span><input type="datetime-local" id="sv-due" value="' + e(dt(t.due_at)) + '"></label>' +
      '<button class="btn sm primary" data-act="wcpSvWin">儲存填寫期間</button>' +
      '<span class="small muted">目前第 ' + t.version + ' 版．' + (t.open_custom ? '' : '開放時間預設為單元開始時．') + '個別學員仍可在下方延長</span></div>';
    return html.replace(/<div class="row"><span class="small muted">截止 [^<]*．目前第 \d+ 版<\/span><\/div>/, row);
  };
  /* ---------- 總覽：通知信、上課提醒（圖 5 ⑫⑬） ---------- */
  var mailOv = null;
  function loadMailOv() {
    if (mailOv) return;
    mailOv = {};
    A.rpc('admin_mail_overview').then(function (o) { mailOv = o || {}; if (S.view === 'course' && S.tab === 'overview') window.renderCourse(); }, function () { /* 略過 */ });
  }
  function regMailLine() {
    if (!S.regs) return '';
    var sent = 0, fail = 0;
    S.regs.forEach(function (r) { (r.mails || []).forEach(function (m) { if (m.kind === 'reg_ok' || m.kind === 'promoted') { if (m.status === 'sent') sent++; else if (m.status === 'failed') fail++; } }); });
    return '<div class="ov-line ' + (fail ? 'bad' : 'ok') + '">✉ 通知信：報名成功 ' + sent + ' 封已寄出・' + fail + ' 封失敗</div>';
  }
  function remindLine() {
    loadMailOv();
    var d = S.detail; if (!d) return '';
    var today = window.todayYmd(), next = d.sessions.map(function (s) { return s.date; }).filter(function (x) { return x && x >= today; }).sort()[0];
    if (!next) return '';
    if (!mailOv || !mailOv.linked || !mailOv.enabled) return '<div class="ov-line info">✉ 上課提醒：院內信箱尚未開始寄送，提醒信暫不寄出</div>';
    var days = []; if (mailOv.remind_d3) days.push(window.addDays(next, -3)); if (mailOv.remind_d1) days.push(window.addDays(next, -1));
    days = days.filter(function (x) { return x >= today; });
    return days.length ? '<div class="ov-line info">✉ 上課提醒：' + days.map(window.mdShort).join('、') + ' 09:00 自動寄給已報名者</div>' : '';
  }
  var ovCalm0 = window.ovCalm, ovCard0 = window.ovCard;
  window.ovCard = function (mod, title, items, foot) {
    return ovCard0(mod, title, items, mod === 'reg' ? (foot || '') + regMailLine() : foot);
  };
  window.ovCalm = function (mod, title, msg, detail, actions, foot) {
    if (mod === 'reg') return ovCalm0(mod, title, msg, detail, actions, (foot || '') + regMailLine());
    if (mod === 'attend') return ovCalm0(mod, title, msg, detail, actions, (foot || '') + remindLine());
    return ovCalm0.apply(this, arguments);
  };

  /* ---------- 課程頁工具列：寄公告信、變更紀錄（圖 5 ⑪） ---------- */
  var renderCourse0 = window.renderCourse;
  window.renderCourse = function () {
    renderCourse0.apply(this, arguments);
    if (!S.detail) return;
    var bar = document.querySelector('.topbar2');
    if (bar && !bar.querySelector('[data-act="wcpNotice"]')) {
      var ref = bar.querySelector('[data-act="copyCourse"]');
      var mk = function (act, text) { var b = document.createElement('button'); b.className = 'btn ghost' + (S.wcpPanel === act ? ' on' : ''); b.setAttribute('data-act', act); b.textContent = text; return b; };
      if (ref) { bar.insertBefore(mk('wcpNotice', '✉ 寄公告信'), ref); bar.insertBefore(mk('wcpAudit', '變更紀錄'), ref); }
    }
    var body = document.querySelector('.mod-body');
    if (body && S.wcpPanel) body.insertAdjacentHTML('afterbegin', S.wcpPanel === 'wcpNotice' ? noticePanel() : auditPanel());
  };
  function noticePanel() {
    var n = S.wcpNt || (S.wcpNt = { subject: '', body: '', wait: false });
    return '<div class="card stack wcp-panel" style="border:2px solid #d9cdf3"><div class="row" style="justify-content:space-between"><h2>寄公告信給這門課的報名者</h2><button class="btn sm" data-act="wcpPanelClose">關閉</button></div>' +
      '<p class="small muted" style="margin:0">教室異動、時間調整、上課前提醒帶什麼等臨時通知。每人一封，信中附上課資訊與「查看或取消報名」按鈕。</p>' +
      '<label class="f"><span>主旨（信件主旨會是「【課程公告】課名｜主旨」）</span><input type="text" id="wnt-sub" maxlength="80" value="' + e(n.subject) + '" placeholder="例：上課教室異動"></label>' +
      '<label class="f"><span>內容</span><textarea id="wnt-body" maxlength="3000" placeholder="例：因場地調整，本次課程改至第一醫療大樓 10 樓 第二會議室。">' + e(n.body) + '</textarea></label>' +
      '<label class="toggle"><input type="checkbox" id="wnt-wait"' + (n.wait ? ' checked' : '') + '><span>候補中的學員也寄</span></label>' +
      '<div class="row"><button class="btn primary" data-act="wcpNoticeSend">寄出公告信</button></div></div>';
  }
  var AU_ACT = { insert: '新增', update: '修改', delete: '刪除' }, AU_TBL = { courses: '課程', sessions: '單元', registrations: '報名' };
  var AU_FIELD = { title: '課名', status: '狀態', capacity: '名額', venue: '地點', reg_open_at: '報名開始', reg_close_at: '報名截止', date: '日期', start_time: '開始',
    end_time: '結束', hours: '時數', email: '信箱', name: '姓名', unit: '單位', group_no: '組別', cancel_reason: '取消原因', lecturer_ids: '講師', description: '說明' };
  function auditText(a) {
    var who = a.table === 'registrations' ? (a.after || a.before || {}).name || '' : '';
    if (a.action === 'update' && a.before && a.after) {
      var ch = Object.keys(AU_FIELD).filter(function (k) { return JSON.stringify(a.before[k]) !== JSON.stringify(a.after[k]); });
      if (a.table === 'registrations' && ch.indexOf('status') >= 0) return who + '：' + (window.REG_STATUS[a.before.status] || a.before.status) + ' → ' + (window.REG_STATUS[a.after.status] || a.after.status);
      if (!ch.length) return '';
      return (who ? who + '：' : '') + ch.map(function (k) { return AU_FIELD[k]; }).join('、');
    }
    return who || (a.after || a.before || {}).title || a.record_id;
  }
  function auditPanel() {
    var list = S.wcpAudit;
    var rows = list ? list.map(function (a) { var t = auditText(a); return t ? '<div class="wcp-au"><span class="muted">' + e(String(a.at ? window.WCP_tp(a.at) : '').slice(5)) + '</span><span><b>' + e(AU_TBL[a.table] || a.table) + e(AU_ACT[a.action] || a.action) + '</b>　' + e(t) + '<span class="small muted">．' + e(a.actor === 'system' ? '學員／系統' : a.actor) + '</span></span></div>' : ''; }).join('') : '';
    return '<div class="card stack wcp-panel"><div class="row" style="justify-content:space-between"><h2>變更紀錄</h2><button class="btn sm" data-act="wcpPanelClose">關閉</button></div>' +
      (!list ? '<p class="muted">讀取中…</p>' : rows || '<p class="muted">還沒有變更紀錄</p>') + '</div>';
  }
  window.WCP_tp = function (iso) {
    var d = new Date(iso); if (isNaN(d)) return String(iso || '');
    var t = new Date(d.getTime() + 8 * 3600000), p = function (n) { return ('0' + n).slice(-2); };
    return t.getUTCFullYear() + '-' + p(t.getUTCMonth() + 1) + '-' + p(t.getUTCDate()) + ' ' + p(t.getUTCHours()) + ':' + p(t.getUTCMinutes());
  };

  /* ---------- 學員報名：目前報名人數、即時更新、新版名單（圖 6 v2） ---------- */
  function mailChips(r) {
    return (r.mails || []).filter(function (m) { return MAIL_CHIP[m.kind]; }).map(function (m) {
      var cls = m.status === 'sent' ? '' : m.status === 'failed' ? ' f' : m.status === 'held' || m.status === 'skipped' ? ' h' : ' q';
      var mark = m.status === 'sent' ? '✓ ' : m.status === 'failed' ? '! ' : '';
      var tip = MAIL_CHIP[m.kind] + '：' + ({ sent: '已寄出', failed: '寄送失敗' + (m.error ? '（' + m.error + '）' : ''), held: '暫停寄送中，未寄出', skipped: '不需寄送', queued: '排隊中', sending: '寄送中' }[m.status] || m.status) + (m.at ? '．' + m.at : '');
      return '<span class="mc' + (m.kind === 'notice' && m.status === 'sent' ? ' n' : cls) + '" title="' + e(tip) + '">' + mark + MAIL_CHIP[m.kind] + (m.status === 'failed' ? '（失敗）' : '') + '</span>';
    }).join('') || '<span class="small muted">—</span>';
  }
  function nowCard(c, all) {
    var reg = all.filter(function (r) { return r.status === 'registered'; }).length, cap = Number(c.capacity) || 0;
    var pct = cap ? Math.min(100, Math.round(reg * 100 / cap)) : 0, left = Math.max(0, cap - reg);
    var stTag = c.status === 'open' ? (left ? '<span class="rg2-tag open">報名中</span>' : '<span class="rg2-tag full">已額滿</span>') : '<span class="rg2-tag" style="background:#efe9e1;color:#5c4a3a">' + e(window.STATUS[c.status] || c.status) + '</span>';
    var last = all.filter(function (r) { return r.status !== 'cancelled'; }).sort(function (a, b) { return a.created_at < b.created_at ? 1 : -1; })[0];
    var live = S.wcpNew ? '↻ 即時更新・剛有新報名（' + e(S.wcpNew.name) + '，' + ago(S.wcpNew.at) + '）'
      : '↻ 即時更新・' + (last ? '最近一筆報名 ' + e(ago(last.created_at)) : '尚無報名');
    return '<div class="rg2-now"><div class="h">目前報名人數<span class="sp"></span><span class="rg2-tag">即時更新</span></div>' +
      '<div class="rg2-big"><b>' + reg + '</b><span>/ ' + e(cap || '—') + '</span><span class="pct">已報名 ' + pct + '%</span></div>' +
      '<div class="rg2-bar"><i style="width:' + pct + '%"></i></div>' +
      '<div class="rg2-left"><span>👥 尚餘 ' + left + ' 個名額</span>' + stTag + '</div>' +
      '<div class="rg2-live' + (S.wcpFlash ? ' flash' : '') + '" id="rg2-live">' + live + '</div></div>';
  }
  window.regTab = function () {
    if (!S.regs) return '<div class="empty">載入中…</div>';
    var c = S.detail.course, all = S.regs;
    var showGroup = c.grouping_on === true, showUnit = S.detail.sessions.length > 1;
    var n = function (s) { return all.filter(function (r) { return r.status === s; }).length; };
    var q = (S.regQ || '').toLowerCase(), fs = S.regSt || '';
    var preOn = window.preNeeded_(c), fp = preOn ? S.regPre || '' : '';
    var rows = all.filter(function (r) {
      if (fs && r.status !== fs) return false;
      if (!fs && !S.regShowCx && r.status === 'cancelled') return false;
      if (fp && (r.status !== 'registered' || (fp === 'none' ? r.pre : r.pre !== fp))) return false;
      return !q || [r.name, r.emp_id, r.unit].some(function (v) { return String(v || '').toLowerCase().indexOf(q) >= 0; });
    });
    var sel = S.regSel || {}, selRows = all.filter(function (r) { return sel[r.reg_id]; });
    var pickable = rows.filter(function (r) { return r.status !== 'cancelled'; });
    var allOn = pickable.length && pickable.every(function (r) { return sel[r.reg_id]; });
    var selPending = selRows.filter(function (r) { return r.status === 'pending'; }).length;
    var bar = selRows.length ? '<div class="reg-bulk"><strong>已勾選 ' + selRows.length + ' 筆</strong>' +
      (selPending ? '<button class="btn sm primary" data-act="regApproveSel">核准勾選（' + selPending + '）</button>' : '') +
      '<button class="btn sm" data-act="ntJump">寄課前確認信</button>' +
      '<button class="btn sm" data-act="wcpCsvSel">匯出勾選 CSV</button>' +
      '<button class="btn sm danger" data-act="regCancelSel">取消勾選的報名</button>' +
      '<button class="btn sm" data-act="regSelClear">清除勾選</button></div>' : '';
    bar = window.approveAskHtml(c) + bar;
    var kp = function (label, v, act) { return '<button class="rg2-k' + (fs === act ? ' on' : '') + '" data-act="regStQuick" data-v="' + act + '"><span class="l">' + label + '</span><b>' + v + '<small>人</small></b></button>'; };
    var failed = function (r) { return (r.mails || []).some(function (m) { return m.status === 'failed'; }); };
    return window.regForm() + window.importCard() +
      '<div class="rg2-top">' + nowCard(c, all) + kp('待審核', n('pending'), 'pending') + kp('候補', n('waitlisted'), 'waitlisted') + kp('已取消', n('cancelled'), 'cancelled') + '</div>' +
      (preOn ? '<div class="card stack"><div class="row" style="justify-content:space-between"><h2>課前確認單</h2>' + (S.detail.links.preconfirm ? '<button class="btn sm" data-copy="' + e(new URL(S.detail.links.preconfirm, location.href).href) + '">複製確認單連結</button>' : '') + '</div>' + window.preStrip(all, preOn) + '</div>' : '') +
      '<div class="card stack"><div class="row" style="justify-content:space-between">' +
        '<h2>報名名單</h2>' +
        '<div class="row">' + (n('pending') ? '<button class="btn sm primary" data-act="regApproveAll">核准全部待審核（' + n('pending') + '）</button>' : '') +
        '<button class="btn sm" data-act="regFill" title="依全院名冊補上空白的單位、職類；信箱改為院內信箱，個人信箱保留並存">從全院名冊補齊資料</button>' +
        '<button class="btn sm" data-act="regImport">⇪ 匯入名單</button><button class="btn sm" data-act="regAdd">＋ 手動新增</button><button class="btn sm" data-act="regExport">匯出 CSV</button></div></div>' +
      '<div class="row"><input type="text" id="reg-q" placeholder="搜尋姓名、員工代號、單位" value="' + e(S.regQ || '') + '" style="max-width:280px">' +
        '<select id="reg-st" style="max-width:140px"><option value="">全部狀態</option>' + Object.keys(window.REG_STATUS).map(function (k) {
          return '<option value="' + k + '"' + (fs === k ? ' selected' : '') + '>' + window.REG_STATUS[k] + '</option>'; }).join('') + '</select>' +
        '<span class="small muted">' + rows.length + ' 筆</span>' +
        (!fs && n('cancelled') ? '<label class="small muted" style="display:inline-flex;gap:4px;align-items:center;cursor:pointer"><input type="checkbox" data-act="wcpShowCx"' + (S.regShowCx ? ' checked' : '') + '>顯示已取消（' + n('cancelled') + '）</label>' : '') +
        '</div>' + bar +
      (rows.length ? '<div class="table-wrap"><table class="reg-table rg2"><thead><tr>' +
        '<th class="ck"><input type="checkbox" id="reg-all" aria-label="全選"' + (allOn ? ' checked' : '') + (pickable.length ? '' : ' disabled') + '></th>' +
        '<th>姓名</th><th>單位・職類</th><th>信箱</th>' + (showUnit ? '<th>單元</th>' : '') + (showGroup ? '<th>組別</th>' : '') + '<th>報名狀態</th>' + (preOn ? '<th>課前確認</th>' : '') + '<th>通知信</th><th>報名時間</th><th></th></tr></thead><tbody>' +
        rows.map(function (r) {
          var off = r.status === 'cancelled', stx = r.status === 'waitlisted' ? '候補 ' + r.waitlist_no : window.REG_STATUS[r.status] || r.status;
          var cls = off ? 'muted' : sel[r.reg_id] ? 'on' : failed(r) ? 'mfail' : '';
          return '<tr' + (cls ? ' class="' + cls + '"' : '') + '>' +
            '<td class="ck">' + (off ? '' : '<input type="checkbox" class="reg-ck" value="' + e(r.reg_id) + '" aria-label="勾選 ' + e(r.name) + '"' + (sel[r.reg_id] ? ' checked' : '') + '>') + '</td>' +
            '<td class="who nw"><b>' + e(r.name) + '</b><span>' + e(r.emp_id) + '</span></td>' +
            '<td class="uj"><b>' + e(r.unit || '—') + '</b><span>' + e(String(r.job_category || '').replace(/（.*）$/, '')) + '</span></td>' +
            '<td class="em">' + e(r.email) + window.staffTag(r) + (r.alt_email ? '<div class="small muted">個人：' + e(r.alt_email) + '</div>' : '') + '</td>' +
            (showUnit ? '<td class="nw">' + e(window.regUnits(r)) + '</td>' : '') + (showGroup ? '<td class="nw">' + e(r.group_no || '—') + '</td>' : '') +
            '<td><span class="rs ' + e(r.status) + '">' + e(stx) + '</span></td>' + (preOn ? '<td class="nw">' + window.preCell(r) + '</td>' : '') +
            '<td>' + mailChips(r) + '</td>' +
            '<td class="small muted nw" title="' + e(r.created_at) + '">' + e(String(r.created_at || '').slice(5, 16).replace('-', '/')) + '</td>' +
            '<td class="acts">' + (r.status === 'pending' ? '<button class="btn sm primary" data-act="regApprove" data-id="' + e(r.reg_id) + '">核准</button> ' : '') +
              '<button class="btn sm" data-act="regEdit" data-id="' + e(r.reg_id) + '">修改</button>' +
              (!off ? '<button class="lnk-x" data-act="regCancel" data-id="' + e(r.reg_id) + '">取消</button>' : '') + '</td></tr>';
        }).join('') + '</tbody></table></div>' : '<div class="empty">' + (all.length ? '沒有符合的報名' : '還沒有人報名') + '</div>') + '</div>' +
      window.noticeCard(selRows);
  };
  // 即時更新：在「學員報名」分頁時每 15 秒重新讀取名單；有新報名就更新人數卡
  setInterval(function () {
    if (document.hidden || S.view !== 'course' || S.tab !== 'reg' || !S.detail || !S.regs) return;
    var id = S.detail.course.course_id;
    API.api_listRegs('', id).then(function (r) {
      if (!S.detail || S.detail.course.course_id !== id || JSON.stringify(r) === JSON.stringify(S.regs)) return;
      var had = {}; S.regs.forEach(function (x) { had[x.reg_id] = true; });
      var fresh = r.filter(function (x) { return !had[x.reg_id] && x.status !== 'cancelled'; }).sort(function (a, b) { return a.created_at < b.created_at ? 1 : -1; })[0];
      if (fresh) S.wcpNew = { name: fresh.name, at: fresh.created_at };
      S.regs = r; S.wcpFlash = true;
      var a = document.activeElement, busy = a && a !== document.body && app.contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName);
      if (busy || S.regEdit || S.regImport) { var lv = $('rg2-live'); if (lv) lv.textContent = '↻ 名單有更新，完成編輯後會顯示'; return; }
      var y = window.scrollY; window.renderCourse(); window.scrollTo(0, y); S.wcpFlash = false;
    }, function () { /* 下次再試 */ });
  }, 15000);
  var app = $('app');

  /* ---------- 舊系統資料搬家：上傳舊試算表（Excel），瀏覽器讀取後匯入 ---------- */
  var LEGACY_SHEETS = { lecturers: 'Lecturers', courses: 'Courses', sessions: 'Sessions', registrations: 'Registrations', attendance: 'Attendance',
    survey_responses: 'SurveyResponses', pre_confirms: 'PreConfirms', lecturer_prep: 'LecturerPrep', materials: 'Materials', lecturer_replies: 'LecturerReplies' };
  var LEGACY_TEXT = { lecturers: '講師', courses: '課程', sessions: '單元', registrations: '報名', attendance: '出席', survey_responses: '課後問卷',
    pre_confirms: '課前確認單', lecturer_prep: '講師課前確認', materials: '講義', lecturer_replies: '講師回覆' };
  window.wcpLoadXlsx = function () { return loadXlsx(); };
  function loadXlsx() {
    if (window.XLSX) return Promise.resolve(window.XLSX);
    return new Promise(function (ok, no) {
      var sc = document.createElement('script'); sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
      sc.onload = function () { ok(window.XLSX); }; sc.onerror = function () { no(new Error('讀取 Excel 的元件載入失敗，請檢查網路後再試')); };
      document.head.appendChild(sc);
    });
  }
  // 讀一個分頁：日期／時間儲存格用 Excel 序號自行換算（不經時區），其餘照文字
  function readSheet(X, ws) {
    if (!ws || !ws['!ref']) return [];
    var rg = X.utils.decode_range(ws['!ref']), p2 = function (n) { return ('0' + n).slice(-2); };
    var val = function (c) {
      if (!c) return '';
      if (c.t === 'n' && c.z && X.SSF.is_date(c.z)) {
        var days = Math.floor(c.v), mins = Math.round((c.v - days) * 1440);
        if (mins === 1440) { days++; mins = 0; }
        var hm = p2(Math.floor(mins / 60)) + ':' + p2(mins % 60);
        if (days === 0) return hm;
        var d = new Date(Date.UTC(1899, 11, 30) + days * 86400000);
        var ymd = d.getUTCFullYear() + '-' + p2(d.getUTCMonth() + 1) + '-' + p2(d.getUTCDate());
        return mins ? ymd + ' ' + hm : ymd;
      }
      if (c.t === 'b') return c.v ? 'TRUE' : 'FALSE';
      return c.v === null || c.v === undefined ? '' : String(c.v);
    };
    var head = [];
    for (var cc = rg.s.c; cc <= rg.e.c; cc++) head.push(String(val(ws[X.utils.encode_cell({ r: rg.s.r, c: cc })])).trim());
    var out = [];
    for (var r = rg.s.r + 1; r <= rg.e.r; r++) {
      var o = {}, any = false;
      for (var c2 = rg.s.c; c2 <= rg.e.c; c2++) {
        if (!head[c2 - rg.s.c]) continue;
        var v = val(ws[X.utils.encode_cell({ r: r, c: c2 })]); o[head[c2 - rg.s.c]] = v; if (v !== '') any = true;
      }
      if (any) out.push(o);
    }
    return out;
  }
  window.wcpReadSheet = readSheet;
  function legacyCard() {
    var L = S.legacy || {};
    var head = '<div class="row" style="justify-content:space-between"><h2 style="margin:0;font-size:17px">從舊系統匯入</h2><button class="btn sm ghost" data-act="wcpLegacyClose">關閉</button></div>';
    var how = '<p class="small muted" style="margin:0">1. 開啟舊系統的試算表「工作坊課程平台」，選「檔案 → 下載 → Microsoft Excel（.xlsx）」。2. 在下方選擇下載的檔案，確認內容後按「開始匯入」。' +
      '可以重複匯入：已搬過的不會重複建立，報名狀態會更新成舊系統最新的樣子；不會寄任何通知信。新平台已有的課程（例如 C2026-002）保留新平台的課程與報名。</p>';
    var body = '';
    if (L.busy) body = '<div class="empty">' + e(L.busy) + '</div>';
    else if (L.result) {
      var r = L.result;
      body = '<div class="alert ok" role="status">匯入完成：新課程 ' + r.courses + ' 門（' + e((r.new_courses || []).join('、') || '無') + '）、單元 ' + r.sessions + '、新講師 ' + r.lecturers +
        '、報名新增 ' + r.registrations + ' 筆（更新 ' + r.registrations_updated + ' 筆）、出席 ' + r.attendance + '、課後問卷 ' + r.survey_responses + '、課前確認單 ' + r.pre_confirms +
        '、講師課前確認 ' + r.lecturer_prep + '、講義 ' + r.materials + '</div>' +
        ((r.skipped || []).length ? '<ul class="small">' + r.skipped.map(function (x) { return '<li>' + e(x.course_id + ' ' + x.title) + '：' + e(x.reason) + '</li>'; }).join('') + '</ul>' : '');
    } else if (L.data) {
      var d = L.data;
      body = '<div class="small"><b>' + e(L.file) + '</b>　' + Object.keys(LEGACY_SHEETS).map(function (k) { return LEGACY_TEXT[k] + ' ' + (d[k] || []).length; }).join('・') + '</div>' +
        '<div class="table-wrap"><table><thead><tr><th>課程</th><th>名稱</th><th>上課日</th><th>報名</th><th>新平台</th></tr></thead><tbody>' +
        (d.courses || []).map(function (c) {
          var dates = (d.sessions || []).filter(function (s) { return s.course_id === c.course_id; }).map(function (s) { return String(s.date).slice(0, 10); }).join('、');
          var n = (d.registrations || []).filter(function (r) { return r.course_id === c.course_id; }).length;
          var has = (S.courses || []).some(function (x) { return x.course_id === c.course_id; });
          return '<tr><td>' + e(c.course_id) + '</td><td>' + e(c.title) + '</td><td>' + e(dates) + '</td><td>' + n + '</td><td>' + (has ? '已有，保留新平台版本' : '新搬入') + '</td></tr>';
        }).join('') + '</tbody></table></div>' +
        '<div class="row"><button class="btn primary" data-act="wcpLegacyGo">開始匯入</button><button class="btn" data-act="wcpLegacyReset">重新選擇檔案</button></div>';
    } else body = '<label class="f"><span>舊系統試算表（.xlsx）</span><input type="file" id="legacy-file" accept=".xlsx"></label>';
    return '<div class="card stack" id="wcp-legacy">' + head + how + (L.err ? '<div class="alert err">' + e(L.err) + '</div>' : '') + body + '</div>';
  }
  var renderList1 = window.renderList;
  window.renderList = function () {
    renderList1.apply(this, arguments);
    var bar = document.querySelector('.topbar2');
    if (bar && !bar.querySelector('[data-act="wcpLegacy"]')) {
      var b = document.createElement('button'); b.className = 'btn' + (S.showLegacy ? ' on' : ''); b.setAttribute('data-act', 'wcpLegacy'); b.textContent = '舊系統匯入';
      var ref = bar.querySelector('[data-act="staffImport"]'); if (ref) ref.after(b); else bar.appendChild(b);
    }
    if (S.showLegacy) {
      var pills = document.querySelector('.fp2s');
      if (pills && !document.getElementById('wcp-legacy')) pills.insertAdjacentHTML('beforebegin', legacyCard());
      var f = document.getElementById('legacy-file');
      if (f) f.onchange = function () {
        var file = f.files[0]; if (!file) return;
        S.legacy = { busy: '讀取檔案中…' }; window.renderList();
        Promise.all([loadXlsx(), file.arrayBuffer()]).then(function (r) {
          var wb = r[0].read(r[1], { type: 'array', cellNF: true }), data = {}, miss = [];
          Object.keys(LEGACY_SHEETS).forEach(function (k) {
            var ws = wb.Sheets[LEGACY_SHEETS[k]];
            if (!ws) { if (k === 'courses' || k === 'registrations') miss.push(LEGACY_SHEETS[k]); data[k] = []; return; }
            data[k] = readSheet(r[0], ws);
          });
          if (miss.length) throw new Error('這個檔案找不到分頁：' + miss.join('、') + '（請確認是舊系統的「工作坊課程平台」試算表）');
          S.legacy = { data: data, file: file.name }; window.renderList();
        }).catch(function (er) { S.legacy = { err: er.message || String(er) }; window.renderList(); });
      };
    }
  };
  /* ---------- 修改報名：員工代號可更正（填錯或名冊找不到時） ---------- */
  var renderCourse1 = window.renderCourse;
  window.renderCourse = function () {
    renderCourse1.apply(this, arguments);
    var ed = S.regEdit;
    if (!ed || ed.mode !== 'edit' || $('rf-emp_id')) return;
    var lock = document.querySelector('.card .grid2 label.f input[disabled]');
    if (lock) { lock.disabled = false; lock.id = 'rf-emp_id'; }
  };
  var upd0 = API.api_updateReg;
  API.api_updateReg = function (t, regId, patch) {
    var el = $('rf-emp_id');
    if (el && S.regEdit && S.regEdit.mode === 'edit') patch = Object.assign({}, patch, { emp_id: el.value.trim() });
    return upd0(t, regId, patch);
  };

  /* ---------- 講師簡介（報名頁顯示）：講師表單加一欄 ---------- */
  var renderForm0 = window.renderForm;
  window.renderForm = function () {
    renderForm0.apply(this, arguments);
    var f = document.querySelector('.lec-form .grid2');
    if (f && !$('nl-bio')) {
      var id = (S.editLecturer || {}).id, l = id ? window.lecturerById(id) || {} : {};
      f.insertAdjacentHTML('beforeend', '<label class="f" style="grid-column:1/-1"><span>講師簡介（選填，報名頁顯示，500 字內）</span><textarea id="nl-bio" maxlength="500" rows="3">' + e(l.bio || '') + '</textarea></label>');
    }
  };
  ['api_addLecturer', 'api_updateLecturer'].forEach(function (k) {
    var f0 = API[k];
    API[k] = function () {
      var a = [].slice.call(arguments), bio = $('nl-bio');
      var last = a[a.length - 1];
      if (bio && last && typeof last === 'object') last.bio = bio.value;
      return f0.apply(this, a);
    };
  });

  /* ---------- 查詢學員：出席與時數轉換前，列出報名紀錄 ---------- */
  var recordCard0 = window.recordCard;
  window.recordCard = function () {
    var html = recordCard0.apply(this, arguments), r = S.rec;
    if (r && r.regs) {
      html = html.replace('<div class="small muted">有報名紀錄，但還沒有出席紀錄</div>',
        '<div class="table-wrap"><table><thead><tr><th>上課日期</th><th>課程</th><th>報名狀態</th></tr></thead><tbody>' +
        (r.regs.length ? r.regs.map(function (x) { return '<tr><td class="small">' + e(x.date || '—') + '</td><td>' + e(x.title) + '<div class="small muted">' + e(x.course_id) + '</div></td><td>' + e(window.REG_STATUS[x.status] || x.status) + '</td></tr>'; }).join('')
          : '<tr><td colspan="3" class="muted">沒有報名紀錄</td></tr>') + '</tbody></table></div><div class="small muted">出席與時數紀錄轉換後會顯示在這裡。</div>');
    }
    return html;
  };

  /* ---------- 新功能的按鈕 ---------- */
  document.addEventListener('click', function (ev) {
    var el = ev.target.closest && ev.target.closest('[data-act^="wcp"]');
    if (!el || el.disabled) return;
    var act = el.getAttribute('data-act');
    ev.stopPropagation();
    if (act === 'wcpNotice' || act === 'wcpAudit') {
      S.wcpPanel = S.wcpPanel === act ? null : act;
      if (act === 'wcpAudit' && S.wcpPanel) { S.wcpAudit = null; API.api_courseAudit('', S.detail.course.course_id).then(function (r) { S.wcpAudit = r || []; window.renderCourse(); }, window.showError); }
      window.renderCourse(); window.scrollTo(0, 0); return;
    }
    if (act === 'wcpPanelClose') { S.wcpPanel = null; window.renderCourse(); return; }
    if (act === 'wcpNoticeSend') {
      var n = S.wcpNt; n.subject = $('wnt-sub').value.trim(); n.body = $('wnt-body').value.trim(); n.wait = $('wnt-wait').checked;
      if (!n.subject || !n.body) return window.toast('請填寫主旨與內容');
      el.disabled = true; el.textContent = '寄送中…';
      API.api_sendNotice('', S.detail.course.course_id, n.subject, n.body, n.wait).then(function (r) {
        S.wcpNt = null; S.wcpPanel = null; window.toast('公告信已排入寄送：' + r.count + ' 封，約 1 分鐘內寄出'); window.renderCourse();
      }, function (er) { el.disabled = false; el.textContent = '寄出公告信'; window.showError(er); });
      return;
    }
    if (act === 'wcpSvWin') {
      var o = $('sv-open').value.replace('T', ' '), d = $('sv-due').value.replace('T', ' ');
      if (!d) return window.toast('請填截止時間');
      el.disabled = true;
      API.api_surveyWindow('', S.svSid, o, d).then(function (r) {
        S.sv.open_at = r.open_at; S.sv.due_at = r.due_at; S.sv.open_custom = !!o; window.renderCourse();
        window.toast('已更新填寫期間：' + r.open_at + ' ～ ' + r.due_at);
      }, function (er) { el.disabled = false; window.showError({ message: (er.details && er.details.join('、')) || er.message }); });
      return;
    }
    if (act === 'wcpEvExport') {
      S.evFrom = $('ev-from').value; S.evTo = $('ev-to').value; S.evAll = !$('ev-only').checked;
      var f = S.evAll ? { from: S.evFrom, to: S.evTo } : { course_id: S.detail.course.course_id };
      if (S.evAll && (!f.from || !f.to)) return window.toast('請選擇起訖日期');
      el.disabled = true; el.textContent = '產生中…';
      API.api_evaluationExport('', f).then(function (r) {
        var a = document.createElement('a'); a.href = URL.createObjectURL(r.blob); a.download = r.filename; document.body.appendChild(a); a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
        window.toast('已下載（' + r.sessions + ' 個單元）'); window.renderCourse();
      }, function (er) { window.renderCourse(); window.showError({ message: (er.details && er.details.join('、')) || er.message }); });
      return;
    }
    if (act === 'wcpClosing') {
      el.disabled = true; el.textContent = '產生中…';
      API.api_closingReport('', S.detail.course.course_id).then(function (r) {
        var a = document.createElement('a'); a.href = URL.createObjectURL(r.blob); a.download = r.filename; document.body.appendChild(a); a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
        window.toast('已下載結案報告'); window.renderCourse();
      }, function (er) { window.renderCourse(); window.showError(er); });
      return;
    }
    if (act === 'exportResp') {
      API.api_exportBoard('', el.getAttribute('data-id')).then(function (r) { window.downloadText(r.filename, r.csv, 'text/csv;charset=utf-8'); }, window.showError);
      return;
    }
    if (act === 'wcpLegacy') { S.showLegacy = !S.showLegacy; if (!S.showLegacy) S.legacy = null; window.renderList(); return; }
    if (act === 'wcpLegacyClose') { S.showLegacy = false; S.legacy = null; window.renderList(); return; }
    if (act === 'wcpLegacyReset') { S.legacy = null; window.renderList(); return; }
    if (act === 'wcpLegacyGo') {
      var data = S.legacy && S.legacy.data; if (!data) return;
      S.legacy = { busy: '匯入中，請稍候（約 10–30 秒）…', file: S.legacy.file }; window.renderList();
      A.rpc('admin_lg_legacy_import', { p: data }).then(function (r) {
        S.legacy = { result: r }; window.toast('舊系統資料已匯入');
        window.loadList();
      }, function (er) { S.legacy = { err: (er.details && er.details.join('、')) || er.message }; window.renderList(); });
      return;
    }
    if (act === 'wcpShowCx') { S.regShowCx = !S.regShowCx; window.renderCourse(); return; }
    if (act === 'wcpCsvSel') {
      API.api_exportRegs('', S.detail.course.course_id).then(function (r) {
        var keep = {}, rows = r.csv.replace(/^﻿/, '').split('\r\n');
        S.regs.forEach(function (x) { if ((S.regSel || {})[x.reg_id]) keep['"' + x.reg_id + '"'] = true; });
        var out = [rows[0]].concat(rows.slice(1).filter(function (l) { return keep[l.split(',')[0]]; }));
        window.downloadText(S.detail.course.course_id + '_勾選名單.csv', '﻿' + out.join('\r\n') + '\r\n', 'text/csv;charset=utf-8');
      }, window.showError);
      return;
    }
    if (act === 'wcpMsLink') {
      el.disabled = true;
      API.api_msAuthUrl().then(function (r) { location.href = r.url; }, function (er) { el.disabled = false; window.showError(er); });
      return;
    }
    if (act === 'wcpMailOn') {
      var on = el.getAttribute('data-v') === '1';
      if (on === !!(S.mailCfg && S.mailCfg.enabled)) return;
      el.disabled = true;
      API.api_setMailProvider('', on ? 'ms365' : 'paused').then(function (m) { S.mailCfg = m; mailOv = null; window.renderList(); window.toast(on ? '已開始寄送通知信' : '已暫停寄送'); }, function (er) { el.disabled = false; window.showError(er); });
    }
  }, true);
  document.addEventListener('change', function (ev) {
    var t = ev.target;
    if (!t.classList || !t.classList.contains('wcp-rem')) return;
    var boxes = document.querySelectorAll('.wcp-rem'), v = {};
    [].forEach.call(boxes, function (b) { v[b.getAttribute('data-d')] = b.checked; b.disabled = true; });
    API.api_mailRemind('', v['3'], v['1']).then(function (m) { S.mailCfg = m; mailOv = null; window.renderList(); window.toast('已更新上課提醒設定'); },
      function (er) { window.showError(er); window.renderList(); });
  });

  /* ---------- 連結院內信箱後回到這頁（#mail/linked 或 #mail/error=…） ---------- */
  var h = location.hash;
  if (/^#mail/.test(h)) {
    history.replaceState(null, '', location.pathname + location.search);
    if (A.hasSession()) {
      S.showMail = true; window.loadMailCfg();
      if (/linked/.test(h)) window.toast('已連結院內信箱，請寄一封測試信確認');
      else { var m = /error=([^&]*)/.exec(h); window.toast('連結沒有完成：' + (m ? decodeURIComponent(m[1]) : '請再試一次')); }
    }
  } else if (/access_token=|type=recovery|error=/.test(h)) {
    location.replace('admin-new.html' + location.search + h); // 帳號確認、重設密碼信的連結交給新版頁面處理
  }
})();
