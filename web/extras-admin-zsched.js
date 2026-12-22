// 12/21 第 2 步：課程「通知排程」分頁（四層）
// ① 課程進度：第一次上課、自行取消期限、自動遞補到何時
// ② 要你處理：時間到的「確認後寄出」、待辦、寄送失敗、錯過時間的自動寄出
// ③ 通知與待辦時間軸：依 報名期間／課前準備／開課當日／課後追蹤 分組
// ④ 自動化規則：出席確認截止、停止自行取消、停止自動遞補（時間到自動生效，不寄信）
// 時間以課程日期為準（開課前 N 天…），改上課日期整張表自動跟著移動；寄信對象在寄出那一刻才計算。
(function () {
  'use strict';
  var A = window.WCP_ADMIN;
  if (!A || !window.st) return;
  var S = window.st;
  if (window.TABS && !window.TABS.some(function (t) { return t[0] === 'sched'; })) {
    var ti = window.TABS.map(function (t) { return t[0]; }).indexOf('recruit');
    window.TABS.splice(ti >= 0 ? ti + 1 : 1, 0, ['sched', '通知排程']);
  }

  function e(s) { return window.esc(s == null ? '' : String(s)); }
  var Z = { cid: '', data: null, tpl: null, loading: false, form: null, busy: false };
  var WEEK = '日一二三四五六';
  function when(s) {  // '2026-12-24 09:00' → 12/24（四）09:00
    var m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}:\d{2})/.exec(s || ''); if (!m) return '日期未定';
    return (+m[2]) + '/' + (+m[3]) + '（' + WEEK.charAt(new Date(+m[1], +m[2] - 1, +m[3]).getDay()) + '）' + m[4];
  }
  function tsOf(s) { var m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})/.exec(s || ''); return m ? new Date(m[1] + 'T' + m[2] + ':00+08:00').getTime() : NaN; }
  var KIND = { thanks: '感謝講師', reminder: '上課提醒', preconfirm: '出席確認信', notice: '自訂通知', survey_nag: '問卷提醒', reg_confirm: '上課通知信', postpone: '延期通知' };
  var SEG = { registered: '正取', waitlisted: '候補', att_yes: '會出席', att_no: '回覆無法出席', att_none: '出席確認未回覆', att_unsent: '還沒寄出席確認',
              prereq: '線上課程未完成', survey_todo: '問卷未填', failed: '寄信失敗' };
  var RULE = { pre_due: '出席確認截止', stop_self_cancel: '停止自行取消', stop_auto_promote: '停止自動遞補' };
  var RULE_D = { pre_due: '之後學員不能再回覆出席確認（回覆期限）', stop_self_cancel: '之後學員不能自己取消，只能「申請取消」由你處理；出席確認回覆「無法出席」也一樣（期限前直接取消，期限後改為申請取消）',
                 stop_auto_promote: '之後有人取消（含回覆無法出席）不自動遞補，空位由你決定要不要補' };
  var MODE = { auto: ['自動寄出', 'z-auto'], confirm: ['確認後寄出', 'z-conf'], todo: ['待辦', 'z-todo'], rule: ['自動生效', 'z-rule'] };

  function anchorTxt(r) {
    if (r.anchor === 'before_start') return '開課前 ' + r.offset_days + ' 天 ' + String(r.at_time || '09:00').slice(0, 5);
    if (r.anchor === 'prev_workday') return '開課前一個工作日 ' + String(r.at_time || '17:00').slice(0, 5);
    if (r.anchor === 'after_end') return '最後一次上課後 ' + r.offset_days + ' 天 ' + String(r.at_time || '09:00').slice(0, 5);
    if (r.anchor === 'start') { var h = Math.round(-r.offset_min / 60); return r.offset_min === 0 ? '開課時' : (h > 0 ? '開課前 ' + h + ' 小時' : '開課後 ' + (-h) + ' 小時'); }
    if (r.anchor === 'after_due') return '出席確認截止時';
    return '指定時間';
  }
  function target(r) {
    if (r.mode === 'todo') return '你';
    if (r.mode === 'rule') return '系統';
    var m = r.mail || {}, segs = (m.segs || []).map(function (x) { return SEG[x] || x; });
    if (m.group === 'lect') return '講師' + (r.n != null ? '<span class="z-n">目前 ' + r.n + ' 位</span>' : '');
    return (segs.length ? segs.join('、') : '已報名') + (r.n != null ? '<span class="z-n">目前 ' + r.n + ' 人</span>' : '');
  }
  function task(r) {
    if (r.mode === 'rule') return e(r.title || (r.rules || []).map(function (x) { return RULE[x]; }).join('＋'));
    var k = r.mail && KIND[r.mail.kind];
    return e(r.title || k || '') + (k && r.title && r.title !== k ? '<span class="z-k">' + e(k) + '</span>' : '');
  }
  function stateTxt(r) {
    var x = r.result || {};
    if (r.state === 'paused') return '<em class="z-s mute">已暫停</em>';
    if (r.state === 'awaiting') return '<em class="z-s warn">等你處理</em>';
    if (r.state === 'failed') return '<em class="z-s bad" title="' + e(x.error || '') + '">失敗</em>';
    if (r.state === 'done' && r.dlv) {  // 實際寄送結果（不是「排入」數字）
      var d = r.dlv, h = d.waiting ? '<em class="z-s warn">' + (d.paused ? '已暫停 ' : '寄送中 ') + d.sent + '/' + d.total + '</em>' : '<em class="z-s ok">已寄出 ' + d.sent + ' 封</em>';
      if (d.failed) h += '<em class="z-s bad">失敗 ' + d.failed + '</em>';
      if (d.skipped) h += '<small class="z-k">略過 ' + d.skipped + '</small>';
      return h;
    }
    if (r.state === 'done') return '<em class="z-s ok">' + e(x.note || (x.count === 0 ? '沒有對象' : '完成')) + '</em>';
    return tsOf(r.at_iso) <= Date.now() ? '<em class="z-s mute">即將執行</em>' : '<em class="z-s mute">排定</em>';
  }
  function phase(r, first) {
    var t = tsOf(r.at_iso), f = tsOf(first);
    if (r.anchor === 'after_end') return 3;
    if (r.anchor === 'start') return 2;
    if (isNaN(t) || isNaN(f)) return 1;
    if (t >= f) return t - f < 86400000 ? 2 : 3;
    return f - t > 14 * 86400000 ? 0 : 1;
  }
  var PHASE = ['報名期間', '課前準備', '開課當日', '課後追蹤'];

  function load(cid) {
    Z.cid = cid; Z.loading = true;
    var p1 = A.rpc('admin_sched_list', { p_course: cid }), p2 = Z.tpl ? Promise.resolve(Z.tpl) : A.rpc('admin_sched_templates', {});
    return Promise.all([p1, p2]).then(function (v) {
      if (Z.cid !== cid) return;
      Z.data = v[0]; Z.tpl = v[1] || []; Z.loading = false; paint();
    }, function (er) { Z.loading = false; Z.data = { error: (er && er.message) || String(er) }; paint(); });
  }

  function layer1(d) {
    var k = function (t, v, s) { return '<div class="z-kp"><span>' + t + '</span><b>' + v + '</b>' + (s ? '<small>' + s + '</small>' : '') + '</div>'; };
    return '<section class="z-card"><h3>① 課程進度</h3><div class="z-kps">' +
      k('第一次上課', when(d.first)) +
      k('學員自行取消到', d.cancel_deadline ? when(d.cancel_deadline) : '開課前') +
      k('自動遞補到', d.promote_until ? when(d.promote_until) : '—', '之後空位由你決定') + '</div></section>';
  }
  function layer2(rows) {
    var bad = function (r) { return r.state === 'done' && r.dlv && r.dlv.failed > 0 && !(r.result || {}).fail_ok; };
    var due = rows.filter(function (r) { return r.state === 'awaiting' || r.state === 'failed' || bad(r); });
    if (!due.length) return '<section class="z-card calm"><h3>② 要你處理</h3><p class="z-ok">✓ 目前沒有要你處理的排程。</p></section>';
    return '<section class="z-card hot"><h3>② 要你處理 <span class="z-cnt">' + due.length + '</span></h3>' + due.map(function (r) {
      if (bad(r)) {
        return '<div class="z-due"><div class="z-due-t"><b>' + task(r) + '：' + r.dlv.failed + ' 封寄送失敗</b><span class="z-sub">' + e(when(r.at)) + '｜已寄出 ' + r.dlv.sent + ' / ' + r.dlv.total + ' 封。失敗多半是信箱錯誤或院內信箱暫時無法寄送。</span></div>' +
          '<div class="z-due-a"><button class="btn sm primary" data-act="zRetry" data-v="' + r.sched_id + '">只重寄失敗的 ' + r.dlv.failed + ' 封</button>' +
          '<button class="btn sm" data-act="zFailLog">看是哪些人</button><button class="btn sm" data-act="zFailOk" data-v="' + r.sched_id + '">不重寄</button></div></div>';
      }
      var mail = !!r.mail, note = (r.result || {}).note || (r.result || {}).error || '';
      return '<div class="z-due"><div class="z-due-t"><b>' + task(r) + '</b><span class="z-sub">' + e(when(r.at)) + '｜' + target(r) + (note ? '｜' + e(note) : '') + '</span></div>' +
        '<div class="z-due-a">' + (mail ? '<button class="btn sm primary" data-act="zSend" data-v="' + r.sched_id + '">' + (r.state === 'failed' ? '重新寄出' : '確認寄出') + '</button>' +
          '<button class="btn sm" data-act="zPreview" data-v="' + r.sched_id + '">到寄信頁預覽</button>' +
          '<button class="btn sm" data-act="zSkip" data-v="' + r.sched_id + '">不寄了</button>'
        : '<button class="btn sm primary" data-act="zDone" data-v="' + r.sched_id + '">標示完成</button>') + '</div></div>';
    }).join('') + '</section>';
  }
  function row(r) {
    var md = MODE[r.mode] || ['', ''], done = r.state === 'done';
    var m = r.mail || {}, isPre = m.kind === 'preconfirm', isRem = isPre && (m.segs || []).indexOf('att_none') >= 0;
    var pc = isPre && window.pcwRow ? window.pcwRow() : null;
    var warn = pc && pc.clash ? '<em class="z-clash">回覆期限比寄出時間早，請調整</em>' : '';
    var pre = pc && !isRem && !done ? '<div class="z-pcb">' + pc.btns + '</div>' : '';
    var more = pc && !isRem ? pc.extra : '';
    return '<tr class="' + (done ? 'z-past' : '') + '"><td><b>' + e(when(r.at)) + '</b><small>' + e(anchorTxt(r)) + '</small>' + warn + '</td><td>' + task(r) + (pc && !isRem ? '<small>已寄 ' + pc.sent + '・未寄 ' + pc.unsent + '</small>' : '') + pre + '</td><td>' + target(r) + '</td>' +
      '<td><span class="z-chip ' + md[1] + '">' + md[0] + '</span></td><td>' + stateTxt(r) + '</td><td class="z-ops">' +
      (done ? '' : '<button class="btn sm" data-act="zEdit" data-v="' + r.sched_id + '">編輯</button>' +
        (r.state === 'paused' ? '<button class="btn sm" data-act="zResume" data-v="' + r.sched_id + '">恢復</button>' : r.state === 'active' ? '<button class="btn sm" data-act="zPause" data-v="' + r.sched_id + '">暫停</button>' : '') +
        '<button class="btn sm z-del" data-act="zDel" data-v="' + r.sched_id + '" aria-label="刪除">刪除</button>') + '</td></tr>' +
      (more ? '<tr class="z-more"><td colspan="6">' + more + '</td></tr>' : '');
  }
  function layer3(d) {
    var rows = d.rows.filter(function (r) { return r.mode !== 'rule'; }), g = [[], [], [], []];
    rows.forEach(function (r) { g[phase(r, d.first)].push(r); });
    var tb = g.map(function (list, i) {
      if (!list.length) return '';
      return '<tr class="z-ph"><th colspan="6">' + PHASE[i] + '</th></tr>' + list.map(row).join('');
    }).join('');
    return '<section class="z-card"><h3>③ 通知與待辦時間軸</h3>' +
      (rows.length ? '<div class="table-wrap"><table class="z-tl"><thead><tr><th>執行時間</th><th>任務</th><th>對象</th><th>方式</th><th>狀態</th><th></th></tr></thead><tbody>' + tb + '</tbody></table></div>'
        : '<p class="z-sub">還沒有排程。可以先套用下方的範本，再逐列調整。</p>') +
      '<div class="z-row"><button class="btn sm primary" data-act="zAdd">＋ 新增通知（開啟寄信頁）</button><button class="btn sm" data-act="zAddTodo">＋ 新增待辦</button></div>' + (Z.form && Z.form.mode === 'todo' ? formHtml() : '') + '</section>';
  }
  function layer4(d) {
    var rules = d.rows.filter(function (r) { return r.mode === 'rule'; });
    return '<section class="z-card"><h3>④ 自動化規則 <span class="z-sub">時間到自動生效，不寄信</span></h3>' +
      (rules.length ? '<ul class="z-rules">' + rules.map(function (r) {
        return '<li class="' + (r.state === 'done' ? 'z-past' : '') + '"><div><b>' + e(when(r.at)) + '</b>　' + e((r.rules || []).map(function (x) { return RULE[x]; }).join('＋')) +
          (r.state === 'done' ? '<em class="z-s ok">已生效</em>' : r.state === 'paused' ? '<em class="z-s mute">已暫停</em>' : '') +
          '<small>' + e(anchorTxt(r)) + '｜' + (r.rules || []).map(function (x) { return e(RULE_D[x]); }).join('；') + '</small></div>' +
          '<div class="z-ops">' + (r.state === 'done' ? '' : '<button class="btn sm" data-act="zEdit" data-v="' + r.sched_id + '">編輯</button><button class="btn sm z-del" data-act="zDel" data-v="' + r.sched_id + '">刪除</button>') + '</div></li>';
      }).join('') + '</ul>' : '<p class="z-sub">沒有設定規則：學員開課前都能自己取消，開課前 48 小時內不自動遞補。</p>') +
      '<div class="z-row"><button class="btn sm" data-act="zAddRule">＋ 新增規則</button>' + ((window.pcwRow && window.pcwRow()) ? '<span style="flex:1"></span>' + window.pcwRow().foot : '') + '</div>' + (Z.form && Z.form.mode === 'rule' ? formHtml() : '') + '</section>';
  }
  function tplHtml(d) {
    var cur = d.template, COLOR = { general: 'tb', workshop: 'ta', coach: 'tg' };
    var row = function (r) {
      var md = MODE[r.mode] || ['', ''], m = r.mail || {};
      var who = r.mode === 'rule' ? '不寄信' : r.mode === 'todo' ? '你' : m.group === 'lect' ? '講師' : (m.segs || []).map(function (x) { return SEG[x] || x; }).join('、') || '已報名';
      var what = r.mode === 'rule' ? (r.rules || []).map(function (x) { return RULE[x]; }).join('＋') : (r.title || KIND[m.kind] || '');
      return '<li><span class="zt-when">' + e(anchorTxt(r)) + '</span><span class="zt-what"><b>' + e(what) + '</b><small>寄給：' + e(who) + '</small></span><span class="z-chip ' + md[1] + '">' + md[0] + '</span></li>';
    };
    return '<section class="z-card z-tpl"><h3>寄信模組範本 <span class="z-sub">選一個範本當起點，套用後可以逐列調整</span></h3><div class="z-tpls">' + (Z.tpl || []).map(function (t) {
      var on = t.code === cur;
      return '<div class="z-t ' + (COLOR[t.code] || 'tb') + (on ? ' on' : '') + '"><div class="zt-h"><b>' + e(t.name) + '</b>' + (on ? '<span class="z-chip z-cur">目前使用</span>' : '') + '<small>' + e(t.desc) + '</small></div>' +
        '<ul class="zt-rows">' + (t.rows || []).map(row).join('') + '</ul>' +
        '<button class="btn sm' + (on ? '' : ' primary') + ' zt-go" data-act="zTpl" data-v="' + e(t.code) + '">' + (on ? '重新套用' : '套用這個範本') + '</button></div>';
    }).join('') + '</div><p class="z-sub">套用會取代還沒執行的列；已寄出、已生效的列保留。報名成功、候補、轉正、取消這類「事情發生時」寄的信不在範本裡，照常自動寄。</p></section>';
  }


  // ---------- 新增／編輯 ----------
  function blank(mode) {
    return { sched_id: '', mode: mode, anchor: 'before_start', offset_days: 3, at_time: '09:00', start_h: 48, fixed_at: '', title: '',
             kind: 'reminder', segs: ['registered'], subject: '', nbody: '', rules: mode === 'rule' ? ['stop_self_cancel'] : [] };
  }
  function fromRow(r) {
    var f = blank(r.mode), m = r.mail || {};
    f.sched_id = r.sched_id; f.anchor = r.anchor; f.offset_days = r.offset_days; f.at_time = String(r.at_time || '09:00').slice(0, 5);
    f.start_h = Math.round(-r.offset_min / 60); f.fixed_at = r.anchor === 'fixed' ? (r.at_iso || '') : ''; f.title = r.title || '';
    f.kind = m.kind || 'reminder'; f.segs = (m.segs || ['registered']).slice(); f.subject = (m.edit || {}).subject || ''; f.nbody = (m.edit || {}).nbody || '';
    f.rules = (r.rules || []).slice();
    return f;
  }
  function opt(v, t, cur) { return '<option value="' + e(v) + '"' + (String(v) === String(cur) ? ' selected' : '') + '>' + e(t) + '</option>'; }
  function formHtml() {
    var f = Z.form, rule = f.mode === 'rule';
    var h = '<div class="z-form"><div class="z-f" style="align-items:flex-start"><b>什麼時候</b>' + window.wcpCal.html(f, 'zf') + '</div>';
    if (rule) {
      h += '<div class="z-f"><b>規則</b>' + Object.keys(RULE).map(function (k) {
        return '<label class="z-cb"><input type="checkbox" data-zr="' + k + '"' + (f.rules.indexOf(k) >= 0 ? ' checked' : '') + '> ' + RULE[k] + '<small>' + RULE_D[k] + '</small></label>';
      }).join('') + '</div>';
    } else {
      {
        h += '<div class="z-f"><b>要做什麼</b><input type="text" maxlength="120" data-zf="title" value="' + e(f.title) + '" placeholder="例：人數確定，安排 OSCE 分組與訂餐"></div>';
      }
    }
    return h + '<div class="z-row"><button class="btn sm primary" data-act="zSave"' + (Z.busy ? ' disabled' : '') + '>' + (f.sched_id ? '儲存' : '加入排程') + '</button><button class="btn sm" data-act="zCancel">取消</button></div></div>';
  }
  function payload() {
    var f = Z.form, p = { course_id: Z.cid, sched_id: f.sched_id || null, anchor: f.anchor, mode: f.mode, title: f.title.trim() };
    if (f.anchor === 'before_start' || f.anchor === 'after_end') { p.offset_days = Number(f.offset_days) || 0; p.at_time = f.at_time || '09:00'; }
    if (f.anchor === 'prev_workday') p.at_time = f.at_time || '17:00';
    if (f.anchor === 'start') p.offset_min = -Math.round((Number(f.start_h) || 0) * 60);
    if (f.anchor === 'fixed') { if (!f.fixed_at) throw new Error('請選擇日期時間'); p.fixed_at = f.fixed_at + ':00+08:00'; }
    if (f.mode === 'rule') p.rules = f.rules;
    else if (f.mode === 'todo') { if (!p.title) throw new Error('請填寫要做什麼'); }
    return p;
  }

  function body() {
    var d = Z.data;
    if (!d || Z.loading && Z.cid !== (S.detail && S.detail.course.course_id)) return '<div class="card"><p class="muted">載入中…</p></div>';
    if (d.error) return '<div class="alert err">讀取排程失敗：' + e(d.error) + '</div>';
    return '<div id="z-wrap">' + layer1(d) + layer2(d.rows) + layer3(d) + layer4(d) + tplHtml(d) + '</div>';
  }
  function paint() {
    if (S.view !== 'course' || !S.detail || S.tab !== 'sched') return;
    var b = document.querySelector('.mod-body'); if (!b) return;
    var y = window.scrollY; b.innerHTML = body(); window.scrollTo(0, y);
  }
  window.wcpWhen = when;

  /* ---------- 月曆選日期（12/21）：點日期就好，系統自動換算成「開課前 N 天」，改上課日期會跟著移動 ---------- */
  var CAL_WK = '日一二三四五六';
  function ymd(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function dOf(s) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || ''); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; }
  function dayDiff(a, b) { return Math.round((a - b) / 86400000); }
  function md(d) { return (d.getMonth() + 1) + '/' + d.getDate() + '（' + CAL_WK.charAt(d.getDay()) + '）'; }
  function calInfo() {
    var ss = ((S.detail && S.detail.sessions) || []).filter(function (x) { return x.date; }).map(function (x) { return x.date; }).sort();
    var first = ss.length ? dOf(ss[0]) : null, last = ss.length ? dOf(ss[ss.length - 1]) : null;
    var due = S.pcw && S.pcw.cid === (S.detail && S.detail.course.course_id) && S.pcw.info && S.pcw.info.cfg && S.pcw.info.cfg.due_at ? dOf(S.pcw.info.cfg.due_at) : null;
    if (!due && Z.data && Z.cid === (S.detail && S.detail.course.course_id)) {
      var dr = (Z.data.rows || []).filter(function (r) { return r.mode === 'rule' && (r.rules || []).indexOf('pre_due') >= 0; })[0];
      if (dr) due = dOf(dr.at_iso);
    }
    var c = S.detail && S.detail.course, close = c && c.reg_close_at ? dOf(window.WCP_tp ? window.WCP_tp(c.reg_close_at) : c.reg_close_at) : null;
    return { first: first, last: last, due: due, close: close, days: ss };
  }
  function prevWork(d) { var x = new Date(d); x.setDate(x.getDate() - 1); while (x.getDay() === 0 || x.getDay() === 6) x.setDate(x.getDate() - 1); return x; }
  function calDate(f, I) {  // 這一列現在對應的日期
    if (f.anchor === 'fixed') return dOf(f.fixed_at);
    if (f.anchor === 'after_due') return I.due;
    if (!I.first) return null;
    var x = new Date(I.first);
    if (f.anchor === 'before_start') { x.setDate(x.getDate() - (Number(f.offset_days) || 0)); return x; }
    if (f.anchor === 'after_end') { x = new Date(I.last); x.setDate(x.getDate() + (Number(f.offset_days) || 0)); return x; }
    if (f.anchor === 'prev_workday') return prevWork(I.first);
    if (f.anchor === 'start') { x.setHours(12); x.setTime(x.getTime() - (Number(f.start_h) || 0) * 3600000); return new Date(x.getFullYear(), x.getMonth(), x.getDate()); }
    return null;
  }
  function calSay(f, I) {
    var d = calDate(f, I), tm = String(f.at_time || '').slice(0, 5);
    var base = f.anchor === 'before_start' ? (Number(f.offset_days) ? '開課前 ' + f.offset_days + ' 天' : '開課當天')
      : f.anchor === 'after_end' ? '最後一次上課後 ' + f.offset_days + ' 天' : f.anchor === 'prev_workday' ? '開課前一個工作日'
      : f.anchor === 'start' ? '開課前 ' + f.start_h + ' 小時' : f.anchor === 'after_due' ? '出席確認截止時' : '指定日期';
    var moves = f.anchor === 'fixed' ? '固定在這一天，改上課日期不會移動' : '改上課日期會自動跟著移動';
    return (d ? '<b>' + md(d) + (f.anchor === 'start' || f.anchor === 'after_due' ? '' : ' ' + e(tm)) + '</b>　＝　' : '') + e(base) + '<span>（' + moves + '）</span>';
  }
  window.wcpCal = {
    html: function (f, ns) {
      var I = calInfo(), sel = calDate(f, I), today = new Date(); today.setHours(0, 0, 0, 0);
      var ym = f.calYM || ymd(sel || I.first || today).slice(0, 7);
      var y = +ym.slice(0, 4), mo = +ym.slice(5, 7) - 1, start = new Date(y, mo, 1); start.setDate(1 - start.getDay());
      var mark = {}; I.days.forEach(function (x) { mark[x] = (mark[x] || '') + ' c-class'; });
      if (I.due) mark[ymd(I.due)] = (mark[ymd(I.due)] || '') + ' c-due';
      if (I.close) mark[ymd(I.close)] = (mark[ymd(I.close)] || '') + ' c-close';
      var cells = '';
      for (var i = 0; i < 42; i++) {
        var d = new Date(start); d.setDate(start.getDate() + i);
        var k = ymd(d), cls = 'c-d' + (d.getMonth() !== mo ? ' c-out' : '') + (d.getDay() === 0 || d.getDay() === 6 ? ' c-we' : '') + (mark[k] || '') +
          (+d === +today ? ' c-today' : '') + (sel && +d === +sel ? ' c-sel' : '') + (d < today ? ' c-past' : '');
        var tip = (mark[k] || '').indexOf('c-class') >= 0 ? '上課日' : (mark[k] || '').indexOf('c-due') >= 0 ? '出席確認截止' : (mark[k] || '').indexOf('c-close') >= 0 ? '報名截止' : '';
        cells += '<button type="button" class="' + cls + '" data-act="calDay" data-ns="' + ns + '" data-v="' + k + '"' + (tip ? ' title="' + tip + '"' : '') + (d < today ? ' disabled' : '') + '>' + d.getDate() + '</button>';
      }
      var q = function (a, t) { return '<button type="button" class="c-q' + (f.anchor === a ? ' on' : '') + '" data-act="calQuick" data-ns="' + ns + '" data-v="' + a + '">' + t + '</button>'; };
      var time = f.anchor === 'start' ? '<label class="c-tm">開課前 <input type="number" min="0" max="720" data-' + ns + '="start_h" value="' + e(f.start_h) + '" style="width:72px"> 小時</label>'
        : f.anchor === 'after_due' ? '' : '<label class="c-tm">時間 <input type="time" data-' + ns + '="at_time" value="' + e(f.at_time || '09:00') + '"></label>';
      return '<div class="c-wrap"><div class="c-cal"><div class="c-h"><b>' + y + ' 年 ' + (mo + 1) + ' 月</b><span class="sp"></span>' +
        '<button type="button" data-act="calNav" data-ns="' + ns + '" data-v="-1" aria-label="上個月">▲</button><button type="button" data-act="calNav" data-ns="' + ns + '" data-v="1" aria-label="下個月">▼</button></div>' +
        '<div class="c-g">' + CAL_WK.split('').map(function (w) { return '<span class="c-w">' + w + '</span>'; }).join('') + cells + '</div>' +
        '<div class="c-lg"><span><i class="c-class"></i>上課日</span>' + (I.due ? '<span><i class="c-due"></i>出席確認截止</span>' : '') + (I.close ? '<span><i class="c-close"></i>報名截止</span>' : '') + '<span><i class="c-sel"></i>選定</span></div></div>' +
        '<div class="c-side">' + time +
        '<div class="c-qs"><small>或依課程時間點</small>' + q('prev_workday', '開課前一個工作日') + q('start', '開課前 N 小時') + (I.due ? q('after_due', '出席確認截止時') : '') + '</div>' +
        '<div class="c-say">' + calSay(f, I) + '</div>' + (I.first ? '' : '<div class="c-say w">上課日期未定：點的日期會固定不動。</div>') + '</div></div>';
    }
  };
  function calForm(ns) { return ns === 'sf' ? (S.mp && S.mp.sf) : Z.form; }
  function calRedraw(ns) { if (ns === 'zf') paint(); else { var y = window.scrollY; window.renderCourse(); window.scrollTo(0, y); } }
  document.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-act^="cal"]'); if (!b) return;
    var ns = b.getAttribute('data-ns'), f = calForm(ns); if (!f) return;
    ev.preventDefault(); ev.stopPropagation();
    var a = b.getAttribute('data-act'), v = b.getAttribute('data-v'), I = calInfo();
    if (a === 'calNav') {
      var ym = f.calYM || ymd(calDate(f, I) || I.first || new Date()).slice(0, 7), d = new Date(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + Number(v), 1);
      f.calYM = ymd(d).slice(0, 7);
    } else if (a === 'calQuick') {
      f.anchor = v; if (v === 'prev_workday' && !f.at_time) f.at_time = '17:00'; if (v === 'start' && !Number(f.start_h)) f.start_h = 48;
    } else if (a === 'calDay') {
      var d2 = dOf(v);
      if (I.first && d2 <= I.first) { f.anchor = 'before_start'; f.offset_days = dayDiff(I.first, d2); }
      else if (I.last && d2 > I.last) { f.anchor = 'after_end'; f.offset_days = dayDiff(d2, I.last); }
      else { f.anchor = 'fixed'; f.fixed_at = v + 'T' + String(f.at_time || '09:00').slice(0, 5); }
      if (!f.at_time) f.at_time = '09:00';
    }
    calRedraw(ns);
  }, true);
  // 指定日期的列：改時間時一併改 fixed_at
  document.addEventListener('change', function (ev) {
    var t = ev.target; if (!t || !t.getAttribute) return;
    ['sf', 'zf'].forEach(function (ns) {
      if (t.getAttribute('data-' + ns) !== 'at_time') return;
      var f = calForm(ns); if (f && f.anchor === 'fixed' && f.fixed_at) f.fixed_at = String(f.fixed_at).slice(0, 10) + 'T' + t.value;
      if (f) f.at_time = t.value;
      calRedraw(ns);
    });
  }, true);
  window.wcpSchedReload = function () { if (Z.cid) load(Z.cid); };

  var renderCourse0 = window.renderCourse;
  window.renderCourse = function () {
    var r = renderCourse0.apply(this, arguments);
    try {
      if (S.detail && S.tab === 'sched') {
        var cid = S.detail.course.course_id;
        if (Z.cid !== cid) { Z.data = null; Z.form = null; paint(); load(cid); } else { paint(); if (!Z.loading) load(cid); }
      }
    } catch (er) { if (window.console) console.warn('通知排程', er); }
    return r;
  };

  function act(id, a, okMsg) {
    return A.rpc('admin_sched_act', { p_id: Number(id), p_act: a }).then(function (r) {
      window.toast(okMsg + (r && r.result && r.result.count != null ? '：已排入 ' + r.result.count + ' 封' : '')); load(Z.cid);
    }, function (er) { window.showError(er); });
  }
  function find(id) { return ((Z.data && Z.data.rows) || []).filter(function (r) { return String(r.sched_id) === String(id); })[0]; }

  document.addEventListener('input', function (ev) {
    var t = ev.target; if (!Z.form || !t || !t.getAttribute) return;
    var k = t.getAttribute('data-zf'); if (k && t.type !== 'checkbox' && t.tagName !== 'SELECT') Z.form[k] = t.value;
  }, true);
  document.addEventListener('change', function (ev) {
    var t = ev.target; if (!Z.form || !t || !t.getAttribute) return;
    var k = t.getAttribute('data-zf'), r = t.getAttribute('data-zr'), s = t.getAttribute('data-zs');
    if (k) {
      Z.form[k] = t.value;
      if (k === 'anchor') { if (t.value === 'prev_workday') Z.form.at_time = '17:00'; paint(); }
      if (k === 'mode' || k === 'kind') paint();
    }
    var arr = r ? Z.form.rules : s ? Z.form.segs : null, v = r || s;
    if (arr) { var i = arr.indexOf(v); if (t.checked && i < 0) arr.push(v); if (!t.checked && i >= 0) arr.splice(i, 1); }
  }, true);

  document.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-act^="z"]'); if (!b || b.disabled) return;
    var a = b.getAttribute('data-act'); if (['zSend', 'zPreview', 'zSkip', 'zDone', 'zEdit', 'zPause', 'zResume', 'zDel', 'zAdd', 'zAddTodo', 'zAddRule', 'zRetry', 'zFailOk', 'zFailLog', 'zSave', 'zCancel', 'zTpl'].indexOf(a) < 0) return;
    var v = b.getAttribute('data-v') || '', r = find(v);
    ev.preventDefault(); ev.stopPropagation();
    if (a === 'zAdd') { window.wcpGoMail({ group: 'reg', segs: ['registered'], kind: 'reminder', sched: {} }); return; }
    if (a === 'zAddTodo') { Z.form = blank('todo'); paint(); return; }
    if (a === 'zAddRule') { Z.form = blank('rule'); paint(); return; }
    if (a === 'zCancel') { Z.form = null; paint(); return; }
    if (a === 'zEdit' && r && r.mail) {  // 寄信的列：打開寄信頁，帶入這一列
      var f = fromRow(r);
      window.wcpGoMail({ group: r.mail.group || 'reg', segs: r.mail.segs || [], kind: r.mail.kind, edit: r.mail.edit || {},
        sched: { sched_id: r.sched_id, anchor: f.anchor, offset_days: f.offset_days, at_time: f.at_time, start_h: f.start_h, fixed_at: f.fixed_at, mode: r.mode, title: r.title || '' } });
      return;
    }
    if (a === 'zEdit' && r) { Z.form = fromRow(r); paint(); return; }
    if (a === 'zSave') {
      var p; try { p = payload(); } catch (er) { window.toast(er.message); return; }
      Z.busy = true; paint();
      A.rpc('admin_sched_save', { p: p }).then(function (x) {
        Z.busy = false; Z.form = null; window.toast('已儲存：' + when(x.at)); load(Z.cid);
      }, function (er) { Z.busy = false; paint(); window.showError(er); });
      return;
    }
    if (a === 'zRetry') return act(v, 'retry', '已重新排入失敗的信');
    if (a === 'zFailOk') return act(v, 'failok', '已標示不重寄');
    if (a === 'zFailLog') { window.wcpGoMail({ group: 'reg', segs: ['failed'], kind: 'notice' }); window.toast('名單上標紅色、「寄信失敗」群組裡的就是寄送失敗的人', 6000); return; }
    if (a === 'zPause') return act(v, 'pause', '已暫停');
    if (a === 'zResume') return act(v, 'resume', '已恢復');
    if (a === 'zDone') return act(v, 'done', '已標示完成');
    if (a === 'zPreview' && r && r.mail) {
      window.wcpGoMail({ group: r.mail.group || 'reg', segs: r.mail.segs || [], kind: r.mail.kind, edit: r.mail.edit || null });
      window.toast('在寄信頁預覽後可直接寄出；寄完回到這裡按「不寄了」或「標示完成」，避免重寄', 7000);
      return;
    }
    if (a === 'zSkip' && r) {
      window.wcpAsk({ title: '這一列不寄了？', body: '「' + e(r.title || KIND[(r.mail || {}).kind] || '') + '」會標示為已處理，不會寄出。', ok: '不寄了' }, function () { act(v, 'skip', '已標示不寄'); });
      return;
    }
    if (a === 'zSend' && r) {
      window.wcpAsk({ title: '寄出「' + e(r.title || KIND[r.mail.kind]) + '」？', body: '寄給 <b>' + target(r) + '</b>。名單以按下的這一刻為準；寄出後可在學員報名 › 寄信的「寄信紀錄」看進度。', ok: '確認寄出' },
        function () { act(v, 'send', '已開始寄送'); });
      return;
    }
    if (a === 'zDel' && r) {
      window.wcpAsk({ title: '刪除這一列？', body: '「' + e(r.title || '') + '」（' + e(when(r.at)) + '）會從排程移除。', ok: '刪除' }, function () { act(v, 'delete', '已刪除'); });
      return;
    }
    if (a === 'zTpl') {
      var t = (Z.tpl || []).filter(function (x) { return x.code === v; })[0]; if (!t) return;
      var keep = ((Z.data && Z.data.rows) || []).filter(function (x) { return !x.fired_at && (x.state === 'active' || x.state === 'paused'); }).length;
      window.wcpAsk({ title: '套用「' + e(t.name) + '」範本？', body: '會加入 ' + t.rows.length + ' 列' + (keep ? '，並<b>取代目前還沒執行的 ' + keep + ' 列</b>' : '') + '。已寄出、已生效的列保留。套用後可以逐列修改。', ok: '套用' },
        function () {
          A.rpc('admin_sched_apply', { p_course: Z.cid, p_code: v }).then(function (x) { window.toast('已套用：加入 ' + x.added + ' 列'); load(Z.cid); }, function (er) { window.showError(er); });
        });
    }
  }, true);

  var css = document.createElement('style');
  css.textContent = [
    // 分頁顏色：通知排程＝紫（與「確認後寄出」同色系），選取時深底白字
    '.mod-sched{--mod:#5b4a78;--mod-soft:#eeeaf4;--mod-tint:#eeeaf4;--mod-ink:#4a3c63}',
    '#z-wrap{display:flex;flex-direction:column;gap:14px}',
    '.z-card{background:#fff;border:1px solid #ddd5cb;border-radius:16px;padding:16px 18px}.z-card h3{margin:0 0 10px;font-size:18px;color:#1e1b18;display:flex;gap:8px;align-items:baseline;flex-wrap:wrap}',
    '.z-card.hot{border:1.5px solid #a65a2a;background:#fbf6f1}.z-card.calm{background:#faf8f5}.z-ok{margin:0;color:#2f6b3a;font-size:16px}',
    '.z-cnt{background:#a65a2a;color:#fff;border-radius:999px;padding:0 9px;font-size:14px}',
    '.z-kps{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}.z-kp{background:#f6e9df;border-radius:12px;padding:10px 14px;display:flex;flex-direction:column;gap:2px}',
    '.z-kp span{font-size:14px;color:#7a3f1a}.z-kp b{font-size:18px;color:#1e1b18}.z-kp small{font-size:13px;color:#5e5750}',
    '.z-sub{font-size:15px;color:#5e5750;font-weight:400}',
    '.z-due{display:flex;gap:12px;justify-content:space-between;align-items:center;border-top:1px solid #ddd5cb;padding:10px 0;flex-wrap:wrap}.z-due:first-of-type{border-top:0}',
    '.z-due-t{display:flex;flex-direction:column;gap:2px}.z-due-t b{font-size:16px}.z-due-a{display:flex;gap:6px;flex-wrap:wrap}',
    '.z-clash{display:block;font-style:normal;font-size:12px;font-weight:700;color:#a33a3a;margin-top:2px}.z-pcb{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}.z-pcb .btn{min-height:30px;padding:2px 12px;font-size:13px}',
    '.z-tl tr.z-more td{background:#fbf6f1;padding:10px 12px}.z-pcl{font-size:13px;color:#5e5750}.z-pcl .lnk{all:unset;cursor:pointer;color:#7a3f1a;text-decoration:underline;font-size:13px}',
    '.z-tl{width:100%;border-collapse:collapse;font-size:15px}.z-tl th,.z-tl td{text-align:left;padding:8px 8px;border-bottom:1px solid #f2eee8;vertical-align:top}',
    '.z-tl thead th{font-size:14px;color:#5e5750;font-weight:600}.z-tl td small{display:block;color:#5e5750;font-size:13px}',
    '.z-ph th{background:#f2eee8;color:#7a3f1a;font-size:14px;padding:5px 8px}.z-past td{color:#8a837b}',
    '.z-k,.z-n{display:block;font-size:13px;color:#5e5750}',
    '.z-chip{display:inline-block;border-radius:999px;padding:1px 10px;font-size:13px;white-space:nowrap}',
    '.z-auto{background:#e6efe3;color:#2f6b3a}.z-conf{background:#eeeaf4;color:#5b4a78}.z-todo{background:#e4ecf4;color:#23415e}.z-rule{background:#f3e7d6;color:#6b4318}.z-cur{background:#a65a2a;color:#fff;margin-left:6px}',
    '.z-s{font-style:normal;font-size:14px;white-space:nowrap;display:block}.z-s.ok{color:#2f6b3a}.z-s.warn{color:#86560a;font-weight:600}.z-s.bad{color:#a33a3a;font-weight:600}.z-s.mute{color:#5e5750}',
    '.z-ops{display:flex;gap:4px;justify-content:flex-end;flex-wrap:wrap}.z-del{color:#a33a3a}',
    '.z-row{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}',
    '.z-rules{list-style:none;margin:0;padding:0}.z-rules li{display:flex;justify-content:space-between;gap:10px;border-top:1px solid #f2eee8;padding:8px 0;font-size:16px}.z-rules li:first-child{border-top:0}',
    '.z-rules small{display:block;color:#5e5750;font-size:14px}.z-rules .z-s{margin-left:8px}',
    '.z-tpls{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;align-items:stretch}.z-t{border:1px solid #ddd5cb;border-radius:14px;display:flex;flex-direction:column;overflow:hidden;background:#fff}',
    '.zt-h{padding:12px 14px;display:flex;flex-wrap:wrap;gap:4px 8px;align-items:center}.zt-h b{font-size:17px}.zt-h small{width:100%;color:#5e5750;font-size:14px}',
    '.z-t.tb .zt-h{background:#e6f1fb}.z-t.ta .zt-h{background:#faeeda}.z-t.tg .zt-h{background:#e1f3ee}',
    '.z-t.on{border:2.5px solid #2e2a26}',
    '.zt-rows{list-style:none;margin:0;padding:6px 14px;flex:1}.zt-rows li{display:grid;grid-template-columns:96px 1fr auto;gap:8px;align-items:start;padding:7px 0;border-bottom:1px solid #f2eee8;font-size:14px}.zt-rows li:last-child{border-bottom:0}',
    '.zt-when{color:#5e5750;font-size:13px}.zt-what b{display:block;font-weight:600}.zt-what small{color:#8a837b;font-size:12px}',
    '.zt-go{margin:8px 14px 14px;align-self:stretch;justify-content:center}',
    '.z-form{background:#faf8f5;border:1px solid #ddd5cb;border-radius:12px;padding:12px 14px;margin-top:10px;display:flex;flex-direction:column;gap:10px}',
    '.z-f{display:flex;gap:8px;flex-wrap:wrap;align-items:center}.z-f>b{min-width:72px}',
    '.z-f select,.z-f input[type=text],.z-f input[type=time],.z-f input[type=number],.z-f input[type=datetime-local],.z-f textarea{font:inherit;font-size:16px;border:1px solid #b8ad9f;border-radius:10px;padding:6px 10px}',
    '.z-f input[type=text],.z-f textarea{flex:1;min-width:240px}.z-f input[type=number]{width:80px}.z-in{display:inline-flex;gap:6px;align-items:center}',
    '.z-cb{display:block;font-size:16px;width:100%;padding:2px 0}.z-cb input{margin-right:6px;vertical-align:-2px}.z-cb small{display:block;color:#5e5750;font-size:14px;margin-left:24px}.z-cb.in{display:inline-flex;flex-direction:row;gap:4px;width:auto}',
    '.z-segs{display:flex;gap:4px 14px;flex-wrap:wrap}',
    '.c-wrap{display:flex;flex-wrap:wrap;gap:16px;align-items:flex-start}',
    '.c-cal{background:#2b2724;color:#f2eee8;border-radius:14px;padding:12px 12px 10px;width:300px}',
    '.c-h{display:flex;align-items:center;gap:6px;margin:0 4px 8px}.c-h b{font-size:16px}.c-h .sp{flex:1}.c-h button{background:none;border:0;color:#cfc6bb;font-size:14px;cursor:pointer;padding:4px 6px;border-radius:6px}.c-h button:hover{background:#3d3834}',
    '.c-g{display:grid;grid-template-columns:repeat(7,1fr);gap:2px}.c-w{text-align:center;font-size:13px;color:#cfc6bb;padding:4px 0;font-weight:700}',
    '.c-d{background:none;border:0;color:#f2eee8;font:inherit;font-size:15px;height:36px;border-radius:50%;cursor:pointer;position:relative}.c-d:hover:not(:disabled){background:#3d3834}',
    '.c-d.c-out{color:#7d756c}.c-d.c-we{color:#e7b9a0}.c-d.c-out.c-we{color:#7d756c}.c-d.c-past{color:#5e5750;cursor:default}',
    '.c-d.c-today{box-shadow:inset 0 0 0 2px #6ab7e8}.c-d.c-class{background:#a65a2a;color:#fff;font-weight:700}',
    '.c-d.c-due:after,.c-d.c-close:after{content:"";position:absolute;left:50%;bottom:3px;width:6px;height:6px;margin-left:-3px;border-radius:50%}',
    '.c-d.c-due:after{background:#b9a6e0}.c-d.c-close:after{background:#f0c98a}',
    '.c-d.c-sel{background:#5b4a78;color:#fff;font-weight:700;box-shadow:0 0 0 2px #b9a6e0}',
    '.c-lg{display:flex;flex-wrap:wrap;gap:4px 12px;margin:8px 4px 0;font-size:12px;color:#cfc6bb}.c-lg i{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:4px;vertical-align:-1px}',
    '.c-lg .c-class{background:#a65a2a}.c-lg .c-due{background:#b9a6e0}.c-lg .c-close{background:#f0c98a}.c-lg .c-sel{background:#5b4a78;box-shadow:0 0 0 1px #b9a6e0}',
    '.c-side{display:flex;flex-direction:column;gap:12px;min-width:220px;flex:1}',
    '.c-tm{white-space:nowrap;display:flex;gap:8px;align-items:center;font-size:16px;font-weight:700}.c-tm input{font:inherit;font-size:16px;border:1px solid #b8ad9f;border-radius:10px;padding:6px 10px;background:#fff}',
    '.c-qs{display:flex;flex-wrap:wrap;gap:6px;align-items:center}.c-qs small{width:100%;color:#5e5750;font-size:13px}',
    '.c-q{border:1px solid #ddd5cb;background:#fff;border-radius:999px;padding:5px 12px;font:inherit;font-size:14px;cursor:pointer}.c-q.on{background:#5b4a78;border-color:#5b4a78;color:#fff}',
    '.c-say{font-size:15px;line-height:1.6}.c-say b{font-size:17px}.c-say span{display:block;font-size:13px;color:#5e5750}.c-say.w{color:#86560a;font-size:14px}',
    '@media (max-width:760px){.z-kps,.z-tpls{grid-template-columns:1fr}}'
  ].join('\n');
  document.head.appendChild(css);
})();
