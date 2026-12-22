// 學員報名 › 寄信（12/14 整合）：一個寄信頁取代「通知」列、「寄信給報名者」卡與課程頁的「寫一封通知」
//  ① 寄給誰：還沒報名（上課族群＋名單／群組，可多選）／已報名（狀態可複選、名單勾選的人、沒收到報名成功信）／個別寄件（員工代號或姓名、名冊查不到可手打信箱，最多 10 位）
//  ② 寄什麼：依對象自動選好，不相符的信變灰並說明原因
//  ③ 預覽可以直接改（主旨、開頭、說明、新增欄位），只用在這一次；寄出前的確認框列出名單與內容，確認後才寄
//  下方是這門課的寄信紀錄（每一批可暫停、繼續、取消）
(function () {
  'use strict';
  var A = window.WCP_ADMIN;
  if (!A || !window.st) return;
  var S = window.st;
  function e(s) { return window.esc(s); }
  function rpc(fn, args) { return A.rpc(fn, args || {}); }
  function num(n) { return Number(n || 0).toLocaleString('zh-TW'); }
  function rerender() { if (S.view === 'course') { var y = window.scrollY; window.renderCourse(); window.scrollTo(0, y); } }

  var KIND = {
    invite: { t: '開課通知', d: '附「立即報名」按鈕；寄過的人自動改寄報名提醒', g: ['unreg', 'people'] },
    reg_ok: { t: '報名成功信', d: '補寄給沒收到的人；候補者改寄候補登記信', g: ['reg', 'people'] },
    reg_confirm: { t: '上課通知信', d: '上課資訊、課前準備、LINE 群組', g: ['reg', 'people'] },
    preconfirm: { t: '出席確認信', d: '請學員回覆會不會出席；寄過的人自動改寄提醒', g: ['reg', 'people'] },
    reminder: { t: '上課提醒', d: '下一次上課的時間地點；系統也會在上課前自動寄', g: ['reg', 'people'] },
    survey_nag: { t: '問卷提醒', d: '寄給已簽到、還沒填問卷的人；系統也會在截止前自動寄', g: ['reg', 'people'] },
    postpone: { t: '延期通知', d: '原訂日期劃掉、新日期另行通知；學員按「我已收到」', g: ['reg', 'people'] },
    thanks: { t: '感謝講師', d: '附講師專區連結（學員回饋、出席統計）；每位講師只寄一次', g: ['lect'] },
    notice: { t: '自訂通知', d: '自己寫主旨與內文', g: ['unreg', 'reg', 'people', 'lect'] }
  };
  var KORDER = ['invite', 'reg_ok', 'reg_confirm', 'preconfirm', 'reminder', 'survey_nag', 'postpone', 'thanks', 'notice'];
  // 系統自動寄的信：什麼時候寄（只能預覽，不從這裡寄，避免重複）
  var AUTO = [['reg_ok', '報名成功信', '學員線上報名成功時'], ['waitlist', '候補登記', '額滿後報名，排入候補時'], ['promoted', '候補轉正取', '有人取消、候補遞補上來時'],
              ['cancelled', '取消報名', '學員取消、你取消，或回覆無法出席時'], ['preconfirm', '出席確認信', '開啟自動寄送時，依出席確認的寄出時間'],
              ['reminder', '上課提醒', '上課前 3 天、前 1 天（依寄件設定）'], ['survey', '課後問卷', '簽到且下課後'], ['survey_nag', '問卷提醒', '問卷截止前 2 天，還沒填的人']];
  var GNAME = { unreg: '還沒報名', reg: '已報名', people: '個別寄件' };
  var SEGS = [['registered', '正取'], ['att_yes', '會出席'], ['att_no', '回覆無法出席'], ['att_none', '未回覆'], ['att_unsent', '尚未寄出'], ['prereq', '線上課程未完成'],
              ['waitlisted', '候補'], ['survey_todo', '問卷未填'], ['failed', '寄信失敗'], ['no_regok', '沒收到報名成功信'], ['picked', '名單勾選的']];
  var ICONS = ['📌', '🎒', '🅿️', '🍱', '💻', '📎', '⚠️', '📞'];

  function course() { return S.detail && S.detail.course; }
  function preOn() { var c = course(); return !!(c && window.preNeeded_ && window.preNeeded_(c)); }
  function M() {
    var c = course(); if (!c) return null;
    var mode = S.mpMode || 'reg';
    if (!S.mp || S.mp.cid !== c.course_id || S.mp.mode !== mode) {
      if (S.mp && S.mp.ask) { S.mp.ask = null; askDraw(); }
      S.mp = { mode: mode, cid: c.course_id, group: '', segs: [], lists: [], todo: false, emps: [], manual: [], kind: '', edit: {}, pv: null, aud: null,
               q: '', hits: null, mName: '', mMail: '', err: '', when: 'now', at: '', log: null, nc: null, showAuto: false };
      loadMeta();
    }
    if (S.mpPre) { applyPre(S.mpPre); S.mpPre = null; }
    return S.mp;
  }
  function loadMeta() {
    var m = S.mp, cid = m.cid;
    rpc('admin_nc_course', { p_course: cid }).then(function (d) { if (S.mp === m) { m.nc = d; rerender(); } }, function () { /* 略過 */ });
    if (!S.scrLists) rpc('admin_lg_screen_lists').then(function (l) { S.scrLists = l || []; rerender(); }, function () { S.scrLists = []; });
    loadLog();
  }
  function loadLog() {
    var m = S.mp; if (!m) return;
    rpc('admin_mail_log', { p_course: m.cid }).then(function (d) { if (S.mp === m) { m.log = d; rerender(); } }, function () { /* 略過 */ });
  }
  function picked() { return (S.regs || []).filter(function (r) { return S.regSel && S.regSel[r.reg_id] && r.status !== 'cancelled'; }); }
  function applyPre(p) {
    var m = S.mp;
    m.group = p.group || ''; m.segs = (p.segs || []).slice(); m.lists = (p.lists || []).slice(); m.todo = !!p.todo;
    m.emps = []; m.manual = []; m.edit = p.edit ? Object.assign({}, p.edit) : {}; m.kind = ''; m.aud = null;
    m.autoKind = true;
    if (p.kind && kindOk(p.kind) === '') { m.kind = p.kind; m.autoKind = false; } else autoPick();
    if (p.edit) m.edit = Object.assign({}, p.edit);
    if (p.sched) { m.when = 'sched'; m.sf = Object.assign(sfBlank(), p.sched); } else if (m.when === 'sched') { m.when = 'now'; m.sf = null; }
    refresh();
  }

  /* ---------- 人數（與名單上方的報名人數分配同一套算法） ---------- */
  function segCount(k) {
    if (k !== 'picked' && window.wcpSegN) { var bn = window.wcpSegN(k); if (bn !== null) return bn; }  // 人群統一：以後端為準
    var regs = S.regs || [], c = course(), pq = window.wcpPrereqNot ? window.wcpPrereqNot(c.course_id) : null;
    var sentKinds = function (r, kinds) { return (r.mails || []).some(function (x) { return kinds.indexOf(x.kind) >= 0 && x.status === 'sent'; }); };
    return regs.filter(function (r) {
      if (r.status === 'cancelled') return false;
      switch (k) {
        case 'registered': return r.status === 'registered';
        case 'waitlisted': return r.status === 'waitlisted';
        case 'att_yes': case 'att_none': case 'att_unsent': return r.status === 'registered' && window.preSeg && window.preSeg(r) === k.slice(4).replace('yes', 'yes');
        case 'prereq': return !!(pq && pq[r.reg_id]);
        case 'no_regok': if (r.source === 'import') return false; return r.status === 'registered' ? !sentKinds(r, ['reg_ok', 'promoted']) : r.status === 'waitlisted' ? !sentKinds(r, ['waitlist']) : false;
        case 'picked': return !!(S.regSel && S.regSel[r.reg_id]);
      }
      return false;
    }).length;
  }

  /* ---------- 對象與信件 ---------- */
  function kindOk(k) {
    var m = S.mp, c = course();
    if (!m.group) return '先選寄給誰';
    if (KIND[k].g.indexOf(m.group) < 0) return k === 'thanks' ? '只寄給講師' : m.group === 'lect' ? '講師不寄這種信' : m.group === 'reg' && k === 'invite' ? '他們已經報名了' : m.group === 'unreg' ? '只寄給已報名的人' : '個別寄件不寄這種信';
    if (k === 'invite' && c.status !== 'open') return '課程不在報名中';
    if (k === 'preconfirm' && !preOn()) return '出席確認沒有開啟';
    var now = new Date(), ss = (S.detail.sessions || []).filter(function (x) { return x.date; });
    var end = function (x) { return new Date(x.date + 'T' + String(x.end_time || '23:59').slice(0, 5) + ':00+08:00'); };
    var start = function (x) { return new Date(x.date + 'T' + String(x.start_time || '23:59').slice(0, 5) + ':00+08:00'); };
    if (k === 'reminder' && !ss.some(function (x) { return start(x) > now; })) return '沒有還沒上課的單元';
    if (k === 'survey_nag' && !ss.some(function (x) { return end(x) <= now; })) return '上課後才能寄';
    if (k === 'thanks' && !ss.some(function (x) { return start(x) <= now; }) && m.when !== 'sched') return '上課後才寄（可以先排進通知排程）';
    if (k === 'postpone' && !(window.wcpPostponeOpen && window.wcpPostponeOpen(c.course_id))) return '先在課程總覽按「延期」';
    return '';
  }
  function suggest() {
    var m = S.mp, ok = function (k) { return kindOk(k) === '' ? k : ''; };
    if (m.group === 'unreg') return ok('invite') || 'notice';
    if (m.group === 'people') return 'notice';
    if (m.group === 'lect') return ok('thanks') || 'notice';
    if (m.group === 'reg') {
      var s = m.segs;
      if (s.length && s.every(function (x) { return x === 'no_regok'; })) return 'reg_ok';
      if (s.length && s.every(function (x) { return x === 'att_none' || x === 'att_unsent'; })) return ok('preconfirm') || 'notice';
      if (s.indexOf('registered') >= 0 || s.indexOf('picked') >= 0) return 'reg_confirm';
      return 'notice';
    }
    return '';
  }
  function payload() {
    var m = S.mp, p = { course_id: m.cid, kind: m.kind, group: m.group, label: label() };
    if (m.group === 'unreg') { p.todo = m.todo; p.lists = m.lists; }
    if (m.group === 'reg') {
      p.segs = m.segs.filter(function (x) { return x !== 'picked'; });
      p.regs = m.segs.indexOf('picked') >= 0 ? picked().map(function (r) { return r.reg_id; }) : [];
    }
    if (m.group === 'people') { p.emps = m.emps.map(function (x) { return x.emp_id; }); p.manual = m.manual; }
    p.edit = cleanEdit();
    return p;
  }
  function label() {
    var m = S.mp;
    if (m.group === 'unreg') return '還沒報名・' + (m.todo ? ['上課族群'] : []).concat(m.lists).join('＋');
    if (m.group === 'reg') return '已報名・' + m.segs.map(function (k) { var x = SEGS.filter(function (y) { return y[0] === k; })[0]; return x ? x[1] : k; }).join('＋');
    if (m.group === 'people') return '個別寄件（' + (m.emps.length + m.manual.length) + ' 位）';
    if (m.group === 'lect') return '講師';
    return '';
  }
  function cleanEdit() {
    var ed = S.mp.edit || {}, o = {};
    ['subject', 'reason', 'lead', 'notes', 'ntitle', 'nbody'].forEach(function (k) { if (ed[k] !== undefined && ed[k] !== null && String(ed[k]).trim() !== '') o[k] = String(ed[k]); });
    var f = (ed.fields || []).filter(function (x) { return (x.label || '').trim() || (x.text || '').trim(); });
    if (f.length) o.fields = f;
    return o;
  }
  var audSeq = 0;
  function refresh() {  // 對象或信件變了：重算人數、重載預覽
    var m = S.mp; m.aud = null; m.err = '';
    if (!m.group || !m.kind) { if (!m.group) m.kind = ''; m.pv = null; rerender(); return; }
    var seq = ++audSeq;
    rpc('admin_mail_audience', { p: payload() }).then(function (a) { if (S.mp === m && seq === audSeq) { m.aud = a; rerender(); } }, function (er) { if (S.mp === m && seq === audSeq) { m.err = (er.message || '人數沒有算出來') + '（可以再點一次對象重試）'; rerender(); } });
    loadPv();
  }
  var pvSeq = 0;
  function loadPv() {
    var m = S.mp; if (!m.kind) { m.pv = null; return; }
    var seq = ++pvSeq; m.pv = { loading: true, at: Date.now() };
    // 10 秒還沒好：顯示經過時間與「重新載入」，不會一直停在載入中
    setTimeout(function () { if (S.mp === m && seq === pvSeq && m.pv && m.pv.loading) { m.pv.slow = true; rerender(); } }, 10000);
    A.mailFn({ action: 'compose_preview', course_id: m.cid, kind: m.kind, edit: cleanEdit(), editable: true, noReg: m.group !== 'reg',
               remind: m.kind === 'preconfirm' && m.segs.length > 0 && m.segs.every(function (x) { return x === 'att_none'; }) })
      .then(function (r) { if (S.mp === m && seq === pvSeq) { m.pv = r; rerender(); } },
            function (er) { if (S.mp === m && seq === pvSeq) { m.pv = { err: (er && er.message) || '預覽載入失敗' }; rerender(); } });
    rerender();
  }

  /* ---------- 畫面 ---------- */
  function grpBox(g, title, hint, inner) {
    var m = S.mp, on = m.group === g, dim = m.group && !on;
    return '<div class="mp-grp' + (on ? ' on' : '') + (dim ? ' dim' : '') + '"><div class="mp-gh"><b>' + title + '</b><span>' + hint + '</span>' +
      (on ? '<span class="sp"></span><button class="lnk" data-act="mpClear">清除這組</button>' : '') + '</div>' + inner + '</div>';
  }
  function whoHtml() {
    var m = S.mp, nc = m.nc || {};
    // 還沒報名：上課族群＋名單／群組
    var lists = (S.scrLists || []);
    var opts = '<option value="">' + (m.todo || m.lists.length ? '＋ 再加一個名單或群組…' : '選擇名單或群組…') + '</option>' +
      (nc.label && !m.todo ? '<option value="@todo">上課族群：' + e(nc.label) + '（' + num(nc.base) + ' 人）</option>' : '') +
      (!nc.label ? '<option value="" disabled>上課族群：這門課沒有設定</option>' : '') +
      (lists.length ? '<optgroup label="名單與群組">' + lists.filter(function (l) { return m.lists.indexOf(l.name) < 0; }).map(function (l) {
        return '<option value="L:' + e(l.name) + '">' + e(l.name) + '（名單 ' + num(l.count) + ' 人）</option>'; }).join('') + '</optgroup>' : '') +
      '<option value="@new">＋ 新增群組…</option>';
    var chips = (m.todo ? '<span class="mp-ch">上課族群：' + e(nc.label || '') + '<button data-act="mpUnList" data-v="@todo" aria-label="移除上課族群">✕</button></span>' : '') +
      m.lists.map(function (n) { return '<span class="mp-ch">' + e(n) + '<button data-act="mpUnList" data-v="' + e(n) + '" aria-label="移除 ' + e(n) + '">✕</button></span>'; }).join('');
    var unreg = '<div class="mp-row"><select id="mp-list" aria-label="還沒報名的名單或群組">' + opts + '</select></div>' +
      (chips ? '<div class="mp-chips">' + chips + '</div>' : '') + (m.ng ? ngHtml(m.ng) : '');
    // 已報名：狀態複選
    var segBtns = SEGS.map(function (s) {
      if (s[0] === 'picked' && !picked().length) return '';
      if ((s[0] === 'att_yes' || s[0] === 'att_no' || s[0] === 'att_none' || s[0] === 'att_unsent') && !preOn()) return '';
      var n = segCount(s[0]);
      if (['prereq', 'no_regok', 'att_no', 'survey_todo', 'failed'].indexOf(s[0]) >= 0 && !n && m.segs.indexOf(s[0]) < 0) return '';
      var on = m.group === 'reg' && m.segs.indexOf(s[0]) >= 0;
      return '<button class="mp-op' + (on ? ' on' : '') + '" data-act="mpSeg" data-v="' + s[0] + '" aria-pressed="' + on + '"' + (s[0] === 'no_regok' ? ' title="線上報名、手動新增後沒有寄成功的人；匯入的名單不算（避免重複寄）"' : '') + '>' + s[1] + ' <small>' + num(n) + '</small></button>';
    }).join('');
    var reg = '<div class="mp-ops">' + segBtns + '</div>';
    // 個別寄件
    var ppl = m.emps.map(function (x, i) {
      var w = !x.has_email ? ' r' : x.reg ? ' w' : '';
      return '<span class="mp-ch' + w + '">' + e(x.emp_id) + ' ' + e(x.name) + ' <small>' + e(!x.has_email ? '沒有信箱，不會寄' : x.reg ? (x.reg === 'registered' ? '已是正取' : x.reg === 'waitlisted' ? '候補中' : '已報名') : x.unit || '') + '</small>' +
        '<button data-act="mpUnEmp" data-v="' + i + '" aria-label="移除 ' + e(x.name) + '">✕</button></span>';
    }).concat(m.manual.map(function (x, i) {
      return '<span class="mp-ch b">✉ ' + e(x.name) + '・' + e(x.email) + ' <small>手動輸入</small><button data-act="mpUnMan" data-v="' + i + '" aria-label="移除 ' + e(x.name) + '">✕</button></span>';
    })).join('');
    var full = m.emps.length + m.manual.length >= 10;
    var hits = m.hits ? '<div class="mp-dd" role="listbox">' + (m.hits.length ? m.hits.map(function (h, i) {
        return '<button role="option" data-act="mpPick" data-v="' + i + '"><b>' + e(h.name) + '</b>　' + e(h.emp_id) + '　' + e(h.unit || '') +
          (h.has_email ? '' : '・<span style="color:#a33a3a">沒有信箱</span>') + (h.reg ? '・<span style="color:#7a4a00">已報名</span>' : '') + '</button>'; }).join('')
        : '<div class="mp-dd-n">名冊找不到「' + e(m.q) + '」</div>') + '<button data-act="mpManOpen">名冊找不到？＋ 手動輸入姓名與信箱</button></div>' : '';
    var people = '<div class="mp-row"><input type="text" id="mp-q" placeholder="輸入員工代號或姓名，按 Enter 搜尋" value="' + e(m.q) + '"' + (full ? ' disabled' : '') + '>' +
      '<button class="btn sm" data-act="mpFind"' + (full ? ' disabled' : '') + '>找人</button></div>' + hits +
      (!m.manOpen && !m.hits && !full ? '<div class="mp-hint" style="margin-top:6px"><button class="lnk" data-act="mpManOpen">名冊查不到的人（例如外院講師）？手動輸入姓名與信箱</button></div>' : '') +
      (m.manOpen ? '<div class="mp-row" style="margin-top:8px"><input type="text" id="mp-mname" placeholder="姓名，例：王大明" value="' + e(m.mName) + '" style="max-width:180px">' +
        '<input type="email" id="mp-mmail" placeholder="信箱，例：name@example.org" value="' + e(m.mMail) + '"><button class="btn sm" data-act="mpManAdd">加入</button></div>' +
        '<div class="mp-hint">手動輸入的信箱只用在這次寄信，不會存進名冊；只能寄自訂通知。</div>' : '') +
      (ppl ? '<div class="mp-chips">' + ppl + '</div>' : '') +
      (full ? '<div class="mp-hint">已滿 10 位；人多請用群組。</div>' : '');
    // 12/21 分流：招生分頁只寄給還沒報名的人（＋指定人員）；學員報名分頁只寄給已報名的人（＋個別寄件）
    if (m.mode === 'recruit') return '<div class="mp-step"><h3><span class="no">1</span>寄給誰<span class="mp-sub">還沒報名的人；已報名的人會自動略過</span></h3>' +
      grpBox('unreg', '上課族群與名單', '已建置的名單與群組，可選多個；重複的人只算一次', unreg) +
      grpBox('people', '指定人員', '邀請特定的人報名，最多 10 位', people) + '</div>';
    return '<div class="mp-step"><h3><span class="no">1</span>寄給誰<span class="mp-sub">已報名的人；要招生請到「招生」分頁</span></h3>' +
      grpBox('reg', '已報名', '可複選；名單勾選的人也在這裡', reg) +
      grpBox('lect', '講師', '這門課的講師；感謝信每位講師只寄一次', '<div class="mp-row"><button class="mp-op' + (m.group === 'lect' ? ' on' : '') + '" data-act="mpLect" aria-pressed="' + (m.group === 'lect') + '">這門課的講師</button></div>') +
      grpBox('people', '個別寄件', '已報名的人或外部人員，最多 10 位', people) + '</div>';
  }
  function ngHtml(g) {
    return '<div class="mp-ng"><div class="mp-hint" style="margin:0 0 6px">新增群組：取名字，貼上員工代號（空白、逗號或換行隔開）。存好後之後寄信都能選。</div>' +
      '<input type="text" id="mp-ngn" maxlength="40" placeholder="群組名稱，例：113 年新進主治" value="' + e(g.name || '') + '">' +
      '<textarea id="mp-nge" placeholder="員工代號">' + e(g.emps || '') + '</textarea>' +
      (g.err ? '<div class="mp-err">' + e(g.err) + '</div>' : '') +
      '<div class="mp-row"><button class="btn sm primary" data-act="mpNgSave"' + (g.busy ? ' disabled' : '') + '>' + (g.busy ? '建立中…' : '建立群組並選用') + '</button><button class="btn sm" data-act="mpNgX">取消</button></div></div>';
  }
  function kindHtml() {
    var m = S.mp, remind = m.aud && m.aud.remind;
    var kord = m.mode === 'recruit' ? ['invite', 'notice'] : KORDER.filter(function (k) { return k !== 'invite'; });
    var cards = kord.map(function (k) {
      var why = kindOk(k), on = m.kind === k, t = k === 'invite' && remind ? '報名提醒' : k === 'preconfirm' && m.segs.length && m.segs.every(function (x) { return x === 'att_none'; }) ? '出席確認提醒' : KIND[k].t;
      return '<button class="mp-mc' + (on ? ' on' : '') + (why ? ' off' : '') + '" data-act="mpKind" data-v="' + k + '"' + (why ? ' aria-disabled="true" title="' + e(why) + '"' : '') + ' aria-pressed="' + on + '">' +
        '<b>' + e(t) + '</b><em>' + e(why || KIND[k].d) + '</em></button>';
    }).join('');
    var cfg = m.kind === 'reg_confirm' ? '<button class="lnk" data-act="mpCfg">設定這門課上課通知信的固定內容（配色、報到時間、課前準備、LINE 群組）</button>' : '';
    // 12/21：自動信的時間只看通知排程（排程表是時間的唯一來源）
    var auto = m.mode === 'recruit' ? '' : '<div class="mp-auto mp-auto1">這門課什麼時候會自動寄信 → <button class="lnk" data-act="mpGoSched">看通知排程</button>' +
      '<span class="muted">（報名成功、候補、轉正、取消這類「事情發生時」寄的信不在排程裡，照常自動寄）</span></div>';
    return '<div class="mp-step"><h3><span class="no">2</span>寄什麼<span class="mp-sub">依對象自動選好，可以改</span></h3><div class="mp-mail">' + cards + '</div>' + cfg + auto + '</div>';
  }
  // 招生信只在「報名中」可以寄（草稿可以先預覽、寄測試信）
  function recruitGate() {
    var c = course(); if (!c) return '';
    if (c.status === 'draft') return '課程還是草稿：開放報名後才能寄招生信（現在可以先預覽、寄測試信給自己）';
    if (c.status !== 'open') return '報名已截止或課程已開始，不能再寄招生信；下方保留寄信紀錄';
    if (c.reg_close_at && new Date(c.reg_close_at) < new Date()) return '已過報名截止時間，不能再寄招生信';
    return '';
  }
  /* ---------- ④ 排進通知排程（12/21）：時間以課程日期為準，名單在寄出那一刻才計算 ---------- */
  function sfBlank() { return { sched_id: '', anchor: 'before_start', offset_days: 3, at_time: '09:00', start_h: 48, fixed_at: '', mode: 'auto', title: '' }; }
  function sfOpt(v, t, cur) { return '<option value="' + e(v) + '"' + (String(v) === String(cur) ? ' selected' : '') + '>' + e(t) + '</option>'; }
  function sfWhy() {
    var m = S.mp;
    if (m.group !== 'reg' && m.group !== 'lect') return '通知排程只能寄給「已報名」的群組或講師（名單在寄出那一刻才計算）';
    if (m.segs.indexOf('picked') >= 0) return '「名單勾選的」是這一刻的名單，不能排進通知排程；請改選群組';
    if (m.group === 'reg' && !m.segs.length) return '先在 ① 選已報名的群組';
    if (!m.kind) return '在 ② 選要寄哪一種信';
    return '';
  }
  function sfHtml() {
    var m = S.mp, f = m.sf || (m.sf = sfBlank()), why = sfWhy();
    return '<div class="mp-sf">' + (window.wcpCal ? window.wcpCal.html(f, 'sf') : '') +
      '<div class="mp-row"><label class="mp-when"><input type="radio" name="mp-sfm" value="auto"' + (f.mode === 'auto' ? ' checked' : '') + '> 自動寄出</label>' +
        '<label class="mp-when"><input type="radio" name="mp-sfm" value="confirm"' + (f.mode === 'confirm' ? ' checked' : '') + '> 確認後寄出（時間到先提醒我，我看過再寄）</label></div>' +
      '<div class="mp-row"><input type="text" data-sf="title" maxlength="120" value="' + e(f.title) + '" placeholder="名稱（選填，顯示在通知排程的時間軸）"></div>' +
      '<div class="mp-row" style="margin-top:10px"><button class="btn" data-act="mpTest"' + (m.kind && m.pv && m.pv.html && !m.busy ? '' : ' disabled') + '>先寄測試信給我</button><span class="sp"></span>' +
        (f.sched_id ? '<button class="btn" data-act="mpSfX">取消編輯</button>' : '') +
        '<button class="btn primary mp-go" data-act="mpSfSave"' + (why || m.busy ? ' disabled' : '') + '>' + (f.sched_id ? '更新這一列排程' : '加入通知排程') + ' →</button></div>' +
      '<div class="mp-hint">' + e(why || '時間跟著上課日期走：改上課日期，這一列會自動跟著移動。寄給誰在寄出那一刻才計算。') + '</div></div>';
  }
  function sfPayload() {
    var m = S.mp, f = m.sf, p = { course_id: m.cid, sched_id: f.sched_id || null, anchor: f.anchor, mode: f.mode, title: String(f.title || '').trim() };
    if (f.anchor === 'before_start' || f.anchor === 'after_end') { p.offset_days = Number(f.offset_days) || 0; p.at_time = f.at_time || '09:00'; }
    if (f.anchor === 'prev_workday') p.at_time = f.at_time || '17:00';
    if (f.anchor === 'start') p.offset_min = -Math.round((Number(f.start_h) || 0) * 60);
    if (f.anchor === 'after_due') p.offset_min = 0;
    if (f.anchor === 'fixed') { if (!f.fixed_at) throw new Error('請選擇日期時間'); p.fixed_at = String(f.fixed_at).slice(0, 16) + ':00+08:00'; }
    p.mail = { kind: m.kind, group: m.group, segs: m.group === 'reg' ? m.segs.slice() : [], edit: cleanEdit() };
    return p;
  }
  function sfSave() {
    var m = S.mp, why = sfWhy(); if (why) { window.toast(why); return; }
    keepSubject();
    if (m.kind === 'notice' && !cleanEdit().subject) { window.showError({ message: '自訂通知請先填寫主旨' }); return; }
    var p; try { p = sfPayload(); } catch (er) { window.toast(er.message); return; }
    m.busy = true; rerender();
    rpc('admin_sched_save', { p: p }).then(function (r) {
      m.busy = false; m.sf = null; m.when = 'now'; m.edit = {};
      window.toast((p.sched_id ? '已更新排程：' : '已加入通知排程：') + String(r.at || '日期未定').replace(/^\d{4}-/, '').replace('-', '/'), 6000);
      var t = document.querySelector('[data-tab=sched]'); if (t) t.click(); else rerender();
    }, function (er) { m.busy = false; rerender(); window.showError(er); });
  }
  function sendHtml() {
    var m = S.mp, a = m.aud, n = a ? a.count : null, ready = m.group && m.kind && a && !a.error && n > 0 && m.pv && m.pv.html;
    var note = !m.group ? '先在 ① 選寄給誰' : !m.kind ? '在 ② 選要寄哪一種信' : a && a.error ? a.error : m.err ? m.err : !a ? '計算人數中…' : !n ? '這群人目前沒有可寄的對象' + (a.skipped && a.skipped.length ? '（' + a.skipped.length + ' 位被略過）' : '') : '';
    var rc = m.mode === 'recruit', gate = rc ? recruitGate() : '';
    if (gate) { ready = false; note = gate; }
    var radios = '<div class="mp-row"><label class="mp-when"><input type="radio" name="mp-when" value="now"' + (m.when === 'now' ? ' checked' : '') + '> 立即寄出</label>' +
      '<label class="mp-when"><input type="radio" name="mp-when" value="at"' + (m.when === 'at' ? ' checked' : '') + '> 指定時間寄一次</label>' +
      (rc ? '' : '<label class="mp-when"><input type="radio" name="mp-when" value="sched"' + (m.when === 'sched' ? ' checked' : '') + '> 排進通知排程</label>') +
      (m.when === 'at' ? '<input type="datetime-local" id="mp-at" value="' + e(m.at) + '" style="max-width:230px">' : '') + '</div>';
    var head = '<div class="mp-step" style="margin-bottom:0"><h3><span class="no">3</span>什麼時候寄' + (m.sf && m.sf.sched_id ? '<span class="mp-sub">正在編輯通知排程的一列</span>' : '') + '</h3>';
    if (m.when === 'sched') return head + radios + sfHtml() + '</div>';
    return head + radios +
      '<div class="mp-row" style="margin-top:10px"><button class="btn" data-act="mpTest"' + (m.kind && m.pv && m.pv.html && !m.busy ? '' : ' disabled') + '>先寄測試信給我</button><span class="sp"></span>' +
      '<button class="btn primary mp-go" data-act="mpAsk"' + (ready && !m.busy ? '' : ' disabled') + '>寄給 ' + (n === null || n === undefined ? '…' : num(n)) + ' 人 →</button></div>' +
      (note ? '<div class="mp-hint">' + e(note) + '</div>' : '<div class="mp-hint">按下後會先出現確認框：收件人 → 信件內容 → 最後確認，不會直接寄。' +
        (a && a.skipped && a.skipped.length ? ' 會略過 ' + a.skipped.length + ' 位（原因在確認框）。' : '') + '</div>') + '</div>';
  }
  function pvHtml() {
    var m = S.mp, p = m.pv, ed = m.edit || {};
    if (!m.kind) return '<div class="mp-pv"><div class="mp-pv-empty">選好對象與信件後，這裡會出現信件預覽，可以直接修改。</div></div>';
    var fields = (ed.fields || []).map(function (f, i) {
      return '<span class="mp-fd"><select data-fi="' + i + '" aria-label="欄位圖示">' + ICONS.map(function (ic) { return '<option' + (f.icon === ic ? ' selected' : '') + '>' + ic + '</option>'; }).join('') + '</select>' +
        e(f.label || '（新欄位）') + '<button data-act="mpFUp" data-v="' + i + '" aria-label="上移"' + (i ? '' : ' disabled') + '>↑</button><button data-act="mpFX" data-v="' + i + '" aria-label="刪除這個欄位">✕</button></span>';
    }).join('');
    var dirty = Object.keys(cleanEdit()).length > 0;
    return '<div class="mp-pv"><div class="mp-etool">✎ 點黃色虛線的文字可以直接改．改的內容<b>只用在這一次</b><span class="sp"></span>' +
      (dirty ? '<button class="lnk" data-act="mpReset">全部還原預設</button>' : '') + '</div>' +
      '<label class="mp-subj"><span>主旨</span><input type="text" id="mp-subject" maxlength="120" value="' + e(ed.subject !== undefined ? ed.subject : (p && p.subject) || '') + '"' + (m.kind === 'notice' ? ' placeholder="自訂通知請填主旨"' : '') + '></label>' +
      (!p ? '<div class="mp-pv-empty">預覽還沒載入<br><button class="btn sm" data-act="mpPvRetry" style="margin-top:10px">載入預覽</button></div>'
        : p.loading ? '<div class="mp-pv-empty">預覽載入中…' + (p.slow ? '<br><span class="mp-hint">已經等了 ' + Math.round((Date.now() - p.at) / 1000) + ' 秒，可能是網路或登入在更新</span><br><button class="btn sm" data-act="mpPvRetry" style="margin-top:10px">重新載入預覽</button>' : '') + '</div>' : p.err ? '<div class="mp-pv-empty"><div class="mp-err">預覽沒有載入：' + e(p.err) + '</div><button class="btn sm" data-act="mpPvRetry" style="margin-top:10px">重新載入預覽</button></div>'
        : '<iframe id="mp-frame" class="mp-frame" sandbox="allow-same-origin" title="信件預覽（可直接修改）" srcdoc="' + e(p.html) + '"></iframe>') +
      (m.kind === 'notice' && m.mode !== 'recruit' ? '<div class="mp-hint"><button class="btn sm" data-act="mpOsceTpl">套用範本：我的分組與動線</button>　內文裡的「【我的分組與動線連結】」會換成每位學員自己的連結（分組確定後才有）。</div>' : '') +
      '<div class="mp-fields">' + fields + ((ed.fields || []).length < 6 ? '<button class="mp-addf" data-act="mpFAdd">＋ 新增欄位</button>' : '') + '</div>' +
      '<div class="mp-hint">日期、地點、時數從課程設定帶入；每位收件人的按鈕連結由系統產生。</div></div>';
  }
  function logHtml() {
    var m = S.mp, L = m.log;
    if (!L) return '<div class="card mp-log"><h3>寄信紀錄</h3><div class="mp-hint">載入中…</div></div>';
    var kname = function (b) { return b.kind === 'invite' ? (b.remind ? '報名提醒' : '開課通知') : (KIND[b.kind] || { t: b.kind }).t; };
    var isRc = function (b) { return b.kind === 'invite' || ['unreg', 'todo', 'group'].indexOf(b.seg) >= 0; };
    var rows = (L.batches || []).filter(function (b) { return m.mode === 'recruit' ? isRc(b) : !isRc(b); }).map(function (b) {
      var st = b.state === 'cancelled' ? '<span class="mp-pill">已取消</span>' : b.state === 'paused' ? '<span class="mp-pill w">已暫停</span>'
        : b.waiting ? '<span class="mp-pill w">寄送中 ' + num(b.sent) + '/' + num(b.total) + '</span>' : '<span class="mp-pill ok">已寄出 ' + num(b.sent) + '</span>';
      var act = b.state === 'active' && b.waiting ? '<button class="lnk" data-act="mpBatch" data-v="' + b.batch_id + ':pause">暫停</button>'
        : b.state === 'paused' ? '<button class="lnk" data-act="mpBatch" data-v="' + b.batch_id + ':resume">繼續</button>　<button class="lnk" data-act="mpBatch" data-v="' + b.batch_id + ':cancel">取消剩下的</button>' : '';
      return '<tr><td class="nw">' + e(String(b.start_at || b.created_at).replace('T', ' ').slice(5, 16).replace('-', '/')) + '</td><td>' + e(b.seg_label || '') + '</td><td>' + e(kname(b)) +
        (b.subject ? '<div class="small muted">' + e(b.subject) + '</div>' : '') + '</td><td class="nw">' + num(b.total) + '</td><td class="nw">' + st +
        (b.failed ? ' <span class="mp-pill r">失敗 ' + num(b.failed) + '</span>' : '') + (b.skipped ? ' <span class="small muted">略過 ' + num(b.skipped) + '</span>' : '') + '</td><td class="nw">' + act + '</td></tr>';
    }).join('');
    var auto = m.mode === 'recruit' ? (L.auto || []).filter(function (x) { return x.kind === 'invite'; }) : (L.auto || []).filter(function (x) { return x.kind !== 'invite'; });
    var autoRows = auto.map(function (x) {
      return '<tr><td class="nw">' + e(x.day.slice(5).replace('-', '/')) + '</td><td>系統自動</td><td>' + e(x.label) + '</td><td class="nw">' + num(x.total) + '</td><td class="nw">' +
        (x.waiting ? '<span class="mp-pill w">待寄 ' + num(x.waiting) + '</span> ' : '') + '<span class="mp-pill ok">已寄出 ' + num(x.sent) + '</span>' + (x.failed ? ' <span class="mp-pill r">失敗 ' + num(x.failed) + '</span>' : '') + '</td><td></td></tr>';
    }).join('');
    return '<div class="card mp-log"><div class="mp-row"><h3 style="margin:0">寄信紀錄</h3><span class="mp-sub">你寄的每一批；寄送中可以暫停</span><span class="sp"></span>' +
      (auto.length ? '<button class="lnk" data-act="mpAuto">' + (m.showAuto ? '收起系統自動寄的信' : '也顯示系統自動寄的信（' + auto.length + '）') + '</button>' : '') + '</div>' +
      (rows || (m.showAuto && autoRows) ? '<div class="table-wrap"><table class="mp-t"><thead><tr><th>時間</th><th>寄給</th><th>信件</th><th>人數</th><th>狀態</th><th></th></tr></thead><tbody>' +
        rows + (m.showAuto ? autoRows : '') + '</tbody></table></div>' : '<div class="mp-hint">還沒有從這裡寄過信。</div>') + '</div>';
  }
  window.wcpMailPage = function (mode) {
    S.mpMode = mode === 'recruit' ? 'recruit' : 'reg';
    var m = M(); if (!m) return '';
    var cfg = m.cfg && S.rcf && S.rcf.edit ? '<div class="mp-cfg"><div class="mp-row"><b>上課通知信的固定內容</b><span class="mp-sub">存起來以後，每次寄上課通知信都會用</span></div>' + window.noticeCard([]) + '</div>' : '';
    return '<div class="mp"><div class="card mp-l">' + whoHtml() + kindHtml() + sendHtml() + '</div>' + pvHtml() + '</div>' + cfg + logHtml();
  };

  /* ---------- 預覽裡直接修改 ---------- */
  function bindFrame() {
    var f = document.getElementById('mp-frame'); if (!f) return;
    var hook = function () {
      var doc = f.contentDocument; if (!doc || !doc.body) return;
      var m = S.mp, ed = m.edit;
      [].forEach.call(doc.querySelectorAll('[data-edit]'), function (el) {
        var k = el.getAttribute('data-edit');
        try { el.setAttribute('contenteditable', 'plaintext-only'); if (el.contentEditable !== 'plaintext-only') el.setAttribute('contenteditable', 'true'); } catch (x) { el.setAttribute('contenteditable', 'true'); }
        var fm = k.match(/^f(\d+)([lt])$/);
        // 重新繪製後，把已經改過的文字放回去
        if (fm) { var fd = (ed.fields || [])[+fm[1]]; if (fd) el.innerText = fm[2] === 'l' ? fd.label || '' : fd.text || ''; }
        else if (ed[k] !== undefined) el.innerText = ed[k];
        el.addEventListener('input', function () {
          var v = el.innerText.replace(/ /g, ' ');
          if (fm) { var x = ed.fields[+fm[1]]; if (x) { if (fm[2] === 'l') x.label = v.trim(); else x.text = v.trim(); } }
          else ed[k] = k === 'notes' ? v.split('\n').map(function (s) { return s.replace(/^[•・\-]\s*/, ''); }).join('\n') : v;
          var t = document.querySelector('.mp-etool .lnk'); if (!t) { var tool = document.querySelector('.mp-etool'); if (tool) tool.insertAdjacentHTML('beforeend', '<button class="lnk" data-act="mpReset">全部還原預設</button>'); }
          size();
        });
      });
      doc.addEventListener('click', function (ev) { var a = ev.target.closest && ev.target.closest('a'); if (a) ev.preventDefault(); });
      size();
    };
    var size = function () { try { f.style.height = Math.min(1600, f.contentDocument.documentElement.scrollHeight + 4) + 'px'; } catch (x) { /* 略過 */ } };
    if (f.contentDocument && f.contentDocument.readyState === 'complete' && f.contentDocument.body && f.contentDocument.body.childNodes.length) hook();
    f.addEventListener('load', hook);
  }
  function bindInputs() {
    var m = S.mp; if (!m) return;
    var sj = document.getElementById('mp-subject'); if (sj) sj.oninput = function () { m.edit.subject = sj.value; };
    var at = document.getElementById('mp-at'); if (at) at.onchange = function () { m.at = at.value; };
    var q = document.getElementById('mp-q'); if (q) q.onkeydown = function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); find(); } };
    if (q) q.oninput = function () { m.q = q.value; };
    var mn = document.getElementById('mp-mname'), mm = document.getElementById('mp-mmail');
    if (mn) mn.oninput = function () { m.mName = mn.value; }; if (mm) mm.oninput = function () { m.mMail = mm.value; };
    [].forEach.call(document.querySelectorAll('input[name=mp-when]'), function (r) { r.onchange = function () { m.when = r.value; rerender(); }; });
    [].forEach.call(document.querySelectorAll('input[name=mp-sfm]'), function (r) { r.onchange = function () { m.sf.mode = r.value; }; });
    [].forEach.call(document.querySelectorAll('[data-sf]'), function (x) {
      var k = x.getAttribute('data-sf');
      x.oninput = function () { m.sf[k] = x.value; };
      x.onchange = function () { m.sf[k] = x.value; if (k === 'anchor') { if (x.value === 'prev_workday') m.sf.at_time = '17:00'; rerender(); } };
    });
    [].forEach.call(document.querySelectorAll('.mp-fd select'), function (s) { s.onchange = function () { m.edit.fields[+s.getAttribute('data-fi')].icon = s.value; loadPv(); }; });
    var sel = document.getElementById('mp-list');
    if (sel) sel.onchange = function () {
      var v = sel.value; if (!v) return;
      if (v === '@new') { m.ng = { name: '', emps: '' }; setGroup('unreg'); rerender(); var n = document.getElementById('mp-ngn'); if (n) n.focus(); return; }
      if (v === '@todo') m.todo = true; else if (v.indexOf('L:') === 0 && m.lists.indexOf(v.slice(2)) < 0) m.lists.push(v.slice(2));
      setGroup('unreg'); autoPick(); refresh();
    };
  }
  function setGroup(g) {
    var m = S.mp;
    if (m.group !== g) {
      if (g !== 'unreg') { m.todo = false; m.lists = []; m.ng = null; }
      if (g !== 'reg') m.segs = [];
      if (g !== 'people') { m.emps = []; m.manual = []; m.hits = null; m.manOpen = false; }
      m.group = g;
      if (m.kind && kindOk(m.kind) !== '') { m.kind = ''; m.edit = {}; }
    }
  }
  // 對象變了：信件還是系統選的（或不相符）就跟著換成建議的那一種
  function autoPick() {
    var m = S.mp;
    if (!m.group) { m.kind = ''; m.edit = {}; return; }
    if (!m.kind || m.autoKind !== false || kindOk(m.kind) !== '') {
      var k = suggest(); if (k !== m.kind) { m.kind = k; m.edit = {}; } m.autoKind = true;
    }
  }
  function find() {
    var m = S.mp, q = (document.getElementById('mp-q') || {}).value || m.q; m.q = q.trim();
    if (!m.q) return;
    rpc('admin_staff_search', { p_course: m.cid, p_q: m.q }).then(function (r) { if (S.mp === m) { m.hits = r || []; rerender(); var x = document.getElementById('mp-q'); if (x) x.focus(); } }, window.showError);
  }
  function ngSave() {
    var m = S.mp, g = m.ng; if (!g) return;
    g.name = (document.getElementById('mp-ngn') || {}).value || ''; g.emps = (document.getElementById('mp-nge') || {}).value || '';
    var name = g.name.trim(), ids = g.emps.split(/[\s,，、;；]+/).map(function (x) { return x.trim(); }).filter(Boolean);
    if (!name) { g.err = '請填群組名稱'; rerender(); return; }
    if (!ids.length) { g.err = '請貼上員工代號'; rerender(); return; }
    if ((S.scrLists || []).some(function (l) { return l.name === name; })) { g.err = '已經有同名的群組，請換個名字或直接在選單選它'; rerender(); return; }
    g.busy = true; g.err = ''; rerender();
    rpc('admin_lg_screen_list_import', { p_name: name, p_rows: ids.map(function (x) { return { emp_id: x, name: '' }; }), p_replace: false }).then(function (x) {
      return rpc('admin_lg_screen_lists').then(function (l) {
        S.scrLists = l || []; m.ng = null; if (m.lists.indexOf(x.name || name) < 0) m.lists.push(x.name || name);
        window.toast('已建立群組「' + (x.name || name) + '」' + x.rows + ' 人' + (x.skipped ? '，略過 ' + x.skipped + ' 筆格式不對的代號' : ''), 5000);
        setGroup('unreg'); autoPick(); refresh();
      });
    }, function (er) { g.busy = false; g.err = (er && er.message) || '建立失敗'; rerender(); });
  }

  // 自動寄的信：預覽（只能看）
  function autoPv(k) {
    var m = S.mp, ov = document.getElementById('mp-apv');
    var name = (AUTO.filter(function (x) { return x[0] === k; })[0] || [])[1] || '';
    if (!ov) { ov = document.createElement('div'); ov.id = 'mp-apv'; ov.className = 'mp-ov'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); document.body.appendChild(ov); }
    var draw = function (h) { ov.innerHTML = '<div class="mp-box" style="width:min(680px,100%)"><div class="mp-row"><h2 style="margin:0;font-size:18px">' + e(name) + '（系統自動寄）</h2><span class="sp"></span><button class="mp-x" data-act="mpAutoX" aria-label="關閉">✕</button></div>' + h + '</div>'; };
    draw('<div class="mp-hint">預覽載入中…</div>');
    A.mailFn({ action: 'compose_preview', course_id: m.cid, kind: k, editable: false }).then(function (r) {
      draw('<div class="mp-hint" style="margin:6px 0 8px">主旨：' + e(r.subject) + '　（姓名以 ○○○ 代替，示範資料）</div><iframe class="mp-mini" style="height:70vh" sandbox="" title="' + e(name) + '預覽" srcdoc="' + e(r.html) + '"></iframe>');
    }, function (er) { draw('<div class="mp-err">' + e((er && er.message) || '預覽載入失敗') + '</div>'); });
    var x = ov.querySelector('[data-act=mpAutoX]'); if (x) x.focus();
  }
  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') { var ov = document.getElementById('mp-apv'); if (ov) ov.remove(); } });

  /* ---------- 確認框 ---------- */
  function keepSubject() {  // 主旨沒有改，就用預覽上顯示的預設主旨
    var m = S.mp; if (m.kind === 'notice' && !String(m.edit.subject || '').trim() && m.pv && m.pv.subject) m.edit.subject = m.pv.subject;
  }
  function askOpen() {
    keepSubject();
    var m = S.mp, p = payload();
    m.ask = { loading: true, ex: {}, all: false, pv: null };
    if (m.when === 'at') {
      if (!m.at) { window.showError({ message: '請選擇寄送時間' }); m.ask = null; return; }
      p.at = new Date(m.at).toISOString();
    }
    if (m.kind === 'notice' && !(cleanEdit().subject)) { window.showError({ message: '自訂通知請先填寫主旨' }); m.ask = null; return; }
    m.ask.p = p; askDraw();
    rpc('admin_mail_audience', { p: p }).then(function (a) {
      if (!m.ask) return;
      m.ask.loading = false; m.ask.a = a; askDraw();
      var first = (a.people || [])[0];
      A.mailFn({ action: 'compose_preview', course_id: m.cid, kind: m.kind, edit: cleanEdit(), editable: false, name: first ? first.name : '○○○', noReg: m.group !== 'reg',
                 remind: m.kind === 'preconfirm' && m.segs.length > 0 && m.segs.every(function (x) { return x === 'att_none'; }) })
        .then(function (r) { if (m.ask) { m.ask.pv = r; askDraw(); } }, function () { /* 略過 */ });
    }, function (er) { m.ask = null; askDraw(); window.showError(er); });
  }
  function askDraw() {
    var m = S.mp, w = m && m.ask, box = document.getElementById('mp-ask');
    if (!w) { if (box) box.remove(); document.removeEventListener('keydown', escKey); return; }
    if (!box) { box = document.createElement('div'); box.id = 'mp-ask'; box.className = 'mp-ov'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); document.body.appendChild(box); document.addEventListener('keydown', escKey); }
    var a = w.a, ppl = a ? a.people || [] : [], on = ppl.filter(function (x) { return !w.ex[x.key]; });
    var kt = KIND[m.kind].t;
    var list = ppl.slice(0, w.all ? 3000 : 40).map(function (x) {
      return '<label class="mp-li"><input type="checkbox" data-k="' + e(x.key) + '"' + (w.ex[x.key] ? '' : ' checked') + '><span><b>' + e(x.name || x.email) + '</b> ' + e(x.emp_id || x.email) + '　<span class="muted">' + e(x.unit || '') + '</span></span></label>';
    }).join('') + (ppl.length > 40 && !w.all ? '<button class="lnk" data-act="mpAskAll">展開全部 ' + num(ppl.length) + ' 位</button>' : '');
    var skip = a && a.skipped && a.skipped.length ? '<div class="mp-warn"><b>略過 ' + a.skipped.length + ' 位：</b>' + a.skipped.slice(0, 20).map(function (x) { return e((x.name || x.emp_id) + '（' + x.reason + '）'); }).join('、') + (a.skipped.length > 20 ? ' 等' : '') + '</div>' : '';
    var recent = a && a.recent ? '<div class="mp-warn">其中 ' + a.recent + ' 位在 24 小時內已收過同一種信</div>' : '';
    var when = m.when === 'at' && m.at ? '排定 ' + e(m.at.replace('T', ' ')) + ' 開始寄' : '立即寄出，約 ' + Math.max(1, Math.ceil(on.length / 20)) + ' 分鐘寄完';
    var subj = w.pv ? w.pv.subject : '';
    var ed = cleanEdit(), nEd = Object.keys(ed).length;
    box.innerHTML = '<div class="mp-box"><div class="mp-row"><h2 id="mp-ask-t" style="margin:0;font-size:18px">寄出' + e(kt) + '給 ' + num(on.length) + ' 人？</h2><span class="sp"></span><button class="mp-x" data-act="mpAskX" aria-label="關閉">✕</button></div>' +
      '<div class="mp-steps"><div class="dn">① 收件人</div><div class="dn">② 信件內容</div><div class="on">③ 最後確認</div></div>' +
      (w.loading ? '<div class="mp-hint">整理收件人中…</div>' : '<div class="mp-cols">' +
        '<div class="mp-col"><h4>① 收件人（' + num(ppl.length) + ' 位，可取消勾選）</h4><div class="mp-lis">' + (list || '<div class="mp-hint">沒有可寄的人</div>') + '</div>' + skip + recent + '</div>' +
        '<div class="mp-col"><h4>② 信件內容</h4><div class="mp-hint" style="margin:0 0 6px">第 1 位收件人實際收到的樣子' + (nEd ? '；這次修改了 ' + nEd + ' 處，只用在這一次' : '') + '</div>' +
          (w.pv ? '<iframe class="mp-mini" sandbox="" title="第一位收件人收到的信" srcdoc="' + e(w.pv.html) + '"></iframe>' : '<div class="mp-hint">預覽載入中…</div>') + '</div>' +
        '<div class="mp-col"><h4>③ 最後確認</h4><div class="mp-sum">寄出：<b>' + num(on.length) + ' 封</b>' + (ppl.length - on.length ? '（取消勾選 ' + (ppl.length - on.length) + ' 位）' : '') +
          '<br>時間：<b>' + when + '</b><br>寄給：<b>' + e(label()) + '</b><br>信件：<b>' + e(kt) + '</b>' + (subj ? '<br>主旨：' + e(subj) : '') + '</div>' +
          '<div class="mp-row" style="margin-top:16px"><button class="btn" data-act="mpAskX">← 返回修改</button><span class="sp"></span>' +
          '<button class="btn primary" data-act="mpSend"' + (on.length && !w.busy ? '' : ' disabled') + '>' + (w.busy ? '排入中…' : '確認寄出 ' + num(on.length) + ' 封') + '</button></div>' +
          '<div class="mp-hint">寄出後可在下方「寄信紀錄」看進度、暫停。</div></div></div>') + '</div>';
    box.setAttribute('aria-labelledby', 'mp-ask-t');
    [].forEach.call(box.querySelectorAll('input[data-k]'), function (c) { c.onchange = function () { if (c.checked) delete w.ex[c.getAttribute('data-k')]; else w.ex[c.getAttribute('data-k')] = 1; askDraw(); }; });
    var go = box.querySelector('[data-act=mpSend]'); if (go && !w.focused) { w.focused = true; go.focus(); }
  }
  function escKey(ev) { if (ev.key === 'Escape' && S.mp && S.mp.ask && !S.mp.ask.busy) { S.mp.ask = null; askDraw(); } }
  function askSend() {
    var m = S.mp, w = m.ask; if (!w || w.busy) return;
    var p = Object.assign({}, w.p, { exclude: Object.keys(w.ex) });
    w.busy = true; askDraw();
    rpc('admin_mail_send', { p: p }).then(function (r) {
      m.ask = null; askDraw();
      window.toast((KIND[m.kind].t) + '已排入 ' + num(r.count) + ' 封' + (m.when === 'at' ? '，會在指定時間開始寄' : '，約 ' + r.minutes + ' 分鐘寄完'), 6000);
      m.edit = {}; m.when = 'now'; m.at = ''; loadLog(); refresh();
    }, function (er) { w.busy = false; askDraw(); window.showError(er); });
  }
  function sendTest() {
    var m = S.mp; if (m.busy) return;
    keepSubject();
    if (m.kind === 'notice' && !cleanEdit().subject) { window.showError({ message: '自訂通知請先填寫主旨' }); return; }
    m.busy = true; rerender();
    rpc('admin_mail_send', { p: Object.assign(payload(), { test: true }) }).then(function (r) {
      m.busy = false; rerender();
      window.toast('測試信已排入，寄到 ' + r.to + (r.cc ? '、' + r.cc.split(',').join('、') : '') + '（約 1 分鐘內收到）', 6000);
    }, function (er) { m.busy = false; rerender(); window.showError(er); });
  }

  /* ---------- 點擊 ---------- */
  function goMail(pre) {
    if (pre && pre.group === 'unreg') {  // 招生信 → 招生分頁
      S.mpPre = pre; var tr = document.querySelector('[data-tab=recruit]'); if (tr) { tr.click(); return; }
    }
    S.mpPre = pre || null; S.regArea = 'mail'; S.regEdit = null; S.regImport = null;
    if (S.tab !== 'reg') { var t = document.querySelector('[data-tab=reg]'); if (t) { t.click(); setTimeout(top, 60); return; } }
    window.renderCourse(); top();
  }
  window.wcpGoMail = goMail;
  // 講師資訊的「寄感謝信」改走寄信頁（同一個入口：可預覽、修改內容、排進通知排程）
  window.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-act="sendThanks"]'); if (!b) return;
    ev.preventDefault(); ev.stopPropagation(); goMail({ group: 'lect', kind: 'thanks' });
  }, true);
  function top() { var el = document.querySelector('.ra2'); if (el) el.scrollIntoView({ block: 'start', behavior: 'smooth' }); }
  var SEGMAP = { registered: ['registered', 'reg_confirm'], waitlisted: ['waitlisted', 'notice'], att_yes: ['att_yes', 'notice'], att_none: ['att_none', 'preconfirm'],
                 att_unsent: ['att_unsent', 'preconfirm'], prereq: ['prereq', 'notice'], att_no: ['att_no', 'notice'], survey_todo: ['survey_todo', 'survey_nag'], failed: ['failed', 'notice'] };
  window.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-act]'); if (!b) return;
    var act = b.getAttribute('data-act'), v = b.getAttribute('data-v') || '';
    // 其他入口：帶到寄信頁，對象與信件先選好
    if (S.view === 'course' && S.detail) {
      var cid = S.detail.course.course_id;
      if (act === 'ncWrite' && (!b.getAttribute('data-c') || b.getAttribute('data-c') === cid)) {
        var sg = b.getAttribute('data-s') || 'todo';
        ev.preventDefault(); ev.stopImmediatePropagation();
        if (sg === 'todo' || sg === 'group') goMail({ group: 'unreg', todo: sg === 'todo', kind: 'invite' });
        else if (SEGMAP[sg]) goMail({ group: 'reg', segs: [SEGMAP[sg][0]], kind: SEGMAP[sg][1] });
        else goMail(null);
        return;
      }
      if (act === 'ntJump') { S.mpPre = { group: 'reg', segs: ['picked'], kind: 'reg_confirm' }; return; }  // 名單「寄信給勾選的人」（之後由分區切換）
      if (act === 'pcwAsk' && v === 'send') { ev.preventDefault(); ev.stopImmediatePropagation(); goMail({ group: 'reg', segs: ['att_unsent'], kind: 'preconfirm' }); return; }
    }
    // 首頁、課程列表上某門課的「寄開課通知／寫通知」：打開那門課的寄信頁
    if (act === 'ncWrite' && S.view !== 'course' && b.getAttribute('data-c') && window.openCourse) {
      var tc = b.getAttribute('data-c'), ts = b.getAttribute('data-s') || 'todo';
      ev.preventDefault(); ev.stopImmediatePropagation();
      window.openCourse(tc);
      var tries = 0, wait = setInterval(function () {
        if (S.view === 'course' && S.detail && S.detail.course.course_id === tc && S.regs) {
          clearInterval(wait);
          goMail(ts === 'todo' || ts === 'group' ? { group: 'unreg', todo: true, kind: 'invite' } : SEGMAP[ts] ? { group: 'reg', segs: [SEGMAP[ts][0]], kind: SEGMAP[ts][1] } : null);
        } else if (++tries > 60) clearInterval(wait);
      }, 150);
      return;
    }
    if (act.indexOf('mp') !== 0) return;
    var m = S.mp; if (!m) return;
    ev.preventDefault(); ev.stopImmediatePropagation();
    switch (act) {
      case 'mpClear': setGroup(''); m.group = ''; autoPick(); refresh(); break;
      case 'mpUnList': if (v === '@todo') m.todo = false; else m.lists = m.lists.filter(function (x) { return x !== v; }); if (!m.todo && !m.lists.length) m.group = ''; autoPick(); refresh(); break;
      case 'mpLect': setGroup(m.group === 'lect' ? '' : 'lect'); autoPick(); refresh(); break;
      case 'mpSeg': {
        setGroup('reg');
        var i = m.segs.indexOf(v); if (i >= 0) m.segs.splice(i, 1); else m.segs.push(v);
        if (!m.segs.length) m.group = '';
        autoPick(); refresh(); break;
      }
      case 'mpKind': if (kindOk(v)) return; if (m.kind !== v) { m.kind = v; m.edit = {}; m.autoKind = false; refresh(); } break;
      case 'mpFind': find(); break;
      case 'mpPick': {
        var h = (m.hits || [])[+v]; if (!h) return;
        if (m.emps.length + m.manual.length >= 10) { window.showError({ message: '個別寄件一次最多 10 位' }); return; }
        if (!m.emps.some(function (x) { return x.emp_id === h.emp_id; })) m.emps.push(h);
        m.hits = null; m.q = ''; setGroup('people'); autoPick(); refresh(); setTimeout(function () { var x = document.getElementById('mp-q'); if (x) x.focus(); }, 30); break;
      }
      case 'mpManOpen': m.manOpen = true; m.hits = null; setGroup('people'); rerender(); break;
      case 'mpManAdd': {
        var nm = (m.mName || '').trim(), em = (m.mMail || '').trim().toLowerCase();
        if (!nm || !/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(em)) { window.showError({ message: '請填姓名與正確的信箱' }); return; }
        if (m.emps.length + m.manual.length >= 10) { window.showError({ message: '個別寄件一次最多 10 位' }); return; }
        m.manual.push({ name: nm, email: em }); m.mName = ''; m.mMail = ''; setGroup('people'); if (m.kind !== 'notice') { m.kind = 'notice'; m.edit = {}; m.autoKind = false; } refresh(); break;
      }
      case 'mpUnEmp': m.emps.splice(+v, 1); if (!m.emps.length && !m.manual.length) m.group = ''; autoPick(); refresh(); break;
      case 'mpUnMan': m.manual.splice(+v, 1); if (!m.emps.length && !m.manual.length) m.group = ''; autoPick(); refresh(); break;
      case 'mpNgSave': ngSave(); break;
      case 'mpNgX': m.ng = null; rerender(); break;
      case 'mpFAdd': m.edit.fields = (m.edit.fields || []).concat([{ icon: '📌', label: '新欄位', text: '請在預覽裡修改這一行' }]); loadPv(); break;
      case 'mpFX': m.edit.fields.splice(+v, 1); loadPv(); break;
      case 'mpFUp': { var f = m.edit.fields, j = +v; if (j > 0) { var t = f[j - 1]; f[j - 1] = f[j]; f[j] = t; } loadPv(); break; }
      case 'mpReset': m.edit = {}; loadPv(); break;
      case 'mpOsceTpl':
        m.edit = { subject: '我的分組與動線', nbody: '您好，臨床教練工作坊的分組已經確定。\n請點下面的連結（或上課當天掃識別證上的 QR code），查看您的組別、兩站診間、各輪角色與當日動線：\n【我的分組與動線連結】\n\n演練時請用這個頁面填寫觀察者記錄表；建議用手機鍵盤上的麥克風說話輸入。' };
        loadPv(); break;
      case 'mpPvRetry': loadPv(); if (!m.aud) refresh(); break;
      case 'mpTest': sendTest(); break;
      case 'mpAsk': askOpen(); break;
      case 'mpSfSave': sfSave(); break;
      case 'mpSfX': m.sf = null; m.when = 'now'; m.edit = {}; { var tb = document.querySelector('[data-tab=sched]'); if (tb) tb.click(); else rerender(); } break;
      case 'mpAskX': m.ask = null; askDraw(); break;
      case 'mpAskAll': m.ask.all = true; askDraw(); break;
      case 'mpSend': askSend(); break;
      case 'mpAuto': m.showAuto = !m.showAuto; rerender(); break;
      case 'mpAutoList': m.autoOpen = !m.autoOpen; rerender(); break;
      case 'mpGoSched': { var tg = document.querySelector('[data-tab=sched]'); if (tg) tg.click(); break; }
      case 'mpAutoPv': autoPv(v); break;
      case 'mpAutoX': { var ov = document.getElementById('mp-apv'); if (ov) ov.remove(); break; }
      case 'mpBatch': {
        var pr = v.split(':');
        rpc('admin_nc_batch', { p_batch: +pr[0], p_action: pr[1] }).then(function (r) {
          window.toast(pr[1] === 'pause' ? '已暫停，剩下的信不會寄出' : pr[1] === 'resume' ? '已繼續寄送' : '已取消剩下的 ' + r.skipped + ' 封'); loadLog();
        }, window.showError);
        break;
      }
      case 'mpCfg': {  // 打開上課通知信的固定內容設定（原本的編輯器）
        m.cfg = true; var ns = window.noticeState && window.noticeState(); if (ns) ns.ex = '2';
        var bt = document.createElement('button'); bt.setAttribute('data-act', 'rcfEdit'); bt.hidden = true;
        rerender(); setTimeout(function () { document.body.appendChild(bt); bt.click(); bt.remove(); setTimeout(function () { var c = document.querySelector('.mp-cfg'); if (c) c.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, 400); }, 30);
        break;
      }
    }
  }, true);
  // 固定內容存好或取消後，重新載入預覽
  document.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-act=rcfSave],[data-act=rcfCancel],[data-act=rcfReset]'); if (!b || !S.mp || !S.mp.cfg) return;
    setTimeout(function () { if (S.rcf && !S.rcf.edit) { S.mp.cfg = false; loadPv(); } }, 1500);
  });

  var renderCourse0 = window.renderCourse;
  window.renderCourse = function () {
    renderCourse0.apply(this, arguments);
    if (S.view === 'course' && S.tab === 'reg' && S.regArea === 'mail' && S.mp) { bindFrame(); bindInputs(); }
  };
  window.wcpMailBind = function () { if (S.mp) { bindFrame(); bindInputs(); } 
  };
  var openCourse0 = window.openCourse;
  window.openCourse = function () { if (S.mp && S.mp.ask) { S.mp.ask = null; askDraw(); } S.mp = null; return openCourse0.apply(this, arguments); };

  var css = document.createElement('style');
  css.textContent =
    '.mp{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,560px);gap:16px;align-items:start;margin-bottom:12px}@media(max-width:1100px){.mp{grid-template-columns:1fr}}' +
    '.mp-sf{display:flex;flex-direction:column;gap:8px;margin-top:8px;background:#eeeaf4;border-radius:12px;padding:10px 12px}.mp-sf input[type=text]{flex:1;min-width:220px}' +
    '.mp-auto1{font-size:14px;margin-top:10px;display:flex;gap:6px;flex-wrap:wrap;align-items:baseline}' +
    '.mp .card{margin:0}.mp-l{padding:20px 22px}.mp-step{margin-bottom:22px}.mp-step h3{display:flex;align-items:center;gap:8px;margin:0 0 10px;font-size:16px}' +
    '.mp-step .no{width:24px;height:24px;border-radius:50%;background:#a65a2a;color:#fff;display:inline-grid;place-items:center;font-size:13px}' +
    '.mp-sub{font-weight:400;font-size:13px;color:#7a6e62}.mp .sp,.mp-row .sp,.mp-box .sp{flex:1}' +
    '.mp-grp{border:1px solid var(--line);border-radius:16px;padding:12px 14px;margin-bottom:10px;transition:opacity .15s}.mp-grp.on{border-color:#a65a2a;background:#fbf6f1}.mp-grp.dim{opacity:.55}' +
    '.mp-gh{display:flex;align-items:center;gap:8px;margin-bottom:8px;flex-wrap:wrap}.mp-gh b{font-size:14px}.mp-gh span{font-size:12px;color:#7a6e62}' +
    '.mp-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.mp-row input[type=text],.mp-row input[type=email],.mp-row select{flex:1;min-width:200px}' +
    '.mp-ops{display:flex;flex-wrap:wrap;gap:8px}.mp-op{border:1px solid var(--line);border-radius:999px;padding:7px 14px;background:#fff;font:inherit;font-size:14px;cursor:pointer;color:#201b16}' +
    '.mp-op small{color:#7a6e62;margin-left:2px}.mp-op.on{border-color:#a65a2a;background:#f6e9df;color:#7a3f1a;font-weight:700;box-shadow:0 0 0 2px rgba(166,90,42,.15)}.mp-op:focus-visible,.mp-mc:focus-visible{outline:3px solid #a65a2a;outline-offset:1px}' +
    '.mp-chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}.mp-ch{display:inline-flex;align-items:center;gap:6px;border-radius:999px;padding:4px 6px 4px 12px;background:#f6e9df;color:#7a3f1a;font-size:13px}' +
    '.mp-ch small{opacity:.85}.mp-ch button{border:0;background:rgba(0,0,0,.07);border-radius:50%;width:22px;height:22px;cursor:pointer;color:inherit}' +
    '.mp-ch.w{background:#fff6e0;color:#7a4a00}.mp-ch.r{background:#fdeeee;color:#a33a3a}.mp-ch.b{background:#eef2fb;color:#1d3f7a}' +
    '.mp-dd{border:1px solid var(--line);border-radius:12px;background:#fff;box-shadow:0 8px 20px rgba(0,0,0,.08);margin-top:6px;overflow:hidden}' +
    '.mp-dd button{display:block;width:100%;text-align:left;border:0;border-bottom:1px solid #f2ece4;background:#fff;padding:8px 12px;font:inherit;font-size:13px;cursor:pointer}.mp-dd button:hover,.mp-dd button:focus{background:#f6e9df}' +
    '.mp-dd button:last-child{border:0;color:#0c447c}.mp-dd-n{padding:8px 12px;font-size:13px;color:#7a6e62}' +
    '.mp-ng{margin-top:8px;background:#fbf6ee;border-radius:12px;padding:10px 12px}.mp-ng input,.mp-ng textarea{width:100%;margin-bottom:8px}.mp-ng textarea{min-height:70px}' +
    '.mp-mail{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}@media(max-width:700px){.mp-mail{grid-template-columns:1fr 1fr}}' +
    '.mp-mc{border:1px solid var(--line);border-radius:14px;padding:10px 12px;background:#fff;text-align:left;font:inherit;cursor:pointer;color:#201b16}.mp-mc b{display:block;font-size:14px}.mp-mc em{display:block;font-style:normal;font-size:12px;color:#7a6e62;margin-top:2px}' +
    '.mp-mc.on{border-color:#a65a2a;background:#f6e9df;box-shadow:0 0 0 2px rgba(166,90,42,.15)}.mp-mc.on b:before{content:"● ";color:#a65a2a}.mp-mc.off{background:#f6f2ec;color:#b3a898;cursor:not-allowed}.mp-mc.off em{color:#b3a898}' +
    '.mp-hint{font-size:13px;color:#7a6e62;margin-top:8px;line-height:1.6}.mp-err{color:#a33a3a;font-size:13px}.mp-when{display:inline-flex;gap:6px;align-items:center;font-size:14px;margin-right:8px}' +
    '.mp-go{padding:11px 24px}.lnk{border:0;background:none;color:#0c447c;text-decoration:underline;cursor:pointer;font:inherit;font-size:13px;padding:0}' +
    '.mp-pv{background:#f4efe7;border-radius:22px;padding:14px;position:sticky;top:12px}.mp-pv-empty{padding:40px 16px;text-align:center;color:#7a6e62;font-size:14px}' +
    '.mp-etool{display:flex;gap:6px;align-items:center;font-size:12px;color:#7a4a00;background:#fff6e0;border-radius:10px;padding:6px 10px;margin-bottom:8px}' +
    '.mp-subj{display:flex;gap:8px;align-items:center;margin-bottom:8px;font-size:13px;color:#5c4a3a}.mp-subj input{flex:1;border:2px dashed #e2b864;background:#fff6dc}' +
    '.mp-frame{width:100%;height:640px;border:0;border-radius:14px;background:#fff;display:block}' +
    '.mp-fields{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;align-items:center}.mp-fd{display:inline-flex;gap:4px;align-items:center;background:#fff;border:1px solid var(--line);border-radius:999px;padding:2px 6px;font-size:13px}' +
    '.mp-fd select{border:0;background:none;padding:0;width:auto;font-size:14px}.mp-fd button{border:0;background:none;cursor:pointer;color:#7a6e62}.mp-addf{border:1px dashed #a65a2a;color:#a65a2a;background:#fff;border-radius:999px;padding:4px 12px;font:inherit;font-size:13px;cursor:pointer}' +
    '.mp-cfg{background:#fff;border:1px solid var(--line);border-radius:22px;padding:16px 18px;margin-bottom:12px}.mp-cfg #nt-card>.row:first-child{display:none}' +
    '.mp-log h3{font-size:16px}.mp-t{width:100%;border-collapse:collapse;font-size:14px;margin-top:8px}.mp-t th{text-align:left;color:#7a6e62;font-weight:600;font-size:13px;padding:8px;border-bottom:1px solid var(--line)}.mp-t td{padding:9px 8px;border-bottom:1px solid #f2ece4;vertical-align:top}' +
    '.mp-pill{border-radius:999px;padding:2px 10px;font-size:12px;font-weight:700;background:#efe9e1;color:#5c4a3a;white-space:nowrap}.mp-pill.ok{background:#e3f1e3;color:#27500a}.mp-pill.w{background:#fff3d6;color:#7a4a00}.mp-pill.r{background:#fdeeee;color:#a33a3a}' +
    '.mp-ov{position:fixed;inset:0;background:rgba(32,27,22,.45);z-index:9000;display:flex;align-items:flex-start;justify-content:center;padding:4vh 16px;overflow:auto}' +
    '.mp-box{background:#fff;border-radius:22px;padding:20px 22px;width:min(1180px,100%);box-shadow:0 20px 60px rgba(0,0,0,.25)}.mp-x{border:0;background:none;font-size:20px;cursor:pointer;color:#7a6e62}' +
    '.mp-steps{display:flex;gap:8px;margin:10px 0 14px}.mp-steps div{flex:1;border-radius:12px;padding:8px 12px;font-size:14px;background:#f6e9df;color:#7a3f1a}.mp-steps .on{background:#a65a2a;color:#fff;font-weight:700}' +
    '.mp-cols{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}@media(max-width:900px){.mp-cols{grid-template-columns:1fr}}' +
    '.mp-col{border:1px solid var(--line);border-radius:16px;padding:12px 14px}.mp-col h4{margin:0 0 8px;font-size:14px}.mp-lis{max-height:340px;overflow:auto}' +
    '.mp-li{display:flex;gap:8px;align-items:flex-start;padding:5px 0;border-bottom:1px solid #f2ece4;font-size:13px;cursor:pointer}.mp-li input{margin-top:3px;accent-color:#a65a2a}' +
    '.mp-warn{background:#fff6e0;border-radius:10px;padding:8px 10px;font-size:13px;color:#7a4a00;margin-top:8px;line-height:1.6}.mp-mini{width:100%;height:380px;border:0;border-radius:12px;background:#f4efe7}' +
    '.mp-sum{font-size:14px;line-height:2}.mp-sum b{color:#7a3f1a}' +
    '.mp-auto{margin-top:12px;border-top:1px dashed var(--line);padding-top:8px}.mp-auto-h{border:0;background:none;font:inherit;font-size:14px;font-weight:700;color:#5c4a3a;cursor:pointer;padding:4px 0}' +
    // 資料匯入匯出區：CFD／CBME 匯出列只留匯出功能
    '#ncs.in-data [data-act=ncWrite],#ncs.in-data>.t,#ncs.in-data>.lab{display:none}#ncs.in-data{margin:12px 0}#ncs.in-data:before{content:"匯出給 CFD／CBME";font-weight:700;font-size:15px;color:#0c447c;margin-right:8px}';
  document.head.appendChild(css);
})();
