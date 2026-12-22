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
    '.rg2-now{background:#fff;border:2px solid #cfe3cf;border-radius:22px;padding:16px 18px;cursor:pointer}.rg2-now.can{border-color:#a65a2a;box-shadow:0 0 0 3px rgba(166,90,42,.12)}.rg2-now:focus-visible{outline:3px solid #a65a2a}',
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
    // 人數分配長條（人群定義 12/14）
    '.rd{background:#fff;border:1px solid var(--line);border-radius:22px;padding:16px 20px;margin-bottom:12px}',
    '.rd-h{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.rd-h h2{font-size:16px;margin:0}.rd-h .sp{flex:1}.rd-h .big{font-size:14px;color:var(--muted)}.rd-h .big b{font-size:24px;color:#a65a2a;margin-right:2px}',
    '.rd-all{border:1px solid transparent;background:none;border-radius:12px;padding:2px 10px;cursor:pointer;font:inherit}.rd-all:hover,.rd-all.on{border-color:#a65a2a;background:#f6e9df}.rd-all:focus-visible{outline:3px solid #a65a2a}',
    '.rd-sep{width:1px;align-self:stretch;background:var(--line);margin:2px 4px}',
    'button.pc-act{border:0;cursor:pointer;font:inherit}button.pc-act:hover{filter:brightness(.95);box-shadow:0 0 0 2px rgba(166,90,42,.25)}button.pc-act:focus-visible{outline:3px solid #a65a2a}',
    '.rd-pool{margin-top:12px}.rd-pool .pl{display:flex;gap:8px;align-items:baseline;font-size:13px;color:#5c4a3a;margin-bottom:4px}.rd-pool .pl b{font-size:14px;color:#201b16}',
    '.rd-bar{display:flex;height:30px;border-radius:10px;overflow:hidden;background:#f1ece4;margin-top:10px}',
    '.rd-bar button{border:0;padding:0;margin:0;cursor:pointer;color:#fff;font:600 12px/30px inherit;white-space:nowrap;overflow:hidden;text-overflow:clip;min-width:4px}',
    '.rd-bar button:focus-visible{outline:3px solid #201b16;outline-offset:-3px}.rd-bar .vac{background:repeating-linear-gradient(135deg,#f1ece4 0 6px,#e8e0d4 6px 12px);color:#6b6257;cursor:default}',
    '.rd-bar.dim button:not(.on):not(.vac){opacity:.35}',
    '.rd-leg{display:flex;flex-wrap:wrap;gap:6px 8px;margin-top:10px}',
    '.rd-c{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--line);background:#fff;border-radius:999px;padding:5px 12px;font:inherit;font-size:14px;cursor:pointer;color:#201b16}',
    '.rd-c i{width:10px;height:10px;border-radius:3px;display:inline-block}.rd-c b{font-weight:700}.rd-c.on{border-color:#a65a2a;background:#f6e9df;box-shadow:0 0 0 2px rgba(166,90,42,.15)}',
    '.rd-c.st{cursor:default}.rd-c.warn{background:#fff6e0;border-color:#f0d9a8;color:#7a4a00}.rd-c.bad{background:#fdeeee;border-color:#f3c9c9;color:#a33a3a}',
    '.rd-c:focus-visible{outline:3px solid #a65a2a;outline-offset:1px}',
    '.rd-row{display:flex;flex-wrap:wrap;gap:6px 8px;align-items:center;margin-top:8px;font-size:13px;color:var(--muted)}.rd-row>span.k{min-width:44px}',
    '.rd-f{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:12px;padding:10px 12px;border-radius:12px;background:#f6e9df;color:#7a3f1a;font-size:14px}.rd-f .sp{flex:1}',
    '.rd-live{font-size:12px;color:#27500a;margin-top:8px;font-weight:600}.rd-live.flash{animation:rg2f 1.6s ease}',
    '.rg2 td{padding-top:12px;padding-bottom:12px;vertical-align:middle}.rg2 tbody tr{height:68px}',
    '.rg3 td{padding-top:7px;padding-bottom:7px}.rg3 tbody tr{height:auto}.rg3 th{white-space:nowrap}',
    '.rg3 .uj{max-width:360px}.rg3 .uj b{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.rg3 .uj b i{font-style:normal;font-weight:400;color:#8a7f74;font-size:13px}',
    '.rg3 .uj .em{display:block;font-size:12px;color:#8a7f74;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:360px}.rg3 .uj .em em{color:#a33a3a;font-style:normal}',
    '.rg3 .who span{margin-top:0}.rg3 th.w-st,.rg3 th.w-ml{width:1%}.rg3 th.w-pre{width:1%}.rg3 th.w-ac{width:1%}.rg3 .sr{position:absolute;left:-9999px}',
    '.rg3 tr.rg2-grp td{padding:6px 14px;border-top:1px solid #e2d5c2}.rg3 tr.rg2-grp.doctor td{background:#f1f6fc}.rg3 tr.rg2-grp.medical td{background:#f2f8ee}',
    '.rg3 tr.rg2-grp b{font-size:14px}.rg3 tr.rg2-grp .rg2-pzw{margin:-6px 0}.rg3 tr.rg2-grp .btn{min-height:30px;padding:2px 12px;font-size:13px}',
    '.rg3-m{position:relative;display:inline-block}.rg3-m summary{list-style:none;cursor:pointer;width:34px;height:34px;border-radius:999px;display:flex;align-items:center;justify-content:center;font-size:20px;color:#5e5750;line-height:1}',
    '.rg3-m summary::-webkit-details-marker{display:none}.rg3-m summary:hover,.rg3-m[open] summary{background:#f2eee8}',
    '.rg3-mm{position:absolute;right:0;top:38px;z-index:20;background:#fff;border:1px solid #ddd5cb;border-radius:12px;box-shadow:0 8px 24px rgba(0,0,0,.12);padding:6px;min-width:168px;display:flex;flex-direction:column}',
    '.rg3-mm button{all:unset;cursor:pointer;padding:9px 12px;border-radius:8px;font-size:14px;color:#2e2a26;text-align:left}.rg3-mm button:hover,.rg3-mm button:focus-visible{background:#f2eee8}.rg3-mm button.x{color:#a33a3a}',
    '.rg3-pq{all:unset;cursor:pointer;background:#faefd9;color:#86560a;border-radius:999px;padding:5px 12px;font-size:13px;font-weight:700}.rg3-pq:hover{background:#f5e2bd}',
    '@media(max-width:1280px){.rg3 .w-tm{display:none}}',
    '.rg2 .who b{display:block;font-size:15px;color:#201b16}.rg2 .who span{display:block;font-size:12px;color:#8a7f74;margin-top:2px}',
    '.rg2 .uj b{display:block;font-weight:500}.rg2 .uj span{display:block;font-size:12px;color:#8a7f74}',
    '.att-v2 .uj b{display:block;font-weight:500}.att-v2 .uj span{display:block;font-size:13px;color:#8a7f74}.att-v2 .att-grp th{background:#f2eee8;color:#7a3f1a;font-size:14px;text-align:left;padding:6px 10px}',
    '.rg2 .em{font-size:13px;color:#51453a}',
    '.rs{display:inline-block;border-radius:999px;padding:2px 10px;font-size:12px;font-weight:700;white-space:nowrap}',
    '.rs.registered{background:#fdf0d8;color:#8a4d00}.rs.pending{background:#e6f1fb;color:#0c447c}.rs.waitlisted{background:#efe9e1;color:#5c4a3a}.rs.cancelled{background:#eee;color:#888}',
    '.mc{display:inline-block;border-radius:999px;padding:1px 7px;font-size:11px;font-weight:600;margin:1px 3px 1px 0;white-space:nowrap;background:#eef6ee;color:#27500a}',
    '.mc.q{background:#e6f1fb;color:#0c447c}.mc.h{background:#f2f0ec;color:#6b6257}.mc.f{background:#fdecea;color:#b3261e}.mc.n{background:#efeaf9;color:#5b3fa8}',
    '.rg2 tr.mfail td{background:#fff5f4}',
    '.rg2 tr.rg2-grp td{background:#f3efe8;padding:10px 14px;border-top:2px solid #e2d5c2}.rg2 tr.rg2-grp.doctor td{background:#e8f0fa}.rg2 tr.rg2-grp.medical td{background:#eaf4e4}.rg2 tr.rg2-grp.un td{background:#fbf0de}' +
    '.rg2 tr.rg2-grp .rg2-pzw{float:right;margin:-4px 0;display:inline-flex;gap:8px;align-items:center}.rg2 tr.rg2-grp .rg2-pz{color:#86560a;font-weight:700;font-size:14px;margin:0}' +
    '.rg2 tr.rg2-grp b{font-size:15px;margin-right:10px}.rg2 tr.rg2-grp span{margin-right:14px;font-size:13px}.rg2 tr.rg2-grp .s{color:#6b6257}' +
    '.rg2 .rg2-no{display:inline-block;min-width:20px;height:20px;line-height:20px;text-align:center;margin-right:6px;border-radius:999px;background:#efe9e1;font-style:normal;font-size:11px;font-weight:700;color:#5c4a3a;vertical-align:2px}',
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
  window.listKpis = function (all) { return listKpis0(all); };
  // 近 30 天報名／需要注意：移到課程列表最下方（12/9 使用者要求）
  var dashRenderList0 = window.renderList;
  window.renderList = function () {
    var r = dashRenderList0.apply(this, arguments);
    var pg = document.querySelector('#app .pg2');
    if (pg && S.courses && !pg.querySelector('.wd2')) pg.insertAdjacentHTML('beforeend', '<div style="margin-top:18px">' + dashHtml() + '</div>');
    return r;
  };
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
      '<div class="small muted">開課前自動寄提醒信給正取的學員（台灣時間 09:00 左右）。臨時異動請到課程頁按「寄公告信」。</div>' +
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
    S.regs.forEach(function (r) { if (r.status === 'cancelled') return; (r.mails || []).forEach(function (m) { if (m.kind === 'test') return; if (m.status === 'sent') sent++; else if (m.status === 'failed') fail++; }); });
    return '<div class="ov-line ' + (fail ? 'bad' : 'ok') + '">✉ 寄給報名者的信：已寄出 ' + sent + ' 封・失敗 ' + fail + ' 封</div>';
  }
  function remindLine() {
    loadMailOv();
    var d = S.detail; if (!d) return '';
    var today = window.todayYmd(), next = d.sessions.map(function (s) { return s.date; }).filter(function (x) { return x && x >= today; }).sort()[0];
    if (!next) return '';
    if (!mailOv || !mailOv.linked || !mailOv.enabled) return '<div class="ov-line info">✉ 上課提醒：院內信箱尚未開始寄送，提醒信暫不寄出</div>';
    var days = []; if (mailOv.remind_d3) days.push(window.addDays(next, -3)); if (mailOv.remind_d1) days.push(window.addDays(next, -1));
    days = days.filter(function (x) { return x >= today; });
    return days.length ? '<div class="ov-line info">✉ 上課提醒：' + days.map(window.mdShort).join('、') + ' 09:00 自動寄給正取者</div>' : '';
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
    var anyF = !!(S.regSt || S.regPre);
    return '<div class="rg2-now' + (anyF ? ' can' : '') + '" data-act="regStQuick" data-v="" role="button" tabindex="0" title="顯示全部報名者"><div class="h">目前報名人數<span class="sp"></span><span class="rg2-tag">即時更新</span></div>' +
      '<div class="rg2-big"><b>' + reg + '</b><span>/ ' + e(cap || '—') + '</span><span class="pct">佔名額 ' + pct + '%</span></div>' +
      '<div class="rg2-bar"><i style="width:' + pct + '%"></i></div>' +
      '<div class="rg2-left"><span>👥 尚餘 ' + left + ' 個名額</span>' + stTag + '</div>' +
      '<div class="rg2-live' + (S.wcpFlash ? ' flash' : '') + '" id="rg2-live">' + live + '</div></div>';
  }
  // 人數分配長條：正取依出席確認分段（會出席／未回覆／尚未寄出）＋空位；下面是候補、已取消與需要注意的人；點了就篩選名單
  var RD = { yes: ['會出席', '#2f7d5b'], no: ['回覆無法出席', '#b3261e'], none: ['未回覆', '#c98a1b'], unsent: ['尚未寄出', '#8a99a6'], reg: ['正取', '#a65a2a'] };
  var FLAG = { noemail: '沒有信箱', failed: '寄信失敗', prereq: '線上課程未完成' };
  function rdFlagOf(r, k, pq) {
    var hb = window.wcpSegHas ? window.wcpSegHas(k, r.reg_id) : null;  // 人群統一：以後端為準
    if (hb !== null && r.status !== 'cancelled') return hb;
    if (k === 'noemail') return r.status !== 'cancelled' && !r.email && !r.alt_email;
    if (k === 'failed') return r.status !== 'cancelled' && (r.mails || []).some(function (m) { return m.status === 'failed'; });
    if (k === 'prereq') return !!(pq && pq[r.reg_id]);
    return false;
  }
  window.wcpRdFlag = rdFlagOf;
  function distCard(c, all, preOn) {
    var fs = S.regSt || '', fp = preOn ? S.regPre || '' : '', ff = S.regFlag || '', pq = window.wcpPrereqNot ? window.wcpPrereqNot(c.course_id) : null;
    var segOf = function (r) { if (r.status !== 'registered') return ''; if (!preOn) return 'reg'; var g = window.preSeg(r); return g === 'no' || g === 'yes' || g === 'none' || g === 'unsent' ? g : 'unsent'; };
    var keys = preOn ? ['yes', 'no', 'none', 'unsent'] : ['reg'];
    var quota = c.audience_rule && c.audience_rule.quota;
    var poolOf = function (job) { job = String(job || ''); return job === '醫師' ? 'doctor' : (job === '護理' || /^醫事職類/.test(job)) ? 'medical' : ''; };
    var any = !!(fs || fp || ff), regN = all.filter(function (r) { return r.status === 'registered'; }).length, cap = Number(c.capacity) || 0;
    var curSeg = fp ? fp : (fs === 'registered' && !preOn ? 'reg' : '');
    var bar = function (list, capN) {
      var cnt = {}; keys.forEach(function (k) { cnt[k] = 0; });
      list.forEach(function (r) { var g = segOf(r); if (g) cnt[g]++; });
      var used = keys.reduce(function (t, k) { return t + cnt[k]; }, 0), tot = Math.max(capN, used) || 1, vac = Math.max(0, capN - used);
      var h = '<div class="rd-bar' + (curSeg ? ' dim' : '') + '" role="group" aria-label="名額分配">' + keys.filter(function (k) { return cnt[k]; }).map(function (k) {
        var w = cnt[k] * 100 / tot;
        return '<button class="' + (curSeg === k ? 'on' : '') + '" style="width:' + w + '%;background:' + RD[k][1] + '" data-act="rdSeg" data-v="' + k + '" title="' + RD[k][0] + ' ' + cnt[k] + ' 位，點一下只看這群">' + (w > 9 ? RD[k][0] + ' ' + cnt[k] : w > 3 ? cnt[k] : '') + '</button>';
      }).join('') + (vac ? '<button class="vac" style="width:' + (vac * 100 / tot) + '%" tabindex="-1" title="空位 ' + vac + '">' + (vac * 100 / tot > 9 ? '空位 ' + vac : '') + '</button>' : '') + '</div>';
      return { h: h, cnt: cnt, used: used, vac: vac };
    };
    var main = bar(all, cap), pools = '';
    if (quota) {
      pools = [['doctor', '醫師'], ['medical', '醫事']].map(function (g) {
        var part = all.filter(function (r) { return poolOf(r.job_category) === g[0]; }), qc = Number(quota[g[0]]) || 0, b = bar(part, qc);
        var wl = part.filter(function (r) { return r.status === 'waitlisted'; }).length;
        var paused = ((c.audience_rule && c.audience_rule.paused) || []).indexOf(g[0]) >= 0;
        return '<div class="rd-pool"><div class="pl"><b>' + g[1] + '</b>正取 ' + b.used + ' / 名額 ' + qc + (b.vac ? '・空位 ' + b.vac : '・已滿') + (wl ? '・候補 ' + wl : '') + (paused ? '・⏸ 暫停受理' : '') + '</div>' + b.h.replace('rd-bar', 'rd-bar sm') + '</div>';
      }).join('');
    }
    var chip = function (k, label, color, n, act, on, cls) {
      return '<button class="rd-c' + (on ? ' on' : '') + (cls ? ' ' + cls : '') + '" data-act="' + act + '" data-v="' + k + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + (color ? '<i style="background:' + color + '"></i>' : '') + label + ' <b>' + n + '</b></button>';
    };
    var leg = keys.filter(function (k) { return k !== 'no' || main.cnt.no; }).map(function (k) { return chip(k, RD[k][0], RD[k][1], main.cnt[k], 'rdSeg', curSeg === k); }).join('') +
      (main.vac ? '<span class="rd-c st"><i style="background:#e8e0d4"></i>空位 <b>' + main.vac + '</b></span>' : '');
    var n = function (st) { return all.filter(function (r) { return r.status === st; }).length; };
    var other = chip('waitlisted', '候補', '', n('waitlisted'), 'rdSt', fs === 'waitlisted') + chip('cancelled', '已取消', '', n('cancelled'), 'rdSt', fs === 'cancelled') +
      (n('pending') ? chip('pending', '待審核', '', n('pending'), 'rdSt', fs === 'pending', 'warn') : '');
    var flags = Object.keys(FLAG).map(function (k) {
      var m = all.filter(function (r) { return rdFlagOf(r, k, pq); }).length;
      return m ? chip(k, FLAG[k], '', m, 'rdFlag', ff === k, k === 'prereq' ? 'warn' : 'bad') : '';
    }).join('');
    // 篩選列：目前只看哪一群，可直接寄信
    var fl = '';
    if (any) {
      var label = ff ? FLAG[ff] : fp ? RD[fp][0] : fs === 'registered' ? '正取' : (window.REG_STATUS[fs] || fs);
      var who = all.filter(function (r) { return ff ? rdFlagOf(r, ff, pq) : fp ? segOf(r) === fp : r.status === fs; });
      var seg = ff === 'prereq' ? 'prereq' : ff ? '' : fp === 'none' ? 'att_none' : fp === 'unsent' ? 'att_unsent' : fp === 'yes' ? 'att_yes' : fs === 'registered' ? 'registered' : fs === 'waitlisted' ? 'waitlisted' : '';
      var sendable = who.filter(function (r) { return r.email; }).length;
      fl = '<div class="rd-f" role="status">目前只看：<b>' + e(label) + ' ' + who.length + ' 位</b><span class="sp"></span>' +
        (fp === 'none' || fp === 'unsent' ? '<button class="btn sm" data-act="nxPre">' + (fp === 'none' ? '補寄出席確認信' : '寄出席確認信') + '</button>' : '') +
        (seg && sendable ? '<button class="btn sm primary" data-act="ncWrite" data-c="' + e(c.course_id) + '" data-s="' + seg + '">寄信給這 ' + sendable + ' 位</button>' : '') +
        (ff === 'noemail' ? '<button class="btn sm" data-act="regFill">從全院名冊補信箱</button>' : '') +
        (fs === 'cancelled' && who.length ? '<button class="btn sm danger" data-act="rdDel" data-id="*">刪除這 ' + who.length + ' 筆已取消紀錄</button>' : '') +
        '<button class="btn sm" data-act="regStQuick" data-v="">顯示全部</button></div>';
    }
    var last = all.filter(function (r) { return r.status !== 'cancelled'; }).sort(function (a, b) { return a.created_at < b.created_at ? 1 : -1; })[0];
    var live = S.wcpNew ? '↻ 即時更新・剛有新報名（' + e(S.wcpNew.name) + '，' + ago(S.wcpNew.at) + '）' : '↻ 即時更新・' + (last ? '最近一筆報名 ' + e(ago(last.created_at)) : '尚無報名');
    var left = Math.max(0, cap - regN);
    var stTag = c.status === 'open' ? (left ? '<span class="rg2-tag open">報名中</span>' : '<span class="rg2-tag full">已額滿</span>') : '<span class="rg2-tag" style="background:#efe9e1;color:#5c4a3a">' + e(window.STATUS[c.status] || c.status) + '</span>';
    return '<div class="rd"><div class="rd-h"><h2>報名人數分配</h2><button class="big rd-all' + (fs === 'registered' && !fp && !ff ? ' on' : '') + '" data-act="rdSt" data-v="registered" title="點一下看正取名單"><b>' + regN + '</b>/ ' + e(cap || '—') + ' 正取 ›</button>' + stTag + '<span class="sp"></span>' +
      (any ? '' : '<span class="small muted">點色塊或下方標籤，只看那群人</span>') + '</div>' +
      main.h + '<div class="rd-leg">' + leg + '<span class="rd-sep" aria-hidden="true"></span>' + other + '</div>' + pools +
      (flags ? '<div class="rd-row"><span class="k">要注意</span>' + flags + '</div>' : '') + fl +
      '<div class="rd-live' + (S.wcpFlash ? ' flash' : '') + '" id="rg2-live">' + live + '</div></div>';
  }
  // 名單目前的篩選（狀態、會出席、搜尋、要注意）：畫面與匯出 CSV 共用
  function regFilter(all, c) {
    var q = (S.regQ || '').toLowerCase(), fs = S.regSt || '', pqNot = window.wcpPrereqNot ? window.wcpPrereqNot(c.course_id) : null;
    var fp = window.preNeeded_(c) ? S.regPre || '' : '';
    return all.filter(function (r) {
      if (fs && r.status !== fs) return false;
      if (!fs && !S.regShowCx && r.status === 'cancelled') return false;
      if (fp && (r.status !== 'registered' || window.preSeg(r) !== fp)) return false;
      if (S.regFlag && !rdFlagOf(r, S.regFlag, pqNot)) return false;
      return !q || [r.name, r.emp_id, r.unit].some(function (v) { return String(v || '').toLowerCase().indexOf(q) >= 0; });
    });
  }
  function filterLabel() {
    var fs = S.regSt || '', fp = S.regPre || '';
    var t = S.regFlag ? FLAG[S.regFlag] : fp ? RD[fp][0] : fs ? (fs === 'registered' ? '正取' : window.REG_STATUS[fs] || fs) : '';
    return t + (S.regQ ? (t ? '_' : '') + '搜尋' + S.regQ : '');
  }
  // 匯出 CSV：名單上看到的人（data-v="all" 為全部）
  function regExport(allMode) {
    var c = S.detail.course, all = S.regs || [], rows = allMode ? all : regFilter(all, c);
    if (!rows.length) { window.toast('目前篩選沒有人可以匯出'); return; }
    var seqOf = {}; (S.detail.sessions || []).forEach(function (x) { seqOf[x.session_id] = Number(x.seq); });
    var cell = function (v) { v = v === null || v === undefined ? '' : String(v); if (/^[=+\-@]/.test(v)) v = "'" + v; return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    var PRE = { yes: '會出席', no: '無法出席', none: '未回覆', unsent: '尚未寄出' }, preOn = window.preNeeded_(c);
    var head = ['報名編號', '員工代號', '姓名', '單位', '職類', '信箱', '個人信箱', '狀態'].concat(preOn ? ['出席確認'] : []).concat(['候補序號', '組別', '報名單元', '報名時間', '取消時間', '取消原因']);
    var lines = [head.map(cell).join(',')].concat(rows.map(function (x) {
      var seqs = (x.session_ids || []).map(function (id) { return seqOf[id]; }).filter(Boolean).sort(function (a, b) { return a - b; });
      return [x.reg_id, x.emp_id, x.name, x.unit, x.job_category, x.email, x.alt_email, window.REG_STATUS[x.status] || x.status]
        .concat(preOn ? [PRE[window.preSeg(x)] || ''] : [])
        .concat([x.waitlist_no, x.group_no, seqs.length ? '第 ' + seqs.join('、') + ' 單元' : '', x.created_at, x.cancelled_at, x.cancel_reason]).map(cell).join(',');
    }));
    var lab = allMode ? '' : filterLabel();
    window.downloadText(c.course_id + '_報名名單' + (lab ? '_' + lab.replace(/[\\/:*?"<>|]/g, '') : '') + '.csv', '\ufeff' + lines.join('\r\n') + '\r\n', 'text/csv;charset=utf-8');
    window.toast('已匯出 ' + rows.length + ' 筆' + (lab ? '（' + lab + '）' : ''));
  }
  window.regTab = function () {
    if (!S.regs) return '<div class="empty">載入中…</div>';
    var c = S.detail.course, all = S.regs;
    var showGroup = c.grouping_on === true, showUnit = S.detail.sessions.length > 1;
    var n = function (s) { return all.filter(function (r) { return r.status === s; }).length; };
    var q = (S.regQ || '').toLowerCase(), fs = S.regSt || '', pqNot = window.wcpPrereqNot ? window.wcpPrereqNot(c.course_id) : null;
    var preOn = window.preNeeded_(c), fp = preOn ? S.regPre || '' : '';
    var rows = regFilter(all, c);
    var sel = S.regSel || {}, selRows = all.filter(function (r) { return sel[r.reg_id]; });
    var pickable = rows.filter(function (r) { return r.status !== 'cancelled'; });
    var allOn = pickable.length && pickable.every(function (r) { return sel[r.reg_id]; });
    var selPending = selRows.filter(function (r) { return r.status === 'pending'; }).length;
    var bar = selRows.length ? '<div class="reg-bulk"><strong>已勾選 ' + selRows.length + ' 筆</strong>' +
      (selPending ? '<button class="btn sm primary" data-act="regApproveSel">核准勾選（' + selPending + '）</button>' : '') +
      '<button class="btn sm" data-act="ntJump">寄信給勾選的人</button>' +
      '<button class="btn sm" data-act="wcpCsvSel">匯出勾選 CSV</button>' +
      '<button class="btn sm danger" data-act="regCancelSel">取消勾選的報名</button>' +
      '<button class="btn sm" data-act="regSelClear">清除勾選</button></div>' : '';
    bar = window.approveAskHtml(c) + bar;
    var kp = function (label, v, act) { return '<button class="rg2-k' + (fs === act ? ' on' : '') + '" data-act="regStQuick" data-v="' + act + '"><span class="l">' + label + '</span><b>' + v + '<small>人</small></b></button>'; };
    var failed = function (r) { return (r.mails || []).some(function (m) { return m.status === 'failed'; }); };
    // 有醫師／醫事分流名額的課：名單依職類分組，組內依報名先後排序並編號
    var quota = c.audience_rule && c.audience_rule.quota, byPool = !!quota;
    var poolOf = function (job) { job = String(job || ''); return job === '醫師' ? 'doctor' : (job === '護理' || /^醫事職類/.test(job)) ? 'medical' : ''; };
    var pq = window.wcpPrereq ? window.wcpPrereq(c) : null, pqOn = !!(pq && pq.on);
    var pqNotN = pqOn && pq.checked ? all.filter(function (r) { return (r.status === 'registered' || r.status === 'pending') && !(pq.st[r.reg_id] && pq.st[r.reg_id].done); }).length : 0;
    var cols = 7 + (showUnit ? 1 : 0) + (showGroup ? 1 : 0) + (preOn ? 1 : 0) + (pqOn ? 1 : 0);
    var grouped = function (list, row) {
      if (!byPool || S.regByPool === false) return list.map(function (r) { return row(r, 0); }).join('');
      var byTime = list.slice().sort(function (a, b) { return String(a.created_at) < String(b.created_at) ? -1 : String(a.created_at) > String(b.created_at) ? 1 : 0; });
      return [['doctor', '醫師'], ['medical', '醫事'], ['', '未分類']].map(function (g) {
        var part = byTime.filter(function (r) { return poolOf(r.job_category) === g[0]; });
        if (!part.length) return '';
        var reg = part.filter(function (r) { return r.status === 'registered' || r.status === 'pending'; }).length, wl = part.filter(function (r) { return r.status === 'waitlisted'; }).length;
        var cap = g[0] && quota ? Number(quota[g[0]]) || 0 : 0;
        var sum = (g[0] ? '正取 ' + reg + (cap ? ' / 名額 ' + cap : '') : '名冊判斷不出職類，請點「修改」選好職類') + (wl ? '・候補 ' + wl : '');
        var k = 0;
        var paused = g[0] && ((c.audience_rule && c.audience_rule.paused) || []).indexOf(g[0]) >= 0;
        var pz = g[0] ? (paused ? '<span class="rg2-pz">⏸ 暫停受理報名</span><button class="btn sm" data-act="wcpPool" data-v="' + g[0] + ':0">恢復受理</button>'
                                : '<button class="btn sm ghost" data-act="wcpPool" data-v="' + g[0] + ':1">暫停受理' + g[1] + '報名</button>') : '';
        return '<tr class="rg2-grp ' + (g[0] || 'un') + '"><td colspan="' + cols + '"><b>' + g[1] + '</b><span>' + part.length + ' 人</span><span class="s">' + sum + '</span><span class="s">依報名先後排序</span>' + (pz ? '<span class="rg2-pzw">' + pz + '</span>' : '') + '</td></tr>' +
          part.map(function (r) { return row(r, r.status === 'cancelled' ? 0 : ++k); }).join('');
      }).join('');
    };
    return window.regForm() + window.importCard() +
      distCard(c, all, preOn) +
      (window.pcwPanel ? window.pcwPanel(c, all) : preOn ? '<div class="card stack"><div class="row" style="justify-content:space-between"><h2>出席確認</h2>' + (S.detail.links.preconfirm ? '<button class="btn sm" data-copy="' + e(new URL(S.detail.links.preconfirm, location.href).href) + '">複製確認單連結</button>' : '') + '</div>' + window.preStrip(all, preOn) + '</div>' : '') +
      '<div class="card stack"><div class="row" style="justify-content:space-between">' +
        '<h2>報名名單</h2>' +
        '<div class="row">' + (n('pending') ? '<button class="btn sm primary" data-act="regApproveAll">核准全部待審核（' + n('pending') + '）</button>' : '') +
        '<button class="btn sm" data-act="regFill" title="依全院名冊補上空白的單位、職類；信箱改為院內信箱，個人信箱保留並存">從全院名冊補齊資料</button>' +
        '<button class="btn sm" data-act="regImport">⇪ 匯入名單</button>' +
        (pq ? '<button class="btn sm' + (pq.show ? ' on' : '') + '" data-act="pqOpen" aria-expanded="' + (pq.show ? 'true' : 'false') + '" title="上傳線上課程平台的完成名單，比對誰還沒完成">線上課程比對 ' + (pq.show ? '▴' : '▾') + '</button>' : '') +
        '<button class="btn sm" data-act="regAdd">＋ 手動新增</button><button class="btn sm" data-act="regExport" title="匯出名單上目前看到的人">匯出 CSV' + (fs || S.regPre || S.regFlag || S.regQ ? '（目前 ' + rows.length + ' 筆）' : '') + '</button></div></div>' +
      '<div class="row"><input type="text" id="reg-q" placeholder="搜尋姓名、員工代號、單位" value="' + e(S.regQ || '') + '" style="max-width:280px">' +
        // 狀態篩選：會出席（出席確認）取代待審核；真的有人待審核時才出現待審核
        '<select id="reg-st" style="max-width:140px" aria-label="依狀態篩選"><option value="">全部狀態</option>' +
          (preOn ? '<option value="att_yes"' + (fs === 'registered' && S.regPre === 'yes' ? ' selected' : '') + '>會出席</option>' : '') +
          (pqOn && pq.checked ? '<option value="flag_prereq"' + (S.regFlag === 'prereq' ? ' selected' : '') + '>' + e(pq.label) + '未完成</option>' : '') +
          Object.keys(window.REG_STATUS).filter(function (k) { return k !== 'pending' || n('pending') || fs === 'pending'; }).map(function (k) {
          return '<option value="' + k + '"' + (fs === k && !(k === 'registered' && S.regPre) ? ' selected' : '') + '>' + window.REG_STATUS[k] + '</option>'; }).join('') + '</select>' +
        '<span class="small muted">' + rows.length + ' 筆</span>' +
        (pqNotN && S.regFlag !== 'prereq' ? '<button class="rg3-pq" data-act="rdFlag" data-v="prereq">⚠ ' + e(pq.label) + '未完成 ' + pqNotN + ' 位（點我篩選）</button>' : '') +
        (fs || S.regPre || S.regFlag ? '<button class="btn sm" data-act="regStQuick" data-v="">✕ 清除篩選，顯示全部</button>' : '') +
        (byPool ? '<label class="small muted" style="display:inline-flex;gap:4px;align-items:center;cursor:pointer"><input type="checkbox" data-act="wcpByPool"' + (S.regByPool !== false ? ' checked' : '') + '>依醫師／醫事分組（依報名先後）</label>' : '') +
        (!fs && n('cancelled') ? '<label class="small muted" style="display:inline-flex;gap:4px;align-items:center;cursor:pointer"><input type="checkbox" data-act="wcpShowCx"' + (S.regShowCx ? ' checked' : '') + '>顯示已取消（' + n('cancelled') + '）</label>' : '') +
        '</div>' + (window.wcpPrereqPanel ? window.wcpPrereqPanel(c, all) : '') + bar +
      (rows.length ? '<div class="table-wrap"><table class="reg-table rg2 rg3"><thead><tr>' +
        '<th class="ck"><input type="checkbox" id="reg-all" aria-label="全選"' + (allOn ? ' checked' : '') + (pickable.length ? '' : ' disabled') + '></th>' +
        '<th>姓名</th><th>單位・職類・信箱</th>' + (showUnit ? '<th>單元</th>' : '') + (showGroup ? '<th>組別</th>' : '') + '<th class="w-st">報名</th>' + (pqOn ? '<th class="w-st">' + e(pq.label) + '</th>' : '') + (preOn ? '<th class="w-pre">出席確認</th>' : '') + '<th class="w-ml">通知信</th><th class="w-tm">報名時間</th><th class="w-ac"><span class="sr">操作</span></th></tr></thead><tbody>' +
        grouped(rows, function (r, no) {
          var off = r.status === 'cancelled', stx = r.status === 'waitlisted' ? '候補 ' + r.waitlist_no : window.REG_STATUS[r.status] || r.status;
          var cls = off ? 'muted' : sel[r.reg_id] ? 'on' : failed(r) ? 'mfail' : '';
          return '<tr' + (cls ? ' class="' + cls + '"' : '') + '>' +
            '<td class="ck">' + (off ? '' : '<input type="checkbox" class="reg-ck" value="' + e(r.reg_id) + '" aria-label="勾選 ' + e(r.name) + '"' + (sel[r.reg_id] ? ' checked' : '') + '>') + '</td>' +
            '<td class="who nw"><b>' + (no ? '<i class="rg2-no" title="報名順序">' + no + '</i>' : '') + '<button type="button" class="rg2-nm" data-act="rhOpen" data-v="' + e(r.reg_id) + '" title="看這位學員的完整紀錄">' + e(r.name) + '</button></b><span>' + e(r.emp_id) + '</span></td>' +
            '<td class="uj"><b title="' + e(r.unit || '') + '">' + e(r.unit || '—') + '<i>・' + e(String(r.job_category || '').replace(/（.*）$/, '') || '未填職類') + '</i></b>' +
              '<span class="em" title="' + e(r.email + (r.alt_email ? '\n個人：' + r.alt_email : '')) + '">' + (e(r.email) || '<em>沒有信箱</em>') + (r.alt_email ? '・個人信箱' : '') + '</span>' + window.staffTag(r) + '</td>' +
            (showUnit ? '<td class="nw">' + e(window.regUnits(r)) + '</td>' : '') + (showGroup ? '<td class="nw">' + e(r.group_no || '—') + '</td>' : '') +
            '<td><span class="rs ' + e(r.status) + '">' + e(stx) + '</span></td>' + (pqOn ? '<td class="nw">' + window.wcpPrereqCell(pq, r) + '</td>' : '') + (preOn ? '<td class="nw">' + window.preCell(r) + '</td>' : '') +
            '<td>' + mailChips(r) + '</td>' +
            '<td class="small muted nw w-tm" title="' + e(r.created_at) + '">' + e(String(r.created_at || '').slice(5, 16).replace('-', '/')) + '</td>' +
            '<td class="acts">' + (r.status === 'pending' ? '<button class="btn sm primary" data-act="regApprove" data-id="' + e(r.reg_id) + '">核准</button> ' : '') +
              '<details class="rg3-m"><summary aria-label="' + e(r.name) + ' 的操作">⋯</summary><div class="rg3-mm">' +
              '<button data-act="regEdit" data-id="' + e(r.reg_id) + '">修改資料</button>' +
              '<button data-act="rhOpen" data-v="' + e(r.reg_id) + '">完整紀錄</button>' +
              (!off ? '<button class="x" data-act="regCancel" data-id="' + e(r.reg_id) + '">取消報名…</button>' : '<button class="x" data-act="rdDel" data-id="' + e(r.reg_id) + '">永久刪除這筆紀錄…</button>') +
              '</div></details></td></tr>';
        }) + '</tbody></table></div>' : '<div class="empty">' + (all.length ? '沒有符合的報名' : '還沒有人報名') + '</div>') + '</div>' +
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

  /* ---------- 講師資訊：講師準備（收合一列、點開就地編輯；2026-12-08 定案：方案 A） ---------- */
  (function () {
    var st2 = document.createElement('style');
    st2.textContent = [
      '.lx{display:flex;flex-direction:column;gap:10px}',
      '.lx-row{background:#fff;border:1px solid #eadfce;border-radius:16px;transition:border-color .15s,box-shadow .15s}',
      '.lx-row.open{border-color:#c98a2b;box-shadow:0 2px 10px rgba(138,84,0,.10)}',
      '.lx-row.saved{animation:lxok 1.6s ease}@keyframes lxok{0%{background:#e8f4e2}100%{background:#fff}}',
      '.lx-top{display:grid;grid-template-columns:minmax(180px,1.6fr) minmax(90px,.7fr) minmax(110px,.8fr) minmax(70px,.5fr) auto auto;gap:14px;align-items:center;padding:14px 18px;cursor:pointer}',
      '.lx-top:hover{background:#fdf8f1;border-radius:16px}',
      '.lx-name{font-size:17px;font-weight:700;color:#2b2116}.lx-sub{font-size:13px;color:#7a6a58;margin-top:2px}',
      '.lx-unit{font-size:14px;color:#3d2f20}.lx-mat{font-size:14px;color:#5f5243}',
      '.lx-st{display:inline-flex;align-items:center;gap:6px;font-size:14px;font-weight:700;padding:4px 12px;border-radius:999px;white-space:nowrap}',
      '.lx-st.ok{background:#e3f1dc;color:#27500a}.lx-st.no{background:#fbefd9;color:#8a5400}',
      '.lx-ic{border:0;background:transparent;width:36px;height:36px;border-radius:50%;cursor:pointer;color:#8a5400;font-size:16px}.lx-ic:hover{background:#f3e6d2}',
      '.lx-warn{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:0 18px 12px;font-size:13px;color:#8a4d00}',
      '.lx-warn input{max-width:260px;min-height:34px;padding:6px 10px}',
      '.lx-body{border-top:1px solid #f0e4d4;padding:16px 18px 18px;display:flex;flex-direction:column;gap:16px}',
      '.lx-sec h4{margin:0 0 10px;font-size:13px;font-weight:700;color:#8a5400;letter-spacing:.04em}',
      '.lx-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px 14px}',
      '.lx-grid label.f>span{margin-bottom:4px}.lx-grid input{min-height:40px;padding:8px 12px}',
      '.lx-err{font-size:12px;color:#ba1a1a;margin:4px 0 0 4px}',
      '.lx-bio{border:0;background:none;color:#8a5400;font-size:13px;cursor:pointer;padding:4px 0}',
      '.lx-kv{display:grid;grid-template-columns:84px 1fr;gap:10px 14px;align-items:start;font-size:14px}',
      '.lx-kv>.k{color:#7a6a58;padding-top:6px}',
      '.lx-units{display:flex;flex-direction:column;gap:6px}',
      '.lx-units label{display:flex;align-items:center;gap:10px;padding:7px 12px;border:1px solid #eadfce;border-radius:10px;cursor:pointer;width:fit-content}',
      '.lx-units label.on{background:#fdf3e3;border-color:#d9a75a}',
      '.lx-note{font-size:12px;color:#8a4d00;margin-top:2px}',
      '.lx-foot{display:flex;align-items:center;gap:10px;flex-wrap:wrap;border-top:1px solid #f0e4d4;padding-top:14px}',
      '.lx-foot .sp{flex:1}.lx-foot .tip{font-size:12px;color:#8a7a66}',
      '.lx-add{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:12px 18px;border:1px dashed #d9bf98;border-radius:16px;background:#fffaf2}',
      '.lx-add select,.lx-add input{max-width:280px;min-height:40px}',
      '@media (max-width:820px){.lx-top{grid-template-columns:1fr auto;}.lx-top .lx-unit,.lx-top .lx-mat{display:none}}'
    ].join('');
    document.head.appendChild(st2);
  })();
  function lxUnitsOf(lid) { return (S.detail.sessions || []).filter(function (x) { return (x.lecturer_ids || []).indexOf(lid) >= 0; }).map(function (x) { return x.session_id; }); }
  // 講師員工代號 → 從全院名冊帶出姓名、職稱、單位、信箱（只帶名冊有的欄位）
  function lxEmpFill() {
    var d = S.lecD, emp = String((d && d.emp_id) || '').trim().toUpperCase(); if (!d || !emp) return;
    if (S.lxEmpLast === emp) return; S.lxEmpLast = emp;
    window.WCP_ADMIN.rpc('admin_lg_staff_search', { p_q: emp }).then(function (r) {
      var x = ((r && r.staff) || []).filter(function (s) { return String(s.emp_id).toUpperCase() === emp; })[0];
      if (!x) { window.toast('名冊查無員工代號 ' + emp + '（院外講師請直接填寫資料）'); return; }
      if (S.lecD !== d) return;
      d.emp_id = x.emp_id; d.name = x.name || d.name; d.title = x.title || d.title; d.unit = x.unit || d.unit; d.email = x.email || d.email;
      var y = window.scrollY; window.renderCourse(); window.scrollTo(0, y); window.toast('已從名冊帶入 ' + x.name + ' 的資料，確認後按「儲存」');
    }, function (er) { S.lxEmpLast = ''; window.showError(er); });
  }
  function lxDraftFor(r) {
    var l = window.lecturerById(r.lecturer_id) || {};
    var d = { lid: r.lecturer_id, emp_id: l.emp_id || '', name: l.name || r.name || '', title: l.title || r.title || '', unit: l.unit || '', email: l.email || r.email || '', bio: l.bio || '', units: lxUnitsOf(r.lecturer_id) };
    d.orig = JSON.stringify(d); return d;
  }
  function lxDirty(d) { var o = JSON.parse(d.orig); delete o.orig; var c = JSON.parse(JSON.stringify(d)); delete c.orig; return JSON.stringify(o) !== JSON.stringify(c); }
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  function sessLabel(x, n) {
    var p = String(x.date || '').split('-'), wd = p.length === 3 ? '日一二三四五六'.charAt(new Date(+p[0], +p[1] - 1, +p[2]).getDay()) : '';
    return (n > 1 ? '第 ' + x.seq + ' 單元　' : '全程　') + (p.length === 3 ? (+p[1]) + '/' + (+p[2]) + '（' + wd + '）' : '日期待定') + (x.start_time ? '　' + x.start_time + '–' + (x.end_time || '') : '');
  }
  window.lecturerPrepCard = function () {
    var rows = S.lecDash || [];
    if (S.prepEdit) return window.prepEditorCard();
    var done = rows.filter(function (r) { return r.prep_done; }).length, n = (S.detail.sessions || []).length, d = S.lecD;
    var html = '<div class="card stack"><div class="row" style="justify-content:space-between;align-items:center"><h2 style="font-size:16px;margin:0">講師準備</h2>' +
      (rows.length ? '<span class="lp-sum">課前確認 <b>' + done + '</b> / ' + rows.length + ' 位已填</span>' : '') +
      '<button class="btn sm" data-act="prepEdit" style="margin-left:auto" title="所有講師共用；個別講師可在展開後另設專屬題目">✎ 編輯共用題目</button></div><div class="lx">';
    rows.forEach(function (r) {
      var open = S.lecOpen === r.lecturer_id && d && d.lid === r.lecturer_id;
      var l = window.lecturerById(r.lecturer_id) || {};
      var sub = [l.title || r.title, l.unit].filter(Boolean).join('・');
      var units = (r.units || []).join('、') || '—';
      html += '<div class="lx-row' + (open ? ' open' : '') + (S.lecSaved === r.lecturer_id ? ' saved' : '') + '" id="lx-' + e(r.lecturer_id) + '">' +
        '<div class="lx-top" data-act="lxToggle" data-lid="' + e(r.lecturer_id) + '" role="button" tabindex="0" aria-expanded="' + (open ? 'true' : 'false') + '">' +
          '<div><div class="lx-name">' + e(l.name || r.name) + '</div>' + (sub ? '<div class="lx-sub">' + e(sub) + '</div>' : '') + '</div>' +
          '<div class="lx-unit">' + e(units) + '</div>' +
          '<div>' + (r.prep_done ? '<span class="lx-st ok">✓ 已填寫</span>' : '<span class="lx-st no">● 尚未填寫</span>') + '</div>' +
          '<div class="lx-mat">講義 ' + (r.materials || 0) + '</div>' +
          '<button class="btn sm" data-copy="' + e(r.link) + '" data-stop="1">複製連結</button>' +
          '<button class="lx-ic" data-act="lxToggle" data-lid="' + e(r.lecturer_id) + '" aria-label="' + (open ? '收合' : '編輯 ' + e(r.name)) + '">' + (open ? '▲' : '✎') + '</button></div>' +
        (!open && !(l.email || r.email) ? '<div class="lx-warn">⚠ 未填信箱，無法寄感謝信　<input type="email" placeholder="name@example.com" id="lxq-' + e(r.lecturer_id) + '" data-lxq="' + e(r.lecturer_id) + '">' +
          '<button class="btn sm" data-act="lxQuick" data-lid="' + e(r.lecturer_id) + '">儲存</button></div>' : '');
      if (open) {
        var dirty = lxDirty(d), emailBad = d.email && !EMAIL_RE.test(d.email), removed = JSON.parse(d.orig).units.filter(function (x) { return d.units.indexOf(x) < 0; }).length;
        html += '<div class="lx-body">' +
          '<div class="lx-sec"><h4>基本資料</h4><div class="lx-grid">' +
            '<label class="f"><span>員工代號（院內講師）</span><span class="row" style="gap:6px;flex-wrap:nowrap"><input data-lxf="emp_id" data-lxemp="1" value="' + e(d.emp_id) + '" placeholder="輸入後帶出姓名等資料" style="min-width:0">' +
              '<button class="btn sm" data-act="lxEmp" type="button">帶入</button></span></label>' +
            '<label class="f"><span>姓名</span><input data-lxf="name" value="' + e(d.name) + '">' + (!d.name.trim() ? '<div class="lx-err">請填姓名</div>' : '') + '</label>' +
            '<label class="f"><span>職稱</span><input data-lxf="title" value="' + e(d.title) + '"></label>' +
            '<label class="f"><span>單位</span><input data-lxf="unit" value="' + e(d.unit) + '"></label>' +
            '<label class="f"><span>信箱</span><input type="email" data-lxf="email" value="' + e(d.email) + '" placeholder="name@example.com">' + (emailBad ? '<div class="lx-err">信箱格式不正確</div>' : '') + '</label></div>' +
            (S.lecBio || d.bio ? '<label class="f" style="margin-top:10px"><span>簡介（報名頁顯示，500 字內）</span><textarea data-lxf="bio" maxlength="500" rows="3">' + e(d.bio) + '</textarea></label>'
              : '<button class="lx-bio" data-act="lxBio">＋ 填寫簡介（選填，報名頁顯示）</button>') + '</div>' +
          '<div class="lx-sec"><h4>本課程</h4><div class="lx-kv">' +
            '<div class="k">授課單元</div><div><div class="lx-units">' + (S.detail.sessions || []).map(function (x) {
              var on = d.units.indexOf(x.session_id) >= 0;
              return '<label class="' + (on ? 'on' : '') + '"><input type="checkbox" data-lxu="' + e(x.session_id) + '"' + (on ? ' checked' : '') + '>' + e(sessLabel(x, n)) + '</label>';
            }).join('') + '</div>' + (removed ? '<div class="lx-note">' + (d.units.length ? '取消的單元，這位講師的互動白板權限會一起移除。' : '全部取消後，儲存時會把這位講師從本課程移除（講師資料、已上傳的講義保留）。') + '</div>' : '') + '</div>' +
            '<div class="k">課前確認</div><div class="row" style="gap:8px">' + (r.prep_done ? '<span class="lx-st ok">✓ ' + e(String(r.prep_at || '').slice(5).replace('-', '/')) + ' 填寫</span>' +
              '<button class="btn sm' + (S.prepView === r.lecturer_id ? ' on' : '') + '" data-prep-view="' + (S.prepView === r.lecturer_id ? '' : e(r.lecturer_id)) + '">' + (S.prepView === r.lecturer_id ? '收合回覆 ▲' : '查看回覆 ▼') + '</button>' : '<span class="lx-st no">● 尚未填寫</span>') +
              '<span class="small muted">題目：' + (r.prep_custom ? '專屬' : '共用') + ' ' + (r.prep_count || 0) + ' 題</span><button class="btn sm ghost" data-act="prepEditLec" data-lid="' + e(r.lecturer_id) + '">調整</button></div>' +
            (S.prepView === r.lecturer_id ? '<div></div><div>' + window.prepAnswersPanel(r) + '</div>' : '') +
            '<div class="k">講義</div><div>' + window.matListHtml(r) +
              (S.matAdd === r.lecturer_id ? '<div class="lp-form-in" style="margin-top:10px">' + window.matFormHtml('matform', window.matSessions(r), S.matErr, S.matBusy, S.matDraft) + '</div>' : '') + '</div>' +
          '</div></div>' +
          '<div class="lx-foot"><span class="tip">ⓘ 基本資料各課程共用，修改後其他課程也會更新</span><span class="sp"></span>' +
            '<button class="btn" data-act="lxCancel">取消</button><button class="btn' + (dirty ? ' primary' : '') + '" data-act="lxSave"' + (S.lecBusy ? ' disabled' : '') + '>' + (S.lecBusy ? '儲存中…' : '儲存') + '</button></div></div>';
      }
      html += '</div>';
    });
    if (!rows.length) html += '<div class="empty">這門課還沒有講師</div>';
    var inCourse = {}; rows.forEach(function (r) { inCourse[r.lecturer_id] = 1; });
    html += S.lecAdd ? '<div class="lx-add"><b>加入講師</b><div style="flex:1;min-width:260px;max-width:360px"><input id="lx-new" placeholder="輸入姓名（2 個字以上）或員工代號，從名冊挑選" autocomplete="off"></div>' +
        '<span class="small muted">院內同仁自動帶入員代、職稱、單位、信箱；院外講師選「手動輸入」</span><button class="btn ghost" data-act="lxAdd">取消</button></div>'
      : '<button class="btn" data-act="lxAdd" style="align-self:flex-start">＋ 加入講師</button>';
    return html + '</div><p class="small muted" style="margin:0">講師專屬連結內含金鑰，請只寄給該講師本人。</p></div>';
  };
  function lxReload(open) {
    var id = S.detail.course.course_id;
    return Promise.all([API.api_getCourse('', id), API.api_listLecturers(''), API.api_lecturerDashboard('', id)]).then(function (r) {
      S.detail = r[0]; S.lecturers = r[1]; S.lecDash = r[2];
      if (open) { var row = S.lecDash.filter(function (x) { return x.lecturer_id === open; })[0]; S.lecOpen = row ? open : null; S.lecD = row ? lxDraftFor(row) : null; }
      window.renderCourse();
    });
  }
  function lxOpen(lid) {
    if (S.lecD && S.lecOpen && lxDirty(S.lecD) && S.lecOpen !== lid && !S.lecAsk) { S.lecAsk = lid; window.toast('這位講師有修改還沒儲存，請先按「儲存」或「取消」'); return; }
    S.lecAsk = null;
    if (S.lecOpen === lid) { S.lecOpen = null; S.lecD = null; } else { var r = (S.lecDash || []).filter(function (x) { return x.lecturer_id === lid; })[0]; S.lecOpen = lid; S.lecD = lxDraftFor(r); S.lecBio = false; S.prepView = null; S.matAdd = null; }
    window.renderCourse();
    var el = document.getElementById('lx-' + lid); if (el && S.lecOpen) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  app.addEventListener('input', function (ev) {
    var t = ev.target;
    if (!S.lecD || !t.getAttribute) return;
    var f = t.getAttribute('data-lxf'); if (!f) return;
    S.lecD[f] = t.value;
    var b = document.querySelector('[data-act="lxSave"]'); if (b) b.classList.toggle('primary', lxDirty(S.lecD));
  });
  app.addEventListener('change', function (ev) {
    var t = ev.target, sid = t.getAttribute && t.getAttribute('data-lxu');
    if (t.getAttribute && t.getAttribute('data-lxemp') && S.lecD) { S.lecD.emp_id = t.value; S.lxEmpLast = ''; lxEmpFill(); return; }
    if (sid && S.lecD) {
      S.lecD.units = S.lecD.units.filter(function (x) { return x !== sid; }); if (t.checked) S.lecD.units.push(sid);
      var y = window.scrollY; window.renderCourse(); window.scrollTo(0, y); return;
    }
    if (t.getAttribute && t.getAttribute('data-lxf') === 'email') { var y2 = window.scrollY; window.renderCourse(); window.scrollTo(0, y2); }
  });
  app.addEventListener('keydown', function (ev) {
    var t = ev.target;
    if (t.getAttribute && t.getAttribute('data-lxq') && ev.key === 'Enter') { ev.preventDefault(); var b = document.querySelector('[data-act="lxQuick"][data-lid="' + t.getAttribute('data-lxq') + '"]'); if (b) b.click(); return; }
    if (!S.lecD) return;
    if (!(t.getAttribute && t.getAttribute('data-lxf'))) return;
    if (ev.key === 'Escape') { ev.preventDefault(); var c = document.querySelector('[data-act="lxCancel"]'); if (c) c.click(); }
    if (ev.key === 'Enter' && t.tagName === 'INPUT') { ev.preventDefault(); var s2 = document.querySelector('[data-act="lxSave"]'); if (s2) s2.click(); }
  });
  app.addEventListener('keydown', function (ev) {
    var t = ev.target; if (!(t.classList && t.classList.contains('lx-top')) || (ev.key !== 'Enter' && ev.key !== ' ')) return;
    ev.preventDefault(); lxOpen(t.getAttribute('data-lid'));
  });
  window.wcpLxAct = function (act, el, ev) {
    if (act === 'lxToggle') { if (ev && ev.target.closest('[data-stop],[data-copy]')) return true; lxOpen(el.getAttribute('data-lid')); return true; }
    if (act === 'lxBio') { S.lecBio = true; window.renderCourse(); var ta = document.querySelector('[data-lxf="bio"]'); if (ta) ta.focus(); return true; }
    if (act === 'lxCancel') { S.lecOpen = null; S.lecD = null; S.lecAsk = null; window.renderCourse(); return true; }
    if (act === 'lxAdd') { S.lecAdd = !S.lecAdd; window.renderCourse(); var ni = document.getElementById('lx-new'); if (ni) ni.focus(); return true; }
    if (act === 'lxQuick') {
      var lid = el.getAttribute('data-lid'), inp = document.getElementById('lxq-' + lid), v = inp ? inp.value.trim() : '';
      if (!EMAIL_RE.test(v)) { window.toast('信箱格式不正確'); if (inp) inp.focus(); return true; }
      var l = window.lecturerById(lid) || {}; el.disabled = true;
      API.api_updateLecturer('', lid, { name: l.name, title: l.title || '', unit: l.unit || '', email: v }).then(function () {
        S.lecSaved = lid; window.toast('已儲存信箱'); return lxReload(null);
      }, function (er) { el.disabled = false; window.showError(er); });
      return true;
    }
    if (act === 'lxEmp') { S.lxEmpLast = ''; lxEmpFill(); return true; }
    if (act === 'lxSave') {
      var d = S.lecD; if (!d) return true;
      if (!lxDirty(d)) { window.toast('沒有修改'); return true; }
      if (!d.name.trim()) { window.toast('請填姓名'); return true; }
      if (d.email && !EMAIL_RE.test(d.email)) { window.toast('信箱格式不正確'); return true; }
      var o = JSON.parse(d.orig), basic = ['emp_id', 'name', 'title', 'unit', 'email', 'bio'].some(function (k) { return o[k] !== d[k]; });
      var unitsChanged = JSON.stringify(o.units.slice().sort()) !== JSON.stringify(d.units.slice().sort());
      if (unitsChanged && !d.units.length && !window.confirm('要把 ' + d.name + ' 從本課程移除嗎？講師資料與已上傳的講義會保留。')) return true;
      S.lecBusy = true; window.renderCourse();
      var p = Promise.resolve();
      if (basic) p = p.then(function () { return API.api_updateLecturer('', d.lid, { emp_id: String(d.emp_id || '').trim(), name: d.name.trim(), title: d.title.trim(), unit: d.unit.trim(), email: d.email.trim(), bio: d.bio }); });
      if (unitsChanged) p = p.then(function () { return API.api_lecUnits('', S.detail.course.course_id, d.lid, d.units); });
      p.then(function () {
        S.lecBusy = false; S.lecSaved = d.lid; window.toast(d.units.length ? '已儲存' : '已從本課程移除');
        return lxReload(d.units.length ? d.lid : null);
      }, function (er) { S.lecBusy = false; window.renderCourse(); window.showError(er); });
      return true;
    }
    if (act === 'lxAddGo') {
      var pick = (document.getElementById('lx-pick') || {}).value, nm = ((document.getElementById('lx-new') || {}).value || '').trim();
      if (!pick && !nm) { window.toast('請挑選講師或填新講師姓名'); return true; }
      var all = (S.detail.sessions || []).map(function (x) { return x.session_id; });
      el.disabled = true;
      (pick ? Promise.resolve({ lecturer_id: pick }) : API.api_addLecturer('', { name: nm })).then(function (r) {
        return API.api_lecUnits('', S.detail.course.course_id, r.lecturer_id, all).then(function () { S.lecAdd = false; S.lecSaved = r.lecturer_id; window.toast('已加入講師'); return lxReload(r.lecturer_id); });
      }).catch(function (er) { el.disabled = false; window.showError(er); });
      return true;
    }
    return false;
  };

  /* ---------- 新增講師：輸入姓名（2 個字以上）從講師名單與全院名冊挑選；院外講師手動輸入 ---------- */
  (function () {
    var st3 = document.createElement('style');
    st3.textContent = '.ac-wrap{position:relative}.ac-box{position:absolute;left:0;right:0;top:100%;margin-top:4px;z-index:30;background:#fff;border:1px solid #e3d2c1;border-radius:12px;box-shadow:0 6px 20px rgba(60,40,10,.14);overflow:hidden;min-width:300px}' +
      '.ac-h{font-size:11px;font-weight:700;color:#8a7a66;padding:8px 12px 4px;letter-spacing:.04em}' +
      '.ac-it{display:flex;gap:10px;align-items:baseline;width:100%;text-align:left;border:0;background:#fff;padding:9px 12px;cursor:pointer;font:inherit}' +
      '.ac-it:hover,.ac-it.on{background:#fdf3e3}.ac-it b{font-size:15px;color:#2b2116;white-space:nowrap}.ac-it span{font-size:12px;color:#7a6a58;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
      '.ac-it.ext{border-top:1px solid #f0e4d4;color:#8a5400;font-size:14px}.ac-tip{font-size:12px;color:#8a7a66;padding:8px 12px}' +
      '.ac-picked{font-size:12px;color:#27500a;margin:4px 0 0 4px}';
    document.head.appendChild(st3);
  })();
  var AC = { input: null, q: '', res: null, items: [], idx: -1, timer: null, seq: 0 };
  function acTarget(el) {
    if (!el || el.tagName !== 'INPUT') return null;
    if (el.id === 'lx-new') return 'lx';
    if (el.id === 'nl-name' && document.querySelector('[data-act="saveLecturer"]')) return 'form';
    return null;
  }
  function acClose() { var b = document.getElementById('ac-box'); if (b) b.remove(); AC.items = []; AC.idx = -1; }
  function acRender() {
    acClose();
    var el = AC.input; if (!el || !document.body.contains(el)) return;
    var q = el.value.trim(), html = '', items = [];
    if (q.length < 2) { if (q.length === 1) html = '<div class="ac-tip">再輸入 1 個字開始搜尋全院名冊</div>'; }
    else if (!AC.res || AC.res.q !== q) html = '<div class="ac-tip">搜尋中…</div>';
    else {
      var lecIds = {};
      if (AC.res.lecturers.length) {
        html += '<div class="ac-h">講師名單</div>';
        AC.res.lecturers.forEach(function (l) { lecIds[l.lecturer_id] = 1; items.push({ kind: 'lec', d: l }); html += '<button type="button" class="ac-it" data-ac="' + (items.length - 1) + '"><b>' + e(l.name) + '</b><span>' + e([l.emp_id, l.title, l.unit].filter(Boolean).join('・') || '已在講師名單') + '</span></button>'; });
      }
      var st = AC.res.staff.filter(function (x) { return !x.lecturer_id || !lecIds[x.lecturer_id]; });
      if (st.length) {
        html += '<div class="ac-h">全院名冊（帶入員代、職稱、單位、信箱）</div>';
        st.forEach(function (x) { items.push({ kind: 'staff', d: x }); html += '<button type="button" class="ac-it" data-ac="' + (items.length - 1) + '"><b>' + e(x.name) + '</b><span>' + e([x.emp_id, x.unit, x.title].filter(Boolean).join('・')) + '</span></button>'; });
      }
      if (!AC.res.lecturers.length && !st.length) html += '<div class="ac-tip">講師名單與全院名冊都找不到「' + e(q) + '」</div>';
      items.push({ kind: 'ext', d: { name: q } });
      html += '<button type="button" class="ac-it ext" data-ac="' + (items.length - 1) + '">＋ 院外講師，手動輸入「' + e(q) + '」</button>';
    }
    if (!html) return;
    AC.items = items;
    var wrap = el.parentNode; wrap.classList.add('ac-wrap');
    wrap.insertAdjacentHTML('beforeend', '<div class="ac-box" id="ac-box" role="listbox">' + html + '</div>');
  }
  function acSearch() {
    var el = AC.input, q = el ? el.value.trim() : '';
    clearTimeout(AC.timer); acRender();
    if (q.length < 2) return;
    var my = ++AC.seq;
    AC.timer = setTimeout(function () {
      API.api_staffSearch('', q).then(function (r) { if (my !== AC.seq) return; AC.res = { q: q, lecturers: r.lecturers || [], staff: r.staff || [] }; acRender(); }, function () { /* 搜尋失敗就讓使用者手動輸入 */ });
    }, 250);
  }
  function acPick(it) {
    var mode = acTarget(AC.input); acClose();
    if (!it) return;
    if (mode === 'lx') {
      var all = (S.detail.sessions || []).map(function (x) { return x.session_id; }), done = function (lid) {
        return API.api_lecUnits('', S.detail.course.course_id, lid, all).then(function () { S.lecAdd = false; S.lecSaved = lid; window.toast('已加入講師'); return lxReload(lid); });
      };
      var inCourse = (S.lecDash || []).some(function (r) { return r.lecturer_id === (it.d.lecturer_id || ''); });
      if (inCourse) { window.toast('這位講師已在本課程'); return; }
      var p = it.kind === 'lec' ? Promise.resolve({ lecturer_id: it.d.lecturer_id })
        : it.kind === 'staff' && it.d.lecturer_id ? Promise.resolve({ lecturer_id: it.d.lecturer_id })
        : API.api_addLecturer('', it.kind === 'staff' ? { name: it.d.name, title: it.d.title, unit: it.d.unit, email: it.d.email, emp_id: it.d.emp_id } : { name: it.d.name });
      p.then(function (r) { return done(r.lecturer_id); }).catch(window.showError);
      return;
    }
    if (mode === 'form') {
      var lid = it.kind === 'lec' ? it.d.lecturer_id : it.kind === 'staff' ? it.d.lecturer_id : null;
      if (lid) {  // 已在講師名單：直接從下拉選單選用
        var sb = document.querySelector('[data-act="saveLecturer"]'), sel = sb && document.querySelector('select[data-pick="' + sb.getAttribute('data-i') + '"]');
        if (sel) { sel.value = lid; sel.dispatchEvent(new Event('change', { bubbles: true })); window.toast('已選用講師名單中的 ' + it.d.name); return; }
      }
      AC.input.value = it.d.name;
      var set = function (id, v) { var x = document.getElementById(id); if (x && v) x.value = v; };
      if (it.kind === 'staff') { set('nl-title', it.d.title); set('nl-unit', it.d.unit); set('nl-email', it.d.email); S.nlEmp = it.d.emp_id; }
      else S.nlEmp = '';
      var old = document.getElementById('ac-picked'); if (old) old.remove();
      AC.input.insertAdjacentHTML('afterend', '<div class="ac-picked" id="ac-picked">' + (it.kind === 'staff' ? '✓ 已從全院名冊帶入（員代 ' + e(it.d.emp_id) + '），可再修改' : '院外講師：請填職稱、單位與信箱') + '</div>');
      var nx = document.getElementById(it.kind === 'staff' ? 'nl-title' : 'nl-title'); if (nx) nx.focus();
    }
  }
  var addLec0 = API.api_addLecturer;
  API.api_addLecturer = function (t, input) {
    if (S.nlEmp && !input.emp_id && document.getElementById('nl-name')) { input = Object.assign({}, input, { emp_id: S.nlEmp }); S.nlEmp = ''; }
    return addLec0(t, input);
  };
  document.addEventListener('focusin', function (ev) {
    if (acTarget(ev.target) === 'form' && !ev.target.placeholder) ev.target.placeholder = '輸入姓名（2 個字以上），從名冊挑選';
  });
  document.addEventListener('input', function (ev) {
    if (!acTarget(ev.target)) return;
    AC.input = ev.target; if (ev.target.id === 'nl-name') { S.nlEmp = ''; var pk = document.getElementById('ac-picked'); if (pk) pk.remove(); }
    acSearch();
  }, true);
  document.addEventListener('keydown', function (ev) {
    if (!acTarget(ev.target) || !document.getElementById('ac-box')) return;
    var n = AC.items.length;
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault(); if (!n) return;
      AC.idx = (AC.idx + (ev.key === 'ArrowDown' ? 1 : -1) + n) % n;
      [].forEach.call(document.querySelectorAll('.ac-it'), function (b, i) { b.classList.toggle('on', i === AC.idx); });
    } else if (ev.key === 'Enter' && AC.idx >= 0) { ev.preventDefault(); ev.stopPropagation(); acPick(AC.items[AC.idx]); }
    else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); acClose(); }
  }, true);
  document.addEventListener('mousedown', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-ac]');
    if (b) { ev.preventDefault(); ev.stopPropagation(); acPick(AC.items[Number(b.getAttribute('data-ac'))]); return; }
    if (!(ev.target.closest && ev.target.closest('.ac-box')) && ev.target !== AC.input) acClose();
  }, true);

  /* ---------- 課程說明：排版編輯器（TinyMCE 6.8.5，MIT，放在 vendor/tinymce；12/9 由 Quill 改換，為了表格與合併儲存格） ----------
     標題／內文、字級（小 13／標準 15／大 18／特大 22）、粗斜底線、6 色文字、4 色螢光、清單、對齊、連結、圖片、表格（合併／分割、插入刪除列欄、標題列、儲存格底色）、清除格式
     圖片：點選後出現 [小 25%][中 50%][大 75%][原寸][靠左][置中]，角落可拖拉；寬度一律存成百分比 */
  var RT_COLORS = ['3d2f20', '深咖啡', '8a5400', '咖啡', 'b3261e', '紅', '2e6a1f', '綠', '1f5fa8', '藍', 'd9730d', '橘'];
  var RT_MARKS = ['fff3b0', '黃', 'ffd9c2', '橘', 'dff0d8', '綠', 'd9ebff', '藍'];
  var RT_ZH = {
    'Bold': '粗體', 'Italic': '斜體', 'Underline': '底線', 'Text color': '文字顏色', 'Background color': '螢光標記', 'Remove color': '移除顏色',
    'Custom color': '自訂顏色', 'Numbered list': '編號清單', 'Bullet list': '項目清單', 'Align': '對齊', 'Align left': '靠左', 'Align center': '置中',
    'Align right': '靠右', 'Justify': '左右對齊', 'Insert/edit link': '插入／修改連結', 'Link...': '連結…', 'Link': '連結', 'Open link': '開啟連結', 'Remove link': '移除連結',
    'Clear formatting': '清除格式', 'Blocks': '標題／內文', 'Font sizes': '字級', 'Font size {0}': '字級 {0}', 'Block {0}': '{0}',
    'URL': '網址', 'Text to display': '顯示文字', 'Title': '提示文字', 'Open link in...': '開啟方式', 'Current window': '目前視窗', 'New window': '新視窗',
    'Save': '確定', 'Cancel': '取消', 'Close': '關閉', 'Table': '表格', 'Insert table': '插入表格', 'Table properties': '表格設定', 'Delete table': '刪除表格',
    'Cell': '儲存格', 'Row': '列', 'Column': '欄', 'Cell properties': '儲存格設定', 'Merge cells': '合併儲存格', 'Split cell': '分割儲存格',
    'Insert row before': '上方插入列', 'Insert row after': '下方插入列', 'Delete row': '刪除此列', 'Row properties': '列設定',
    'Insert column before': '左側插入欄', 'Insert column after': '右側插入欄', 'Delete column': '刪除此欄', 'Row header': '標題列', 'Column header': '標題欄',
    'Cell background color': '儲存格底色', 'Cut row': '剪下列', 'Copy row': '複製列', 'Paste row before': '貼在上方', 'Paste row after': '貼在下方',
    'Cut column': '剪下欄', 'Copy column': '複製欄', 'Paste column before': '貼在左側', 'Paste column after': '貼在右側',
    'Width': '寬度', 'Height': '高度', 'Cell spacing': '儲存格間距', 'Cell padding': '儲存格內距', 'Border width': '框線粗細', 'Border color': '框線顏色',
    'Border style': '框線樣式', 'Caption': '表格標題', 'Show caption': '顯示表格標題', 'Alignment': '對齊', 'Horizontal align': '水平對齊', 'Vertical align': '垂直對齊',
    'Top': '上', 'Middle': '中', 'Bottom': '下', 'None': '無', 'Left': '靠左', 'Center': '置中', 'Right': '靠右', 'General': '一般', 'Advanced': '進階',
    'Background color ': '底色', 'Cell type': '儲存格類型', 'Header cell': '標題格', 'Scope': '範圍', 'Row type': '列類型', 'Header': '標題', 'Body': '內容', 'Footer': '頁尾',
    'Rich Text Area': '課程說明', 'Paragraph': '內文', 'Heading 2': '標題', 'Text': '文字', 'Undo': '復原', 'Redo': '重做',
    'Insert image': '插入圖片', 'Image': '圖片', 'Columns': '欄數', 'Rows': '列數', 'Black': '黑', 'Solid': '實線', 'Dotted': '點線', 'Dashed': '虛線', 'Double': '雙線',
    'Press Alt+0 for help': '', 'Accessibility help': '說明', 'Loading...': '載入中…', 'Edit': '編輯', 'Remove': '移除'
  };
  (function () {
    var c = document.createElement('style');
    c.textContent = '.rt-box{position:relative;border-radius:8px}.rt-box .tox-tinymce{border:1px solid var(--md-outline);border-radius:8px}' +
      '.rt-box .tox .tox-toolbar__primary{background:#fbf7f1}.rt-box .tox .tox-tbtn--bespoke .tox-tbtn__select-label{width:4.5em}' +
      '.rt-box .tox .tox-statusbar{display:none}.rt-up{font-size:12px;color:#8a5400;padding:4px 10px}' +
      '.tox .tox-collection__item-label{white-space:nowrap}';
    document.head.appendChild(c);
  })();
  var RT_CONTENT_CSS = 'body{font-family:"Noto Sans TC","PingFang TC","Microsoft JhengHei",system-ui,sans-serif;font-size:15px;line-height:1.75;color:#2b2116;margin:12px 14px}' +
    'p{margin:0 0 .4em}h2{font-size:18px;margin:.6em 0 .3em;color:#3d2f20}h3{font-size:16px;margin:.5em 0 .3em;color:#3d2f20}img{max-width:100%;height:auto}img[data-mce-selected]{outline:2px solid #c98a2b!important;outline-offset:2px}' +
    'table{border-collapse:collapse;width:100%;margin:6px 0}td,th{border:1px solid #cdbba5!important;padding:6px 10px;vertical-align:top;min-width:2em}th{background:#f3e7d6;font-weight:700}' +
    'a{color:#1f5fa8}';
  function loadTiny() {
    if (window.tinymce) return Promise.resolve(window.tinymce);
    if (loadTiny.p) return loadTiny.p;
    return (loadTiny.p = new Promise(function (ok, no) {
      var sc = document.createElement('script'); sc.src = 'vendor/tinymce/tinymce.min.js';
      sc.onload = function () { window.tinymce.addI18n('zh_TW', RT_ZH); ok(window.tinymce); };
      sc.onerror = function () { loadTiny.p = null; no(new Error('編輯器載入失敗')); };
      document.head.appendChild(sc);
    }));
  }
  function rtEsc(t) { return String(t).replace(/[&<>]/g, function (x) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;' }[x]; }); }
  function rtFromText(v) {  // 舊的純文字說明：每行一段，網址變連結；舊編輯器（Quill）的字級、對齊 class 換成樣式
    v = String(v || '');
    if (!/^\s*</.test(v)) {
      return v.split(/\r?\n/).map(function (l) { return '<p>' + (rtEsc(l).replace(/https?:\/\/[^\s<]+/g, function (u) { return '<a href="' + u + '" target="_blank">' + u + '</a>'; }) || '<br>') + '</p>'; }).join('');
    }
    if (!/ql-(size|align)-/.test(v)) return v;
    var d = document.createElement('div'); d.innerHTML = v;
    var SZ = { small: '13px', large: '18px', huge: '22px' };
    [].forEach.call(d.querySelectorAll('[class*="ql-"]'), function (el) {
      [].slice.call(el.classList).forEach(function (k) {
        var m = k.match(/^ql-size-(\w+)$/); if (m && SZ[m[1]]) el.style.fontSize = SZ[m[1]];
        m = k.match(/^ql-align-(\w+)$/); if (m) el.style.textAlign = m[1];
        if (/^ql-/.test(k)) el.classList.remove(k);
      });
      if (!el.className) el.removeAttribute('class');
    });
    return d.innerHTML;
  }
  function rtUpload(file) {
    if (!/^image\/(png|jpeg|gif|webp)$/.test(file.type)) return Promise.reject(new Error('只支援 PNG、JPG、GIF、WebP 圖片'));
    if (file.size > 5 * 1024 * 1024) return Promise.reject(new Error('圖片超過 5 MB，請先縮小'));
    var ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' }[file.type];
    var path = (S.form && S.form.course_id || 'new') + '/' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7) + '.' + ext;
    var CFG = window.APP_CONFIG;
    return A.token().then(function (t) {
      return fetch(CFG.url + '/storage/v1/object/course-images/' + path, { method: 'POST', headers: { apikey: CFG.key, Authorization: 'Bearer ' + t, 'Content-Type': file.type }, body: file });
    }).then(function (r) {
      if (!r.ok) throw new Error('圖片上傳失敗，請稍後再試');
      return CFG.url + '/storage/v1/object/public/course-images/' + path;
    });
  }
  function rtImgPct(ed, img) {  // 角落拖拉後：像素寬度換成佔內容寬度的百分比
    var box = img.closest('td,th') || ed.getBody(), cs = box.ownerDocument.defaultView.getComputedStyle(box);
    var full = box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight), w = img.getBoundingClientRect().width;
    var pc = Math.max(10, Math.min(100, Math.round(w / full * 100)));
    img.removeAttribute('height'); img.style.height = ''; img.style.width = '';
    if (pc >= 100) img.removeAttribute('width'); else img.setAttribute('width', pc + '%');
  }
  var rtEd = null;
  function rtMount() {
    var ta = document.querySelector('textarea[data-c="description"]');
    if (rtEd && !document.body.contains(rtEd.getElement && rtEd.getElement() || document.body)) { try { rtEd.remove(); } catch (er) { /* 已移除 */ } rtEd = null; }
    if (!ta || ta.dataset.rt) return;
    ta.dataset.rt = '1'; ta.style.display = 'none';
    var box = document.createElement('div'); box.className = 'rt-box'; box.innerHTML = '<textarea class="rt-ed"></textarea>';
    var lab = ta.closest('label'); if (lab) lab.after(box); else ta.parentNode.insertBefore(box, ta.nextSibling);  // 放在 label 外面，點擊才不會被轉給隱藏的 textarea
    var host = box.querySelector('.rt-ed'); host.value = rtFromText(ta.value);
    loadTiny().then(function (tm) {
      if (!document.body.contains(host)) return;
      var sync = function (ed) {
        var html = ed.getContent(), txt = ed.getContent({ format: 'text' }).trim();
        ta.value = txt || /<(img|table)/.test(html) ? html : '';
        ta.dispatchEvent(new Event('input', { bubbles: true }));
      };
      return tm.init({
        target: host, base_url: new URL('vendor/tinymce', location.href).href.replace(/\/$/, ''), suffix: '.min', language: 'zh_TW',
        promotion: false, branding: false, menubar: false, statusbar: false, contextmenu: false,
        plugins: 'lists link table autoresize', min_height: 280, max_height: 640, autoresize_bottom_margin: 20,
        toolbar: 'blocks fontsize | bold italic underline | forecolor backcolor | numlist bullist align | link rtimage table | removeformat',
        toolbar_mode: 'wrap',
        block_formats: '內文=p; 標題=h2; 小標題=h3', font_size_formats: '小=13px 標準=15px 大=18px 特大=22px',
        color_map_foreground: RT_COLORS, color_map_background: RT_MARKS, custom_colors: false, color_cols: 6,
        link_default_target: '_blank', link_target_list: false, link_title: false, link_assume_external_targets: 'https',
        table_toolbar: 'tablerowheader tablecellbackgroundcolor | tableinsertrowbefore tableinsertrowafter tabledeleterow | tableinsertcolbefore tableinsertcolafter tabledeletecol | tablemergecells tablesplitcells | tabledelete',
        table_default_attributes: {}, table_default_styles: { 'border-collapse': 'collapse', width: '100%' }, table_sizing_mode: 'relative', table_header_type: 'sectionCells',
        table_appearance_options: false, table_advtab: false, table_cell_advtab: false, table_row_advtab: false, table_style_by_css: true,
        table_cell_background_color_map: RT_MARKS.concat(['f3e7d6', '標題色', 'eeeeee', '灰']),
        object_resizing: 'img', image_advtab: false, paste_data_images: true, automatic_uploads: true, browser_spellcheck: true,
        images_upload_handler: function (bi) { return rtUpload(new File([bi.blob()], bi.filename(), { type: bi.blob().type })); },
        valid_elements: 'p[style],br,h2[style],h3[style],strong/b[style],em/i[style],u[style],span[style],a[href|target|rel|style],ol[style],ul[style],li[style],img[src|alt|width|style],' +
          'table[style],thead,tbody,tfoot,tr[style],th[style|colspan|rowspan|scope],td[style|colspan|rowspan],colgroup,col[style|span]',
        valid_styles: { '*': 'color,background-color,font-size,text-align,vertical-align,width,border-collapse,display,margin-left,margin-right,float' },
        content_style: RT_CONTENT_CSS,
        setup: function (ed) {
          ed.ui.registry.addButton('rtimage', { icon: 'image', tooltip: '插入圖片', onAction: function () {
            var inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/png,image/jpeg,image/gif,image/webp';
            inp.onchange = function () {
              var f = inp.files[0]; if (!f) return;
              window.toast('圖片上傳中…');
              rtUpload(f).then(function (u) { ed.insertContent('<img src="' + u + '" alt="">'); window.toast('已插入圖片'); }, function (er) { window.toast(er.message); });
            };
            inp.click();
          } });
          var isImg = function (n) { return n && n.nodeName === 'IMG'; };
          var pcOf = function (n) { var w = n.getAttribute('width'); return /%$/.test(w || '') ? parseInt(w, 10) : 100; };
          [[25, '小 25%'], [50, '中 50%'], [75, '大 75%'], [100, '原寸']].forEach(function (x) {
            ed.ui.registry.addToggleButton('rtw' + x[0], { text: x[1], onAction: function () {
              var n = ed.selection.getNode(); if (!isImg(n)) return;
              n.removeAttribute('height'); n.style.width = ''; n.style.height = '';
              if (x[0] >= 100) n.removeAttribute('width'); else n.setAttribute('width', x[0] + '%');
              ed.nodeChanged(); ed.undoManager.add(); sync(ed);
            }, onSetup: function (api) {
              var f = function () { var n = ed.selection.getNode(); api.setActive(isImg(n) && pcOf(n) === x[0]); };
              f(); ed.on('NodeChange', f); return function () { ed.off('NodeChange', f); };
            } });
          });
          [['left', '靠左', 'JustifyLeft'], ['center', '置中', 'JustifyCenter']].forEach(function (x) {
            ed.ui.registry.addToggleButton('rta' + x[0], { text: x[1], onAction: function () { ed.execCommand(x[2]); sync(ed); },
              onSetup: function (api) {
                var f = function () { api.setActive(ed.queryCommandState(x[2])); };
                f(); ed.on('NodeChange', f); return function () { ed.off('NodeChange', f); };
              } });
          });
          ed.ui.registry.addContextToolbar('rtimg', { predicate: isImg, items: 'rtw25 rtw50 rtw75 rtw100 | rtaleft rtacenter', position: 'node', scope: 'node' });
          ed.on('ObjectResized', function (ev) { if (isImg(ev.target)) { rtImgPct(ed, ev.target); ed.nodeChanged(); sync(ed); } });
          ed.on('init', function () {
            box._ed = ed;
            var tl = { 'Blocks': '標題／內文', 'Font sizes': '字級' };
            [].forEach.call(box.querySelectorAll('[aria-label]'), function (b) { var k = b.getAttribute('aria-label'); if (tl[k]) b.title = tl[k]; });
          });
          ed.on('input change undo redo ExecCommand SetContent', function () { sync(ed); });
        }
      }).then(function (eds) { rtEd = eds && eds[0]; });
    }).catch(function (er) { ta.style.display = ''; box.remove(); window.toast((er && er.message || '編輯器載入失敗') + '，先用純文字輸入'); });
  }
  var rtRenderForm0 = window.renderForm;
  if (rtRenderForm0) window.renderForm = function () { var r = rtRenderForm0.apply(this, arguments); rtMount(); return r; };

  /* ---------- 課程列表：從來沒有任何報名紀錄的課程可以刪除（按兩次確認；草稿以外會多一句提醒） ---------- */
  (function () {
    var c = document.createElement('style');
    c.textContent = '.cl2-acts{display:flex;flex-direction:column;align-items:stretch;gap:8px;min-width:120px}.cl2-acts .cl2-go{justify-content:center}' +
      '.cl2-del{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:44px;padding:0 20px;border:0;border-radius:999px;font:inherit;font-size:15px;font-weight:700;cursor:pointer;background:#fbe4e0;color:#9a2a1e;white-space:nowrap}' +
      '.cl2-del:hover{background:#f6d0c9}.cl2-del.ask{background:#b3261e;color:#fff}.cl2-del.ask:hover{background:#8f1d17}' +
      '.cl2-cx{border:0;background:none;font:inherit;font-size:13px;color:#7a6a58;cursor:pointer;padding:2px}';
    document.head.appendChild(c);
  })();
  var cardHtml0 = window.courseCardHtml;
  window.courseCardHtml = function (c) {
    var h = cardHtml0.apply(this, arguments);
    if (c.quota) h = h.replace(/(<div class="cl2-bar">[\s\S]*?<\/div>)/, '$1' + scrCardQuota(c.quota));
    var total = c.reg_total != null ? Number(c.reg_total) : Number(c.registered) + Number(c.pending) + Number(c.waitlisted);
    if (total) return h;
    var ask = S.delAsk === c.course_id, draft = c.status === 'draft';
    return h.replace('<span class="btn primary cl2-go">管理 →</span>',
      '<div class="cl2-acts"><span class="btn primary cl2-go">管理 →</span>' +
      (ask ? '<button type="button" class="cl2-del ask" data-act="wcpDelDraft" data-id="' + e(c.course_id) + '">' + (draft ? '確定刪除？無法復原' : '公開中，確定刪除？') + '</button>' +
             (draft ? '' : '<span class="small" style="color:#9a3a2a;font-size:12px;max-width:150px;text-align:center;align-self:center">報名頁上會立即消失，無法復原</span>') +
             '<button type="button" class="cl2-cx" data-act="wcpDelCancel">取消</button>'
           : '<button type="button" class="cl2-del" data-act="wcpDelDraft" data-id="' + e(c.course_id) + '">🗑 ' + (draft ? '刪除草稿' : '刪除課程') + '</button>') + '</div>');
  };
  document.addEventListener('click', function (ev) {
    var el = ev.target.closest && ev.target.closest('[data-act="wcpDelDraft"],[data-act="wcpDelCancel"]');
    if (!el) return;
    ev.stopPropagation(); ev.preventDefault();
    if (el.getAttribute('data-act') === 'wcpDelCancel') { S.delAsk = null; window.renderList(); return; }
    var id = el.getAttribute('data-id');
    if (S.delAsk !== id) { S.delAsk = id; window.renderList(); return; }
    el.disabled = true; el.textContent = '刪除中…';
    A.rpc('admin_lg_course_delete', { p_course: id }).then(function () {
      S.delAsk = null; window.toast('已刪除 ' + id); window.loadList();
    }, function (er) { S.delAsk = null; window.renderList(); window.showError(er); });
  }, true);

  /* ---------- 報名資格篩選與分流名額（設定存在 audience_rule） ---------- */
  // 三份由臨床教師認證系統每天 06:00 自動同步（list=all），不能手動上傳／清空；其他名稱是承辦人自己上傳的名單
  var SCR_SYS_LISTS = ['臨床教師', '核心教師', '臨床教練工作坊 facilitator'];
  var SCR_LISTS = SCR_SYS_LISTS.slice();
  function isSys(n) { return SCR_SYS_LISTS.indexOf(n) >= 0; }
  (function () {
    var c = document.createElement('style');
    c.textContent = '.cl2-q{display:flex;gap:10px;margin-top:6px;font-size:12.5px;color:#5f5243;white-space:nowrap}.cl2-q b{color:#0c447c;font-size:14px}' +
      '.scr{border-top:1px dashed var(--line);padding-top:12px;margin-top:4px;display:flex;flex-direction:column;gap:10px}' +
      '.scr h3{margin:0;font-size:15px}.scr .hint{font-size:12.5px;color:#7a6a58;margin:0}' +
      '.scr-q{display:flex;gap:12px;flex-wrap:wrap;align-items:flex-end;padding:10px 12px;background:#fbf6ee;border-radius:12px}' +
      '.scr-q label{display:flex;flex-direction:column;gap:4px;font-size:13px;color:#5f5243}.scr-q input{width:110px}' +
      '.scr-q .sum{font-size:13px;color:#0c447c;font-weight:700;padding-bottom:8px}' +
      '.scr-l{display:flex;gap:8px;flex-wrap:wrap}.scr-l label{display:inline-flex;gap:6px;align-items:center;padding:6px 12px;border-radius:999px;background:#fff;box-shadow:inset 0 0 0 1.5px #e3d6c3;font-size:13.5px;cursor:pointer}' +
      '.scr-l label.on{box-shadow:inset 0 0 0 2px #a65f00;background:#fff7ea}.scr-l .n{color:#7a6a58;font-size:12px}' +
      '.scr-m{border:1px solid var(--line);border-radius:12px;padding:12px;display:flex;flex-direction:column;gap:8px;background:#fffdf8}' +
      '.scr-m table{border-collapse:collapse;font-size:13px}.scr-m td,.scr-m th{padding:4px 10px;border-bottom:1px solid #eee3d4;text-align:left}' +
      '.rg2-quota{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px;margin:0 0 12px}' +
      '.rg2-quota>div{background:var(--md-surface-container-low);border-radius:16px;padding:12px 16px}.rg2-quota .l{font-size:13px;color:#5f5243}' +
      '.rg2-quota b{font-size:22px;color:#0c447c}.rg2-quota .s{font-size:12px;color:#7a6a58}.rg2-quota .warn{background:#fff3df}' +
      '.rg2-quota .bar{height:6px;border-radius:3px;background:#e7ddd0;margin-top:6px;overflow:hidden}.rg2-quota .bar i{display:block;height:100%;background:#0c447c}';
    document.head.appendChild(c);
  })();
  function scrRule(f) {
    var r = f.audience_rule && typeof f.audience_rule === 'object' ? f.audience_rule : {};
    if (!Array.isArray(r.job_categories)) r.job_categories = [];
    if (!Array.isArray(r.units)) r.units = [];
    f.audience_rule = r; return r;
  }
  function scrCardQuota(q) {
    var one = function (label, p) { return '<span>' + label + ' <b>' + (p.taken || 0) + '</b>/' + p.cap + (p.waitlisted ? '（候補 ' + p.waitlisted + '）' : '') + '</span>'; };
    return '<div class="cl2-q">' + one('醫師', q.doctor) + one('醫事', q.medical) + (q.unsorted ? '<span style="color:#a65f00">未分類 ' + q.unsorted + '</span>' : '') + '</div>';
  }
  function scrPool(job) {
    job = String(job || '');
    if (job === '醫師') return 'doctor';
    if (job === '護理' || /^醫事職類/.test(job)) return 'medical';
    return '';
  }
  function scrSection() {
    var f = S.form, r = scrRule(f), on = !!r.quota, q = r.quota || {};
    var lists = SCR_LISTS.slice(); (S.scrLists || []).forEach(function (l) { if (lists.indexOf(l.name) < 0) lists.push(l.name); });
    (r.exclude_lists || []).forEach(function (n) { if (lists.indexOf(n) < 0) lists.push(n); });
    var cnt = function (n) { var l = (S.scrLists || []).filter(function (x) { return x.name === n; })[0]; return l ? l.count : 0; };
    var sum = (Number(q.doctor) || 0) + (Number(q.medical) || 0);
    return '<div class="scr" id="scr-box"><h3>報名資格篩選</h3>' +
      '<label class="toggle"><input type="checkbox" data-scr="quota"' + (on ? ' checked' : '') + '><span><strong>醫師／醫事分開名額</strong><br><span class="small muted">依全院名冊判斷職類，兩邊各自額滿、各自候補，不互相遞補；其他職類（如行政）不能報名，名冊判斷不出職類的人進「待審核」</span></span></label>' +
      (on ? '<div class="scr-q"><label>醫師名額<input type="number" min="0" step="1" data-scr="doctor" value="' + e(q.doctor) + '"></label>' +
        '<label>醫事名額<input type="number" min="0" step="1" data-scr="medical" value="' + e(q.medical) + '"></label>' +
        '<span class="sum" id="scr-sum">總名額 ' + sum + '（上方「名額」會自動帶入）</span></div>' : '') +
      '<label class="toggle"><input type="checkbox" data-scr="completed"' + (r.exclude_completed ? ' checked' : '') + '><span><strong>排除已合格完訓的學員</strong><br><span class="small muted">課程名稱包含下列文字、而且每個報名單元都出席合格的人不能報名</span></span></label>' +
      (r.exclude_completed ? '<div class="scr-q"><label>課程名稱包含<input type="text" data-scr="kw" style="width:220px" value="' + e(r.exclude_completed) + '"></label></div>' : '') +
      '<div><div class="small" style="font-weight:700;margin-bottom:6px">限定名單（只有名單上的人可以報名；勾多份＝在其中任一份即可）</div><div class="scr-l">' +
        lists.map(function (n) {
          var ck = (r.allow_lists || []).indexOf(n) >= 0;
          return '<label class="' + (ck ? 'on' : '') + '"><input type="checkbox" data-scr="allow" data-n="' + e(n) + '"' + (ck ? ' checked' : '') + '>' + e(n) + ' <span class="n">' + cnt(n) + ' 人' + (isSys(n) ? '．自動同步' : '') + '</span></label>';
        }).join('') + '</div></div>' +
      '<div><div class="small" style="font-weight:700;margin-bottom:6px">排除名單（名單上的人不能報名）</div><div class="scr-l">' +
        lists.map(function (n) {
          var ck = (r.exclude_lists || []).indexOf(n) >= 0;
          return '<label class="' + (ck ? 'on' : '') + '"><input type="checkbox" data-scr="list" data-n="' + e(n) + '"' + (ck ? ' checked' : '') + '>' + e(n) + ' <span class="n">' + cnt(n) + ' 人</span></label>';
        }).join('') + '<button type="button" class="btn sm" data-scr="manage">' + (S.scrManage ? '收起名單管理' : '管理名單…') + '</button></div></div>' +
      (S.scrManage ? scrManager(lists) : '') +
      '<p class="hint">承辦人在「學員報名 → 手動新增」不受這些限制，但會先提醒此人在排除名單上。</p></div>';
  }
  function scrManager(lists) {
    var M = S.scrM || (S.scrM = { name: SCR_LISTS[0], replace: true });
    var J = S.scrJobs;
    return '<div class="scr-m"><strong>名單管理</strong>' +
      (isSys(M.name) ? scrSysBox(lists) : '<p class="hint">上傳 Excel（.xlsx）或 CSV，只要有「員工代號」這一欄即可；其他欄位、重複的列會自動略過。資料直接存入系統，不會經過其他地方。</p>') +
      '<div class="row" style="flex-wrap:wrap;gap:8px;align-items:center">' +
        '<select data-scr="mname" style="max-width:220px">' + lists.map(function (n) { return '<option' + (n === M.name ? ' selected' : '') + '>' + e(n) + '</option>'; }).join('') + '<option value="__new">＋ 新名單…</option></select>' +
        (M.name === '__new' ? '<input type="text" data-scr="mnew" placeholder="名單名稱" style="max-width:180px" value="' + e(M.newName || '') + '">' : '') +
        (isSys(M.name) ? '' :
        '<label class="small" style="display:inline-flex;gap:4px;align-items:center"><input type="checkbox" data-scr="mrep"' + (M.replace ? ' checked' : '') + '>以新檔取代整份名單</label>' +
        '<label class="btn sm primary" style="cursor:pointer">選擇檔案上傳<input type="file" accept=".xlsx,.xls,.csv" data-scr="mfile" style="display:none"></label>' +
        (M.name !== '__new' ? '<button type="button" class="btn sm danger" data-scr="mclear">' + (M.clearAsk ? '確定清空「' + e(M.name) + '」？' : '清空這份名單') + '</button>' : '')) +
      '</div>' + (M.msg ? '<div class="small" style="color:' + (M.err ? '#b3261e' : '#0f5c4a') + '">' + e(M.msg) + '</div>' : '') +
      '<div><button type="button" class="btn sm" data-scr="jobs">檢查全院名冊的職類判斷</button></div>' +
      (J ? '<div class="small">名冊 ' + J.total + ' 人：醫師 <b>' + J.doctor + '</b>、醫事 <b>' + J.medical + '</b>、行政 ' + J.admin + '（不能報名）、判斷不出 <b style="color:#a65f00">' + J.unknown + '</b>（報名會進待審核）</div>' +
        (J.unknown_jobs.length ? '<table><thead><tr><th>判斷不出的職類／職稱</th><th>人數</th></tr></thead><tbody>' + J.unknown_jobs.map(function (u) { return '<tr><td>' + e(u.job) + '</td><td>' + u.n + '</td></tr>'; }).join('') + '</tbody></table>' : '') : '') +
      '</div>';
  }
  function scrSysBox() {
    var X = S.cfdSt;
    if (!X) { A.rpc('admin_lg_cfd_sync_status', {}).then(function (x) { S.cfdSt = x; scrMount(); }, function () { S.cfdSt = { error: '讀不到同步狀態' }; }); return '<p class="small muted">讀取同步狀態…</p>'; }
    var C = X.counts || {}, R = {};
    (X.lists || []).forEach(function (l) { R[l.name] = l; });
    var line = function (n) {
      var r = R[n];
      return '<tr><td>' + e(n) + '</td><td><b>' + (C[n] || 0) + '</b> 人</td><td>' + (r ? (r.ok ? '✅ 已更新 ' + r.rows + ' 筆' : '<span style="color:#b3261e">⚠ ' + e(r.reason || '') + '</span>') + (r.expected != null ? '<span class="muted">（認證系統 ' + r.expected + '）</span>' : '') : '—') + '</td></tr>';
    };
    return '<div class="small" style="background:#fbf6f1;border-radius:10px;padding:10px 12px;line-height:1.8">' +
      '<b>這三份名單每天 06:00 由師培中心臨床教師認證系統自動同步</b>（各自整份取代，只有員工代號；不能手動上傳或清空）' +
      '<table style="margin:6px 0"><thead><tr><th>名單</th><th>目前</th><th>最近一次同步</th></tr></thead><tbody>' + SCR_SYS_LISTS.map(line).join('') + '</tbody></table>' +
      '上次成功同步：' + e(X.last_ok || '尚未同步') + (X.data_as_of ? '．認證系統資料日期：' + e(X.data_as_of) : '') +
      (X.at && !X.ok && X.error ? '<br><span style="color:#b3261e">最近一次（' + e(X.at) + '）：' + e(X.error) + '</span>' : '') +
      '<br><button type="button" class="btn sm" data-scr="cfdnow">立即同步</button> <button type="button" class="btn sm ghost" data-scr="cfdrefresh">重新整理狀態</button>' +
      ((X.log || []).length ? '<details><summary style="cursor:pointer">最近 10 次紀錄</summary>' + X.log.map(function (l) {
        var det = (l.details || []).map(function (d) { return e(d.name) + (d.ok ? ' ' + d.rows : ' ✗'); }).join('、');
        return e(l.at) + '　' + (l.trigger === 'manual' ? '手動' : '排程') + '　' + (l.ok ? (det || (l.rows != null ? '成功 ' + l.rows + ' 人' : e(l.error))) : '<span style="color:#b3261e">' + (det ? det + '：' : '') + e(l.error) + '</span>');
      }).join('<br>') + '</details>' : '') + '</div>';
  }
  function scrLoadLists(force) {
    if (S.scrLists && !force) return Promise.resolve(S.scrLists);
    return A.rpc('admin_lg_screen_lists', {}).then(function (l) { S.scrLists = l || []; return S.scrLists; });
  }
  function scrMount() {
    var cap = document.querySelector('input[data-c="capacity"]'); if (!cap || !S.form) return;
    var card = cap.closest('.card'); if (!card) return;
    var box = $('scr-box');
    var html = scrSection();
    if (box) box.outerHTML = html; else card.insertAdjacentHTML('beforeend', html);
    var r = scrRule(S.form);
    if (r.quota) { cap.readOnly = true; cap.title = '分流名額開啟時，總名額＝醫師＋醫事'; cap.style.background = '#f3ede4'; }
    if (!S.scrLists) scrLoadLists().then(function () { if ($('scr-box')) scrMount(); }, function () { S.scrLists = []; });
  }
  function scrSyncCap() {
    var r = scrRule(S.form); if (!r.quota) return;
    var sum = (Number(r.quota.doctor) || 0) + (Number(r.quota.medical) || 0);
    S.form.capacity = sum || '';
    var cap = document.querySelector('input[data-c="capacity"]'); if (cap) cap.value = sum || '';
    var el = $('scr-sum'); if (el) el.textContent = '總名額 ' + sum + '（上方「名額」會自動帶入）';
  }
  var scrRenderForm0 = window.renderForm;
  if (scrRenderForm0) window.renderForm = function () { var x = scrRenderForm0.apply(this, arguments); try { scrMount(); } catch (er) { console.error(er); } return x; };
  // 儲存時：分流名額開啟的話，總名額一律等於兩邊相加；名額欄位要是正整數
  var scrSave0 = API.api_saveDraft;
  API.api_saveDraft = function (t, input) {
    var r = input && input.audience_rule;
    if (r && r.quota) {
      var d = Number(r.quota.doctor), m = Number(r.quota.medical);
      if (!(d >= 0 && m >= 0 && Math.floor(d) === d && Math.floor(m) === m) || d + m < 1) {
        return Promise.reject({ code: 'VALIDATION', message: '資料有誤', details: ['醫師、醫事名額請填 0 以上的整數，合計至少 1'] });
      }
      r.quota = { doctor: d, medical: m }; input.capacity = d + m;
    }
    if (r && r.exclude_completed !== undefined && !String(r.exclude_completed || '').trim()) delete r.exclude_completed;
    return scrSave0.apply(this, arguments);
  };
  function scrRerender() { scrMount(); }
  document.addEventListener('change', function (ev) {
    var el = ev.target; if (!el.getAttribute || !el.hasAttribute('data-scr') || !S.form) return;
    var k = el.getAttribute('data-scr'), r = scrRule(S.form), M = S.scrM || (S.scrM = { name: SCR_LISTS[0], replace: true });
    if (k === 'quota') {
      if (el.checked) { var c0 = Number(S.form.capacity) || 0; r.quota = { doctor: c0 || 24, medical: c0 ? 0 : 16 }; }
      else { delete r.quota; var cap = document.querySelector('input[data-c="capacity"]'); if (cap) { cap.readOnly = false; cap.style.background = ''; } }
      scrSyncCap(); scrRerender(); scrSyncCap();
    } else if (k === 'doctor' || k === 'medical') { r.quota[k] = el.value === '' ? '' : Math.max(0, Math.floor(Number(el.value) || 0)); scrSyncCap(); }
    else if (k === 'completed') { if (el.checked) r.exclude_completed = '臨床教練工作坊'; else delete r.exclude_completed; scrRerender(); }
    else if (k === 'kw') { r.exclude_completed = el.value.trim(); }
    else if (k === 'list' || k === 'allow') {
      var fld = k === 'list' ? 'exclude_lists' : 'allow_lists';
      var n = el.getAttribute('data-n'), L = (r[fld] || []).filter(function (x) { return x !== n; });
      if (el.checked) L.push(n); if (L.length) r[fld] = L; else delete r[fld]; scrRerender();
    } else if (k === 'mname') { M.name = el.value; M.msg = ''; M.clearAsk = false; scrRerender(); }
    else if (k === 'mnew') { M.newName = el.value.trim(); }
    else if (k === 'mrep') { M.replace = el.checked; }
    else if (k === 'mfile') { scrUpload(el.files && el.files[0]); el.value = ''; }
  }, true);
  document.addEventListener('input', function (ev) {
    var el = ev.target; if (!el.getAttribute || !S.form) return;
    var k = el.getAttribute('data-scr');
    if (k === 'doctor' || k === 'medical') { var r = scrRule(S.form); r.quota[k] = el.value === '' ? '' : Math.max(0, Math.floor(Number(el.value) || 0)); scrSyncCap(); }
    if (k === 'kw') scrRule(S.form).exclude_completed = el.value;
    if (k === 'mnew') (S.scrM || {}).newName = el.value.trim();
  }, true);
  document.addEventListener('click', function (ev) {
    var el = ev.target.closest && ev.target.closest('button[data-scr]'); if (!el) return;
    ev.preventDefault(); ev.stopPropagation();
    var k = el.getAttribute('data-scr'), M = S.scrM || (S.scrM = { name: SCR_LISTS[0], replace: true });
    if (k === 'manage') { S.scrManage = !S.scrManage; scrRerender(); }
    else if (k === 'cfdrefresh') { S.cfdSt = null; scrRerender(); }
    else if (k === 'cfdnow') {
      el.disabled = true; el.textContent = '同步中…';
      A.rpc('admin_lg_cfd_sync_now', {}).then(function () {
        window.toast('已送出同步，約 10 秒後更新狀態');
        setTimeout(function () { S.cfdSt = null; scrLoadLists(true).then(scrRerender); }, 10000);
      }, function (er) { el.disabled = false; el.textContent = '立即同步'; window.toast(er.message || '同步失敗'); });
    }
    else if (k === 'jobs') {
      el.disabled = true; el.textContent = '檢查中…';
      A.rpc('admin_lg_roster_jobs', {}).then(function (j) { S.scrJobs = j; scrRerender(); }, function (er) { M.msg = er.message || '檢查失敗'; M.err = true; scrRerender(); });
    } else if (k === 'mclear') {
      if (!M.clearAsk) { M.clearAsk = true; scrRerender(); return; }
      M.clearAsk = false; el.disabled = true;
      A.rpc('admin_lg_screen_list_clear', { p_name: M.name }).then(function (x) {
        M.msg = '已清空「' + M.name + '」（' + x.deleted + ' 人）'; M.err = false; return scrLoadLists(true);
      }).then(scrRerender, function (er) { M.msg = er.message || '清空失敗'; M.err = true; scrRerender(); });
    }
  }, true);
  function scrUpload(file) {
    var M = S.scrM, name = M.name === '__new' ? (M.newName || '') : M.name;
    if (!file) return;
    if (!name || name.length > 40) { M.msg = '請先填名單名稱（40 字內）'; M.err = true; return scrRerender(); }
    M.msg = '讀取中…'; M.err = false; scrRerender();
    var rows;
    var read = /\.csv$/i.test(file.name) ? file.text().then(function (t) {
      var lines = t.replace(/^﻿/, '').split(/\r?\n/).filter(function (x) { return x.trim(); });
      var head = (lines.shift() || '').split(',').map(function (x) { return x.replace(/"/g, '').trim(); });
      return lines.map(function (ln) { var v = ln.split(','), o = {}; head.forEach(function (h, i) { o[h] = (v[i] || '').replace(/"/g, '').trim(); }); return o; });
    }) : loadXlsx().then(function (X) {
      return file.arrayBuffer().then(function (buf) {
        var wb = X.read(buf, { type: 'array' }), out = [];
        wb.SheetNames.forEach(function (sn) { out = out.concat(readSheet(X, wb.Sheets[sn])); });
        return out;
      });
    });
    read.then(function (raw) {
      var key = function (o, re) { return Object.keys(o).filter(function (k) { return re.test(k.replace(/\s/g, '')); })[0]; };
      var k0 = raw.length ? key(raw[0], /員工代號|員代|員編|員工編號|工號|emp_?id/i) : null;
      if (!k0) throw new Error('找不到「員工代號」欄位，請確認第一列是欄位名稱');
      var kn = key(raw[0], /^姓名$|^name$/i);
      rows = raw.map(function (o) { return { emp_id: String(o[k0] || '').trim(), name: kn ? String(o[kn] || '').trim() : '' }; }).filter(function (x) { return x.emp_id; });
      if (!rows.length) throw new Error('檔案裡沒有員工代號');
      return A.rpc('admin_lg_screen_list_import', { p_name: name, p_rows: rows, p_replace: !!M.replace });
    }).then(function (x) {
      M.msg = '「' + x.name + '」已匯入 ' + x.rows + ' 筆' + (x.skipped ? '，略過 ' + x.skipped + ' 筆格式不對的員工代號' : '') + '；目前共 ' + x.count + ' 人';
      M.err = false; M.name = x.name; M.newName = '';
      return scrLoadLists(true);
    }).then(scrRerender, function (er) { M.msg = er.message || '匯入失敗'; M.err = true; scrRerender(); });
  }
  // 學員報名：分流名額卡
  var scrRegTab0 = window.regTab;
  window.regTab = function () {
    var h = scrRegTab0.apply(this, arguments);
    var c = S.detail && S.detail.course, r = c && c.audience_rule;
    if (!S.regs || !r || !r.quota) return h;
    var cnt = { doctor: { t: 0, w: 0 }, medical: { t: 0, w: 0 }, '': { t: 0, w: 0 } };
    S.regs.forEach(function (x) {
      var p = scrPool(x.job_category);
      if (x.status === 'registered' || x.status === 'pending') cnt[p].t++;
      else if (x.status === 'waitlisted') cnt[p].w++;
    });
    var box = function (label, p) {
      var cap = Number(r.quota[p]) || 0, t = cnt[p].t, pct = cap ? Math.min(100, Math.round(t * 100 / cap)) : 0;
      return '<div><div class="l">' + label + '名額</div><b>' + t + '</b> / ' + cap + '<div class="bar"><i style="width:' + pct + '%"></i></div><div class="s">尚餘 ' + Math.max(0, cap - t) + '．候補 ' + cnt[p].w + '</div></div>';
    };
    var un = cnt[''].t + cnt[''].w;
    void box;  // 醫師／醫事名額已併入「報名人數分配」長條，這裡只留未分類提醒
    var strip = '<div class="rg2-quota">' +
      (un ? '<div class="warn"><div class="l">未分類</div><b>' + un + '</b> 人<div class="s">名冊判斷不出職類；請點該筆「修改」選好職類再核准</div></div>' : '') + '</div>';
    return un ? h.replace('<div class="rd">', strip + '<div class="rd">') : h;
  };
  // 手動新增：此人在排除名單上（或不符職類）先提醒，再按一次才加入
  var scrAdd0 = API.api_addReg;
  API.api_addReg = function (t, id, input) {
    var c = S.detail && S.detail.course, r = c && c.audience_rule, emp = String((input && input.emp_id) || '').trim().toUpperCase(), args = arguments, self = this;
    if (!r || !(r.quota || r.exclude_completed || (r.exclude_lists || []).length || (r.allow_lists || []).length) || !emp) return scrAdd0.apply(self, args);
    S.scrOk = S.scrOk || {};
    if (S.scrOk[id + '|' + emp]) return scrAdd0.apply(self, args);
    return A.rpc('admin_lg_screen_check', { p_course: id, p_emp: emp }).then(function (x) {
      if (!x || x.verdict === 'ok') return scrAdd0.apply(self, args);
      S.scrOk[id + '|' + emp] = true;
      var why = (x.reasons || []).join('、');
      return Promise.reject({ code: 'VALIDATION', message: '請確認',
        details: [(x.verdict === 'block' ? '此人在排除名單上或不符報名資格（' + why + '）' : '此人' + why) + '。若仍要加入，請再按一次新增。'] });
    });
  };

  /* ---------- 全院名冊與學員登入驗證（12/9）：直接上傳後台匯出檔、先預覽再更新；身分證只取後四碼；後四碼驗證開關；臨時登入碼 ---------- */
  (function () {
    var c = document.createElement('style');
    c.textContent = '.ro{display:flex;flex-direction:column;gap:12px}.ro h2{margin:0;font-size:17px}.ro .hint{font-size:12.5px;color:#7a6a58;margin:0}' +
      '.ro-k{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}.ro-k>div{background:var(--md-surface-container-low);border-radius:14px;padding:10px 14px}' +
      '.ro-k .l{font-size:12.5px;color:#5f5243}.ro-k b{font-size:20px;color:#0c447c}.ro-k .warn b{color:#b3261e}' +
      '.ro table{border-collapse:collapse;font-size:13px}.ro td,.ro th{padding:4px 10px;border-bottom:1px solid #eee3d4;text-align:left}' +
      '.ro-sw{display:flex;gap:12px;align-items:center;flex-wrap:wrap;padding:12px 14px;border-radius:14px;background:#fbf6ee}' +
      '.ro-sw .st{font-weight:700}.ro-sw .st.on{color:#0f5c4a}.ro-sw .st.off{color:#7a6a58}' +
      '.ro-banner{display:flex;gap:10px;align-items:center;padding:10px 16px;border-radius:14px;background:#fff3df;color:#7a4a00;margin:0 0 12px;font-size:14px}';
    document.head.appendChild(c);
  })();
  var RO = { st: null, prev: null, busy: false, msg: '', err: false, tempMsg: '', swAsk: false };
  function roLoad() {
    return A.rpc('admin_lg_roster_status', {}).then(function (x) { RO.st = x; if (S.view === 'list') window.renderList(); }, function () { /* 不擋列表 */ });
  }
  // 執登職類欄的格式是「執照名稱:登記日期」，可能有多組；去掉日期與「無」
  function roLic(v) {
    return String(v || '').split(/[:：\n;；,，、|]/).map(function (x) { return x.trim(); })
      .filter(function (x) { return x && x !== '無' && !/^\d{3,4}[-\/.]\d{1,2}[-\/.]\d{1,2}$/.test(x); })
      .filter(function (x, i, a) { return a.indexOf(x) === i; });
  }
  function roJob(lics, employ) {  // 任何一張醫師執照就算醫師
    if (lics.some(function (l) { return /醫師執照/.test(l); })) return '醫師';
    if (lics.some(function (l) { return /護理師|護士|助產/.test(l); })) return '護理';
    if (lics.some(function (l) { return /執照|證書/.test(l); })) return '醫事職類（含醫技、藥師、治療師等）';
    return /^(正職|兼任|正式員工|研究計劃助理)$/.test(String(employ || '').trim()) ? '行政' : '其他';
  }
  function roLicCat(l) { return /醫師執照/.test(l) ? '醫師' : /執照|證書/.test(l) ? '醫事' : '—'; }
  function roRead(file) {
    var toObjs = function (rows) {
      var h = (rows.shift() || []).map(function (x) { return String(x || '').trim(); });
      return rows.filter(function (r) { return r.join('').trim(); }).map(function (r) { var o = {}; h.forEach(function (k, i) { if (k) o[k] = r[i] == null ? '' : String(r[i]); }); return o; });
    };
    if (/\.csv$/i.test(file.name)) return file.text().then(function (t) { return toObjs(window.csvRows(t.replace(/^﻿/, ''))); });
    return loadXlsx().then(function (X) {
      return file.arrayBuffer().then(function (buf) { var wb = X.read(buf, { type: 'array' }); return readSheet(X, wb.Sheets[wb.SheetNames[0]]); });
    });
  }
  function roParse(objs) {
    if (!objs.length) throw new Error('檔案裡沒有資料');
    var keys = Object.keys(objs[0]);
    var col = function (re) { return keys.filter(function (k) { return re.test(k.replace(/\s/g, '')); })[0] || null; };
    var kE = col(/^(帳號|員工代號|員代|員工編號)$/), kN = col(/^(中文姓名|姓名)/), kM = col(/^(信箱|電子郵件|E-?mail)$/i), kU = col(/^單位$/), kT = col(/^職稱/),
      kL = col(/^(執登職類|執業登記)/), kW = col(/^僱用類別/), kQ = col(/^離職日/), kI = col(/身分證|身份證|證號/);
    if (!kE || !kN) throw new Error('找不到「帳號（員工代號）」或「中文姓名」欄位，請確認是後台匯出的全院人員名冊');
    var first = function (v) { return String(v || '').split(/[:：]/)[0].trim(); };
    var out = [], lic = {}, noId = 0, left = 0;
    objs.forEach(function (o) {
      var emp = first(o[kE]); if (!emp) return;
      if (kQ && String(o[kQ] || '').trim()) { left++; return; }
      var L = kL ? roLic(o[kL]) : [];
      var idv = kI ? String(o[kI] || '').replace(/\s/g, '').toUpperCase() : '';
      var pin = /^[0-9A-Z]{4,}$/.test(idv) ? idv.slice(-4) : '';
      if (!pin) noId++;
      L.forEach(function (l) { lic[l] = (lic[l] || 0) + 1; });
      out.push({ emp_id: emp, name: first(o[kN]), email: kM ? first(o[kM]) : '', unit: kU ? String(o[kU] || '').trim() : '',
        title: window.staffTitle(kT ? o[kT] : '', L[0] || ''), job: roJob(L, kW ? o[kW] : ''), license: L.join('、'), pin: pin });
    });
    return { rows: out, lic: lic, noId: noId, left: left, hasId: !!kI, hasLic: !!kL };
  }
  function roCard() {
    var st = RO.st, P = RO.prev;
    var head = '<div class="row" style="justify-content:space-between;align-items:center"><h2>全院名冊與學員登入驗證</h2><button class="btn sm ghost" data-act="wcpRoClose">關閉</button></div>';
    var kp = function (l, v, warn) { return '<div class="' + (warn ? 'warn' : '') + '"><div class="l">' + l + '</div><b>' + v + '</b></div>'; };
    var stat = st ? '<div class="ro-k">' + kp('名冊上次更新', (st.imported_at || '—').slice(0, 10) + '<small style="font-size:12px;font-weight:500;color:#7a6a58">（' + (st.days == null ? '—' : st.days ? st.days + ' 天前' : '今天') + '）</small>', st.days > 30) +
      kp('在職人數', st.active) + kp('有身分證後四碼', st.with_pin, st.pin_on && st.with_pin < st.active * 0.5) + kp('臨時登入碼', (st.temp || []).length) + '</div>' : '<p class="muted">讀取中…</p>';
    var up;
    if (P) {
      var x = P.sum, licRows = Object.keys(P.lic).sort(function (a, b) { return P.lic[b] - P.lic[a]; });
      up = '<div class="card stack" style="background:#fffdf8"><strong>預覽：' + e(P.file) + '</strong>' +
        '<div class="ro-k">' + kp('這次名單（在職）', x.total) + kp('新增', x['new']) + kp('資料有變更', x.changed) + kp('重新啟用', x.back) + kp('將標記停用', x.deactivate, x.deactivate > 300) + '</div>' +
        '<div class="small">醫師 <b>' + x.doctor + '</b>、醫事 <b>' + x.medical + '</b>、行政 ' + x.admin + '（分流課程不能報名）、判斷不出 <b style="color:#a65f00">' + x.unknown + '</b>（報名進待審核）' +
          '．略過已離職 ' + P.left + ' 人</div>' +
        '<div class="small">身分證：' + (P.hasId ? '有 <b>' + (x.total - P.noId) + '</b> 人、沒有 <b>' + P.noId + '</b> 人（沒有的人開啟驗證後需設臨時登入碼）．<span class="muted">只會上傳後四碼並加密存放，完整號碼不會離開這台電腦</span>'
          : '<b style="color:#b3261e">檔案裡沒有身分證欄位</b>，這次不會更新後四碼（原本的保留）') + '</div>' +
        (P.hasLic ? '<details><summary class="small" style="cursor:pointer">各執業登記類別人數與歸類（' + licRows.length + ' 種）</summary><table><thead><tr><th>執業登記類別</th><th>人數</th><th>歸類</th></tr></thead><tbody>' +
          licRows.map(function (l) { return '<tr><td>' + e(l) + '</td><td>' + P.lic[l] + '</td><td>' + roLicCat(l) + '</td></tr>'; }).join('') + '</tbody></table></details>'
          : '<div class="small" style="color:#a65f00">檔案裡沒有「執登職類」欄位，職類改用職稱判斷</div>') +
        '<div class="row"><button class="btn primary" data-act="wcpRoCommit"' + (RO.busy ? ' disabled' : '') + '>' + (RO.busy ? '更新中…' : '確認更新名冊') + '</button><button class="btn" data-act="wcpRoCancel">取消</button></div></div>';
    } else {
      up = '<div class="row" style="align-items:center;gap:10px;flex-wrap:wrap"><label class="btn primary" style="cursor:pointer">' + (RO.busy ? '讀取中…' : '⇪ 上傳後台匯出的名冊（Excel 或 CSV）') +
        '<input type="file" id="ro-file" accept=".xlsx,.xls,.csv" style="display:none"></label>' +
        '<span class="hint">在全院人員帳號管理按「匯出」，不用整理，直接上傳；會先顯示預覽，確認後才更新。名單裡沒有的人只標記停用，不刪除。</span></div>';
    }
    var on = st && st.pin_on;
    var sw = '<div class="ro-sw"><strong>身分證後四碼驗證</strong><span class="st ' + (on ? 'on">● 已開啟' : 'off">○ 已關閉') + '</span>' +
      '<span class="hint" style="flex:1;min-width:220px">開啟後，學員登入（報名、取消、我的學習專區）與現場簽到／簽退都要輸入身分證後四碼；課後問卷與通知信一鍵登入不受影響。同一員代錯 5 次暫停 15 分鐘。</span>' +
      (RO.swAsk ? '<button class="btn sm primary" data-act="wcpRoSwGo">' + (on ? '確定關閉' : '確定開啟') + '</button><button class="btn sm" data-act="wcpRoSwCx">取消</button>'
        : '<button class="btn sm' + (on ? '' : ' primary') + '" data-act="wcpRoSw">' + (on ? '暫停驗證' : '開啟驗證') + '</button>') + '</div>' +
      (RO.swAsk && !on && st && st.with_pin < st.active * 0.5 ? '<div class="alert warn">目前只有 ' + st.with_pin + ' / ' + st.active + ' 位在職人員有後四碼資料，開啟後其他人會無法登入與簽到。請先上傳含身分證欄位的名冊。</div>' : '');
    var temps = (st && st.temp) || [];
    var tmp = '<div class="stack" style="gap:8px"><strong>臨時登入碼</strong><p class="hint">給沒有身分證資料的人（院外學員、新進人員、名冊這一欄空白）。設好後請以信件或口頭告知本人；設定時也會解除該員代的錯誤鎖定。</p>' +
      '<div class="row" style="gap:8px;flex-wrap:wrap;align-items:flex-end"><label class="f" style="max-width:150px"><span>員工代號</span><input type="text" id="ro-t-emp"></label>' +
      '<label class="f" style="max-width:150px"><span>姓名（備註）</span><input type="text" id="ro-t-name"></label>' +
      '<label class="f" style="max-width:120px"><span>4 位數字</span><input type="text" id="ro-t-pin" inputmode="numeric" maxlength="4" autocomplete="off"></label>' +
      '<button class="btn sm primary" data-act="wcpRoTemp">設定</button><button class="btn sm" data-act="wcpRoTempRand">隨機產生</button></div>' +
      (RO.tempMsg ? '<div class="small" style="color:#0f5c4a">' + e(RO.tempMsg) + '</div>' : '') +
      (temps.length ? '<table><thead><tr><th>員工代號</th><th>姓名</th><th>設定時間</th><th></th></tr></thead><tbody>' + temps.map(function (t) {
        return '<tr><td>' + e(t.emp_id) + '</td><td>' + e(t.name) + (t.in_roster ? '' : ' <span class="muted small">（不在名冊）</span>') + '</td><td>' + e(t.set_at) + '</td>' +
          '<td><button class="btn sm danger" data-act="wcpRoTempDel" data-id="' + e(t.emp_id) + '">刪除</button></td></tr>'; }).join('') + '</tbody></table>' : '') + '</div>';
    return '<div class="card ro" id="wcp-roster">' + head + stat + (RO.msg ? '<div class="alert ' + (RO.err ? 'err' : 'ok') + '">' + e(RO.msg) + '</div>' : '') + up + sw + tmp + '</div>';
  }
  window.pickStaffCsv = function () { S.showRoster = !S.showRoster; RO.msg = ''; if (S.showRoster) roLoad(); window.renderList(); };
  var roRenderList0 = window.renderList;
  window.renderList = function () {
    var r = roRenderList0.apply(this, arguments);
    var pg = document.querySelector('#app .pg2'), hd = pg && pg.querySelector('.pg2-h');
    var btn = document.querySelector('.topbar2 [data-act="staffImport"]');
    if (btn) { btn.classList.toggle('on', !!S.showRoster); btn.textContent = '全院名單' + (RO.st && RO.st.days > 30 ? ' ⚠' : ''); btn.title = '全院名冊上傳、學員登入驗證（身分證後四碼）、臨時登入碼'; }
    if (hd && RO.st && RO.st.days > 30 && !S.showRoster) hd.insertAdjacentHTML('afterend', '<div class="ro-banner">⚠ 全院名冊已 ' + RO.st.days + ' 天沒有更新，請到人員帳號管理按「匯出」後，按上方「全院名單」上傳。</div>');
    if (hd && S.showRoster) hd.insertAdjacentHTML('afterend', roCard());
    var f = document.getElementById('ro-file');
    if (f) f.onchange = function () {
      var file = f.files[0]; if (!file) return;
      RO.busy = true; RO.msg = ''; window.renderList();
      roRead(file).then(function (objs) {
        var P = roParse(objs);
        var rows = P.rows.map(function (x) { var y = Object.assign({}, x); delete y.pin; return y; });  // 預覽不帶後四碼
        return A.rpc('admin_lg_staff_import2', { p_rows: rows, p_commit: false }).then(function (sum) { P.sum = sum; P.file = file.name; RO.prev = P; });
      }).then(function () { RO.busy = false; window.renderList(); }, function (er) { RO.busy = false; RO.prev = null; RO.msg = er.message || '讀取失敗'; RO.err = true; window.renderList(); });
    };
    return r;
  };
  document.addEventListener('click', function (ev) {
    var el = ev.target.closest && ev.target.closest('[data-act^="wcpRo"]'); if (!el) return;
    ev.preventDefault(); ev.stopPropagation();
    var act = el.getAttribute('data-act');
    if (act === 'wcpRoClose') { S.showRoster = false; window.renderList(); }
    else if (act === 'wcpRoCancel') { RO.prev = null; window.renderList(); }
    else if (act === 'wcpRoCommit') {
      var rows = RO.prev.rows.map(function (x) { var y = Object.assign({}, x); if (!RO.prev.hasId || !y.pin) delete y.pin; return y; });
      RO.busy = true; window.renderList();
      A.rpc('admin_lg_staff_import2', { p_rows: rows, p_commit: true }).then(function (x) {
        RO.busy = false; RO.prev = null; RO.err = false;
        RO.msg = '名冊已更新：在職 ' + x.total + ' 人（新增 ' + x['new'] + '、變更 ' + x.changed + '、重新啟用 ' + x.back + '、標記停用 ' + x.deactivated + '）' +
          (x.pins ? '；後四碼 ' + x.pins + ' 人' : '') + (x.no_pin ? '；沒有後四碼 ' + x.no_pin + ' 人' : '');
        return roLoad();
      }, function (er) { RO.busy = false; RO.msg = er.message || '更新失敗'; RO.err = true; window.renderList(); });
    }
    else if (act === 'wcpRoSw') { RO.swAsk = true; window.renderList(); }
    else if (act === 'wcpRoSwCx') { RO.swAsk = false; window.renderList(); }
    else if (act === 'wcpRoSwGo') {
      RO.swAsk = false;
      A.rpc('admin_lg_pin_switch', { p_on: !(RO.st && RO.st.pin_on) }).then(function (x) { window.toast(x.pin_on ? '已開啟身分證後四碼驗證' : '已暫停身分證後四碼驗證'); return roLoad(); },
        function (er) { window.showError(er); });
    }
    else if (act === 'wcpRoTempRand') { var p = $('ro-t-pin'); if (p) p.value = String(Math.floor(Math.random() * 10000)).padStart(4, '0'); }
    else if (act === 'wcpRoTemp' || act === 'wcpRoTempDel') {
      var emp = act === 'wcpRoTemp' ? ($('ro-t-emp') || {}).value : el.getAttribute('data-id');
      var pin = act === 'wcpRoTemp' ? ($('ro-t-pin') || {}).value : '';
      if (act === 'wcpRoTemp' && !/^\d{4}$/.test(String(pin || '').trim())) { window.toast('臨時登入碼請填 4 位數字'); return; }
      A.rpc('admin_lg_pin_temp', { p_emp: emp, p_name: act === 'wcpRoTemp' ? ($('ro-t-name') || {}).value : '', p_pin: pin }).then(function (x) {
        RO.tempMsg = x.set ? '已設定 ' + x.emp_id + ' 的臨時登入碼：' + String(pin).trim() + '（請告知本人；畫面重新整理後不再顯示）' : '已刪除 ' + x.emp_id + ' 的臨時登入碼';
        return roLoad();
      }, function (er) { window.showError(er); });
    }
  }, true);
  setTimeout(roLoad, 1500);  // 列表頁顯示「名冊多久沒更新」

  /* ---------- 舊系統資料搬家：上傳舊試算表（Excel），瀏覽器讀取後匯入 ---------- */
  var LEGACY_SHEETS = { lecturers: 'Lecturers', courses: 'Courses', sessions: 'Sessions', registrations: 'Registrations', attendance: 'Attendance',
    survey_responses: 'SurveyResponses', pre_confirms: 'PreConfirms', lecturer_prep: 'LecturerPrep', materials: 'Materials', lecturer_replies: 'LecturerReplies' };
  var LEGACY_TEXT = { lecturers: '講師', courses: '課程', sessions: '單元', registrations: '報名', attendance: '出席', survey_responses: '課後問卷',
    pre_confirms: '出席確認', lecturer_prep: '講師準備問卷', materials: '講義', lecturer_replies: '講師回覆' };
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
        '、報名新增 ' + r.registrations + ' 筆（更新 ' + r.registrations_updated + ' 筆）、出席 ' + r.attendance + '、課後問卷 ' + r.survey_responses + '、出席確認 ' + r.pre_confirms +
        '、講師準備問卷 ' + r.lecturer_prep + '、講義 ' + r.materials + '</div>' +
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
    // 12/21：舊系統已不收報名，頂端不再放「舊系統匯入」；程式保留，需要時把 SHOW_LEGACY 改成 true 即可
    var SHOW_LEGACY = false;
    if (SHOW_LEGACY && bar && !bar.querySelector('[data-act="wcpLegacy"]')) {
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

  /* ---------- 查詢學員紀錄 v2（12/9）：名冊資料、登入狀態（可解除鎖定）、每門課出席／問卷／時數，點課程直接開啟 ---------- */
  (function () {
    var c = document.createElement('style');
    c.textContent = '.rec2 .who{display:flex;gap:10px;flex-wrap:wrap;align-items:baseline}.rec2 .who b{font-size:18px}' +
      '.rec2 .chips{display:flex;gap:6px;flex-wrap:wrap}.rec2 .chip3{font-size:12.5px;padding:3px 10px;border-radius:999px;background:#efe9e1;color:#5c4a3a}' +
      '.rec2 .chip3.ok{background:#e3f1ea;color:#0f5c4a}.rec2 .chip3.bad{background:#fbe4e0;color:#9a2a1e}' +
      '.rec2 table td{vertical-align:top}.rec2 .go{all:unset;cursor:pointer;color:#0c447c;font-weight:700}.rec2 .go:hover{text-decoration:underline}' +
      '.rec2 .ss{font-size:12.5px;color:#5f5243;line-height:1.7}.rec2 .yr{display:flex;gap:10px;flex-wrap:wrap}.rec2 .yr span{background:var(--md-surface-container-low);border-radius:12px;padding:6px 12px;font-size:13px}';
    document.head.appendChild(c);
  })();
  window.recordCard = function () {
    var r = S.rec2;
    var head = '<div class="row" style="justify-content:space-between;align-items:center"><h2 style="font-size:17px;margin:0">查詢學員紀錄</h2><button class="btn sm ghost" data-act="wcpPanelClose" data-p="showRec">✕ 關閉</button></div>' +
      '<form class="row" id="rec2-f" style="gap:8px"><input type="text" id="rec-emp" placeholder="員工代號" value="' + e(S.recEmp || '') + '" style="max-width:180px" autocomplete="off">' +
      '<button class="btn sm primary" type="submit">查詢</button>' + (r || S.rec2Err ? '<button class="btn sm" type="button" data-act="wcpRecClear">清除</button>' : '') + '</form>';
    var body = '';
    if (S.rec2Busy) body = '<p class="muted">查詢中…</p>';
    else if (S.rec2Err) body = '<div class="alert err">' + e(S.rec2Err) + '</div>';
    else if (r) {
      var P = r.pin || {}, chip = function (t, k) { return '<span class="chip3 ' + (k || '') + '">' + e(t) + '</span>'; };
      var chips = (r.in_roster ? (r.active ? chip('全院名冊：在職', 'ok') : chip('全院名冊：已停用', 'bad')) : chip('不在全院名冊', 'bad')) +
        (r.job ? chip(r.job.replace(/（.*$/, '')) : '') +
        chip(P.roster ? '有身分證後四碼' : '沒有身分證後四碼', P.roster ? 'ok' : (P.on ? 'bad' : '')) +
        (P.temp ? chip('臨時登入碼（' + (P.temp_at || '') + '）', 'ok') : '') +
        (P.locked ? chip('登入鎖定中', 'bad') + '<button class="btn sm" data-act="wcpRecUnlock" data-id="' + e(r.emp_id) + '">解除鎖定</button>' : P.fails ? chip('錯誤 ' + P.fails + ' 次') : '');
      var regs = r.regs || [], yrs = {};
      var rows = regs.map(function (x) {
        var ss = x.sessions || [], first = ss.map(function (s) { return s.date || ''; }).filter(String).sort()[0] || '';
        var got = 0;
        var det = ss.map(function (s) {
          var att = s.qualified ? '✅ 出席合格' : s.check_in ? (s.att_final ? '⚠ 未達 80%' : '已簽到') : (first && s.date && s.date < new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10) ? '❌ 未出席' : '—');
          var hours = s.qualified && s.survey_done ? Number(s.hours) || 0 : 0; got += hours;
          return (ss.length > 1 ? '第 ' + (s.seq || '') + ' 單元 ' : '') + e(s.date || '') + '：' + att + (s.check_in ? '（' + e(String(s.check_in).slice(11)) + (s.check_out ? '–' + e(String(s.check_out).slice(11)) : '') + '）' : '') +
            (s.qualified ? (s.survey_done ? '．問卷已填' : '．<b style="color:#a65f00">問卷未填</b>') : '');
        }).join('<br>');
        if (got && first) { var y = first.slice(0, 4); yrs[y] = (yrs[y] || 0) + got; }
        return '<tr><td class="small">' + e(first || '—') + '</td><td><button class="go" data-open="' + e(x.course_id) + '">' + e(x.title) + '</button><div class="small muted">' + e(x.course_id) + '</div></td>' +
          '<td>' + e(window.REG_STATUS[x.status] || x.status) + (x.status === 'waitlisted' && x.waitlist_no ? ' ' + x.waitlist_no : '') + '</td>' +
          '<td class="ss">' + (det || '—') + '</td><td>' + (got ? '<b>' + got + '</b> 小時' : '—') + '</td></tr>';
      }).join('');
      var ys = Object.keys(yrs).sort().reverse();
      body = '<div class="who"><b>' + e(r.name) + '</b><span class="muted">' + e([r.emp_id, r.unit, r.title].filter(Boolean).join('．')) + '</span></div><div class="chips">' + chips + '</div>' +
        (ys.length ? '<div class="yr">' + ys.map(function (y) { return '<span>' + y + ' 年核給 <b>' + yrs[y] + '</b> 小時</span>'; }).join('') + '</div>' : '') +
        '<div class="table-wrap"><table><thead><tr><th>上課日期</th><th>課程</th><th>報名狀態</th><th>出席與問卷</th><th>時數</th></tr></thead><tbody>' +
        (rows || '<tr><td colspan="5" class="muted">沒有報名紀錄</td></tr>') + '</tbody></table></div>' +
        '<p class="small muted" style="margin:0">時數＝出席達表定 80% 且填完該單元問卷；點課程名稱可直接開啟該課程。</p>';
    }
    return '<div class="card stack rec2" id="wcp-rec">' + head + body + '</div>';
  };
  function recFind() {
    var v = ($('rec-emp') || {}).value; v = String(v || '').trim();
    if (!v) { window.toast('請輸入員工代號'); return; }
    S.recEmp = v; S.rec2 = null; S.rec2Err = ''; S.rec2Busy = true; window.renderList();
    A.rpc('admin_lg_learner2', { p_emp: v }).then(function (r) { S.rec2Busy = false; S.rec2 = r; window.renderList(); },
      function (er) { S.rec2Busy = false; S.rec2Err = er.message || '查詢失敗'; window.renderList(); });
  }
  document.addEventListener('submit', function (ev) { if (ev.target && ev.target.id === 'rec2-f') { ev.preventDefault(); recFind(); } }, true);

  /* ---------- 課程列表上方的面板（全院名單、舊系統匯入、查詢學員、寄信設定）：一次開一個、有關閉鍵、開啟時捲到面板、Esc 關閉 ---------- */
  var PANELS = { staffImport: 'showRoster', wcpLegacy: 'showLegacy', toggleRec: 'showRec', toggleMail: 'showMail' };
  var PANEL_ID = { showRoster: 'wcp-roster', showLegacy: 'wcp-legacy', showRec: 'wcp-rec', showMail: 'wcp-mail' };
  function panelOnly(keep) { Object.keys(PANEL_ID).forEach(function (k) { if (k !== keep) S[k] = false; }); }
  function panelFocus(k) {
    setTimeout(function () { var el = document.getElementById(PANEL_ID[k]) || (k === 'showMail' && document.querySelector('.mail2')); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 60);
  }
  document.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('.topbar2 [data-act]'); if (!b) return;
    var k = PANELS[b.getAttribute('data-act')]; if (!k) return;
    if (!S[k]) { panelOnly(k); panelFocus(k); }  // 即將開啟：先關掉其他面板（舊的處理會把它切換成開啟）
  }, true);
  document.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-act="wcpPanelClose"],[data-act="wcpRecClear"],[data-act="wcpRecUnlock"]'); if (!b) return;
    ev.preventDefault(); ev.stopPropagation();
    var act = b.getAttribute('data-act');
    if (act === 'wcpPanelClose') { S[b.getAttribute('data-p')] = false; window.renderList(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
    else if (act === 'wcpRecClear') { S.rec2 = null; S.rec2Err = ''; S.recEmp = ''; window.renderList(); }
    else A.rpc('admin_lg_pin_unlock', { p_emp: b.getAttribute('data-id') }).then(function () { window.toast('已解除鎖定'); recFind(); }, function (er) { window.showError(er); });
  }, true);
  document.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Escape' || S.view !== 'list') return;
    var open = Object.keys(PANEL_ID).filter(function (k) { return S[k]; });
    if (open.length && !(document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) && document.activeElement.value)) {
      open.forEach(function (k) { S[k] = false; }); window.renderList();
    }
  });
  // 寄信設定卡：加上 id 與關閉鍵
  var mailCard1 = window.mailCard;
  window.mailCard = function () {
    var h = mailCard1.apply(this, arguments);
    return h.replace('<div class="card stack mail2">', '<div class="card stack mail2" id="wcp-mail">')
      .replace('<button class="btn sm" data-act="mailCfgReload">重新整理</button></div>', '<button class="btn sm" data-act="mailCfgReload">重新整理</button><button class="btn sm ghost" data-act="wcpPanelClose" data-p="showMail">✕ 關閉</button></div>');
  };

  /* ---------- 瀏覽器「上一頁／下一頁」：課程列表 ↔ 課程（含分頁）↔ 編輯表單 ---------- */
  (function () {
    var popping = false, lastKey = '';
    function key() {
      if (S.view === 'course' && S.detail) return 'course|' + S.detail.course.course_id + '|' + (S.tab || 'overview');
      if (S.view === 'form') return 'form|' + ((S.form && S.form.course_id) || 'new');
      if (S.view === 'list') return 'list';
      return '';
    }
    function sync() {
      var k = key(); if (!k || k === lastKey) return;
      var st0 = { wcp: k };
      if (popping || !lastKey) history.replaceState(st0, ''); else history.pushState(st0, '');
      lastKey = k; popping = false;
    }
    var render0 = window.render;
    window.render = function () { var r = render0.apply(this, arguments); try { sync(); } catch (er) { /* 不影響畫面 */ } return r; };
    var rc0 = window.renderCourse;
    window.renderCourse = function () { var r = rc0.apply(this, arguments); try { sync(); } catch (er) { /* 不影響畫面 */ } return r; };
    var rl0 = window.renderList;
    window.renderList = function () { var r = rl0.apply(this, arguments); try { sync(); } catch (er) { /* 不影響畫面 */ } return r; };
    window.addEventListener('popstate', function (ev) {
      var k = ev.state && ev.state.wcp; if (!k || S.view === 'login') return;
      if (S.view === 'form') {  // 編輯中按上一頁：不離開，避免沒存的修改不見
        history.pushState({ wcp: lastKey }, '');
        window.toast('編輯尚未儲存：請按右上「儲存修改」或「取消」離開');
        return;
      }
      var p = k.split('|');
      popping = true;
      if (p[0] === 'list') { S.view = 'list'; window.loadList(); }
      else if (p[0] === 'course') {
        if (S.view === 'course' && S.detail && S.detail.course.course_id === p[1]) {
          var tb = document.querySelector('[data-tab="' + p[2] + '"]');
          if (tb) tb.click(); else { S.tab = p[2]; window.renderCourse(); }
        } else window.openCourse(p[1]);
      } else popping = false;
    });
  })();

  /* ---------- 講師準備、互動紀錄匯出：搶在舊版的點擊處理之前（捕獲階段） ---------- */
  document.addEventListener('click', function (ev) {
    var el = ev.target.closest && ev.target.closest('[data-act^="lx"],[data-act="exportResp"]');
    if (!el || el.disabled) return;
    var act = el.getAttribute('data-act');
    if (act === 'lxToggle' && ev.target.closest('[data-copy],[data-stop]')) return;  // 複製連結交給原本的處理
    ev.stopPropagation(); ev.preventDefault();
    if (act === 'exportResp') {
      API.api_exportBoard('', el.getAttribute('data-id')).then(function (r) { window.downloadText(r.filename, r.csv, 'text/csv;charset=utf-8'); }, window.showError);
      return;
    }
    window.wcpLxAct(act, el, ev);
  }, true);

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
    if (act === 'wcpPool') {
      var pv = (el.getAttribute('data-v') || '').split(':'), pool = pv[0], on = pv[1] === '1', pl = pool === 'doctor' ? '醫師' : '醫事', cc = S.detail.course;
      window.wcpAsk(on ? { title: '暫停受理' + pl + '報名？', body: '課程：' + window.esc(cc.title),
          more: pl + '職類的人到報名頁會看到「' + pl + '名額已滿，目前暫停受理報名」，<b>不能報名，也不能登記候補</b>。<br>現有的正取與候補都不受影響，空出名額時仍會依序遞補。另一個職類照常開放。', ok: '確定暫停' }
        : { title: '恢復受理' + pl + '報名？', body: '課程：' + window.esc(cc.title), more: pl + '職類可以再報名；名額已滿時會登記為候補。', ok: '確定恢復' }, function () {
        A.rpc('admin_pool_pause', { p_course: cc.course_id, p_pool: pool, p_on: on }).then(function (r) {
          cc.audience_rule = Object.assign({}, cc.audience_rule || {}, { paused: r.paused || [] });
          window.toast(on ? '已暫停受理' + pl + '報名' : '已恢復受理' + pl + '報名'); window.renderCourse();
        }, window.showError);
      });
      return;
    }
    if (act === 'wcpByPool') { S.regByPool = S.regByPool === false; window.renderCourse(); return; }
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
  // 刪除已取消的紀錄（永久，無法復原）：有簽到或問卷的保留
  function rdDel(id) {
    var list = (S.regs || []).filter(function (r) { return r.status === 'cancelled' && (id === '*' || r.reg_id === id); });
    if (!list.length) return;
    window.wcpAsk({ title: '永久刪除 ' + list.length + ' 筆已取消的報名紀錄？', danger: true, ok: '永久刪除',
      body: '刪除後名單上不再顯示，<b>無法復原</b>。已寄出的信件紀錄會保留在寄信紀錄中；有簽到或問卷紀錄的不會刪（時數證明要用）。',
      names: list.map(function (r) { return r.name + ' ' + r.emp_id; }), namesLabel: '要刪除的紀錄' }, function () {
      A.rpc('admin_delete_regs', { p_regs: list.map(function (r) { return r.reg_id; }) }).then(function (x) {
        window.toast('已刪除 ' + x.deleted + ' 筆' + (x.kept_records ? '；' + x.kept_records + ' 筆有簽到或問卷紀錄，已保留' : ''), 6000);
        var del = {}; list.forEach(function (r) { del[r.reg_id] = 1; });
        if (x.kept_records) { window.reloadDetail ? window.reloadDetail() : location.reload(); return; }
        S.regs = S.regs.filter(function (r) { return !del[r.reg_id]; });
        if (!S.regs.some(function (r) { return r.status === 'cancelled'; }) && S.regSt === 'cancelled') S.regSt = '';
        window.renderCourse();
      }, window.showError);
    });
  }
  // 出席確認：承辦人代為回覆（學員用電話、LINE 等回覆時）
  function preReply(id) {
    var r = (S.regs || []).filter(function (x) { return x.reg_id === id; })[0]; if (!r) return;
    var yes = window.preSeg(r) === 'yes';
    var no = function () {
      window.wcpCancelFlow([id], function (res) {
        if (!res || !res.cancelled) return;
        A.rpc('admin_pre_reply', { p_reg: id, p_attend: false }).then(function () { window.loadRegs ? window.loadRegs() : window.renderCourse(); }, function () { window.loadRegs && window.loadRegs(); });
      }, '承辦人代為回覆：無法出席');
    };
    if (yes) {
      window.wcpAsk({ title: '把 ' + r.name + ' 改成無法出席？', body: '依規定，回覆無法出席會<b>取消報名</b>，紀錄保留在「已取消」。下一步會出現取消確認（含候補遞補說明）。', ok: '改成無法出席…', danger: true }, no);
      return;
    }
    window.wcpAsk({ title: '代 ' + r.name + ' 回覆出席確認', ok: '✓ 會出席',
      body: '學員用電話、LINE 等方式回覆時，可以在這裡代為登記。<br>・<b>會出席</b>：登記後名單顯示「會出席」，不寄信。<br>・<b>無法出席</b>：和學員自己回覆一樣，會<b>取消報名</b>並留存紀錄；下一步會出現取消確認。',
      alt: { label: '✕ 無法出席（取消報名）…', run: no } }, function () {
      A.rpc('admin_pre_reply', { p_reg: id, p_attend: true }).then(function () {
        window.toast('已登記 ' + r.name + ' 會出席'); window.loadRegs ? window.loadRegs() : window.renderCourse();
      }, window.showError);
    });
  }
  // 名單的狀態下拉：「會出席」＝正取裡出席確認回覆會出席的人
  window.addEventListener('change', function (ev) {
    var t = ev.target; if (!t || t.id !== 'reg-st') return;
    S.regFlag = '';
    if (t.value === 'flag_prereq') { ev.stopImmediatePropagation(); S.regSt = ''; S.regPre = ''; S.regFlag = 'prereq'; window.renderCourse(); return; }
    if (t.value === 'att_yes') { ev.stopImmediatePropagation(); S.regSt = 'registered'; S.regPre = 'yes'; window.renderCourse(); return; }
    S.regPre = '';  // 其他選項交給原本的處理
  }, true);
  // 人數分配長條的點選：色塊／標籤 → 篩選名單（再點一次取消）
  window.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-act]'); if (!b) return;
    var act = b.getAttribute('data-act'), v = b.getAttribute('data-v') || '';
    if (act === 'regStQuick') { S.regFlag = ''; return; }
    if (act === 'regExport' && S.view === 'course' && S.regs) { ev.preventDefault(); ev.stopImmediatePropagation(); regExport(b.getAttribute('data-v') === 'all'); return; }
    if (act === 'rdDel') { ev.preventDefault(); ev.stopImmediatePropagation(); rdDel(b.getAttribute('data-id')); return; }
    if (act === 'preReply') { ev.preventDefault(); ev.stopImmediatePropagation(); preReply(b.getAttribute('data-id')); return; }
    if (['rdSeg', 'rdSt', 'rdFlag'].indexOf(act) < 0) return;
    ev.preventDefault(); ev.stopImmediatePropagation();
    if (act === 'rdSeg') {
      if (v === 'reg') { var on = S.regSt === 'registered' && !S.regPre; S.regSt = on ? '' : 'registered'; S.regPre = ''; }
      else { var on2 = S.regPre === v; S.regPre = on2 ? '' : v; S.regSt = on2 ? '' : 'registered'; }
      S.regFlag = '';
    } else if (act === 'rdSt') { S.regSt = S.regSt === v && !S.regFlag ? '' : v; S.regPre = ''; S.regFlag = ''; }
    else { S.regFlag = S.regFlag === v ? '' : v; S.regSt = ''; S.regPre = ''; }
    var y = window.scrollY; window.renderCourse(); window.scrollTo(0, y);
  }, true);
})();
// 名單每列的「⋯」選單：一次只開一個，點外面或選了項目就收起
(function () {
  document.addEventListener('click', function (ev) {
    var m = ev.target.closest && ev.target.closest('.rg3-m');
    Array.prototype.forEach.call(document.querySelectorAll('.rg3-m[open]'), function (d) { if (d !== m || ev.target.closest('.rg3-mm button')) d.removeAttribute('open'); });
  });
  // 表格外框會裁切，選單改用畫面座標定位
  document.addEventListener('toggle', function (ev) {
    var d = ev.target; if (!d.classList || !d.classList.contains('rg3-m') || !d.open) return;
    var r = d.querySelector('summary').getBoundingClientRect(), mm = d.querySelector('.rg3-mm');
    mm.style.position = 'fixed'; mm.style.right = 'auto'; mm.style.left = Math.max(8, r.right - 168) + 'px';
    var below = window.innerHeight - r.bottom > 170;
    mm.style.top = below ? (r.bottom + 4) + 'px' : 'auto'; mm.style.bottom = below ? 'auto' : (window.innerHeight - r.top + 4) + 'px';
  }, true);
  window.addEventListener('scroll', function () { Array.prototype.forEach.call(document.querySelectorAll('.rg3-m[open]'), function (d) { d.removeAttribute('open'); }); }, true);
  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') Array.prototype.forEach.call(document.querySelectorAll('.rg3-m[open]'), function (d) { d.removeAttribute('open'); }); });
})();
