// 通知中心（設計稿 v3，12/10）：「寄信設定」改名擴充
// - 總覽：今天已寄、排隊中、今日額度剩、寄送失敗；① 待辦提醒 ② 寄送中（可暫停）③ 自動寄送
// - 寄出紀錄：所有信一份清單，可依課程、種類篩選，點一列看收件人
// - 每月彙整：下個月的一般課程（師培修課對象名單到位後開放寄送）
// - 寄件設定：原本的寄信設定（365 連結、測試信、開始／暫停寄送、上課提醒）
// - 「＋ 寫一封通知」：開課通知、報名提醒、課前通知共用，四步驟＋右側即時預覽
// - 課程頁「通知」摘要：上課族群、已通知、正取／名額；提醒未報名、匯出給 CFD、寫通知
(function () {
  'use strict';
  var A = window.WCP_ADMIN;
  if (!A || !window.st) return;
  var S = window.st;
  function e(s) { return window.esc(s); }
  function $(id) { return document.getElementById(id); }
  function rpc(fn, args) { return A.rpc(fn, args || {}); }
  function num(n) { return Number(n || 0).toLocaleString('en-US'); }
  function tp(iso) { return iso ? window.WCP_tp(iso) : ''; }  // YYYY-MM-DD HH:mm（台灣時間）
  function md(ymd) { var p = String(ymd || '').slice(0, 10).split('-'); return p.length === 3 ? Number(p[1]) + '/' + Number(p[2]) : ''; }
  function when(iso) {
    var t = tp(iso); if (!t) return '';
    var today = window.WCP_tp(new Date().toISOString()).slice(0, 10);
    return (t.slice(0, 10) === today ? '今天' : md(t)) + ' ' + t.slice(11, 16);
  }
  function rerender() { if (S.view === 'list') window.renderList(); else if (S.view === 'course') window.renderCourse(); }

  /* ---------- 圖示（線條風格） ---------- */
  var IC = {
    mail: '<path d="M3 6.5h18v11H3z"/><path d="m3.5 7 8.5 6.5L20.5 7"/>',
    send: '<path d="M21 3 10.5 13.5"/><path d="M21 3 14.5 21l-4-7.5L3 9.5z"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    gauge: '<path d="M4 16a8 8 0 1 1 16 0"/><path d="m12 16 4-5"/><circle cx="12" cy="16" r="1.2"/>',
    alert: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5v5.5"/><path d="M12 16.2v.3"/>',
    bell: '<path d="M6 16.5V11a6 6 0 1 1 12 0v5.5l1.5 1.5h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
    cal: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 9.5h17M8 3v4M16 3v4"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
    list: '<path d="M8 6.5h12M8 12h12M8 17.5h12"/><circle cx="4" cy="6.5" r=".8"/><circle cx="4" cy="12" r=".8"/><circle cx="4" cy="17.5" r=".8"/>',
    pen: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
    users: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3 19.5a6 6 0 0 1 12 0"/><circle cx="17" cy="9.5" r="2.5"/><path d="M15.5 14.2a5 5 0 0 1 6 5.3"/>',
    down: '<path d="M12 4v11"/><path d="m7 10.5 5 5 5-5"/><path d="M4.5 19.5h15"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
  };
  function ic(n, cls) { return '<svg class="nc-i ' + (cls || '') + '" viewBox="0 0 24 24" aria-hidden="true">' + IC[n] + '</svg>'; }

  /* ---------- 樣式 ---------- */
  var css = document.createElement('style');
  css.textContent = [
    '.nc-i{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;flex:none}',
    '.nc{background:#fff;border:1px solid #eadfce;border-radius:22px;padding:18px 22px 20px;margin:0 0 16px;box-shadow:0 1px 3px rgba(80,50,10,.05)}',
    '.nc-h{display:flex;align-items:center;gap:12px;flex-wrap:wrap}',
    '.nc-h h2{margin:0;font-size:22px;display:flex;align-items:center;gap:10px;color:#2b2116}.nc-h h2 .nc-i{width:26px;height:26px;color:#a66a10}',
    '.nc-sp{flex:1}',
    '.nc-st{display:inline-flex;align-items:center;gap:6px;border-radius:999px;padding:5px 14px;font-size:13px;font-weight:700;background:#e7f5ea;color:#1f6b33}',
    '.nc-st::before{content:"";width:8px;height:8px;border-radius:50%;background:currentColor}',
    '.nc-st.warn{background:#fdf0d8;color:#8a4d00}.nc-st.bad{background:#fdecea;color:#b3261e}',
    '.nc-write{background:#a66a10;color:#fff;border:0;border-radius:999px;padding:9px 20px;font-size:15px;font-weight:700;cursor:pointer;display:inline-flex;gap:6px;align-items:center}',
    '.nc-write:hover{background:#8f5a0b}',
    '.nc-x{all:unset;cursor:pointer;color:#8a7f74;padding:6px;border-radius:50%;display:inline-flex}.nc-x:hover{background:#f3ece2;color:#2b2116}',
    '.nc-tabs{display:flex;gap:4px;border-bottom:1px solid #eee3d3;margin:14px 0 16px}',
    '.nc-tabs button{all:unset;cursor:pointer;padding:8px 16px 10px;font-size:15px;color:#6b6257;border-bottom:3px solid transparent;margin-bottom:-1px}',
    '.nc-tabs button.on{color:#2b2116;font-weight:700;border-bottom-color:#a66a10}',
    '.nc-kp{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:18px}',
    '.nc-k{display:flex;gap:12px;align-items:center;border-radius:16px;padding:14px 16px;border:1px solid}',
    '.nc-k .bub{width:42px;height:42px;border-radius:50%;display:flex;align-items:center;justify-content:center;flex:none}',
    '.nc-k .l{font-size:13px;color:#5f5243}.nc-k b{display:block;font-size:26px;line-height:1.15;color:#201b16}.nc-k small{display:block;font-size:12px;color:#8a7f74}',
    '.nc-k.blue{background:#f3f7fd;border-color:#dce8f8}.nc-k.blue .bub{background:#dde9fb;color:#2b6cd4}',
    '.nc-k.orange{background:#fdf7ee;border-color:#f5e3c6}.nc-k.orange .bub{background:#fbe8c9;color:#c77a12}',
    '.nc-k.green{background:#f2faf3;border-color:#d6efda}.nc-k.green .bub{background:#d8f0dd;color:#2f8a4b}',
    '.nc-k.red{background:#fdf4f4;border-color:#f6dcdc}.nc-k.red .bub{background:#fbdede;color:#c53030}.nc-k.red b{color:#c53030}',
    '.nc-k .btn{margin-top:4px}',
    '.nc-sec{margin:0 0 18px}.nc-sec>h3{display:flex;align-items:center;gap:8px;font-size:16px;margin:0 0 10px;color:#2b2116}',
    '.nc-no{display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:50%;background:#a66a10;color:#fff;font-size:13px;font-weight:700;flex:none}',
    '.nc-todo{background:#fffaf2;border:1px solid #f3e2c4;border-radius:14px;overflow:hidden}',
    '.nc-todo .row1{display:flex;align-items:center;gap:12px;padding:12px 16px;flex-wrap:wrap}.nc-todo .row1+.row1{border-top:1px solid #f3e6d0}',
    '.nc-todo .nc-i{color:#c77a12}.nc-todo .t{flex:1;min-width:220px}',
    '.nc-chip{display:inline-block;border-radius:999px;padding:2px 10px;font-size:12px;font-weight:600;background:#e8f0fb;color:#2b5d9b;margin-left:6px;white-space:nowrap}',
    '.nc-chip.g{background:#efe9e1;color:#5c4a3a}.nc-chip.ok{background:#e7f5ea;color:#1f6b33}.nc-chip.bad{background:#fdecea;color:#b3261e}.nc-chip.warn{background:#fdf0d8;color:#8a4d00}',
    '.nc-pill{background:#a66a10;color:#fff;border:0;border-radius:999px;padding:7px 16px;font-weight:700;font-size:14px;cursor:pointer;white-space:nowrap}.nc-pill:hover{background:#8f5a0b}',
    '.nc-pill.lt{background:#fff;color:#5c3800;border:1px solid #e3d2b6}.nc-pill.lt:hover{background:#fbf3e6}',
    '.nc-empty{color:#8a7f74;font-size:14px;padding:12px 16px;background:#faf7f2;border-radius:12px}',
    '.nc-run{display:flex;align-items:center;gap:14px;padding:12px 16px;border:1px solid #e6e0d6;border-radius:14px;background:#fcfbf9;flex-wrap:wrap}.nc-run+.nc-run{margin-top:8px}',
    '.nc-run .nc-i{color:#2b6cd4}.nc-run .t{flex:1;min-width:200px}.nc-run .t b{display:block}.nc-run .t span{font-size:13px;color:#6b6257}',
    '.nc-bar{width:240px;max-width:100%}.nc-bar i{display:block;height:8px;border-radius:99px;background:#e6e9ef;overflow:hidden}.nc-bar i em{display:block;height:100%;background:#2b6cd4;border-radius:99px}',
    '.nc-bar span{display:block;font-size:13px;color:#5f5243;margin-top:5px}',
    '.nc-autos{display:flex;flex-wrap:wrap;gap:8px}.nc-autos span{background:#f4f1ec;border-radius:999px;padding:5px 12px;font-size:13px;color:#51453a}',
    '.nc-autos span.off{color:#a39a8e;text-decoration:line-through}',
    '.nc-ask{display:flex;gap:10px;align-items:center;flex-wrap:wrap;background:#fdf0d8;border-radius:12px;padding:10px 14px;margin-top:8px;font-size:14px}',
    '.nc-log{width:100%;border-collapse:collapse;font-size:14px}.nc-log th{text-align:left;font-weight:600;color:#6b6257;padding:8px 10px;border-bottom:1px solid #eee3d3;white-space:nowrap}',
    '.nc-log td{padding:9px 10px;border-bottom:1px solid #f3ece2;vertical-align:top}.nc-log tr.r{cursor:pointer}.nc-log tr.r:hover td{background:#fcf8f1}',
    '.nc-log .items td{background:#faf7f2;font-size:13px}.nc-log .items ul{margin:0;padding:0;list-style:none;columns:2;column-gap:24px}.nc-log .items li{padding:2px 0;break-inside:avoid}',
    '.nc-filt{display:flex;gap:10px;flex-wrap:wrap;margin-bottom:12px}.nc-filt select{max-width:280px}',
    '.nc-note{background:#f3f7fd;border:1px solid #dce8f8;border-radius:12px;padding:12px 16px;font-size:14px;color:#2b4a72;margin-bottom:12px}',
    // 寫一封通知（對話框）
    '.ncw-ov{position:fixed;inset:0;background:rgba(40,28,12,.38);z-index:900;display:flex;align-items:flex-start;justify-content:center;overflow:auto;padding:28px 12px}',
    '.ncw{background:#fff;border-radius:22px;max-width:1080px;width:100%;padding:20px 24px 22px;box-shadow:0 12px 40px rgba(40,28,12,.25)}',
    '.ncw-h{display:flex;align-items:center;gap:10px;margin-bottom:14px}.ncw-h h2{margin:0;font-size:21px;display:flex;align-items:center;gap:10px}',
    '.ncw-g{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.05fr);gap:22px}',
    '.ncw-step{margin:0 0 16px}.ncw-step>b{display:flex;align-items:center;gap:8px;font-size:15px;margin-bottom:8px}',
    '.ncw-step .nc-no{width:22px;height:22px;font-size:12px}',
    '.ncw-ops{display:flex;flex-wrap:wrap;gap:8px}',
    '.ncw-op{all:unset;cursor:pointer;border:1px solid #e3d9ca;border-radius:999px;padding:7px 15px;font-size:14px;color:#3d332a;background:#fff}',
    '.ncw-op:hover{border-color:#c9a874}.ncw-op.on{background:#eaf2fd;border-color:#8db4ea;color:#1d4f96;font-weight:700}',
    '.ncw-op[disabled]{cursor:not-allowed;color:#aaa197;background:#faf8f5}',
    '.ncw-op small{font-weight:400;color:#7a7066;margin-left:4px}.ncw-op.on small{color:#3f6aa8}',
    '.ncw-hint{font-size:12px;color:#8a7f74;margin-top:6px}',
    '.ncw select,.ncw input[type=text],.ncw input[type=datetime-local],.ncw textarea{width:100%;box-sizing:border-box}',
    '.ncw textarea{min-height:72px}',
    '.ncw-lists{display:flex;flex-wrap:wrap;gap:6px 14px;margin-top:8px;padding:10px 12px;background:#faf7f2;border-radius:12px}',
    '.ncw-lists label{display:flex;gap:6px;align-items:center;font-size:14px;cursor:pointer}',
    '.ncw-go{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:6px}',
    '.ncw-aud{display:flex;align-items:center;gap:12px;flex-wrap:wrap}.ncw-aud select{max-width:420px;flex:1;min-width:240px;border-radius:12px}' +
    '.ncw-aud.on select{border-color:#a65a2a;box-shadow:0 0 0 2px rgba(166,90,42,.15)}.ncw-audn{font-size:14px;color:#7a3f1a}.ncw-audn b{font-size:16px}' +
    '.ncw-gl{font-size:13px;color:#6b6257;margin:10px 0 6px}.ncw-empbox{margin-top:8px;background:#fbf6ee;border-radius:12px;padding:10px 12px}' +
    '.ncw-emps{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}.ncw-emp{display:inline-flex;align-items:center;gap:6px;padding:4px 6px 4px 12px;border-radius:999px;background:#f6e9df;color:#7a3f1a;font-size:14px}' +
    '.ncw-emp small{font-size:12px;opacity:.85}.ncw-emp.warn{background:#fff6e0;color:#7a4a00}.ncw-emp.bad{background:#fdeeee;color:#a33a3a}' +
    '.ncw-emp button{border:0;background:rgba(0,0,0,.06);border-radius:999px;width:24px;height:24px;cursor:pointer;color:inherit}' +
    '.ncw-pv{background:#fbf6ee;border:1px solid #efe2cd;border-radius:16px;padding:12px;position:sticky;top:0}',
    '.ncw-pv .s{font-size:13px;color:#5f5243;margin:0 0 8px;word-break:break-all}.ncw-pv .s b{color:#2b2116}',
    '.ncw-pv iframe{width:100%;height:560px;border:0;border-radius:10px;background:#f7efe3}',
    '.ncw-full{all:unset;cursor:pointer;color:#7a4a00;font-size:13px;text-decoration:underline}',
    // 課程頁摘要
    '.ncs{display:flex;align-items:center;gap:12px;flex-wrap:wrap;background:#fffaf2;border:1px solid #f0dfc2;border-radius:16px;padding:12px 16px}',
    '.ncs .lab{display:flex;align-items:center;gap:6px;font-weight:700;color:#8a4d00}.ncs .t{flex:1;min-width:240px;font-size:14px;color:#3d332a}',
    '.ncs .t b{color:#201b16}.ncs .menu{display:flex;gap:8px;flex-wrap:wrap;width:100%;justify-content:flex-end}',
    '@media (max-width:860px){.nc-kp{grid-template-columns:repeat(2,1fr)}.ncw-g{grid-template-columns:1fr}.nc-log .items ul{columns:1}}',
  ].join('\n');
  document.head.appendChild(css);

  var KIND = { invite: '開課通知', notice: '課前通知', reg_ok: '報名確認（自動）', waitlist: '候補通知（自動）', promoted: '候補轉正取（自動）',
    cancelled: '取消通知（自動）', reminder: '上課提醒（自動）', survey: '課後問卷（自動）', survey_nag: '問卷提醒（自動）', thanks: '感謝講師', postpone: '延期通知', preconfirm: '出席確認', lec_prep: '講師準備問卷', reg_confirm: '報名確認信' };
  function kindText(r) {
    if (r.kind === 'invite') return r.remind ? '報名提醒' : '開課通知';
    if (r.kind === 'notice') return r.batch_id ? '課前通知' : '課程公告';
    return KIND[r.kind] || r.kind;
  }

  /* ---------- 資料 ---------- */
  function loadNc() {
    return rpc('admin_nc_overview').then(function (o) { S.nc = o; S.ncErr = ''; rerender(); },
      function (er) { S.ncErr = er.message || '讀取失敗'; rerender(); });
  }
  function loadLog() {
    S.ncLog = null; rerender();
    rpc('admin_nc_log', { p: { course_id: S.ncLogC || '', kind: S.ncLogK || '', limit: 200 } })
      .then(function (l) { S.ncLog = l || []; rerender(); }, function (er) { S.ncLog = []; window.showError(er); });
  }
  var loadMailCfg0 = window.loadMailCfg;
  window.loadMailCfg = function () { loadNc(); return loadMailCfg0.apply(this, arguments); };

  /* ---------- 通知中心（取代寄信設定卡） ---------- */
  var mailCardCfg = window.mailCard;  // 原本的寄信設定（放到「寄件設定」分頁）
  window.mailCard = function () {
    var tab = S.ncTab || 'ov', o = S.nc;
    var st = !o ? '' : !o.linked ? '<span class="nc-st bad">尚未連結院內信箱</span>'
      : o.token_error ? '<span class="nc-st bad">院內信箱授權失效</span>'
      : !o.enabled ? '<span class="nc-st warn">院內 365 信箱暫停寄送</span>' : '<span class="nc-st">院內 365 信箱正常</span>';
    var tabs = [['ov', '寄信狀況'], ['log', '寄出紀錄'], ['digest', '每月彙整'], ['cfg', '寄件設定']].map(function (t) {
      return '<button class="' + (tab === t[0] ? 'on' : '') + '" data-act="ncTab" data-v="' + t[0] + '">' + t[1] + '</button>'; }).join('');
    var body = tab === 'log' ? logTab() : tab === 'digest' ? digestTab() : tab === 'cfg' ? cfgTab() : ovTab();
    return '<div class="nc" id="wcp-mail"><div class="nc-h"><h2>' + ic('mail') + '通知中心</h2>' + st + '<span class="nc-sp"></span>' +
      '<button class="nc-write" data-act="ncWrite">＋ 寫一封通知</button>' +
      '<button class="nc-x" data-act="wcpPanelClose" data-p="showMail" title="關閉" aria-label="關閉通知中心">' + ic('x') + '</button></div>' +
      '<nav class="nc-tabs">' + tabs + '</nav>' + body + '</div>';
  };
  function cfgTab() {
    return mailCardCfg().replace(' id="wcp-mail"', '').replace(/<button class="btn sm ghost" data-act="wcpPanelClose"[^>]*>[^<]*<\/button>/, '')
      .replace('<h2>寄信設定</h2>', '<h2>寄件設定</h2>').replace('臨時異動請到課程頁按「寄公告信」。', '臨時異動請按上方「＋ 寫一封通知」寄課前通知給正取者。');
  }
  function kcard(cls, icon, label, n, sub) {
    return '<div class="nc-k ' + cls + '"><div class="bub">' + ic(icon) + '</div><div><div class="l">' + label + '</div><b>' + n + '</b><small>' + sub + '</small></div></div>';
  }
  function ovTab() {
    var o = S.nc;
    if (S.ncErr) return '<p class="error-text">' + e(S.ncErr) + '</p>';
    if (!o) return '<p class="muted">讀取中…</p>';
    var kp = '<div class="nc-kp">' +
      kcard('blue', 'send', '今天已寄', num(o.sent_today), '封') +
      kcard('orange', 'clock', '排隊中', num(o.queued), '封' + (o.queued_next ? '．最近 ' + e(when(o.queued_next)) : '')) +
      kcard('green', 'gauge', '今日額度剩', num(o.quota_left), '封．每天約 10,000 封') +
      kcard('red', 'alert', '寄送失敗', num(o.failed), o.failed ? '封．<button class="btn sm" data-act="retryMails">全部重寄</button>' : '封') + '</div>';
    // ① 待辦
    var todo = [];
    if (!o.linked || o.token_error || !o.enabled) {
      todo.push('<div class="row1">' + ic('alert') + '<span class="t"><b>' + (!o.linked ? '還沒連結院內信箱' : o.token_error ? '院內信箱授權失效' : '院內信箱暫停寄送中') + '</b>，通知信暫時不會寄出</span>' +
        '<button class="nc-pill" data-act="ncTab" data-v="cfg">到寄件設定</button></div>');
    }
    (o.todo_invite || []).forEach(function (t) {
      todo.push('<div class="row1">' + ic('bell') + '<span class="t"><b>' + e(t.title) + '</b>' + (t.first_date ? '（' + e(md(t.first_date)) + '）' : '') + ' 報名中，還沒寄開課通知' +
        (t.label ? '<span class="nc-chip">' + e(t.label) + '．' + num(t.base) + ' 人</span>' : '<span class="nc-chip g">未設定上課族群</span>') + '</span>' +
        '<button class="nc-pill" data-act="ncWrite" data-c="' + e(t.course_id) + '">寄開課通知</button></div>');
    });
    if ((o.digest_courses || []).length) {
      todo.push('<div class="row1">' + ic('cal') + '<span class="t"><b>' + Number(String(o.digest_month).slice(5)) + ' 月有 ' + o.digest_courses.length + ' 門一般課程</b>　還沒彙整通知' +
        '<span class="nc-chip">師培修課對象 約 5,000 人</span></span><button class="nc-pill" data-act="ncTab" data-v="digest">查看每月彙整</button></div>');
    }
    var sec1 = '<div class="nc-sec"><h3><span class="nc-no">1</span>待辦（系統提醒）</h3>' +
      (todo.length ? '<div class="nc-todo">' + todo.join('') + '</div>' : '<div class="nc-empty">目前沒有待辦，報名中的工作坊都已寄過開課通知。</div>') + '</div>';
    // ② 寄送中
    var runs = (o.batches || []).map(runRow).join('');
    var sec2 = '<div class="nc-sec"><h3><span class="nc-no">2</span>寄送中</h3>' + (runs || '<div class="nc-empty">目前沒有正在寄的整批通知。按右上「＋ 寫一封通知」開始。</div>') + '</div>';
    // ③ 自動寄送
    var autos = [['報名確認', true], ['候補通知', true], ['上課提醒（課前 3 天）09:00', o.remind_d3], ['上課提醒（課前 1 天）09:00', o.remind_d1], ['課後問卷', true], ['出席確認', true]]
      .map(function (a) { return '<span class="' + (a[1] ? '' : 'off') + '" title="' + (a[1] ? '自動寄送中' : '已關閉，可到寄件設定開啟') + '">' + e(a[0]) + '</span>'; }).join('');
    var sec3 = '<div class="nc-sec" style="margin:0"><h3><span class="nc-no">3</span>' + ic('gear') + '自動寄送（不用手動）</h3><div class="nc-autos">' + autos + '</div>' +
      '<div class="ncw-hint">報名、候補、取消時自動寄給本人；上課提醒的開關在「寄件設定」。</div></div>';
    return kp + sec1 + sec2 + sec3;
  }
  function runRow(b) {
    var done = b.sent + b.failed + b.skipped, pct = b.total ? Math.round(b.sent * 100 / b.total) : 0;
    var future = b.waiting && new Date(b.start_at).getTime() > Date.now() + 60000;
    var what = (b.kind === 'invite' ? (b.remind ? '報名提醒' : '開課通知') : '課前通知');
    var stTxt = b.state === 'paused' ? '<span class="nc-chip warn">已暫停</span>' : future ? '<span class="nc-chip g">排定 ' + e(when(b.start_at)) + '</span>'
      : b.waiting ? '' : '<span class="nc-chip ok">已寄完</span>';
    var left = b.waiting ? '・約 ' + Math.max(1, Math.ceil(b.waiting / 20)) + ' 分鐘' : '';
    var btn = !b.waiting ? '' : b.state === 'paused' ? '<button class="btn sm" data-act="ncBatch" data-v="resume" data-id="' + b.batch_id + '">繼續寄送</button>'
      : future ? '' : '<button class="btn sm" data-act="ncBatch" data-v="pause" data-id="' + b.batch_id + '">暫停</button>';
    if (b.waiting) btn += '<button class="btn sm ghost" data-act="ncBatchAsk" data-id="' + b.batch_id + '">取消剩下的</button>';
    var ask = S.ncAsk === b.batch_id ? '<div class="nc-ask" style="width:100%">確定取消這批還沒寄出的 ' + num(b.waiting) + ' 封？已寄出的不受影響，取消後無法復原。<span class="nc-sp"></span>' +
      '<button class="btn sm" data-act="ncBatchAsk" data-id="">不要取消</button><button class="btn sm danger" data-act="ncBatch" data-v="cancel" data-id="' + b.batch_id + '">確定取消</button></div>' : '';
    return '<div class="nc-run">' + ic('mail') + '<div class="t"><b>' + e(b.title || b.course_id) + '・' + what + ' ' + stTxt + '</b>' +
      '<span>' + e(when(b.start_at)) + ' 開始・一人一封・' + e(b.seg_label) + (b.failed ? '・<span style="color:#b3261e">失敗 ' + b.failed + '</span>' : '') + (b.skipped ? '・不需寄 ' + b.skipped : '') + '</span></div>' +
      '<div class="nc-bar"><i><em style="width:' + pct + '%"></em></i><span>' + num(b.sent) + ' / ' + num(b.total) + left + '</span></div>' + btn + ask + '</div>';
    void done;
  }
  function logTab() {
    if (S.ncLog === undefined) { setTimeout(loadLog, 0); return '<p class="muted">讀取中…</p>'; }
    var cs = (S.courses || []).map(function (c) { return '<option value="' + e(c.course_id) + '"' + (S.ncLogC === c.course_id ? ' selected' : '') + '>' + e(c.course_id + ' ' + c.title) + '</option>'; }).join('');
    var ks = [['', '所有種類'], ['invite', '開課通知／報名提醒'], ['notice', '課前通知／公告'], ['reg_ok', '報名確認'], ['waitlist', '候補通知'], ['promoted', '候補轉正取'],
      ['cancelled', '取消通知'], ['reminder', '上課提醒'], ['survey', '課後問卷'], ['preconfirm', '出席確認']]
      .map(function (k) { return '<option value="' + k[0] + '"' + ((S.ncLogK || '') === k[0] ? ' selected' : '') + '>' + k[1] + '</option>'; }).join('');
    var filt = '<div class="nc-filt"><select id="nc-log-c" aria-label="課程"><option value="">所有課程</option>' + cs + '</select><select id="nc-log-k" aria-label="種類">' + ks + '</select></div>';
    if (!S.ncLog) return filt + '<p class="muted">讀取中…</p>';
    if (!S.ncLog.length) return filt + '<div class="nc-empty">沒有符合的寄信紀錄（只保留近 180 天）。</div>';
    var rows = S.ncLog.map(function (r) {
      var res = r.waiting ? (r.state === 'paused' ? '已暫停' : '寄送中 ' + (r.n ? Math.round(r.sent * 100 / r.n) : 0) + '%') : '已寄';
      if (r.failed) res += '・<span style="color:#b3261e">失敗 ' + r.failed + '</span>';
      if (r.skipped) res += '・不需寄 ' + r.skipped;
      var open = S.ncLogOpen === r.key;
      return '<tr class="r" data-act="ncLogOpen" data-k="' + e(r.key) + '"><td>' + e(when(r.at)) + '</td><td>' + e(kindText(r)) + '</td><td>' + e(r.title || r.course_id || '—') +
        (r.subject ? '<div class="small muted">' + e(r.subject) + '</div>' : '') + '</td><td>' + (r.seg_label ? e(r.seg_label) + ' ' : '') + num(r.n) + ' 人</td><td>' + res + '</td></tr>' +
        (open ? '<tr class="items"><td colspan="5">' + itemsHtml() + '</td></tr>' : '');
    }).join('');
    return filt + '<div class="table-wrap"><table class="nc-log"><thead><tr><th>時間</th><th>種類</th><th>課程</th><th>對象</th><th>結果</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
  }
  function itemsHtml() {
    var l = S.ncItems;
    if (!l) return '讀取中…';
    var ST = { sent: '已寄', failed: '失敗', skipped: '不需寄', queued: '排隊中', sending: '寄送中', held: '暫停中' };
    return '<ul>' + l.map(function (i) {
      return '<li>' + e(i.to_name || i.to_email) + (i.emp_id ? ' <span class="muted">' + e(i.emp_id) + '</span>' : '') + '　<b' + (i.status === 'failed' ? ' style="color:#b3261e"' : '') + '>' + (ST[i.status] || i.status) + '</b>' +
        (i.error ? '<span class="muted">（' + e(i.error) + '）</span>' : '') + '</li>';
    }).join('') + '</ul>';
  }
  function digestTab() {
    var o = S.nc; if (!o) return '<p class="muted">讀取中…</p>';
    var m = Number(String(o.digest_month).slice(5)), list = o.digest_courses || [];
    var TYPE = { lecture: '一般課程（實體）', online: '一般課程（線上）' }, STX = { open: '報名中', draft: '草稿' };
    return '<div class="nc-note">每月彙整：把一個月的一般課程（實體、線上）整理成一封信，寄給師培修課對象（約 5,000 人，密件分批每封 500 人）。' +
      '需要認證系統提供「師培修課對象」名單後才能寄送；名單到位前，這裡先列出下個月的課程，方便確認。</div>' +
      '<div class="nc-sec"><h3>' + ic('cal') + m + ' 月的一般課程（' + list.length + ' 門）</h3>' +
      (list.length ? '<div class="table-wrap"><table class="nc-log"><thead><tr><th>日期</th><th>課程</th><th>類型</th><th>狀態</th></tr></thead><tbody>' + list.map(function (c) {
        return '<tr><td>' + e(md(c.first_date)) + '</td><td><button class="linkish" data-open="' + e(c.course_id) + '">' + e(c.title) + '</button></td><td>' + e(TYPE[c.course_type] || c.course_type) + '</td><td>' + e(STX[c.status] || c.status) + '</td></tr>';
      }).join('') + '</tbody></table></div>' : '<div class="nc-empty">' + m + ' 月還沒有一般課程。</div>') + '</div>';
  }

  /* ---------- 寫一封通知 ---------- */
  function ncwOpen(cid, seg) {
    S.ncw = { course_id: cid || '', seg: seg || 'todo', lists: [], msg: '', subject: seg && seg !== 'todo' && seg !== 'group' ? '上課前通知' : '', body: '', full: false, when: 'now', at: '', aud: {}, det: null, cnt: null, ask: false, busy: false, emps: [], empIn: '', empErr: '' };
    if (!S.scrLists) rpc('admin_lg_screen_lists').then(function (l) { S.scrLists = l || []; ncwRender(); }, function () { S.scrLists = []; });
    if (!S.courses && S.view === 'course') S.ncwCourses = [S.detail.course];
    ncwRender();
    if (cid) ncwCourse(cid);
  }
  function ncwCourse(cid) {
    var w = S.ncw; w.course_id = cid; w.det = null; w.aud = {}; w.cnt = null; w.ask = false;
    ncwRender();
    if (!cid) return;
    w.mc = null; w.mcOpen = false; w.testCc = null; w.ccEdit = false;
    rpc('admin_course_test_cc', { p_course: cid }).then(function (r) { if (S.ncw && S.ncw.course_id === cid) { w.testCc = r.test_cc || ''; ncwRender(); } }, function () { /* 略過 */ });
    Promise.all([rpc('admin_lg_course', { p_course: cid }), rpc('admin_course_mail_content', { p_course: cid }).catch(function () { return {}; })]).then(function (r) {
      if (S.ncw && S.ncw.course_id === cid) { w.det = r[0]; w.mc = r[1] || {}; ncwRender(); ncwPreview(); }
    }, window.showError);
    ['todo', 'registered', 'waitlisted', 'att_none', 'att_unsent', 'prereq'].forEach(function (sg) {
      rpc('admin_nc_audience', { p_course: cid, p_seg: sg, p_lists: [] }).then(function (a) { if (S.ncw && S.ncw.course_id === cid) { w.aud[sg] = a; ncwRender(); } });
    });
    if (w.seg === 'group') ncwGroupCount();
  }
  function ncwGroupCount() {
    var w = S.ncw; w.aud.group = null;
    if (!w.course_id || !w.lists.length) { ncwRender(); return; }
    var key = w.lists.join('|');
    rpc('admin_nc_audience', { p_course: w.course_id, p_seg: 'group', p_lists: w.lists }).then(function (a) {
      if (S.ncw && S.ncw.lists.join('|') === key) { w.aud.group = a; ncwRender(); } });
  }
  function isInvite(w) { return w.seg === 'todo' || w.seg === 'group'; }
  function ncwCount(w) {
    if (w.seg === 'emps') return (w.emps || []).filter(function (x) { return x.found && x.email; }).length;
    var a = w.aud[w.seg]; return a ? a.count : null;
  }
  // 指定人員：輸入員工代號（最多 10 位），從全院名冊帶出姓名、單位、信箱與報名狀態
  function ncwEmpAdd() {
    var w = S.ncw, el = document.getElementById('ncw-emp'); if (!w || !w.course_id) return;
    var raw = (el ? el.value : w.empIn).split(/[\s,，、;；]+/).map(function (x) { return x.trim(); }).filter(Boolean);
    var have = (w.emps || []).map(function (x) { return x.emp_id; });
    var add = raw.filter(function (x, i) { return raw.indexOf(x) === i && have.indexOf(x.toUpperCase()) < 0; });
    w.empErr = '';
    if (!add.length) { w.empIn = ''; ncwRender(); return; }
    if (have.length + add.length > 10) { w.empErr = '一次最多 10 位，人數更多請用「正取」或「＋群組」'; add = add.slice(0, Math.max(0, 10 - have.length)); if (!add.length) { ncwRender(); return; } }
    rpc('admin_nc_emp_lookup', { p_course: w.course_id, p_emps: add }).then(function (rows) {
      if (S.ncw !== w) return;
      w.emps = (w.emps || []).concat(rows || []); w.empIn = ''; ncwRender(); ncwPreview && ncwPreview();
    }, function (er) { w.empErr = (er && er.message) || '查詢失敗'; ncwRender(); });
  }
  function ncwCourses() {
    var list = (S.courses || S.ncwCourses || []).filter(function (c) { return ['cancelled', 'done'].indexOf(c.status) < 0; });
    return list.slice().sort(function (a, b) { return a.course_id < b.course_id ? 1 : -1; });
  }
  function firstDate(det) { return det ? det.sessions.map(function (s) { return s.date; }).filter(String).sort()[0] || '' : ''; }
  // 還沒報名：一個下拉選單選「課程的上課族群」或「已存的群組名單」，最後一項新增群組
  function audSel(w, label, a) {
    var cur = w.ng ? 'new' : w.seg === 'todo' && label ? 'todo' : w.seg === 'group' && w.lists.length === 1 ? 'L:' + w.lists[0] : '';
    var lists = (S.scrLists || []).map(function (l) { return '<option value="L:' + e(l.name) + '"' + (cur === 'L:' + l.name ? ' selected' : '') + '>' + e(l.name) + '（名單 ' + num(l.count) + ' 人）</option>'; }).join('');
    var on = !w.ng && (w.seg === 'todo' && label || w.seg === 'group');
    var cnt = !on ? '' : w.seg === 'todo' ? a('todo') : w.aud.group ? num(w.aud.group.count) : w.lists.length ? '…' : '';
    var h = '<div class="ncw-aud' + (on ? ' on' : '') + '"><select id="ncw-aud" aria-label="還沒報名的對象">' +
      '<option value=""' + (cur ? '' : ' selected') + '>選擇對象…</option>' +
      (label ? '<option value="todo"' + (cur === 'todo' ? ' selected' : '') + '>上課族群：' + e(label) + '</option>' : '<option value="" disabled>上課族群：這門課沒有設定</option>') +
      (lists ? '<optgroup label="群組名單">' + lists + '</optgroup>' : '') +
      '<option value="new"' + (cur === 'new' ? ' selected' : '') + '>＋ 新增群組…</option></select>' +
      (cnt !== '' ? '<span class="ncw-audn">還沒報名 <b>' + cnt + '</b> 人</span>' : '') + '</div>';
    if (w.ng) {
      h += '<div class="ncw-empbox"><div class="small" style="margin-bottom:6px">新增群組：取名字，貼上員工代號（可用空白、逗號或換行隔開）。存好後之後寫信都能選。</div>' +
        '<input type="text" id="ncw-ngn" maxlength="40" placeholder="群組名稱，例：113 年新進主治" value="' + e(w.ng.name || '') + '" style="margin-bottom:8px">' +
        '<textarea id="ncw-nge" style="min-height:80px" placeholder="員工代號">' + e(w.ng.emps || '') + '</textarea>' +
        (w.ng.err ? '<div class="small" style="color:#a33a3a;margin-top:6px">' + e(w.ng.err) + '</div>' : '') +
        '<div style="display:flex;gap:8px;margin-top:8px"><button class="btn sm primary" data-act="ncwNgSave"' + (w.ng.busy ? ' disabled' : '') + '>' + (w.ng.busy ? '建立中…' : '建立群組並選用') + '</button>' +
        '<button class="btn sm" data-act="ncwNgX">取消</button></div></div>';
    }
    return h;
  }
  function ncwNgSave() {
    var w = S.ncw, g = w.ng; if (!g) return;
    g.name = (document.getElementById('ncw-ngn') || {}).value || ''; g.emps = (document.getElementById('ncw-nge') || {}).value || '';
    var name = g.name.trim(), ids = g.emps.split(/[\s,，、;；]+/).map(function (x) { return x.trim(); }).filter(Boolean);
    if (!name) { g.err = '請填群組名稱'; ncwRender(); return; }
    if (!ids.length) { g.err = '請貼上員工代號'; ncwRender(); return; }
    if ((S.scrLists || []).some(function (l) { return l.name === name; })) { g.err = '已經有同名的群組，請換個名字或直接在選單選它'; ncwRender(); return; }
    g.busy = true; g.err = ''; ncwRender();
    rpc('admin_lg_screen_list_import', { p_name: name, p_rows: ids.map(function (x) { return { emp_id: x, name: '' }; }), p_replace: false }).then(function (x) {
      return rpc('admin_lg_screen_lists').then(function (l) {
        S.scrLists = l || []; w.ng = null; w.lists = [x.name || name];
        if (window.toast) window.toast('已建立群組「' + (x.name || name) + '」' + x.rows + ' 人' + (x.skipped ? '，略過 ' + x.skipped + ' 筆格式不對的代號' : ''), 5000);
        segTo('group');
      });
    }, function (er) { g.busy = false; g.err = (er && er.message) || '建立失敗'; ncwRender(); });
  }
  function segTo(v) { var b = document.createElement('button'); b.setAttribute('data-act', 'ncwSeg'); b.setAttribute('data-v', v); b.hidden = true; document.body.appendChild(b); b.click(); b.remove(); }
  function ncwHtml() {
    var w = S.ncw, det = w.det, c = det && det.course, inv = isInvite(w);
    var a = function (sg) { var x = w.aud[sg]; return x ? num(x.count) : '…'; };
    var remind = inv && w.aud.todo && w.aud.todo.invited > 0;
    var opt = ncwCourses().map(function (x) { return '<option value="' + e(x.course_id) + '"' + (x.course_id === w.course_id ? ' selected' : '') + '>' + e(x.title + '（' + x.course_id + '）') + '</option>'; }).join('');
    var s1 = '<div class="ncw-step"><b><span class="nc-no">1</span>哪一門課</b><select id="ncw-c"><option value="">請選擇課程</option>' + opt + '</select>' +
      '<div class="ncw-ops" style="margin-top:8px"><button class="ncw-op" disabled title="師培修課對象名單到位後開放">多門課（每月彙整）<small>待名單</small></button></div></div>';
    var label = (w.aud.todo && w.aud.todo.label) || '';
    var lists = (S.scrLists || []).map(function (l) {
      return '<label><input type="checkbox" class="ncw-l" value="' + e(l.name) + '"' + (w.lists.indexOf(l.name) >= 0 ? ' checked' : '') + '>' + e(l.name) + ' <span class="muted">' + num(l.count) + '</span></label>'; }).join('');
    var op = function (sg, text, cnt, extra) { return '<button class="ncw-op' + (w.seg === sg ? ' on' : '') + '" data-act="ncwSeg" data-v="' + sg + '"' + (extra || '') + '>' + text + (cnt !== '' ? ' <small>' + cnt + '</small>' : '') + '</button>'; };
    var preOn = !!(det && det.course && det.course.preconfirm_on) || (w.aud.att_none && (w.aud.att_none.count || w.aud.att_unsent && w.aud.att_unsent.count));
    var empChips = (w.emps || []).map(function (x, i) {
      var bad = !x.found || !x.email, reg = x.reg && x.reg.status;
      var note = !x.found ? '名冊查不到，不會寄' : !x.email ? '沒有信箱，不會寄' : reg ? (reg === 'registered' ? '已是正取' : reg === 'waitlisted' ? '候補中' : '已報名') + '，會收到這封' : (x.unit || '') + '・有信箱';
      return '<span class="ncw-emp' + (bad ? ' bad' : reg ? ' warn' : '') + '">' + e(x.emp_id) + ' ' + e(x.name || '') + ' <small>' + e(note) + '</small>' +
        '<button type="button" data-act="ncwEmpX" data-v="' + i + '" aria-label="移除 ' + e(x.emp_id) + '">✕</button></span>';
    }).join('');
    var s2 = '<div class="ncw-step"><b><span class="nc-no">2</span>寄給誰？</b>' +
      '<div class="ncw-gl">還沒報名（開課通知・報名提醒）</div>' + audSel(w, label, a) +
      '<div class="ncw-gl">已報名</div><div class="ncw-ops">' +
        op('registered', '正取', a('registered')) +
        (preOn ? op('att_none', '出席確認未回覆', a('att_none')) + op('att_unsent', '出席確認尚未寄出', a('att_unsent')) : '') +
        (w.aud.prereq && w.aud.prereq.count ? op('prereq', '線上課程未完成', a('prereq')) : '') +
        op('waitlisted', '候補', a('waitlisted')) + '</div>' +
      '<div class="ncw-gl">指定人員（個別寄件，最多 10 位）</div><div class="ncw-ops">' + op('emps', '輸入員工代號', w.seg === 'emps' ? ncwCount(w) + ' 位' : '') + '</div>' +
      (w.seg === 'emps' ? '<div class="ncw-empbox"><div style="display:flex;gap:8px;flex-wrap:wrap"><input type="text" id="ncw-emp" placeholder="輸入員工代號，可用空白、逗號或換行隔開" value="' + e(w.empIn) + '" style="flex:1;min-width:220px">' +
          '<button class="btn sm" data-act="ncwEmpAdd">帶入</button></div>' +
          (w.empErr ? '<div class="small" style="color:#a33a3a;margin-top:6px">' + e(w.empErr) + '</div>' : '') +
          (empChips ? '<div class="ncw-emps">' + empChips + '</div>' : '<div class="small muted" style="margin-top:6px">帶入後會顯示姓名、單位與有沒有信箱；名冊查不到或沒有信箱的人不會寄。</div>') + '</div>' : '') +
      '<div class="ncw-hint">選了對象自動換範本：還沒報名 → ' + (remind ? '<b>報名提醒</b>（已寄過開課通知 ' + num(w.aud.todo.invited) + ' 人）' : '開課通知') + '；已報名、指定人員 → 課前通知（可自訂主旨與內文）。' +
      (inv ? '正取、不符合報名資格、名冊沒有信箱的人會自動略過。' : '') + '</div></div>';
    var s3 = '<div class="ncw-step"><b><span class="nc-no">3</span>' + (inv ? '想補充的話（可空白）' : '主旨與內容') + '</b>' +
      (!inv ? '<input type="text" id="ncw-sub" maxlength="80" placeholder="主旨，例：上課前通知、教室異動" value="' + e(w.subject) + '" style="margin-bottom:8px">' : '') +
      (!w.full ? '<textarea id="ncw-msg" maxlength="2000" placeholder="' + (inv ? '例：本工作坊需先完成線上課程（1/25 前）' : '例：請攜帶筆電，12:00 前完成報到') + '">' + e(w.msg) + '</textarea>' : '') +
      (w.full ? (inv ? '<input type="text" id="ncw-fsub" maxlength="120" placeholder="主旨（空白＝預設主旨）" value="' + e(w.subject) + '" style="margin-bottom:8px">' : '') +
        '<textarea id="ncw-body" maxlength="6000" style="min-height:150px" placeholder="' + (inv ? '開頭的邀請文字（空白＝預設文字）。上課資訊與「立即報名」按鈕會自動附上。' : '整封信的內文（含稱呼與署名），會照這裡的文字寄出') + '">' + e(w.body) + '</textarea>' : '') +
      '<div style="margin-top:6px;display:flex;gap:16px;flex-wrap:wrap"><button class="ncw-full" data-act="ncwFull">' + (w.full ? '收合，用預設內文' : '編輯全文（改主旨與內文）') + '</button>' +
      (inv && w.mc ? '<button class="ncw-full" data-act="ncwMc">' + (w.mcOpen ? '收合這門課的固定內容' : '這門課的固定內容（稱呼、開頭段落、完成可獲得、報名須知…）') + '</button>' : '') + '</div>' +
      (inv && w.mc && w.mcOpen ? mcHtml(w) : '') + '</div>';
    var s4 = '<div class="ncw-step"><b><span class="nc-no">4</span>什麼時候寄？</b><div class="ncw-ops">' +
      '<button class="ncw-op' + (w.when === 'now' ? ' on' : '') + '" data-act="ncwWhen" data-v="now">現在</button>' +
      '<button class="ncw-op' + (w.when === 'at' ? ' on' : '') + '" data-act="ncwWhen" data-v="at">指定時間</button></div>' +
      (w.when === 'at' ? '<input type="datetime-local" id="ncw-at" value="' + e(w.at) + '" style="margin-top:8px;max-width:260px">' : '') + '</div>';
    var n = ncwCount(w), ready = w.course_id && n && (!(!inv) || w.subject.trim() || w.full) && !(w.when === 'at' && !w.at);
    if (!inv && !w.subject.trim()) ready = false;
    var mins = n ? Math.max(1, Math.ceil(n / 20)) : 0;
    var go = w.ask
      ? '<div class="nc-ask" style="width:100%">確定' + (w.when === 'at' ? '在 ' + e(w.at.replace('T', ' ')) + ' ' : '') + '寄出 ' + num(n) + ' 封' + (inv ? (remind ? '報名提醒' : '開課通知') : '課前通知') +
        '？一人一封，約 ' + mins + ' 分鐘寄完；寄送中可在通知中心暫停。<span class="nc-sp"></span><button class="btn" data-act="ncwAsk" data-v="0">再看看</button>' +
        '<button class="nc-pill" data-act="ncwSend"' + (w.busy ? ' disabled' : '') + '>' + (w.busy ? '排入中…' : '確定寄出') + '</button></div>'
      : '<button class="nc-pill lt" data-act="ncwTest"' + (w.det && !w.testBusy ? '' : ' disabled style="opacity:.5;cursor:not-allowed"') + ' title="照目前的內容寄一封到承辦人自己的院內信箱">' + ic('send') + ' ' + (w.testBusy ? '寄送中…' : '先寄測試信給我') + '</button>' +
        '<button class="nc-pill" data-act="ncwAsk" data-v="1"' + (ready ? '' : ' disabled style="opacity:.5;cursor:not-allowed"') + '>寄給 ' + (n === null ? '…' : num(n)) + ' 人</button>' +
        (w.course_id && n === 0 ? '<span class="small muted">這群人目前沒有可寄送的對象</span>' : '') +
        (c && inv && c.status !== 'open' ? '<span class="small" style="color:#b3261e">這門課還沒開放報名（狀態需為報名中）</span>' : '');
    var pv = '<div class="ncw-pv"><p class="s">預覽（主旨：<b>' + e(w.pvSub || '—') + '</b>）</p>' +
      (w.course_id ? '<iframe id="ncw-frame" title="信件預覽" sandbox=""></iframe>' : '<div class="nc-empty">選擇課程後顯示預覽</div>') +
      '<div class="ncw-hint">預覽以「○○○」代替收件人姓名；按鈕在預覽中不會動作。</div></div>';
    return '<div class="ncw-ov" id="ncw-ov"><div class="ncw" role="dialog" aria-modal="true" aria-label="寫一封通知"><div class="ncw-h"><h2>' + ic('pen') + '寫一封通知</h2><span class="nc-sp"></span>' +
      '<button class="nc-x" data-act="ncwClose" aria-label="關閉">' + ic('x') + '</button></div>' +
      '<div class="ncw-g"><div>' + s1 + s2 + s3 + s4 + '<div class="ncw-go">' + go + '</div>' +
      (w.testMsg ? '<div class="small" style="margin-top:8px;color:' + (w.testOk ? '#1f6b33' : '#b3261e') + '">' + e(w.testMsg) + '</div>' : '') +
      ccHtml(w) + '</div>' + pv + '</div></div></div>';
  }
  // 這門課的固定內容：每次寄開課通知、報名提醒都會用；報名成功信的提醒也在這裡設定
  var MC_FIELDS = [
    ['greeting', '稱呼', '例：親愛的臨床教師您好：（空白＝收件人姓名 您好：）', 1],
    ['org_line', '課名上方的小標（清空＝不顯示）', '預設：師資培育中心開設', 1],
    ['tagline', '標題下的一句話', '例：透過案例與情境演練，掌握簡單可行的觀察與回饋技巧', 2],
    ['intro', '開頭段落', '課程介紹，放在上課資訊上方', 4],
    ['rows', '上課資訊額外列（一行一列，可用圖示開頭）', '例：🍱 備有餐盒', 3],
    ['gains', '完成課程可獲得（一行一點）', '例：教學能力提升 10 小時', 3],
    ['points_title', '分數圖示的標題', '例：主治醫師年度考核項目認證', 1],
    ['points', '分數圖示（一行一項：項目|分數，「／」換行）', '例：教學能力提升／10 小時|10', 3],
    ['notes', '報名須知（一行一點）', '例：本課程需全程參與', 4],
    ['closing', '結尾', '例：敬祝　順心平安', 2],
    ['footnote', '最下方備註小字', '', 2],
  ];
  function mcHtml(w) {
    var iv = (w.mc && w.mc.invite) || {};
    return '<div class="ncw-lists" style="flex-direction:column;gap:8px;margin-top:10px">' +
      MC_FIELDS.map(function (f) {
        return '<label style="flex-direction:column;align-items:stretch;gap:4px;font-size:13px;color:#5f5243">' + e(f[1]) +
          '<textarea class="ncw-mc" data-k="' + f[0] + '" rows="' + f[3] + '" style="min-height:0" placeholder="' + e(f[2]) + '">' + e(iv[f[0]] || '') + '</textarea></label>';
      }).join('') +
      '<label style="flex-direction:column;align-items:stretch;gap:4px;font-size:13px;color:#5f5243">報名成功信加上的提醒（例：課前線上課程連結）' +
      '<textarea class="ncw-mc" data-k="reg_ok_note" rows="3" style="min-height:0">' + e((w.mc && w.mc.reg_ok_note) || '') + '</textarea></label>' +
      '<div style="display:flex;gap:10px;align-items:center"><button class="nc-pill" data-act="ncwMcSave">' + (w.mcBusy ? '儲存中…' : '儲存這門課的固定內容') + '</button>' +
      '<span class="small muted">' + e(w.mcMsg || '改了先看右邊預覽，按儲存後之後寄的開課通知、報名提醒、報名成功信都會用這版') + '</span></div></div>';
  }
  function ncwRender() {
    var old = $('ncw-ov'), w = S.ncw;
    if (!w) { if (old) old.remove(); return; }
    var focus = document.activeElement && document.activeElement.id, pos = focus && document.activeElement.selectionStart;
    var tmp = document.createElement('div'); tmp.innerHTML = ncwHtml();
    var node = tmp.firstChild, scroll = old ? old.scrollTop : 0;
    if (old) old.replaceWith(node); else document.body.appendChild(node);
    node.scrollTop = scroll;
    var f = $('ncw-frame'); if (f && w.pvHtml) f.srcdoc = w.pvHtml;
    if (focus && $(focus)) { var el = $(focus); el.focus(); try { if (pos !== null && pos !== undefined) el.setSelectionRange(pos, pos); } catch (er) { /* 下拉選單 */ } }
    bindInputs();
  }
  function bindInputs() {
    var w = S.ncw;
    var c = $('ncw-c'); if (c) c.onchange = function () { ncwCourse(c.value); };
    var t;
    [['ncw-msg', 'msg'], ['ncw-sub', 'subject'], ['ncw-fsub', 'subject'], ['ncw-body', 'body'], ['ncw-at', 'at']].forEach(function (p) {
      var el = $(p[0]); if (!el) return;
      el.oninput = function () {
        w[p[1]] = el.value;
        clearTimeout(t); t = setTimeout(function () { ncwPreview(); if (p[0] === 'ncw-sub' || p[0] === 'ncw-at') ncwRender(); }, 450);
      };
    });
    [].forEach.call(document.querySelectorAll('.ncw-mc'), function (el) {
      el.oninput = function () {
        var k = el.getAttribute('data-k');
        w.mc = w.mc || {};
        if (k === 'reg_ok_note') w.mc.reg_ok_note = el.value;
        else { w.mc.invite = Object.assign({}, w.mc.invite || {}); w.mc.invite[k] = el.value; }
        w.mcMsg = '尚未儲存';
        clearTimeout(t); t = setTimeout(ncwPreview, 450);
      };
    });
    var au = document.getElementById('ncw-aud');
    if (au) au.onchange = function () {
      var v = au.value;
      if (v === 'new') { w.ng = { name: '', emps: '' }; ncwRender(); var n = document.getElementById('ncw-ngn'); if (n) n.focus(); return; }
      w.ng = null;
      if (v === 'todo') segTo('todo');
      else if (v.indexOf('L:') === 0) { w.lists = [v.slice(2)]; segTo('group'); }
      else ncwRender();
    };
    [].forEach.call(document.querySelectorAll('.ncw-l'), function (b) {
      b.onchange = function () { w.lists = [].filter.call(document.querySelectorAll('.ncw-l'), function (x) { return x.checked; }).map(function (x) { return x.value; }); ncwGroupCount(); };
    });
  }
  var pvSeq = 0;
  // 預覽與測試信用的內容（承辦人正在寫的）
  function ncwOver(w) {
    var det = w.det, c = det.course, inv = isInvite(w);
    var remind = inv && w.aud.todo && w.aud.todo.invited > 0, q = c.audience_rule && c.audience_rule.quota;
    var over = { title: c.title, venue: c.venue, mode: c.mode, cert_item: c.cert_item, cert_hours: c.cert_hours === '' ? null : Number(c.cert_hours),
      sessions: det.sessions.map(function (s) { return { session_id: s.session_id, title: s.title, date: s.date, start_time: s.start_time, end_time: s.end_time, venue: s.venue }; }) };
    if (inv) Object.assign(over, { remind: remind, msg: w.full ? '' : w.msg, subject: w.full ? w.subject : '', lead: w.full ? w.body : '', reg_close: c.reg_close_at || '', capacity: c.capacity,
      quota: q && q.doctor !== undefined && q.doctor !== '' ? q : null });
    else Object.assign(over, { subject: w.subject || '（主旨）', body: w.full ? w.body : w.msg, raw: !!w.full });
    over.course_id = c.course_id;
    over.mail_content = w.mc || {};
    return over;
  }
  function ncwPreview() {
    var w = S.ncw; if (!w || !w.det) return;
    var inv = isInvite(w), seq = ++pvSeq;
    A.mailFn({ action: 'preview', kind: inv ? 'invite' : 'notice', name: '○○○', over: ncwOver(w) }).then(function (d) {
      if (seq !== pvSeq || !S.ncw) return;
      w.pvHtml = d.html; w.pvSub = d.subject;
      var f = $('ncw-frame'); if (f) f.srcdoc = d.html;
      var s = document.querySelector('.ncw-pv .s b'); if (s) s.textContent = d.subject;
    }, function () { /* 預覽失敗不擋寄送 */ });
  }
  // 測試信另寄給：每門課可設定（例：另一位承辦人），測試信以副本同時寄出
  function ccHtml(w) {
    var list = String(w.testCc || '').split(',').filter(Boolean);
    if (w.ccEdit) return '<div class="ncw-hint" style="display:flex;flex-wrap:wrap;gap:8px;align-items:center">測試信另寄給 <input type="text" id="ncw-cc" value="' + e(list.join('、')) + '" placeholder="院內信箱，多個以頓號分隔" style="flex:1;min-width:220px">' +
      '<button class="btn sm" data-act="ncwCcCancel">取消</button><button class="btn sm primary" data-act="ncwCcSave">儲存</button></div>';
    return '<div class="ncw-hint">測試信寄給：<b>你（目前登入的承辦人）</b>' + (list.length ? '、<b>' + e(list.join('、')) + '</b>' : '') +
      (w.course_id ? '　<button class="btn sm ghost" data-act="ncwCcEdit" style="min-height:28px;padding:0 8px">' + (list.length ? '修改' : '＋ 另寄給其他承辦人') + '</button>' : '') +
      '<br>內容與學員收到的相同（姓名以○○○代替），不會寄給任何學員。</div>';
  }
  function ncwTest() {
    var w = S.ncw; if (!w || !w.det || w.testBusy) return;
    w.testBusy = true; w.testMsg = ''; ncwRender();
    A.mailFn({ action: 'test', kind: isInvite(w) ? 'invite' : 'notice', name: '○○○', over: ncwOver(w) }).then(function (d) {
      w.testBusy = false;
      w.testMsg = d.ok ? '✓ 測試信已寄到 ' + d.to + '，請到 Outlook 收件匣確認（主旨開頭為【測試】）' : '測試信沒有寄出：' + (d.message || d.status || '請稍後再試');
      w.testOk = !!d.ok; ncwRender();
    }, function (er) { w.testBusy = false; w.testOk = false; w.testMsg = '測試信沒有寄出：' + (er.message || '請稍後再試'); ncwRender(); });
  }
  function ncwSend() {
    var w = S.ncw; if (!w || w.busy) return;
    var inv = isInvite(w);
    var p = { course_id: w.course_id, seg: w.seg, lists: w.seg === 'group' ? w.lists : w.seg === 'emps' ? (w.emps || []).filter(function (x) { return x.found && x.email; }).map(function (x) { return x.emp_id; }) : [], msg: w.full ? '' : w.msg, subject: w.subject, body: w.full ? w.body : '' };
    if (!inv && !w.full) p.body = '';
    if (w.when === 'at' && w.at) p.at = new Date(w.at).toISOString();
    w.busy = true; ncwRender();
    rpc('admin_nc_send', { p: p }).then(function (r) {
      S.ncw = null; ncwRender();
      window.toast((r.kind === 'invite' ? (r.remind ? '報名提醒' : '開課通知') : '課前通知') + '已排入 ' + num(r.count) + ' 封' + (w.when === 'at' ? '，會在指定時間開始寄' : '，約 ' + r.minutes + ' 分鐘寄完'));
      S.ncCourse = null; loadNc(); if (S.view === 'course') loadSummary(true);
    }, function (er) { w.busy = false; w.ask = false; ncwRender(); window.showError(er); });
  }

  /* ---------- 課程頁：通知摘要 ---------- */
  function loadSummary(force) {
    var cid = S.detail && S.detail.course.course_id; if (!cid) return;
    if (!force && S.ncCourse && S.ncCourse.cid === cid) return;
    S.ncCourse = { cid: cid, d: null };
    rpc('admin_nc_course', { p_course: cid }).then(function (d) { if (S.ncCourse && S.ncCourse.cid === cid) { S.ncCourse.d = d; if (S.view === 'course') window.renderCourse(); } }, function () { /* 略過 */ });
  }
  function summaryHtml() {
    var x = S.ncCourse && S.ncCourse.d; if (!x) return '';
    var inv = x.course_type === 'workshop' || x.label;
    var t = '<b>上課族群：</b>' + (x.label ? e(x.label) + '（' + num(x.base) + ' 人）' : '<span class="muted">未設定（寫通知時可選＋群組）</span>') +
      (inv ? '　・　已通知 <b>' + num(x.invited) + '</b>' + (x.invite_waiting ? '（寄送中 ' + num(x.invite_waiting) + '）' : '') : '') +
      '　→　正取 <b>' + num(x.registered) + ' / ' + num(x.capacity) + '</b>';
    var cfd = S.ncCfdAsk
      ? '<div class="nc-ask" style="width:100%">匯出給 CFD（CBME 匯入格式：CSV、只有「帳號」一欄）：<span class="nc-sp"></span>' +
        (x.cfd_new ? '<button class="nc-pill" data-act="ncCfd" data-v="new">只匯出新報名（' + num(x.cfd_new) + ' 人）</button>' : '') +
        '<button class="btn sm" data-act="ncCfd" data-v="all">匯出全部正取（' + num(x.registered) + ' 人）</button><button class="btn sm ghost" data-act="ncCfdAsk" data-v="0">取消</button>' +
        (x.cfd_last ? '<span class="small muted" style="width:100%">上次匯出 ' + e(when(x.cfd_last)) + '，共匯出過 ' + num(x.cfd_total) + ' 人</span>' : '') + '</div>' : '';
    var cb = '';
    if (x.cbme_course) {
      cb = '<span class="t" style="width:100%;flex-basis:100%;font-size:13px;display:flex;gap:10px;align-items:center;flex-wrap:wrap">' + ic('down') +
        ' <span><b>CBME 課程 ' + e(x.cbme_course) + '</b>：已匯入 ' + num(x.cbme_imported) + ' 人・' +
        (x.cbme_pending ? '<b style="color:#b45309">待匯入 ' + num(x.cbme_pending) + ' 人</b>（到 CBME 按「匯入新報名到 CBME」書籤）' : '沒有待匯入的人') + '</span>' +
        '<button class="btn sm" data-act="ncBm" data-v="' + (S.ncBm ? '0' : '1') + '">' + (S.ncBm ? '收合' : (x.cbme_bm_set ? '書籤說明' : '設定一鍵匯入書籤')) + '</button></span>' +
        (S.ncBm ? bmPanel(x) : '');
    }
    return '<div class="ncs" id="ncs">' + '<span class="lab">' + ic('bell') + '通知</span><span class="t">' + t + '</span>' +
      '<span class="menu">' + (inv && x.status === 'open' ? '<button class="nc-pill lt" data-act="ncWrite" data-c="' + e(S.detail.course.course_id) + '" data-s="todo">' + (x.invited ? '提醒未報名' : '寄開課通知') + '</button>' : '') +
      '<button class="nc-pill lt" data-act="ncCfdAsk" data-v="1"' + (x.registered ? '' : ' disabled style="opacity:.5;cursor:not-allowed" title="還沒有正取的人"') + '>' + ic('down') + ' 匯出給 CFD' + (x.cfd_new ? ' <span class="nc-chip">' + num(x.cfd_new) + ' 新</span>' : '') + '</button>' +
      '<button class="nc-pill" data-act="ncWrite" data-c="' + e(S.detail.course.course_id) + '" data-s="' + (x.status === 'open' && inv && !x.invited ? 'todo' : 'registered') + '">寫通知</button></span>' + cb + cfd + '</div>';
  }
  // ---------- CBME 一鍵匯入書籤（不存任何院內帳密） ----------
  // 在承辦人自己已登入的 CBME 頁面執行：向本系統取「新報名的員代」→ 用 CBME 原本的匯入功能匯入 → 學員數增加後標記已匯入
  function wcpCbmeBm(C) {
    var box = document.getElementById('wcp-bm');
    if (!box) { box = document.createElement('div'); box.id = 'wcp-bm'; document.body.appendChild(box); }
    box.style.cssText = 'position:fixed;top:16px;right:16px;z-index:2147483647;max-width:380px;background:#12306b;color:#fff;font:15px/1.6 "Microsoft JhengHei",sans-serif;padding:14px 18px;border-radius:14px;box-shadow:0 8px 30px rgba(0,0,0,.35)';
    function say(t, end) {
      if (!box.isConnected) document.body.appendChild(box);  // CBME 換掉頁面內容時，把提示框放回去
      box.innerHTML = '<b style="color:#ffc94a">匯入新報名到 CBME</b><br>' + t + (end ? '<br><a href="#" id="wcp-bm-x" style="color:#ffc94a">關閉</a>' : '');
      var x = document.getElementById('wcp-bm-x'); if (x) x.onclick = function () { box.remove(); return false; };
    }
    function rpc(fn, a) {
      return fetch(C.url + '/rest/v1/rpc/' + fn, { method: 'POST', headers: { apikey: C.key, 'Content-Type': 'application/json' }, body: JSON.stringify(a) })
        .then(function (r) { return r.json(); });
    }
    function count(cb) {
      return fetch('/course/member?courseId=' + cb, { credentials: 'include' }).then(function (r) { return r.text(); }).then(function (h) {
        var d = new DOMParser().parseFromString(h, 'text/html');
        var a = d.querySelector('a[href="/course/member?courseId=' + cb + '"]');
        var m = a && a.textContent.match(/\((\d+)\)/);
        if (!m) throw new Error('看不到 CBME 課程 ' + cb + ' 的學員管理，請確認已用承辦帳號登入 CBME');
        return Number(m[1]);
      });
    }
    function wait(test, ms) {
      return new Promise(function (ok, no) {
        var t0 = Date.now();
        (function loop() { Promise.resolve(test()).then(function (v) { if (v) ok(v); else if (Date.now() - t0 > ms) no(new Error('timeout')); else setTimeout(loop, 1500); }, no); })();
      });
    }
    function done(c, before, after) {
      return rpc('cbme_bm_done', { p_token: C.token, p_course: c.course_id, p_cbme: c.cbme_course, p_emps: c.emp_ids, p_before: before, p_after: after }).then(function (r) {
        if (!r.ok) throw new Error(r.message || '標記失敗，請再按一次書籤');
        localStorage.removeItem('wcp_bm_pending');
        say('✓ 已匯入 ' + c.emp_ids.length + ' 人到 CBME 課程 ' + c.cbme_course + '（學員數 ' + before + ' → ' + after + '）', true);
        return true;
      });
    }
    function verify() {
      var p = null; try { p = JSON.parse(localStorage.getItem('wcp_bm_pending') || 'null'); } catch (er) { p = null; }
      if (!p || Date.now() - p.at > 3600000) { localStorage.removeItem('wcp_bm_pending'); return Promise.resolve(false); }
      return count(p.c.cbme_course).then(function (n) { if (n > p.before) return done(p.c, p.before, n); localStorage.removeItem('wcp_bm_pending'); return false; });
    }
    function doImport(c) {
      return count(c.cbme_course).then(function (before) {
        var input = document.querySelector('#memberImport-form input.js-file-file');
        if (!input) { say('正在重新打開匯入頁，打開後請<b>再按一次書籤</b>。'); location.href = '/course/memberImport?courseId=' + c.cbme_course; return; }
        var dt = new DataTransfer();
        dt.items.add(new File(['帳號\r\n' + c.emp_ids.join('\r\n') + '\r\n'], 'wcp-import.csv', { type: 'text/csv' }));
        input.files = dt.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        say('上傳名單（' + c.emp_ids.length + ' 人）…');
        return wait(function () { try { return !!JSON.parse(document.getElementById('importFile_file').value).path; } catch (er) { return false; } }, 30000).then(function () {
          var f = document.querySelector('#memberImport-form input[data-id="ignoreFirstLine_0"]'); if (f && !f.checked) f.click();
          var u = document.querySelector('#memberImport-form input[name="encode"][value="utf-8"]'); if (u) u.click();
          localStorage.setItem('wcp_bm_pending', JSON.stringify({ c: c, before: before, at: Date.now() }));
          document.querySelector('#memberImport-form [data-role="form-submit"]').click();
          say('匯入中…（如果頁面跳轉，請再按一次書籤確認結果）');
          return wait(function () { return count(c.cbme_course).then(function (n) { return n > before ? n : 0; }); }, 30000)
            .then(function (after) { return done(c, before, after); }, function () {
              localStorage.removeItem('wcp_bm_pending');
              say('CBME 的學員數沒有增加（可能這些人原本就在課程裡，或 CBME 回報錯誤）。請到「學員」頁確認，並把畫面截圖給承辦系統負責人。', true);
            });
        }, function () { throw new Error('CBME 沒有收到匯入檔'); });
      });
    }
    if (location.hostname !== 'cbme.lib.cmuh.org.tw') { say('請先打開 CBME（cbme.lib.cmuh.org.tw）並登入，再按這個書籤。', true); return; }
    say('讀取新報名名單…');
    verify().then(function (v) {
      if (v) return;
      return rpc('cbme_bm_pending', { p_token: C.token }).then(function (r) {
        if (!r.ok) { say(r.message, true); return; }
        var todo = (r.courses || []).filter(function (c) { return c.emp_ids.length; });
        if (!todo.length) { say('目前沒有新報名的人，不需匯入 ✓', true); return; }
        var c = todo[0];
        var here = location.pathname.indexOf('/course/memberImport') === 0 && new URLSearchParams(location.search).get('courseId') === String(c.cbme_course);
        if (!here) { say(c.course_id + ' 有 ' + c.emp_ids.length + ' 位新報名。正在打開 CBME 課程 ' + c.cbme_course + ' 的匯入頁，打開後請<b>再按一次書籤</b>。'); location.href = '/course/memberImport?courseId=' + c.cbme_course; return; }
        return doImport(c);
      });
    }).catch(function (er) { say('沒有完成：' + e(er && er.message || er), true); });
    function e(t) { return String(t).replace(/[&<>"]/g, function (ch) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]; }); }
  }
  function bmHref(token) {
    var cfg = window.APP_CONFIG || {};
    return 'javascript:' + encodeURIComponent('(' + wcpCbmeBm.toString() + ')(' + JSON.stringify({ url: cfg.url, key: cfg.key, token: token }) + ')');
  }
  function bmPanel(x) {
    var link = S.ncBmToken
      ? '<p style="margin:8px 0">① 把下面這顆按鈕<b>拖曳到瀏覽器的書籤列</b>（看不到書籤列：按 Ctrl+Shift+B）：</p>' +
        '<p style="margin:8px 0"><a class="nc-pill" style="text-decoration:none;display:inline-block" href="' + e(bmHref(S.ncBmToken)) + '" onclick="return false" draggable="true">匯入新報名到 CBME</a></p>'
      : (x.cbme_bm_set
        ? '<p style="margin:8px 0">已經設定過書籤。只有換電腦、書籤不見時才需要重新產生；<b>重新產生後，舊的書籤就不能用了</b>。</p>'
        : '<p style="margin:8px 0">還沒有書籤，按下面的按鈕產生。</p>') +
        '<button class="btn sm" data-act="ncBmNew">' + (x.cbme_bm_set ? '重新產生書籤' : '產生書籤') + '</button>';
    return '<div class="nc-ask" style="width:100%;flex-direction:column;align-items:flex-start;gap:0;background:#f3f7fd;color:#2b4a72">' +
      '<b>CBME 一鍵匯入書籤（不存任何帳號密碼）</b>' + link +
      '<p style="margin:8px 0 0">② 有新報名時：用平常的瀏覽器登入 CBME，按書籤列上的「匯入新報名到 CBME」。第一次會先打開課程 ' + e(x.cbme_course) + ' 的匯入頁，<b>再按一次</b>就會匯入，右上角會顯示「已匯入 N 人」。</p>' +
      '<p style="margin:6px 0 0" class="small">書籤裡只有一組小權限金鑰：只能讀新報名者的員代、標記已匯入，不能看姓名、不能改任何資料。書籤請勿分享給別人。</p></div>';
  }
  var renderCourseN0 = window.renderCourse;
  window.renderCourse = function () {
    renderCourseN0.apply(this, arguments);
    if (!S.detail) return;
    // 原「寄公告信」改由「寫通知」處理
    var old = document.querySelector('.topbar2 [data-act="wcpNotice"]'); if (old) old.remove();
    if (S.tab && S.tab !== 'overview' && S.tab !== 'reg' && S.tab !== 'recruit') return;
    loadSummary();
    var body = document.querySelector('.mod-body');
    var h = summaryHtml();
    if (body && h && !$('ncs')) body.insertAdjacentHTML('afterbegin', h);
  };
  function cfdExport(onlyNew) {
    var cid = S.detail.course.course_id;
    rpc('admin_cfd_export', { p_course: cid, p_only_new: !!onlyNew }).then(function (rows) {
      if (!rows.length) { window.toast('沒有需要匯出的人'); return; }
      // CBME「學員 → 匯入」的格式：CSV、只有一欄「帳號」（＝員代），utf-8；匯入時第一行選「忽略」
      var blob = new Blob([['帳號'].concat(rows.map(function (r) { return r.emp_id; })).join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' });
      var a = document.createElement('a'), d = window.WCP_tp(new Date().toISOString()).slice(0, 10).replace(/-/g, '');
      a.href = URL.createObjectURL(blob); a.download = 'CFD匯入_' + cid + '_' + d + (onlyNew ? '_新報名' : '') + '.csv';
      document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
      S.ncCfdAsk = false; window.toast('已下載 ' + rows.length + ' 人：到 CBME 課程「學員 → 匯入」上傳，編碼選 utf-8、第一行選「忽略」');
      loadSummary(true);
    }, window.showError);
  }

  /* ---------- 按鈕 ---------- */
  document.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-act^="nc"]'); if (!b) return;
    var act = b.getAttribute('data-act'), v = b.getAttribute('data-v');
    if (b.disabled) return;
    ev.preventDefault(); ev.stopPropagation();
    var w = S.ncw;
    switch (act) {
      case 'ncTab': S.ncTab = v; if (v === 'log') S.ncLog = undefined; if (v === 'cfg') loadMailCfg0.call(null, true); if (v === 'ov') loadNc(); rerender(); break;
      case 'ncWrite': ncwOpen(b.getAttribute('data-c') || (S.view === 'course' && S.detail ? S.detail.course.course_id : ''), b.getAttribute('data-s') || 'todo'); break;
      case 'ncwClose': S.ncw = null; ncwRender(); break;
      case 'ncwSeg':
        if (isInvite(w) !== (v === 'todo' || v === 'group')) { w.full = false; w.body = ''; w.subject = ''; }  // 換範本：全文重來
        w.seg = v; w.ask = false;
        if (v === 'group') ncwGroupCount();
        if (v !== 'todo' && v !== 'group' && !w.subject) w.subject = '上課前通知';
        ncwRender(); ncwPreview(); break;
      case 'ncwFull':
        w.full = !w.full;
        if (w.full && !w.body && !isInvite(w)) w.body = '各位學員您好：\n\n' + (w.msg || '') + '\n\n教學部 師資培育中心';
        ncwRender(); ncwPreview(); break;
      case 'ncwWhen':
        w.when = v;
        if (v === 'at' && !w.at) { var t = new Date(Date.now() + 86400000); t.setHours(8, 0, 0, 0); w.at = window.WCP_tp(t.toISOString()).replace(' ', 'T'); }
        ncwRender(); break;
      case 'ncwAsk': w.ask = v === '1'; ncwRender(); break;
      case 'ncwSend': ncwSend(); break;
      case 'ncwEmpAdd': ncwEmpAdd(); break;
      case 'ncwNgSave': ncwNgSave(); break;
      case 'ncwNgX': w.ng = null; ncwRender(); break;
      case 'ncwEmpX': { var wx = S.ncw; wx.emps.splice(Number(v), 1); wx.empErr = ''; ncwRender(); break; }
      case 'ncwTest': ncwTest(); break;
      case 'ncwCcEdit': w.ccEdit = true; ncwRender(); var ci = $('ncw-cc'); if (ci) ci.focus(); break;
      case 'ncwCcCancel': w.ccEdit = false; ncwRender(); break;
      case 'ncwCcSave':
        rpc('admin_course_test_cc_set', { p_course: w.course_id, p_list: ($('ncw-cc') || {}).value || '' }).then(function (r) {
          w.testCc = r.test_cc || ''; w.ccEdit = false; ncwRender(); window.toast('已儲存：這門課的測試信會另寄給 ' + (w.testCc ? w.testCc.split(',').join('、') : '（無）'));
        }, window.showError);
        break;
      case 'ncwMc': w.mcOpen = !w.mcOpen; ncwRender(); break;
      case 'ncwMcSave':
        if (w.mcBusy) break;
        w.mcBusy = true; ncwRender();
        rpc('admin_course_mail_content_set', { p_course: w.course_id, p_content: w.mc || {} }).then(function (r) {
          w.mcBusy = false; w.mc = r; w.mcMsg = '✓ 已儲存'; ncwRender(); ncwPreview();
        }, function (er) { w.mcBusy = false; w.mcMsg = ''; ncwRender(); window.showError(er); });
        break;
      case 'ncBatch':
        rpc('admin_nc_batch', { p_batch: Number(b.getAttribute('data-id')), p_action: v }).then(function (r) {
          S.ncAsk = null; window.toast(v === 'pause' ? '已暫停，按「繼續寄送」接著寄' : v === 'resume' ? '已繼續寄送' : '已取消剩下的 ' + r.skipped + ' 封'); loadNc();
        }, window.showError);
        break;
      case 'ncBatchAsk': S.ncAsk = Number(b.getAttribute('data-id')) || null; rerender(); break;
      case 'ncLogOpen': {
        var k = b.getAttribute('data-k');
        if (S.ncLogOpen === k) { S.ncLogOpen = null; rerender(); break; }
        S.ncLogOpen = k; S.ncItems = null; rerender();
        rpc('admin_nc_log_items', { p_key: k }).then(function (l) { if (S.ncLogOpen === k) { S.ncItems = l; rerender(); } }, window.showError);
        break;
      }
      case 'ncCfdAsk': S.ncCfdAsk = v === '1'; window.renderCourse(); break;
      case 'ncCfd': cfdExport(v === 'new'); break;
      case 'ncBm': S.ncBm = v === '1'; window.renderCourse(); break;
      case 'ncBmNew':
        rpc('admin_cbme_bm_token').then(function (t) { S.ncBmToken = t && t.token; loadSummary(true); window.toast('書籤已產生：請把按鈕拖曳到書籤列'); }, window.showError);
        break;
    }
  }, true);
  document.addEventListener('change', function (ev) {
    var t = ev.target;
    if (t.id === 'nc-log-c') { S.ncLogC = t.value; S.ncLogOpen = null; loadLog(); }
    if (t.id === 'nc-log-k') { S.ncLogK = t.value; S.ncLogOpen = null; loadLog(); }
  }, true);
  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && S.ncw) { ev.stopPropagation(); S.ncw = null; ncwRender(); }
  }, true);
  // 通知中心開著、有正在寄的整批時，每 15 秒更新進度
  setInterval(function () {
    if (document.hidden || S.view !== 'list' || !S.showMail || (S.ncTab || 'ov') !== 'ov' || !S.nc || S.ncw) return;
    if ((S.nc.batches || []).some(function (b) { return b.waiting && b.state === 'active'; }) || S.nc.queued) loadNc();
  }, 15000);
  // 換課程時重新讀摘要
  var renderList1 = window.renderList;
  window.renderList = function () { S.ncCourse = null; S.ncCfdAsk = false; return renderList1.apply(this, arguments); };
})();
