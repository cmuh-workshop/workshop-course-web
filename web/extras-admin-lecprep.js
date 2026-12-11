// 一鍵寄課前確認給講師（12/11）
// - 講師準備卡片右上「寄課前確認給講師」：卡片內打開確認區，選收件人（預設＝尚未填寫、有信箱、今天還沒寄過）
//   → 「先寄測試信給我」看信件長相 → 「寄給 N 位講師」
// - 每列講師的「複製連結」旁加「寄信」：單獨補寄或提醒這位講師
// - 狀態下方顯示最近寄出時間；同一位講師一天只寄一次
// - 信裡是講師專屬連結，每封只寄給講師本人；不更動任何題目與已填答案
(function () {
  'use strict';
  var A = window.WCP_ADMIN;
  if (!A || !window.st) return;
  var S = window.st;
  function e(s) { return window.esc(s); }
  function rpc(fn, args) { return A.rpc(fn, args || {}); }
  function today() { return window.WCP_tp(new Date().toISOString()).slice(0, 10); }
  function when(tp) { if (!tp) return ''; return (tp.slice(0, 10) === today() ? '今天' : Number(tp.slice(5, 7)) + '/' + Number(tp.slice(8, 10))) + ' ' + tp.slice(11, 16); }
  function sentToday(r) { return !!r.prep_mail_at && r.prep_mail_at.slice(0, 10) === today(); }
  function lecOf(r) { return (window.lecturerById && window.lecturerById(r.lecturer_id)) || {}; }
  function emailOf(r) { return lecOf(r).email || r.email || ''; }
  function canSend(r) { return !!emailOf(r) && !sentToday(r); }

  // 打開確認區：only＝只寄給某一位
  function openPanel(only) {
    var rows = S.lecDash || [];
    var pick = {};
    rows.forEach(function (r) { pick[r.lecturer_id] = only ? r.lecturer_id === only : (!r.prep_done && canSend(r)); });
    S.lpw = { only: only || '', scope: only ? 'one' : 'todo', pick: pick, busy: false, msg: '' };
    window.renderCourse();
    var p = document.getElementById('lpw'); if (p) p.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  function chosen() { var w = S.lpw; return (S.lecDash || []).filter(function (r) { return w.pick[r.lecturer_id] && canSend(r); }); }
  function panelHtml() {
    var w = S.lpw, rows = S.lecDash || [], c = S.detail.course;
    var todo = rows.filter(function (r) { return !r.prep_done; });
    var list = w.only ? rows.filter(function (r) { return r.lecturer_id === w.only; }) : rows;
    var n = chosen().length;
    var people = list.map(function (r) {
      var why = !emailOf(r) ? '未填信箱，無法寄送' : sentToday(r) ? '今天已寄過（' + when(r.prep_mail_at) + '），不會重複寄' : '';
      var tag = r.prep_done ? '<span class="lx-st ok" style="font-size:12px;padding:2px 8px">✓ 已填寫</span>' : '<span class="lx-st no" style="font-size:12px;padding:2px 8px">● 尚未填寫</span>';
      return '<label class="lpw-p' + (why ? ' off' : '') + '"><input type="checkbox" data-lpw-pick="' + e(r.lecturer_id) + '"' + (w.pick[r.lecturer_id] && !why ? ' checked' : '') + (why ? ' disabled' : '') + '>' +
        '<b>' + e(lecOf(r).name || r.name) + '</b>' + tag + (r.prep_mail_at && !why ? '<span class="small muted">上次寄出 ' + e(when(r.prep_mail_at)) + '</span>' : '') +
        (why ? '<span class="small" style="color:#a32d2d">' + e(why) + '</span>' : '') + '</label>';
    }).join('');
    var scopes = w.only ? '' : '<div class="lpw-sc">' +
      '<button class="lpw-op' + (w.scope === 'todo' ? ' on' : '') + '" data-act="lpwScope" data-v="todo">尚未填寫的講師 <small>' + todo.length + ' 位</small></button>' +
      '<button class="lpw-op' + (w.scope === 'all' ? ' on' : '') + '" data-act="lpwScope" data-v="all">全部講師 <small>' + rows.length + ' 位</small></button></div>';
    return '<div class="lpw" id="lpw" role="region" aria-label="寄課前確認給講師">' +
      '<div class="lpw-h"><b>' + (w.only ? '寄課前確認給這位講師' : '寄課前確認給講師') + '</b><button class="btn sm ghost" data-act="lpwClose" aria-label="關閉">✕</button></div>' +
      scopes + '<div class="lpw-ps">' + people + '</div>' +
      '<div class="lpw-mail"><div><span class="k">主旨</span>【請填講師課前確認】' + e(c.title) + '</div>' +
        '<div><span class="k">內容</span>授課日期與地點、「開啟講師專區填寫」按鈕（每位講師自己的專屬連結，填寫後仍可修改、也可上傳講義）</div>' +
        '<div><span class="k">寄給</span>每位講師一封，只寄給本人，不會副本給其他講師</div></div>' +
      (w.msg ? '<div class="lpw-msg">' + w.msg + '</div>' : '') +
      '<div class="lpw-b"><button class="btn" data-act="lpwTest"' + (w.busy || !n ? ' disabled' : '') + '>先寄測試信給我</button>' +
        '<button class="btn primary" data-act="lpwSend"' + (w.busy || !n ? ' disabled' : '') + '>' + (w.busy ? '處理中…' : n ? '寄給 ' + n + ' 位講師' : '請勾選講師') + '</button></div></div>';
  }

  var renderCourse0 = window.renderCourse;
  window.renderCourse = function () {
    renderCourse0.apply(this, arguments);
    if (!S.detail || S.tab !== 'lecturer' || S.prepEdit) return;
    var rows = S.lecDash || []; if (!rows.length) return;
    var edit = document.querySelector('.mod-body [data-act="prepEdit"]'); if (!edit) return;
    // 卡片右上：寄信按鈕
    var btn = document.createElement('button');
    btn.className = 'btn sm primary'; btn.setAttribute('data-act', 'lpwOpen'); btn.style.marginLeft = 'auto';
    btn.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 3 10.5 13.5"/><path d="M21 3 14.5 21l-4-7.5L3 9.5z"/></svg>寄課前確認給講師';
    edit.style.marginLeft = '0'; edit.parentNode.insertBefore(btn, edit);
    if (S.lpw) edit.closest('.row').insertAdjacentHTML('afterend', panelHtml());
    // 每列：寄信按鈕、最近寄出時間
    rows.forEach(function (r) {
      var row = document.getElementById('lx-' + r.lecturer_id); if (!row) return;
      var copy = row.querySelector('.lx-top [data-copy]');
      if (copy) {
        var wrap = document.createElement('span'); wrap.className = 'lp-acts';
        copy.parentNode.insertBefore(wrap, copy);
        var sb = document.createElement('button');
        sb.className = 'btn sm'; sb.setAttribute('data-act', 'lpwOne'); sb.setAttribute('data-lid', r.lecturer_id); sb.setAttribute('data-stop', '1');
        sb.textContent = '寄信'; sb.title = '寄課前確認給' + (lecOf(r).name || r.name);
        wrap.appendChild(sb); wrap.appendChild(copy);
      }
      if (r.prep_mail_at) {
        var stc = row.querySelector('.lx-top .lx-st');
        if (stc) stc.insertAdjacentHTML('afterend', '<div class="lp-sent">已寄 ' + e(when(r.prep_mail_at)) + '</div>');
      }
    });
  };

  function reloadDash() {
    var cid = S.detail.course.course_id;
    return window.call('api_lecturerDashboard', window.getToken(), cid).then(function (d) { if (S.detail && S.detail.course.course_id === cid) { S.lecDash = d || []; window.renderCourse(); } });
  }
  function send(test) {
    var w = S.lpw, ids = chosen().map(function (r) { return r.lecturer_id; });
    if (!ids.length || w.busy) return;
    w.busy = true; w.msg = ''; window.renderCourse();
    rpc('admin_lec_prep_send', { p_course: S.detail.course.course_id, p_ids: ids, p_test: !!test }).then(function (r) {
      w.busy = false;
      if (test) { w.msg = '✓ 測試信已寄到 ' + e(r.to) + '（以 ' + e(r.sample) + ' 的內容為例），約 1 分鐘內收到。確認沒問題再按「寄給講師」。'; window.renderCourse(); return; }
      var extra = [];
      if ((r.today || []).length) extra.push('今天已寄過、未重複寄：' + r.today.join('、'));
      if ((r.no_email || []).length) extra.push('沒有信箱：' + r.no_email.join('、'));
      S.lpw = null;
      window.toast('已排入 ' + r.queued + ' 封課前確認信，約 1 分鐘內寄出' + (extra.length ? '（' + extra.join('；') + '）' : ''));
      reloadDash();
    }, function (er) { w.busy = false; window.renderCourse(); window.showError(er); });
  }

  document.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-act^="lpw"]'); if (!b) return;
    if (b.disabled) return;
    ev.preventDefault(); ev.stopPropagation();
    var act = b.getAttribute('data-act');
    switch (act) {
      case 'lpwOpen': openPanel(''); break;
      case 'lpwOne': openPanel(b.getAttribute('data-lid')); break;
      case 'lpwClose': S.lpw = null; window.renderCourse(); break;
      case 'lpwScope': {
        var w = S.lpw, v = b.getAttribute('data-v'); w.scope = v;
        (S.lecDash || []).forEach(function (r) { w.pick[r.lecturer_id] = canSend(r) && (v === 'all' || !r.prep_done); });
        w.msg = ''; window.renderCourse(); break;
      }
      case 'lpwTest': send(true); break;
      case 'lpwSend': send(false); break;
    }
  }, true);
  document.addEventListener('change', function (ev) {
    var t = ev.target; if (!t.hasAttribute || !t.hasAttribute('data-lpw-pick') || !S.lpw) return;
    S.lpw.pick[t.getAttribute('data-lpw-pick')] = t.checked; S.lpw.msg = ''; window.renderCourse();
  }, true);
  // 換課程或換分頁時收起
  var openCourse0 = window.openCourse;
  window.openCourse = function () { S.lpw = null; return openCourse0.apply(this, arguments); };

  var css = document.createElement('style');
  css.textContent =
    '.lp-acts{display:inline-flex;gap:6px}.lp-sent{font-size:12px;color:#2b6a9b;margin-top:4px;white-space:nowrap}' +
    '.lpw{border-radius:16px;background:#f3f7fd;box-shadow:inset 0 0 0 1.5px #9fbfe0;padding:14px 16px;display:flex;flex-direction:column;gap:12px}' +
    '.lpw-h{display:flex;align-items:center;justify-content:space-between}.lpw-h b{font-size:16px;color:#1d3d63}' +
    '.lpw-sc{display:flex;flex-wrap:wrap;gap:8px}' +
    '.lpw-op{min-height:40px;padding:0 14px;border-radius:999px;border:0;background:#fff;box-shadow:inset 0 0 0 1px #c5d6ea;font:inherit;font-size:14px;font-weight:700;color:#2b4a72;cursor:pointer}' +
    '.lpw-op.on{background:#2b6a9b;color:#fff;box-shadow:none}.lpw-op small{font-weight:400;margin-left:4px}' +
    '.lpw-ps{display:flex;flex-direction:column;gap:6px;background:#fff;border-radius:12px;padding:8px 12px}' +
    '.lpw-p{display:flex;flex-wrap:wrap;align-items:center;gap:10px;min-height:40px;font-size:15px;cursor:pointer}.lpw-p input{width:18px;height:18px}' +
    '.lpw-p.off{cursor:default;color:#7a6a58}' +
    '.lpw-mail{font-size:14px;color:#2b4a72;display:flex;flex-direction:column;gap:4px}.lpw-mail .k{display:inline-block;min-width:44px;color:#5b7698;margin-right:6px}' +
    '.lpw-msg{font-size:14px;background:#fff;border-radius:10px;padding:8px 12px;color:#1f6b33}' +
    '.lpw-b{display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap}';
  document.head.appendChild(css);
})();
