// 學員出席確認設定面板（12/11 設計稿）：放在「學員報名」分頁，取代原本的出席確認卡片
// - 最上方：自動寄送開關、預覽信件、先寄測試信給我、立即寄出（還沒寄過的正取學員）
// - 時間軸：寄出 → 回覆期限 → 寄提醒 → 最後期限 → 上課（設定一改就跟著變）
// - 四格設定：①寄出時間（自動／開課前 7、5、3 天 09:00）②回覆期限 ③逾期提醒（隔日 17:00，只寄一次）④無法出席時自動候補
// - 回覆狀況：會出席／無法出席／未回覆；無法出席的人可「取消並遞補候補」或「先保留」
// 會寄信或取消報名的操作都先出現確認提示（內建瀏覽器會自動取消 confirm()，所以用畫面上的兩段式確認）
(function () {
  'use strict';
  var A = window.WCP_ADMIN;
  if (!A || !window.st) return;
  var S = window.st;
  function e(s) { return window.esc(s); }
  function rpc(fn, args) { return A.rpc(fn, args || {}); }
  function rerender() { if (S.detail && S.tab === 'regs') window.renderCourse(); else if (S.detail) window.renderCourse(); }

  function state() {
    var cid = S.detail.course.course_id;
    if (!S.pcw || S.pcw.cid !== cid) { S.pcw = { cid: cid, info: null, err: '', busy: '', ask: '', msg: '', pv: null, pvKind: 'first' }; load(); }
    return S.pcw;
  }
  function load() {
    var w = S.pcw;
    // 12/21：這門課有通知排程時，寄出時間與回覆期限以排程表為準（面板只顯示）
    rpc('admin_sched_list', { p_course: w.cid }).then(function (d) {
      if (S.pcw !== w) return;
      var rows = (d && d.rows) || [];
      var isRem = function (r) { return (r.mail.segs || []).indexOf('att_none') >= 0; };
      w.sched = { send: rows.filter(function (r) { return r.mail && r.mail.kind === 'preconfirm' && !isRem(r); }),
                  remind: rows.filter(function (r) { return r.mail && r.mail.kind === 'preconfirm' && isRem(r); }),
                  due: rows.filter(function (r) { return r.mode === 'rule' && (r.rules || []).indexOf('pre_due') >= 0; }) };
      w.sched.on = w.sched.send.length + w.sched.due.length > 0;
      if (w.info) rerender();
    }, function () { /* 讀不到排程就照舊顯示 */ });
    rpc('admin_pre_info', { p_course: w.cid }).then(function (r) {
      if (S.pcw === w) { w.info = r; w.err = ''; rerender(); }
    }, function (er) { if (S.pcw === w) { w.err = (er && er.message) || '載入失敗'; rerender(); } });
  }
  function save(p, okMsg) {
    var w = S.pcw; if (w.busy) return;
    w.busy = 'cfg'; w.ask = ''; rerender();
    rpc('admin_pre_cfg_set', { p_course: w.cid, p: p }).then(function (r) {
      w.busy = ''; w.info = r; if (w.pv) loadPv(w.pvKind);
      if (okMsg) window.toast(okMsg);
      if ('on' in p) { S.detail.course.preconfirm_on = p.on; if (window.loadRegs) window.loadRegs(); }
      rerender();
    }, function (er) { w.busy = ''; rerender(); window.showError(er); });
  }
  function loadPv(kind) {
    var w = S.pcw; w.pvKind = kind || 'first'; w.pv = { loading: true }; rerender();
    A.mailFn({ action: 'pre_preview', course_id: w.cid, remind: w.pvKind === 'remind' }).then(function (r) {
      if (S.pcw === w) { w.pv = r; rerender(); }
    }, function (er) { if (S.pcw === w) { w.pv = { err: (er && er.message) || '預覽載入失敗' }; rerender(); } });
  }
  function send(test) {
    var w = S.pcw; if (w.busy) return;
    w.busy = test ? 'test' : 'send'; w.ask = ''; w.msg = ''; rerender();
    rpc('admin_pre_send', { p_course: w.cid, p_test: !!test }).then(function (r) {
      w.busy = '';
      if (test) w.msg = '✓ 測試信已寄到 ' + e(r.to) + (r.cc ? '、' + e(r.cc.split(',').join('、')) : '') + '，約 1 分鐘內收到（主旨開頭為【測試】）。';
      else window.toast('已排入 ' + r.queued + ' 封出席確認，約 1 分鐘內寄出');
      load();
    }, function (er) { w.busy = ''; rerender(); window.showError(er); });
  }
  function cancelReg(reg) {
    var w = S.pcw; w.ask = ''; rerender();
    window.wcpCancelFlow([reg], function () { load(); if (window.loadRegs) window.loadRegs(); }, '出席確認回覆無法出席');
  }
  function keep(reg, on) {
    var w = S.pcw;
    rpc('admin_pre_keep', { p_reg: reg, p_keep: on }).then(function () { load(); }, function (er) { window.showError(er); });
  }

  // 收起／展開：每門課各自記住（存在這台電腦的瀏覽器）
  function foldKey() { return 'wcp.pcwFold.' + S.detail.course.course_id; }
  function isFolded() { try { return localStorage.getItem(foldKey()) === '1'; } catch (er) { return !!(S.pcwFold || {})[S.detail.course.course_id]; } }
  function setFold(on) {
    S.pcwFold = S.pcwFold || {}; S.pcwFold[S.detail.course.course_id] = on;
    try { if (on) localStorage.setItem(foldKey(), '1'); else localStorage.removeItem(foldKey()); } catch (er) { /* 無法儲存時只在這次有效 */ }
  }
  function sw(act, on, label, extra) {
    return '<button class="pcw-sw' + (on ? ' on' : '') + '" role="switch" aria-checked="' + on + '" data-act="' + act + '"' + (extra || '') + '>' + label + '<span class="trk"><i></i></span></button>';
  }
  function offHtml() {
    var w = S.pcw;
    return '<div class="card pcw pcw-off"><div class="pcw-head"><h2>學員出席確認</h2><span class="pcw-chip">尚未開啟</span><span style="flex:1"></span>' +
      '<button class="btn primary" data-act="pcwOn"' + (w.busy ? ' disabled' : '') + '>開啟出席確認</button></div>' +
      '<p class="pcw-note">開啟後會先設為「手動寄出」，不會馬上寄信；確認設定、看過測試信後，再按「立即寄出」或打開自動寄出。</p></div>';
  }

  // 12/22 去重複：有通知排程的課，時間與寄信按鈕都在「通知排程」分頁（mode='sched'）；學員報名分頁只留一行摘要與待處理的人
  window.pcwSchedCard = function () { return S.detail ? window.pcwPanel(S.detail.course, null, 'sched') : ''; };
  window.pcwPanel = function (c, all, mode) {
    if (!S.detail) return '';
    var w = state(), I = w.info, inSched = mode === 'sched';
    if (w.err) return '<div class="card pcw"><div class="pcw-note" style="color:#a32d2d">出席確認設定載入失敗：' + e(w.err) + '</div></div>';
    if (!I) return '<div class="card pcw"><div class="pcw-note">出席確認設定載入中…</div></div>';
    var g = I.cfg, st = I.stats || {};
    if (!g.on) return inSched || !(w.sched && w.sched.on) ? offHtml() : '';
    if (!inSched && w.sched && w.sched.on) return regStrip(w, I);
    if (!inSched && isFolded()) {
      var n0 = Number(st.reg) || 0, ans = (Number(st.yes) || 0) + (Number(st.no) || 0);
      var pend0 = (I.no_list || []).filter(function (r) { return !r.kept; }).length;
      return '<div class="card pcw pcw-fold"><div class="pcw-head"><h2>學員出席確認</h2>' +
        '<span class="pcw-chip' + (g.auto ? ' ok' : '') + '">' + (g.auto ? '自動寄送：' + e(g.send_txt) : '手動寄出') + '</span>' +
        '<span class="pcw-chip">回覆期限 ' + e(g.due_txt) + '</span>' +
        '<span class="pcw-chip">已回覆 ' + ans + '／' + n0 + '</span>' +
        (pend0 ? '<span class="pcw-chip no">無法出席待處理 ' + pend0 + '</span>' : '') +
        ((Number(st.unsent) || 0) ? '<span class="pcw-chip">未寄 ' + st.unsent + ' 位</span>' : '') +
        '<span style="flex:1"></span><button class="pcw-fb" data-act="pcwFold" data-v="0" aria-expanded="false">展開 ▾</button></div></div>';
    }
    var busy = !!w.busy, unsent = Number(st.unsent) || 0;
    // 頂列
    var Z = w.sched && w.sched.on ? w.sched : null;
    var head = '<div class="pcw-head"><h2>' + (inSched ? '出席確認信' : '學員出席確認') + '</h2>' + (inSched ? '<span class="pcw-chip">已寄 ' + (st.sent || 0) + '・未寄 ' + unsent + '</span>' : Z ? '<span class="pcw-chip ok">時間由通知排程決定</span>' :
      '<button class="pcw-auto' + (g.auto ? ' on' : '') + '" role="switch" aria-checked="' + g.auto + '" data-act="pcwAuto"' + (busy || g.started ? ' disabled' : '') + '>' +
        (g.auto ? '自動寄送：開啟' : '自動寄送：關閉（手動）') + '<span class="trk"><i></i></span></button>') +
      '<span style="flex:1"></span>' +
      (inSched ? '' : '<button class="pcw-fb" data-act="pcwFold" data-v="1" aria-expanded="true">收起 ▴</button>') +
      '<button class="pcw-lb blue" data-act="pcwPv">👁 預覽信件</button>' +
      '<button class="pcw-lb green" data-act="pcwTest"' + (busy || !I.mail_ready ? ' disabled' : '') + '>' + (w.busy === 'test' ? '寄送中…' : '✉ 先寄測試信給我') + '</button>' +
      '<button class="btn primary pcw-go" data-act="pcwAsk" data-v="send"' + (busy || !unsent || g.started || !I.mail_ready ? ' disabled' : '') + '>' +
        (w.busy === 'send' ? '排入中…' : unsent ? '立即寄出（' + unsent + ' 位未寄）' : '立即寄出（都已寄出）') + '</button></div>';
    var asks = '';
    if (w.ask === 'send') asks = '<div class="pcw-ask">確定現在寄出出席確認給 <b>' + unsent + '</b> 位還沒寄過、還沒回覆的正取學員？一人一封，信裡有「我會出席／無法出席」按鈕。' + (window.wcpNamesHtml ? window.wcpNamesHtml((S.regs || []).filter(function (r) { return r.status === 'registered' && r.email && !r.pre && !(r.mails || []).some(function (m) { return m.kind === 'preconfirm'; }); }).map(function (r) { return r.name; }), '顯示收件人（約略）') : '') +
      '<div class="row" style="margin-top:8px"><button class="btn sm" data-act="pcwAsk" data-v="">再看看</button><button class="btn sm primary" data-act="pcwSend">確定寄出</button></div></div>';
    if (w.ask === 'auto') asks = '<div class="pcw-ask">預定寄出時間 ' + e(g.send_txt) + ' 已經過了，打開自動寄出後，<b>下一次排程（每小時 17 分）就會寄給 ' + unsent + ' 位</b>還沒寄過的正取學員。確定打開？' +
      '<div class="row" style="margin-top:8px"><button class="btn sm" data-act="pcwAsk" data-v="">再看看</button><button class="btn sm primary" data-act="pcwAutoOk">確定打開自動寄出</button></div></div>';
    if (!I.mail_ready) asks += '<div class="pcw-ask">寄信功能還沒開始，請先到通知中心「寄件設定」連結院內信箱。</div>';
    if (w.msg) asks += '<div class="pcw-msg">' + w.msg + '</div>';
    // 時間軸
    var steps = [
      Z && Z.send[0] ? { when: window.wcpWhen ? window.wcpWhen(Z.send[0].at) : Z.send[0].at, what: Z.send[0].state === 'paused' ? '出席確認信（排程已暫停）' : '出席確認信（通知排程）', on: Z.send[0].state !== 'paused' }
        : { when: g.auto ? g.send_txt : '手動寄出', what: g.auto ? '自動寄出出席確認' : '按「立即寄出」', on: true },
      { when: g.due_txt, what: '回覆期限', on: true },
      { when: g.remind ? g.due_txt + ' 後' : '—', what: g.remind ? '寄提醒給未回覆者' : '不自動提醒', on: g.remind },
      { when: g.remind ? g.due2_txt : '—', what: '最後回覆期限', on: g.remind },
      { when: g.first_txt, what: '上課', on: true, last: true }
    ];
    var tl = '<div class="pcw-tl">' + steps.map(function (s, i) {
      return '<div class="st' + (s.on ? '' : ' dim') + (s.last ? ' last' : '') + '"><span class="dot">' + (i + 1) + '</span><b>' + e(s.when) + '</b><span>' + e(s.what) + '</span></div>';
    }).join('') + '</div>';
    // 四格
    var card = function (title, sw0, body) { return '<div class="pcw-c"><div class="pcw-ch"><b>' + title + '</b>' + (sw0 || '') + '</div><div class="pcw-cb">' + body + '</div></div>'; };
    var dsel = '<select id="pcw-days" data-act="pcwDays"' + (busy ? ' disabled' : '') + '>' + [7, 5, 3].map(function (d) { return '<option value="' + d + '"' + (g.days === d ? ' selected' : '') + '>' + d + '</option>'; }).join('') + '</select>';
    var c1 = card('① 寄出時間', sw('pcwAuto', g.auto, '自動寄出', busy || g.started ? ' disabled' : ''),
      '<div class="pcw-line">開課前 ' + dsel + ' 天的 09:00 寄給尚未回覆的正取學員</div>' +
      '<div class="pcw-sub">' + (g.auto ? (g.send_past ? '預定時間 ' + e(g.send_txt) + ' 已過，排程每小時會補寄給還沒寄過的人；之後才報名的人，報名當天會補寄。' : '預計 ' + e(g.send_txt) + ' 寄出；之後才報名的人，報名當天會補寄。')
        : '自動寄出已關閉，請按上方「立即寄出」。目前已寄 ' + (st.sent || 0) + ' 位、未寄 ' + unsent + ' 位。') + '</div>');
    var c2 = card('② 回覆期限', '',
      '<div class="pcw-line">期限 <input type="datetime-local" id="pcw-due" value="' + e(g.due_at) + '"' + (busy ? ' disabled' : '') + '>' +
        '<button class="btn sm" data-act="pcwDue"' + (busy ? ' disabled' : '') + '>儲存</button>' + (g.due_set ? '<button class="btn sm ghost" data-act="pcwDueReset"' + (busy ? ' disabled' : '') + '>用預設</button>' : '') + '</div>' +
      '<div class="pcw-sub">信裡會寫「請在 ' + e(g.due_txt) + ' 前回覆」；預設為上課前 4 天 17:00。</div>');
    var c3 = card('③ 逾期提醒', sw('pcwRemind', g.remind, '自動提醒', busy ? ' disabled' : ''),
      '<div class="pcw-line">' + (g.remind ? '期限過後，寄提醒給未回覆的人，新期限為隔日 17:00（' + e(g.due2_txt) + '）。' : '不自動提醒；未回覆的人只在報名名單上標示「未填」。') + '</div>' +
      '<div class="pcw-sub">已回覆的人不會收到；提醒只寄一次。' + (st.reminded ? '已寄提醒 ' + st.reminded + ' 位。' : '') + '</div>');
    var c4 = card('④ 回覆「無法出席」時', '<span class="pcw-k" style="cursor:default">固定</span>',
      '<div class="pcw-line"><b>自行取消期限前：直接取消報名；期限後：改為向你申請取消</b></div>' +
      '<div class="pcw-sub">取消原因記為「出席確認回覆無法出席」，紀錄保留。停止自動遞補（預設開課前 48 小時，或通知排程的「停止自動遞補」）之前會自動遞補候補；之後只取消，由你決定要不要遞補。（目前候補 ' + (I.waitlisted || 0) + ' 位）</div>', true);
    if (Z) {
      var MD = { auto: '自動寄出', confirm: '確認後寄出', todo: '待辦', rule: '自動生效' }, ST = { done: '已執行', paused: '已暫停', awaiting: '等你處理', failed: '失敗' };
      var go = '<button class="btn sm" data-act="pcwGoSched">到通知排程修改</button>';
      var li = function (r) { return '<li><b>' + e(window.wcpWhen ? window.wcpWhen(r.at) : r.at || '日期未定') + '</b>　' + e(r.title || '') + '<span class="pcw-sub">' + MD[r.mode] + (ST[r.state] ? '・' + ST[r.state] : '') + '</span></li>'; };
      c1 = card('① 寄出時間', '<span class="pcw-k" style="cursor:default">通知排程</span>',
        (Z.send.length ? '<ul class="pcw-zl">' + Z.send.map(li).join('') + '</ul>' : '<div class="pcw-line">通知排程裡沒有出席確認信，需要時按上方「立即寄出」。</div>') +
        '<div class="pcw-sub">目前已寄 ' + (st.sent || 0) + ' 位、未寄 ' + unsent + ' 位。之後才報名的人，報名當天會補寄。</div><div class="pcw-line">' + go + '</div>');
      c2 = card('② 回覆期限', '<span class="pcw-k" style="cursor:default">通知排程</span>',
        '<div class="pcw-line"><b>' + e(g.due_txt) + '</b></div>' +
        '<div class="pcw-sub">' + (Z.due.length ? '由通知排程的「出席確認截止」決定，信裡會寫「請在 ' + e(g.due_txt) + ' 前回覆」。' : '通知排程沒有設定「出席確認截止」，使用預設（上課前 4 天 17:00）。') + '</div><div class="pcw-line">' + go + '</div>');
    }
    var grid = '<div class="pcw-grid">' + c1 + c2 + c3 + c4 + '</div>';
    if (Z) {  // 12/21 統整：時間都在通知排程，面板只留一行摘要＋出席確認本身的功能
      var W = function (r) { return r ? (window.wcpWhen ? window.wcpWhen(r.at) : r.at) + (r.state === 'paused' ? '（已暫停）' : r.state === 'done' ? '（已執行）' : '') : '未排'; };
      tl = '<div class="pcw-zs"><span><em>寄出</em><b>' + e(W(Z.send[0])) + '</b></span><span><em>回覆期限</em><b>' + e(g.due_txt) + '</b></span>' +
        '<span><em>逾期提醒</em><b>' + e(W(Z.remind[0])) + '</b>' + (Z.remind[0] ? '<small>新期限 ' + e(g.due2_txt) + '</small>' : '') + '</span>' +
        '<span><em>上課</em><b>' + e(g.first_txt) + '</b></span>' +
        '<button class="btn sm" data-act="pcwGoSched">到通知排程修改時間</button></div>' +
        '<div class="pcw-sub" style="margin:4px 0 12px">目前已寄 ' + (st.sent || 0) + ' 位、未寄 ' + unsent + ' 位' + (st.reminded ? '、已寄逾期提醒 ' + st.reminded + ' 位' : '') + '。之後才報名的人，報名當天會補寄。</div>';
      grid = '';  // 「回覆無法出席」怎麼處理：見通知排程的「停止自行取消」規則
    }
    // 預覽
    var pv = '';
    if (w.pv) {
      var P = w.pv;
      pv = '<div class="pcw-pv"><div class="pcw-pvh"><b>信件預覽</b>' +
        '<button class="btn sm' + (w.pvKind === 'first' ? ' on' : '') + '" data-act="pcwPvK" data-v="first">出席確認信</button>' +
        '<button class="btn sm' + (w.pvKind === 'remind' ? ' on' : '') + '" data-act="pcwPvK" data-v="remind">逾期提醒信</button>' +
        (P.subject ? '<span class="small muted">主旨：' + e(P.subject) + '</span>' : '') + '<span style="flex:1"></span><button class="btn sm" data-act="pcwPvX">收起</button></div>' +
        (P.loading ? '<div class="pcw-note">預覽載入中…</div>' : P.err ? '<div class="pcw-note" style="color:#a32d2d">' + e(P.err) + '</div>'
          : '<iframe class="pcw-frame" sandbox="" title="出席確認信件預覽" srcdoc="' + e(P.html) + '"></iframe>') +
        '<div class="pcw-sub" style="padding:8px 14px">姓名以 ○○○ 代替；配色、報到時間、上課前提醒、LINE 群組沿用「報名確認信」的設定。實際信件的按鈕會帶每位學員自己的免登入連結。</div></div>';
    }
    // 回覆狀況
    // 人群定義：數字一律從報名名單算（和名單、分頁標籤、下一步同一套）
    var regsA = S.regs || [], segN = function (k) { return regsA.filter(function (r) { return window.preSeg && window.preSeg(r) === k; }).length; };
    var n = regsA.filter(function (r) { return r.status === 'registered'; }).length || Number(st.reg) || 0;
    var yes = segN('yes'), no = segN('no'), none = segN('none'), unsentN = segN('unsent'), fp = S.regPre || '';
    var noCx = regsA.filter(function (r) { return r.status === 'cancelled' && /無法出席/.test(r.cancel_reason || ''); }).length;
    var pct = function (x) { return n ? (x * 100 / n).toFixed(1) + '%' : '0'; };
    var pend = (I.no_list || []).filter(function (r) { return !r.kept; }).length;
    var chip = function (k, cls, label) { return '<button class="pcw-k ' + cls + (fp === k ? ' on' : '') + '" data-act="regPre" data-v="' + (fp === k ? '' : k) + '" title="' + (fp === k ? '顯示全部' : '切到名單，只看這些人') + '">' + label + '</button>'; };
    var list = (I.no_list || []).map(function (r) {
      var asking = w.ask === 'cx:' + r.reg_id;
      return '<div class="pcw-row' + (r.kept ? ' kept' : '') + '"><b>' + e(r.name) + '</b><span class="u">' + e(r.unit) + '</span><span class="t">' + e(r.at) + ' 回覆無法出席' + (r.kept ? '・已先保留' : '') + '</span>' +
        (asking ? '<span class="pcw-ask in">取消 <b>' + e(r.name) + '</b> 的報名？候補第 1 位會自動轉正取並收到通知信。' +
            '<button class="btn sm" data-act="pcwAsk" data-v="">再看看</button><button class="btn sm primary" data-act="pcwCx" data-v="' + e(r.reg_id) + '"' + (busy ? ' disabled' : '') + '>' + (w.busy === 'cx:' + r.reg_id ? '處理中…' : '確定取消並遞補') + '</button></span>'
          : '<button class="btn sm primary" data-act="pcwCx" data-v="' + e(r.reg_id) + '"' + (busy ? ' disabled' : '') + '>取消並遞補候補</button>' +
            '') + '</div>';
    }).join('');
    // 回覆人數已併到名單上方的「報名人數分配」長條；這裡只留還沒處理的無法出席（舊資料才會有）與設定按鈕
    var reply = list ? '<div class="pcw-rep"><div class="pcw-reph"><b>回覆無法出席，還沒處理</b><span class="small muted">' + pend + ' 位</span></div>' +
      '<div class="pcw-list">' + list + '</div><div class="pcw-sub">「取消並遞補候補」：取消這筆報名，候補第 1 位自動轉正取並收到轉正通知信；按下後會先出現確認提示。</div></div>' : '';
    var clash = Z && Z.send[0] && Z.send[0].at && g.due_at && String(g.due_at).replace('T', ' ').slice(0, 16) <= String(Z.send[0].at).slice(0, 16);
    var clashTxt = clash ? '<div class="pcw-ask" style="background:#faefd9;color:#86560a">⚠ 回覆期限（' + e(g.due_txt) + '）比寄出時間（' + e(window.wcpWhen ? window.wcpWhen(Z.send[0].at) : Z.send[0].at) + '）還早：學員收到信時已經過了期限，逾期提醒也會提早寄出。請在上方時間軸把寄出提前，或把「出席確認截止」往後移。</div>' : '';
    if (inSched) { asks = clashTxt + asks; tl = '<div class="pcw-sub" style="margin:6px 0 10px">寄出時間、回覆期限、逾期提醒都在上方時間軸調整；之後才報名的人，報名當天會補寄。誰回覆了，請看「學員報名」分頁的名單。</div>'; grid = ''; }
    var foot = '<div class="pcw-foot"><span class="pcw-sub">' + (inSched ? '' : '回覆人數請看「名單」上方的報名人數分配') + '</span><span style="flex:1"></span>' +
        (S.detail.links && S.detail.links.preconfirm ? '<button class="btn sm ghost" data-copy="' + e(new URL(S.detail.links.preconfirm, location.href).href) + '">複製確認單連結</button>' : '') +
        '<button class="btn sm ghost" data-act="pcwOff"' + (busy ? ' disabled' : '') + '>關閉出席確認</button></div>';
    if (w.ask === 'off') foot += '<div class="pcw-ask">關閉後不再自動寄出或提醒，學員也不會在學習專區看到「填出席確認」；已收到的回覆會保留。<div class="row" style="margin-top:8px"><button class="btn sm" data-act="pcwAsk" data-v="">再看看</button><button class="btn sm primary" data-act="pcwOffOk">確定關閉</button></div></div>';
    if (inSched) return '<section class="z-card pcw pcw-in-z">' + head + asks + tl + pv + foot + '</section>';
    return '<div class="card pcw">' + head + asks + tl + grid + pv + foot + '</div>' + (reply ? '<div class="card pcw">' + reply + '</div>' : '');
  };
  // 12/22 通知排程時間軸用：出席確認信那一列的按鈕與展開內容（卡片已拿掉）
  window.pcwRow = function () {
    if (!S.detail) return null;
    var w = state(), I = w.info; if (!I || !I.cfg || !I.cfg.on) return null;
    var g = I.cfg, st = I.stats || {}, unsent = Number(st.unsent) || 0, busy = !!w.busy, Z = w.sched;
    var clash = !!(Z && Z.send[0] && Z.send[0].at && g.due_at && String(g.due_at).replace('T', ' ').slice(0, 16) <= String(Z.send[0].at).slice(0, 16));
    var btns = '<button class="btn sm" data-act="pcwPv">' + (w.pv ? '收起預覽' : '預覽') + '</button>' +
      '<button class="btn sm" data-act="pcwTest"' + (busy || !I.mail_ready ? ' disabled' : '') + '>' + (w.busy === 'test' ? '寄送中…' : '寄測試信給我') + '</button>' +
      '<button class="btn sm primary" data-act="pcwAsk" data-v="send"' + (busy || !unsent || g.started || !I.mail_ready ? ' disabled' : '') + '>' + (w.busy === 'send' ? '排入中…' : '立即寄出（' + unsent + '）') + '</button>';
    var extra = '';
    if (w.ask === 'send') extra += '<div class="pcw-ask">確定現在寄出出席確認給 <b>' + unsent + '</b> 位還沒寄過、還沒回覆的正取學員？一人一封，信裡有「我會出席／無法出席」按鈕。' +
      '<div class="row" style="margin-top:8px"><button class="btn sm" data-act="pcwAsk" data-v="">再看看</button><button class="btn sm primary" data-act="pcwSend">確定寄出</button></div></div>';
    if (!I.mail_ready) extra += '<div class="pcw-ask">寄信功能還沒開始，請先到通知中心「寄件設定」連結院內信箱。</div>';
    if (w.msg) extra += '<div class="pcw-msg">' + w.msg + '</div>';
    if (w.pv) {
      var P = w.pv;
      extra += '<div class="pcw-pv"><div class="pcw-pvh"><b>信件預覽</b><button class="btn sm' + (w.pvKind === 'first' ? ' on' : '') + '" data-act="pcwPvK" data-v="first">出席確認信</button>' +
        '<button class="btn sm' + (w.pvKind === 'remind' ? ' on' : '') + '" data-act="pcwPvK" data-v="remind">逾期提醒信</button>' + (P.subject ? '<span class="small muted">主旨：' + e(P.subject) + '</span>' : '') +
        '<span style="flex:1"></span><button class="btn sm" data-act="pcwPvX">收起</button></div>' +
        (P.loading ? '<div class="pcw-note">預覽載入中…</div>' : P.err ? '<div class="pcw-note" style="color:#a32d2d">' + e(P.err) + '</div>' : '<iframe class="pcw-frame" sandbox="" title="出席確認信件預覽" srcdoc="' + e(P.html) + '"></iframe>') + '</div>';
    }
    var foot = '<span class="z-pcl">出席確認：' + (S.detail.links && S.detail.links.preconfirm ? '<button class="lnk" data-copy="' + e(new URL(S.detail.links.preconfirm, location.href).href) + '">複製確認單連結</button>　' : '') +
      '<button class="lnk" data-act="pcwOff"' + (busy ? ' disabled' : '') + '>關閉出席確認</button></span>' +
      (w.ask === 'off' ? '<div class="pcw-ask">關閉後不再自動寄出或提醒，學員也不會在學習專區看到「填出席確認」；已收到的回覆會保留。<div class="row" style="margin-top:8px"><button class="btn sm" data-act="pcwAsk" data-v="">再看看</button><button class="btn sm primary" data-act="pcwOffOk">確定關閉</button></div></div>' : '');
    return { btns: btns, extra: extra, foot: foot, clash: clash, sent: st.sent || 0, unsent: unsent };
  };
  // 學員報名分頁：一行摘要＋還沒處理的「無法出席」
  function regStrip(w, I) {
    var g = I.cfg, st = I.stats || {}, Z = w.sched;
    var W = function (r) { return r ? (window.wcpWhen ? window.wcpWhen(r.at) : r.at) + (r.state === 'paused' ? '（已暫停）' : r.state === 'done' ? '（已寄出）' : '') : '未排入排程'; };
    var bad = Z.send[0] && Z.send[0].at && g.due_at && String(g.due_at).replace('T', ' ').slice(0, 16) <= String(Z.send[0].at).slice(0, 16);
    var h = '<div class="pcw-strip"><b>出席確認信</b><span>寄出 ' + e(W(Z.send[0])) + '</span><span' + (bad ? ' style="color:#a33a3a;font-weight:700" title="回覆期限比寄出時間早"' : '') + '>回覆期限 ' + e(g.due_txt) + (bad ? '（比寄出早，請調整）' : '') + '</span>' +
      '<span>已寄 ' + (st.sent || 0) + '・未寄 ' + (Number(st.unsent) || 0) + '</span><span class="sp"></span>' +
      '<button class="btn sm" data-act="pcwGoSched">寄信與時間在通知排程 ›</button></div>';
    var pend = (I.no_list || []).filter(function (r) { return !r.kept; });
    if (pend.length) h += '<div class="card pcw"><div class="pcw-rep"><div class="pcw-reph"><b>回覆無法出席，還沒處理</b><span class="small muted">' + pend.length + ' 位</span></div><div class="pcw-list">' +
      pend.map(function (r) { return '<div class="pcw-row"><b>' + e(r.name) + '</b><span class="u">' + e(r.unit) + '</span><span class="t">' + e(r.at) + ' 回覆無法出席</span>' +
        '<button class="btn sm primary" data-act="pcwCx" data-v="' + e(r.reg_id) + '"' + (w.busy ? ' disabled' : '') + '>取消並遞補候補</button></div>'; }).join('') + '</div></div></div>';
    return h;
  }


  /* ---------- 課前確認信「範例三」＝出席確認信：寄給報名名單上勾選的人 ---------- */
  function atState() {
    var cid = S.detail.course.course_id;
    if (!S.atw || S.atw.cid !== cid) { S.atw = { cid: cid, pv: null, kind: 'first', busy: false, ask: false, msg: '' }; atLoad('first'); }
    return S.atw;
  }
  function atLoad(kind) {
    var w = S.atw; w.kind = kind; w.pv = null; window.renderCourse();
    A.mailFn({ action: 'pre_preview', course_id: w.cid, remind: kind === 'remind' }).then(function (r) {
      if (S.atw === w) { w.pv = r; window.renderCourse(); }
    }, function (er) { if (S.atw === w) { w.pv = { err: (er && er.message) || '預覽載入失敗' }; window.renderCourse(); } });
  }
  function atSend(test, ids) {
    var w = S.atw; if (w.busy) return;
    w.busy = true; w.msg = ''; window.renderCourse();
    var p = test ? rpc('admin_pre_send', { p_course: w.cid, p_test: true }) : rpc('admin_pre_send_regs', { p_course: w.cid, p_regs: ids });
    p.then(function (r) {
      w.busy = false; w.ask = false;
      if (test) w.msg = '✓ 測試信已寄到 ' + e(r.to) + (r.cc ? '、' + e(r.cc.split(',').join('、')) : '') + '，約 1 分鐘內收到（主旨開頭為【測試】）。';
      else window.toast('已排入 ' + r.queued + ' 封出席確認信，約 1 分鐘內寄出' + (r.skipped ? '；略過 ' + r.skipped + ' 人（已回覆、非正取或今天已寄過）' : ''));
      if (S.pcw) load();
      window.renderCourse();
    }, function (er) { w.busy = false; window.renderCourse(); window.showError(er); });
  }
  function atCard(selRows) {
    var w = atState(), n = window.noticeState(), g = S.pcw && S.pcw.info && S.pcw.info.cfg;
    var ex = function (k, label) { return '<button class="btn sm' + (n.ex === k ? ' on' : '') + '" data-act="ntEx" data-ex="' + k + '">' + label + '</button>'; };
    var picked = selRows.filter(function (r) { return r.status === 'registered' && r.email; });
    var to = picked.filter(function (r) { return !r.pre; }), done = picked.length - to.length;
    var on = !!(g && g.on), P = w.pv;
    var left = '<div class="stack rcf-l">' +
      '<div class="rcf-tip">出席確認信：請學員按「我會出席／無法出席」回覆，回覆會記到上方「學員出席確認」的回覆狀況。' +
        (g ? '回覆期限 <b>' + e(g.due_txt) + '</b>' + (g.remind ? '，逾期會再提醒一次（最後期限 ' + e(g.due2_txt) + '）' : '') + '。' : '') +
        '<br>報到時間、上課前提醒、LINE 群組和配色與上課通知信共用。</div>' +
      (P && P.subject ? '<div class="small"><span class="muted">主旨</span>　<b>' + e(P.subject) + '</b></div>' : '') +
      '<div class="small muted">測試信寄給：你' + (S.rcfCc ? '、' + e(S.rcfCc.split(',').join('、')) : '') + '</div>' +
      (w.msg ? '<div class="rcf-msg">' + w.msg + '</div>' : '') +
      (!on ? '<div class="rcf-ask">這門課還沒開啟出席確認，學員的回覆無法記錄。請先開啟（會設為手動寄出，不會自動寄信）。<div class="row" style="margin-top:8px"><button class="btn sm primary" data-act="pcwOn">開啟出席確認</button></div></div>'
        : w.ask ? '<div class="rcf-ask">確定寄出出席確認信給勾選的 <b>' + to.length + '</b> 人？一人一封。' + (done ? '（已回覆的 ' + done + ' 人不寄）' : '') + (window.wcpNamesHtml ? window.wcpNamesHtml(to.map(function (r) { return r.name; })) : '') +
            '<div class="row" style="margin-top:8px"><button class="btn sm" data-act="pcwAtAsk" data-v="0">再看看</button><button class="btn sm primary" data-act="pcwAtSend"' + (w.busy ? ' disabled' : '') + '>' + (w.busy ? '排入中…' : '確定寄出') + '</button></div></div>'
        : '<div class="row"><button class="btn" data-act="pcwAtTest"' + (w.busy ? ' disabled' : '') + '>先寄測試信給我</button>' +
            '<button class="btn primary" data-act="pcwAtAsk" data-v="1"' + (to.length && !w.busy ? '' : ' disabled') + '>' +
              (to.length ? '一鍵寄出出席確認信（' + to.length + ' 人）' : picked.length ? '勾選的人都已回覆' : '請先在上方勾選報名者') + '</button></div>' +
            (done && to.length ? '<div class="small muted">勾選中已回覆的 ' + done + ' 人不會再寄。</div>' : '')) +
      '<button class="btn sm ghost" data-act="ntEx" data-ex="2" style="align-self:flex-start">到上課通知信修改報到時間等共用內容 ›</button></div>';
    var right = '<div class="rcf-pv"><div class="rcf-pv-h"><b>信件預覽</b>' +
      '<button class="btn sm' + (w.kind === 'first' ? ' on' : '') + '" data-act="pcwAtKind" data-v="first">出席確認信</button>' +
      '<button class="btn sm' + (w.kind === 'remind' ? ' on' : '') + '" data-act="pcwAtKind" data-v="remind">逾期提醒信</button>' +
      '<span>姓名以 ○○○ 代替</span></div>' +
      (!P ? '<div class="rcf-empty">預覽載入中…</div>' : P.err ? '<div class="rcf-empty" style="color:#a32d2d">' + e(P.err) + '</div>'
        : '<iframe class="rcf-frame" sandbox="" title="出席確認信預覽" srcdoc="' + e(P.html) + '"></iframe>') +
      '<div class="rcf-pv-f">預覽中的按鈕不會動作；實際信件的「我會出席／無法出席」會帶每位學員自己的免登入連結。</div></div>';
    return '<div class="card stack" id="nt-card"><div class="row" style="justify-content:space-between"><h2 style="font-size:16px;margin:0">寄信給報名者<span class="small muted" style="font-weight:400">（寄給上方勾選的報名者）</span></h2>' +
      '<div class="row">' + ex('1', '自訂通知') + ex('2', '上課通知信') + ex('3', '出席確認信') + '</div></div><div class="rcf-cols">' + left + right + '</div></div>';
  }
  var noticeCard0 = window.noticeCard;
  window.noticeCard = function (selRows) {
    if (!S.detail || window.noticeState().ex !== '3') return noticeCard0.apply(this, arguments);
    return atCard(selRows || []);
  };

  var openCourse0 = window.openCourse;
  window.openCourse = function () { S.pcw = null; S.atw = null; return openCourse0.apply(this, arguments); };
  // 報名名單重新載入（取消、轉正取、匯入）後，順便更新回覆統計
  if (typeof window.loadRegs === 'function') {
    var loadRegs0 = window.loadRegs;
    window.loadRegs = function () { var r = loadRegs0.apply(this, arguments); if (S.pcw && S.pcw.info) load(); return r; };
  }

  document.addEventListener('change', function (ev) {
    var t = ev.target; if (!t || t.id !== 'pcw-days') return;
    save({ days: Number(t.value) }, '已改為開課前 ' + t.value + ' 天寄出');
  }, true);
  document.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-act^="pcw"]'); if (!b || b.disabled) return;
    var act = b.getAttribute('data-act'); if (act === 'pcwDays') return;
    ev.preventDefault(); ev.stopPropagation();
    var w = S.pcw; if (!w && act.indexOf('pcwAt') !== 0) return;
    var g = w && w.info && w.info.cfg;
    switch (act) {
      case 'pcwOn': save({ on: true, auto: false }, '已開啟出席確認（手動寄出）'); break;
      case 'pcwOff': w.ask = 'off'; rerender(); break;
      case 'pcwOffOk': save({ on: false }, '已關閉出席確認'); break;
      case 'pcwGoSched': { var tg = document.querySelector('[data-tab=sched]'); if (tg) tg.click(); break; }
      case 'pcwAuto':
        if (g.auto) save({ auto: false }, '已關閉自動寄出，改為手動');
        else if (g.send_past && (w.info.stats.unsent || 0) > 0) { w.ask = 'auto'; rerender(); }
        else save({ auto: true }, '已開啟自動寄出：' + g.send_txt);
        break;
      case 'pcwAutoOk': save({ auto: true }, '已開啟自動寄出'); break;
      case 'pcwRemind': save({ remind: !g.remind }, g.remind ? '已關閉逾期提醒' : '已開啟逾期提醒'); break;
      case 'pcwWl': save({ auto_wl: !g.auto_wl }, g.auto_wl ? '已關閉自動候補：無法出席只記錄' : '已開啟自動候補'); break;
      case 'pcwDue': { var v = (document.getElementById('pcw-due') || {}).value || ''; if (!v) { window.showError({ message: '請選擇回覆期限' }); break; } save({ due: v }, '已更新回覆期限'); break; }
      case 'pcwDueReset': save({ due: '' }, '回覆期限改回預設（上課前 4 天 17:00）'); break;
      case 'pcwPv': if (w.pv) { w.pv = null; rerender(); } else loadPv('first'); break;
      case 'pcwPvK': loadPv(b.getAttribute('data-v')); break;
      case 'pcwPvX': w.pv = null; rerender(); break;
      case 'pcwTest': send(true); break;
      case 'pcwAsk': w.ask = b.getAttribute('data-v') || ''; rerender(); break;
      case 'pcwSend': send(false); break;
      case 'pcwCx': cancelReg(b.getAttribute('data-v')); break;
      case 'pcwFold': setFold(b.getAttribute('data-v') === '1'); if (S.pcw) S.pcw.pv = null; rerender(); break;
      case 'pcwAtKind': atLoad(b.getAttribute('data-v')); break;
      case 'pcwAtTest': atSend(true); break;
      case 'pcwAtAsk': S.atw.ask = b.getAttribute('data-v') === '1'; window.renderCourse(); break;
      case 'pcwAtSend': {
        var ids = (S.regs || []).filter(function (r) { return S.regSel && S.regSel[r.reg_id] && r.status === 'registered' && r.email && !r.pre; }).map(function (r) { return r.reg_id; });
        atSend(false, ids); break;
      }
      case 'pcwKeep': keep(b.getAttribute('data-v'), b.getAttribute('data-on') === '1'); break;
      case 'pcwCxList': S.regPre = ''; S.regSt = 'cancelled'; S.regArea = 'list'; rerender(); break;
    }
  }, true);

  var css = document.createElement('style');
  css.textContent =
    '.pcw{display:flex;flex-direction:column;gap:16px}' +
    '.pcw-head{display:flex;flex-wrap:wrap;align-items:center;gap:10px}.pcw-head h2{margin:0;font-size:20px;color:#8a4d00}' +
    '.pcw-chip{padding:4px 12px;border-radius:999px;background:#efe9e1;color:#5c4a3a;font-size:13px;font-weight:700}' +
    '.pcw-fb{min-height:40px;padding:0 16px;border-radius:999px;border:0;background:#efe9e1;color:#5c4a3a;font:inherit;font-size:14px;font-weight:700;cursor:pointer}.pcw-fb:hover{background:#e6ddd0}' +
    '.pcw-chip.ok{background:#eaf3de;color:#27500a}.pcw-chip.no{background:#fcebeb;color:#a32d2d}.pcw-fold .pcw-head h2{font-size:18px}' +
    '.pcw-note{font-size:15px;color:#4f463c;margin:0}' +
    '.pcw .trk{width:46px;height:26px;border-radius:999px;background:#d6cdc0;position:relative;flex:none;transition:background .15s}' +
    '.pcw .trk i{position:absolute;top:3px;left:3px;width:20px;height:20px;border-radius:50%;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.2);transition:left .15s}' +
    '.pcw .on>.trk{background:#8a4d00}.pcw .on>.trk i{left:23px}' +
    '.pcw-auto{display:inline-flex;align-items:center;gap:10px;border:0;min-height:40px;padding:6px 8px 6px 14px;border-radius:999px;background:#efe9e1;color:#5c4a3a;font:inherit;font-size:14px;font-weight:700;cursor:pointer}' +
    '.pcw-auto.on{background:#eaf3de;color:#27500a}.pcw-auto.on>.trk{background:#3b6d11}' +
    '.pcw-lb{min-height:40px;padding:0 16px;border-radius:999px;border:0;font:inherit;font-size:14px;font-weight:700;cursor:pointer}' +
    '.pcw-lb.blue{background:#e3eef8;color:#1f4a8f}.pcw-lb.green{background:#e2f2e6;color:#1f6b33}.pcw-lb:disabled{opacity:.55;cursor:default}' +
    '.pcw-ask{font-size:14px;line-height:1.7;background:#fff6e0;border-radius:12px;padding:10px 14px;box-shadow:inset 0 0 0 1.5px #f0861a}' +
    '.pcw-ask.in{display:inline-flex;flex-wrap:wrap;align-items:center;gap:8px;padding:6px 10px;flex:1 1 100%}' +
    '.pcw-msg{font-size:14px;background:#eef7ea;color:#1f6b33;border-radius:10px;padding:8px 12px}' +
    '.pcw-tl{display:flex;align-items:flex-start;padding:4px 0 2px}' +
    '.pcw-tl .st{flex:1;min-width:0;display:flex;flex-direction:column;align-items:center;gap:6px;position:relative;text-align:center}' +
    '.pcw-tl .st:before{content:"";position:absolute;top:15px;left:50%;width:100%;height:3px;background:#eadfce}.pcw-tl .st.last:before{display:none}' +
    '.pcw-tl .dot{position:relative;width:32px;height:32px;border-radius:50%;background:#8a4d00;color:#fff;display:flex;align-items:center;justify-content:center;font-size:14px;font-weight:700;box-shadow:0 0 0 4px #fff}' +
    '.pcw-tl b{font-size:16px;color:#2d2620;margin-top:2px}.pcw-tl .st>span:last-child{font-size:14px;font-weight:600;color:#4f463c;padding:0 6px}' +
    '.pcw-tl .dim .dot{background:#cbbfae}.pcw-tl .dim b{color:#9a8f82}' +
    '.pcw-zs{display:flex;flex-wrap:wrap;gap:10px 22px;align-items:center;background:#faf8f5;border:1px solid #ddd5cb;border-radius:14px;padding:12px 16px;margin:6px 0 0}.pcw-zs span{display:flex;flex-direction:column}.pcw-zs em{font-style:normal;font-size:13px;color:#5e5750}.pcw-zs b{font-size:16px}.pcw-zs small{font-size:12px;color:#5e5750}.pcw-zs .btn{margin-left:auto}' +
    '.pcw-zl{list-style:none;margin:0 0 6px;padding:0}.pcw-zl li{padding:3px 0}.pcw-zl .pcw-sub{margin-left:8px}' +
    '.pcw-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}@media(max-width:760px){.pcw-grid{grid-template-columns:1fr}.pcw-tl b{font-size:13px}}' +
    '.pcw-c{border-radius:16px;box-shadow:inset 0 0 0 1px #eadfce;overflow:hidden;background:#fff}.pcw-c.warm{background:#fff8ec;box-shadow:inset 0 0 0 1px #e2b26b}' +
    '.pcw-ch{display:flex;align-items:center;gap:10px;background:#e6eefa;padding:6px 12px 6px 16px;min-height:46px}.pcw-ch b{font-size:17px;color:#1f3f78;flex:1}' +
    '.pcw-sw{display:inline-flex;align-items:center;gap:8px;border:0;background:transparent;font:inherit;font-size:14px;font-weight:700;color:#1f3f78;min-height:40px;cursor:pointer}.pcw-sw:disabled{opacity:.55;cursor:default}' +
    '.pcw-cb{padding:14px 16px 16px;display:flex;flex-direction:column;gap:10px}' +
    '.pcw-line{display:flex;flex-wrap:wrap;align-items:center;gap:8px;font-size:16px;color:#2d2620;line-height:1.6}' +
    '.pcw-line select,.pcw-line input{font:inherit;font-size:16px;font-weight:700;padding:7px 10px;border-radius:10px;border:1px solid #cbbfae;background:#fff;width:auto}' +
    '.pcw-sub{font-size:15px;color:#4f463c;line-height:1.6}' +
    '.pcw-pv{border-radius:14px;box-shadow:inset 0 0 0 1px #c5d6ea;overflow:hidden}.pcw-pvh{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:10px 14px;background:#eaf1fa;border-bottom:1px solid #c5d6ea}' +
    '.pcw-pvh .btn.on{box-shadow:inset 0 0 0 2px #2b6a9b;font-weight:700}.pcw-frame{display:block;width:100%;height:640px;border:0;background:#edf6f4}' +
    '.pcw-reph{display:flex;flex-wrap:wrap;align-items:center;gap:10px}.pcw-reph>b{font-size:17px}' +
    '.pcw-k{padding:6px 12px;border-radius:999px;border:0;font:inherit;font-size:14px;font-weight:700;cursor:pointer;min-height:36px}' +
    '.pcw-k.yes{background:#eaf3de;color:#27500a}.pcw-k.no{background:#fcebeb;color:#a32d2d}.pcw-k.none{background:#efe9e1;color:#5c4a3a}.pcw-k.on{box-shadow:inset 0 0 0 2px currentColor}' +
    '.pcw-bar{height:10px;border-radius:999px;background:#efe9e1;overflow:hidden;display:flex}.pcw-bar .y{background:#6aa84f}.pcw-bar .n{background:#d9534f}' +
    '.pcw-list{border-radius:14px;background:#fff7f6;box-shadow:inset 0 0 0 1px #f1c9c6;padding:2px 14px}' +
    '.pcw-row{display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid #f6dedb}.pcw-row:last-child{border-bottom:0}' +
    '.pcw-row>b{min-width:80px}.pcw-row .u{font-size:13px;color:#6b6257}.pcw-row .t{font-size:14px;color:#4f463c;flex:1}.pcw-row.kept{opacity:.75}' +
    '.pcw-foot{display:flex;flex-wrap:wrap;align-items:center;gap:8px}' +
    '.pcw-strip{display:flex;flex-wrap:wrap;align-items:center;gap:6px 18px;background:#faf8f5;border:1px solid #ddd5cb;border-radius:14px;padding:10px 16px;margin:0 0 14px;font-size:14px;color:#2e2a26}.pcw-strip b{color:#8a4d00}.pcw-strip .sp{flex:1}' +
    '.pcw-in-z .pcw-head h2{font-size:18px}';
  document.head.appendChild(css);
})();
