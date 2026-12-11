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
    var first = only || (rows.filter(function (r) { return pick[r.lecturer_id]; })[0] || rows[0] || {}).lecturer_id;
    S.lpw = { only: only || '', scope: only ? 'one' : 'todo', pick: pick, busy: false, msg: '', cur: first, pv: {}, testCc: '' };
    var w0 = S.lpw; rpc('admin_course_test_cc', { p_course: S.detail.course.course_id }).then(function (r) { if (S.lpw === w0) { w0.testCc = r.test_cc || ''; window.renderCourse(); } }, function () { /* 略過 */ });
    loadPv(first);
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
      var sub = why ? '<small style="color:#a32d2d">' + e(why) + '</small>' : r.prep_mail_at ? '<small class="muted">上次寄出 ' + e(when(r.prep_mail_at)) + '</small>' : '';
      return '<div class="lpw-p' + (why ? ' off' : '') + '"><label class="lpw-pl"><input type="checkbox" data-lpw-pick="' + e(r.lecturer_id) + '"' + (w.pick[r.lecturer_id] && !why ? ' checked' : '') + (why ? ' disabled' : '') + '>' +
        '<span class="lpw-pi"><span class="lpw-pn"><b>' + e(lecOf(r).name || r.name) + '</b>' + tag + '</span>' + sub + '</span></label>' +
        '<button class="lpw-v' + (w.cur === r.lecturer_id ? ' on' : '') + '" data-act="lpwView" data-lid="' + e(r.lecturer_id) + '">' + (w.cur === r.lecturer_id ? '預覽中' : '看他的信') + '</button></div>';
    }).join('');
    var scopes = w.only ? '' : '<div class="lpw-sc">' +
      '<button class="lpw-op' + (w.scope === 'todo' ? ' on' : '') + '" data-act="lpwScope" data-v="todo">尚未填寫的講師 <small>' + todo.length + ' 位</small></button>' +
      '<button class="lpw-op' + (w.scope === 'all' ? ' on' : '') + '" data-act="lpwScope" data-v="all">全部講師 <small>' + rows.length + ' 位</small></button></div>';
    return '<div class="lpw" id="lpw" role="region" aria-label="寄課前確認給講師">' +
      '<div class="lpw-h"><b>' + (w.only ? '寄課前確認給這位講師' : '寄課前確認給講師') + '</b><button class="btn sm ghost" data-act="lpwClose" aria-label="關閉">✕</button></div>' +
      '<div class="lpw-cols"><div class="lpw-l">' +
      scopes + '<div class="lpw-ps">' + people + '</div>' +
      '<div class="lpw-mail">每位講師一封，只寄給本人，不會副本給其他講師；同一位講師一天只寄一次。右側可逐一查看每位講師收到的信。<br>測試信寄給：你' + (w.testCc ? '、' + e(w.testCc.split(',').join('、')) : '') + '（可在通知中心「寫一封通知」修改）</div>' +
      (w.msg ? '<div class="lpw-msg">' + w.msg + '</div>' : '') +
      '<div class="lpw-b"><button class="btn" data-act="lpwTest"' + (w.busy || !n ? ' disabled' : '') + '>先寄測試信給我</button>' +
        '<button class="btn primary" data-act="lpwSend"' + (w.busy || !n ? ' disabled' : '') + '>' + (w.busy ? '處理中…' : n ? '寄給 ' + n + ' 位講師' : '請勾選講師') + '</button></div></div>' +
      pvHtml() + '</div></div>';
  }

  // 信件預覽：某位講師實際會收到的信（寄信函式產生，按鈕在預覽中不會動作）
  function loadPv(lid) {
    var w = S.lpw; if (!w || !lid || w.pv[lid]) return;
    w.pv[lid] = { loading: true };
    A.mailFn({ action: 'lec_preview', course_id: S.detail.course.course_id, lecturer_id: lid }).then(function (r) {
      if (S.lpw === w) { w.pv[lid] = r; window.renderCourse(); }
    }, function (er) { if (S.lpw === w) { w.pv[lid] = { err: (er && er.message) || '預覽載入失敗' }; window.renderCourse(); } });
  }
  // 直接在預覽框修改：開頭、補充、結尾（虛線框）；講師姓名、授課資訊、按鈕固定
  function loadEdit(keep) {
    var w = S.lpw, lid = w.cur;
    var texts = keep && w.edit ? w.edit.texts : {};
    w.edit = { loading: true, texts: texts };
    window.renderCourse();
    A.mailFn({ action: 'lec_preview', course_id: S.detail.course.course_id, lecturer_id: lid, editable: true }).then(function (r) {
      if (S.lpw === w && w.edit && w.cur === lid) { w.edit = { html: r.html, defaults: r.defaults, texts: texts }; window.renderCourse(); }
    }, function (er) { if (S.lpw === w) { w.edit = null; window.renderCourse(); window.showError(er); } });
  }
  function bindEdit() {
    var w = S.lpw, f = document.getElementById('lpw-ed'); if (!w || !w.edit || !f) return;
    var hook = function () {
      var doc = f.contentDocument; if (!doc) return;
      doc.querySelectorAll('[data-edit]').forEach(function (el) {
        var k = el.getAttribute('data-edit');
        try { el.contentEditable = 'plaintext-only'; } catch (er) { el.contentEditable = 'true'; }
        if (el.contentEditable !== 'plaintext-only') el.contentEditable = 'true';
        if (w.edit.texts[k] !== undefined) el.innerText = w.edit.texts[k];
        el.addEventListener('input', function () { w.edit.texts[k] = el.innerText; w.edit.dirty = true; var sv = document.querySelector('[data-act="lpwEdSave"]'); if (sv) sv.disabled = false; });
      });
    };
    if (f.contentDocument && f.contentDocument.readyState === 'complete' && f.contentDocument.querySelector('[data-edit]')) hook(); else f.addEventListener('load', hook);
  }
  function norm(x) { return String(x || '').replace(/\s+/g, ''); }
  function saveEdit(reset) {
    var w = S.lpw, ed = w.edit; if (!ed || ed.busy) return;
    var f = document.getElementById('lpw-ed'), doc = f && f.contentDocument, t = {};
    ['lead', 'extra', 'note'].forEach(function (k) {
      var el = doc && doc.querySelector('[data-edit="' + k + '"]');
      t[k] = el ? el.innerText : (ed.texts[k] || '');
    });
    var p = reset ? {} : {
      lead: norm(t.lead) === norm(ed.defaults.lead) ? '' : t.lead.trim(),
      extra: String(t.extra || '').trim(),
      note: norm(t.note) === norm(ed.defaults.note) ? '' : t.note.trim()
    };
    ed.busy = true; window.renderCourse();
    rpc('admin_lec_mail_set', { p_course: S.detail.course.course_id, p: p }).then(function () {
      w.edit = null; w.pv = {}; loadPv(w.cur);
      window.toast(reset ? '已還原預設文字' : '已儲存信件內容：寄給這門課所有講師的信都會套用');
    }, function (er) { ed.busy = false; window.renderCourse(); window.showError(er); });
  }
  function pvHtml() {
    var w = S.lpw, p = w.pv[w.cur] || { loading: true };
    if (w.edit) {
      var ed = w.edit;
      return '<div class="lpw-pv editing"><div class="lpw-pv-h"><b>修改信件內容</b><span>直接點虛線框內的文字修改；講師姓名、授課資訊、按鈕由系統自動產生</span></div>' +
        (ed.loading ? '<div class="lpw-pv-empty">載入中…</div>' : '<iframe id="lpw-ed" class="lpw-frame" sandbox="allow-same-origin" title="修改信件內容" srcdoc="' + e(ed.html) + '"></iframe>') +
        '<div class="lpw-ed-b"><span class="small">改的是這門課寄給所有講師的信；提醒信會自動在開頭加上提醒句</span><span style="flex:1"></span>' +
          '<button class="btn sm ghost" data-act="lpwEdReset"' + (ed.busy ? ' disabled' : '') + '>還原預設</button>' +
          '<button class="btn sm" data-act="lpwEdCancel">取消</button>' +
          '<button class="btn sm primary" data-act="lpwEdSave"' + (ed.busy || ed.loading ? ' disabled' : '') + '>' + (ed.busy ? '儲存中…' : '儲存信件內容') + '</button></div></div>';
    }
    var r = (S.lecDash || []).filter(function (x) { return x.lecturer_id === w.cur; })[0] || {};
    var name = lecOf(r).name || r.name || '';
    var body = p.err ? '<div class="lpw-pv-empty" style="color:#a32d2d">' + e(p.err) + '</div>'
      : p.loading ? '<div class="lpw-pv-empty">預覽載入中…</div>'
      : '<iframe class="lpw-frame" sandbox="" title="信件預覽" srcdoc="' + e(p.html) + '"></iframe>';
    return '<div class="lpw-pv"><div class="lpw-pv-h"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 6.5h18v11H3z"/><path d="m3.5 7 8.5 6.5L20.5 7"/></svg>' +
      '<b>信件預覽</b><span>以 ' + e(name) + ' 收到的信為例</span><span style="flex:1"></span>' +
      (p.html ? '<span class="lpw-tag">' + (p.remind ? '提醒信（之前寄過、尚未填寫）' : '第一次寄') + '</span><button class="btn sm" data-act="lpwEdit">✎ 修改信件內容</button>' : '') + '</div>' +
      (p.html ? '<div class="lpw-pv-m"><span>收件者</span><span>' + e(name) + ' 老師' + (p.to ? ' ‹' + e(p.to) + '›' : '（未填信箱）') + '</span><span>主旨</span><b>' + e(p.subject) + '</b></div>' : '') +
      body + '<div class="lpw-pv-f">預覽中的按鈕不會動作；實際信件的按鈕會連到每位講師自己的專屬連結。</div></div>';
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
    bindEdit();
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
      if (test) { w.msg = '✓ 測試信已寄到 ' + e(r.to) + (r.cc ? '、' + e(r.cc.split(',').join('、')) : '') + '（以 ' + e(r.sample) + ' 的內容為例），約 1 分鐘內收到。確認沒問題再按「寄給講師」。'; window.renderCourse(); return; }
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
      case 'lpwView': S.lpw.cur = b.getAttribute('data-lid'); loadPv(S.lpw.cur); if (S.lpw.edit) loadEdit(true); else window.renderCourse(); break;
      case 'lpwEdit': loadEdit(false); break;
      case 'lpwEdCancel': S.lpw.edit = null; window.renderCourse(); break;
      case 'lpwEdSave': saveEdit(false); break;
      case 'lpwEdReset': saveEdit(true); break;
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
    '.lpw-ps{display:flex;flex-direction:column;background:#fff;border-radius:12px;padding:4px 12px}' +
    '.lpw-p{display:flex;align-items:center;gap:10px;min-height:48px;font-size:15px;border-bottom:1px solid #eef3f9;padding:4px 0}.lpw-p:last-child{border-bottom:0}' +
    '.lpw-pl{display:flex;align-items:center;gap:10px;flex:1;min-width:0;cursor:pointer}.lpw-pl input{width:18px;height:18px;flex:none}' +
    '.lpw-pi{display:flex;flex-direction:column;gap:2px;min-width:0}.lpw-pn{display:flex;flex-wrap:wrap;align-items:center;gap:8px}.lpw-pi small{font-size:12px}' +
    '.lpw-p.off .lpw-pl{cursor:default;color:#7a6a58}.lpw-v{flex:none}' +
    '.lpw-mail{font-size:14px;color:#2b4a72;display:flex;flex-direction:column;gap:4px}.lpw-mail .k{display:inline-block;min-width:44px;color:#5b7698;margin-right:6px}' +
    '.lpw-msg{font-size:14px;background:#fff;border-radius:10px;padding:8px 12px;color:#1f6b33}' +
    '.lpw-b{display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap}' +
    '.lpw-cols{display:flex;flex-wrap:wrap;gap:16px;align-items:flex-start}.lpw-l{flex:1 1 340px;min-width:0;display:flex;flex-direction:column;gap:12px}' +
    '.lpw-v{min-height:34px;padding:0 12px;border-radius:999px;border:0;background:#fff;box-shadow:inset 0 0 0 1px #c5d6ea;color:#2b4a72;font:inherit;font-size:13px;cursor:pointer}.lpw-v.on{background:#2b6a9b;color:#fff;box-shadow:none}' +
    '.lpw-pv{flex:999 1 480px;min-width:0;background:#fff;border-radius:14px;box-shadow:inset 0 0 0 1px #c5d6ea;overflow:hidden}' +
    '.lpw-pv-h{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:10px 14px;background:#eaf1fa;border-bottom:1px solid #c5d6ea;color:#2b4a72;font-size:13px}.lpw-pv-h b{font-size:14px;color:#1d3d63}' +
    '.lpw-tag{font-size:12px;padding:2px 10px;border-radius:999px;background:#fff}' +
    '.lpw-pv-m{display:grid;grid-template-columns:52px minmax(0,1fr);gap:4px 8px;padding:10px 16px;border-bottom:1px solid #eef3f9;font-size:13px;color:#4a5a6d}.lpw-pv-m b{color:#1c2430}' +
    '.lpw-frame{display:block;width:100%;height:520px;border:0;background:#f7efe3}.lpw-pv-empty{padding:40px 16px;text-align:center;color:#5b7698;font-size:14px}' +
    '.lpw-pv-f{padding:8px 14px;font-size:12px;color:#5b7698;border-top:1px solid #eef3f9}' +
    '.lpw-pv.editing{box-shadow:inset 0 0 0 2px #2b6a9b}.lpw-ed-b{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:10px 14px;border-top:1px solid #c5d6ea;background:#f3f7fd;color:#2b4a72}';
  document.head.appendChild(css);
})();
