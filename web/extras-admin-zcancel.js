// 12/17 學員取消規則
// - 課程設定「學員取消方式」：一般課程型（開課前都可自己取消）／工作坊型（前一個工作日 17:00 後改為申請取消）
// - 取消申請：總控台首頁與課程頁上方出現「取消申請（待處理 N）」；承辦人可「同意取消」（共用取消確認框與 48 小時遞補規則）或回覆一次
(function () {
  'use strict';
  var A = window.WCP_ADMIN;
  if (!A || !window.st) return;
  var S = window.st;
  function e(s) { return window.esc(s); }
  function at5(t) { return String(t || '').slice(5, 16).replace('-', '/'); }
  var H = { home: null, homeAt: 0, cid: '', course: null, busy: {}, draft: {} };

  // 課程設定：學員取消方式（存在 audience_rule.cancel_mode，隨課程一起儲存）
  document.addEventListener('change', function (ev) {
    var t = ev.target; if (!t || !t.matches || !t.matches('select[data-cm]') || !S.form) return;
    var ar = Object.assign({}, S.form.audience_rule || {});
    if (t.value === 'workshop') ar.cancel_mode = 'workshop'; else delete ar.cancel_mode;
    S.form.audience_rule = ar;
  }, true);

  function loadHome(force) {
    if (!force && H.home && Date.now() - H.homeAt < 60000) return;
    H.homeAt = Date.now();
    A.rpc('admin_cancel_reqs', { p_course: '' }).then(function (r) { H.home = r || []; paintHome(); }, function () { /* 舊版資料庫：不顯示 */ });
  }
  function loadCourse(cid, force) {
    if (!force && H.cid === cid && H.course) return;
    H.cid = cid; if (force !== 'keep') H.course = null;
    A.rpc('admin_cancel_reqs', { p_course: cid }).then(function (r) { if (H.cid === cid) { H.course = r || []; paintCourse(); } }, function () { /* 舊版資料庫：不顯示 */ });
  }

  function item(x, showCourse) {
    var pend = x.status === 'pending', busy = !!H.busy[x.id];
    var st = pend ? '<span class="cq-pill w">待處理</span>' : x.status === 'approved' ? '<span class="cq-pill">已同意取消</span>' : '<span class="cq-pill g">已回覆</span>';
    return '<div class="cq-i' + (pend ? ' p' : '') + '">' +
      '<div class="cq-h"><button class="cq-nm" data-act="rhOpen" data-v="' + e(x.reg_id) + '">' + e(x.name || '') + '</button>' +
        '<span class="cq-u">' + e([x.emp_id, x.unit].filter(Boolean).join('．')) + '</span>' + st + '<span class="sp"></span><span class="cq-t">' + e(at5(x.at)) + ' 送出</span></div>' +
      (showCourse ? '<button class="cq-c" data-act="cqOpen" data-v="' + e(x.course_id) + '">' + e(x.title || x.course_id) + ' <small>' + e(x.first_txt || '') + ' 開課 ›</small></button>' : '') +
      '<div class="cq-r"><span class="cq-k">' + e(x.kind) + '</span>' + (x.message ? e(x.message) : '') + '</div>' +
      (pend ? '<textarea class="cq-ta" data-cqd="' + x.id + '" maxlength="1000" rows="2" placeholder="回覆內容（不同意取消時填寫，例如：已安排代班，請照常出席；只能回覆一次，學員會收到信）">' + e(H.draft[x.id] || '') + '</textarea>' +
        '<div class="cq-a"><button class="btn sm" data-act="cqReply" data-v="' + x.id + '"' + (busy ? ' disabled' : '') + '>送出回覆</button>' +
        '<button class="btn sm primary" data-act="cqOk" data-v="' + x.id + '"' + (busy ? ' disabled' : '') + '>同意取消</button></div>'
        : x.status === 'replied' ? '<div class="cq-rp">回覆（' + e(at5(x.handled_at)) + '）：' + e(x.reply) + '</div>' : '') +
      '</div>';
  }
  function card(list, showCourse, id) {
    var pend = list.filter(function (x) { return x.status === 'pending'; }), done = list.filter(function (x) { return x.status !== 'pending'; });
    if (!pend.length && !done.length) return '';
    return '<div id="' + id + '" class="cq"><div class="cq-hd"><b>🙋 取消申請' + (pend.length ? '（待處理 ' + pend.length + '）' : '') + '</b>' +
      '<span class="muted small">工作坊型課程過了自行取消期限後，學員送出的申請</span></div>' +
      pend.map(function (x) { return item(x, showCourse); }).join('') +
      (done.length ? '<details class="cq-done"><summary>已處理（' + done.length + '）</summary>' + done.map(function (x) { return item(x, showCourse); }).join('') + '</details>' : '') +
      '</div>';
  }
  function keepDrafts() { document.querySelectorAll('[data-cqd]').forEach(function (t) { H.draft[t.getAttribute('data-cqd')] = t.value; }); }
  function paintHome() {
    if (S.view !== 'list') return;
    keepDrafts();
    var old = document.getElementById('cq-home'), h = card((H.home || []).filter(function (x) { return x.status === 'pending'; }), true, 'cq-home');
    if (old) { if (h) old.outerHTML = h; else old.remove(); return; }
    if (!h) return;
    var anchor = document.getElementById('mb2');
    if (anchor) anchor.insertAdjacentHTML('afterend', h);
    else { var pg = document.querySelector('#app .pg2'); if (pg) pg.insertAdjacentHTML('afterbegin', h); }
  }
  function paintCourse() {
    if (S.view !== 'course' || !S.detail || (S.tab !== 'overview' && S.tab !== 'reg')) return;
    if (!H.course || H.cid !== S.detail.course.course_id) return;
    keepDrafts();
    var old = document.getElementById('cq-course'), h = card(H.course, false, 'cq-course');
    if (old) { if (h) old.outerHTML = h; else old.remove(); return; }
    if (!h) return;
    var body = document.querySelector('.mod-body'); if (!body) return;
    var nx = document.getElementById('nx2-wrap'), panel = body.querySelector(':scope > .wcp-panel');
    if (nx) nx.insertAdjacentHTML('afterend', h);
    else if (panel) panel.insertAdjacentHTML('afterend', h);
    else body.insertAdjacentHTML('afterbegin', h);
  }

  var renderList0 = window.renderList;
  window.renderList = function () { var r = renderList0.apply(this, arguments); paintHome(); loadHome(false); return r; };
  var renderCourse0 = window.renderCourse;
  window.renderCourse = function () {
    var r = renderCourse0.apply(this, arguments);
    if (S.detail && (S.tab === 'overview' || S.tab === 'reg')) { if (H.cid !== S.detail.course.course_id) loadCourse(S.detail.course.course_id); else paintCourse(); }
    return r;
  };

  function find(id) {
    return (H.course || []).concat(H.home || []).filter(function (x) { return String(x.id) === String(id); })[0];
  }
  function refresh() { loadHome(true); if (H.cid) loadCourse(H.cid, 'keep'); if (window.loadRegs && S.view === 'course') window.loadRegs(); }

  document.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-act^="cq"]'); if (!b || b.disabled) return;
    var act = b.getAttribute('data-act'), id = b.getAttribute('data-v');
    if (['cqOpen', 'cqOk', 'cqReply'].indexOf(act) < 0) return;
    ev.preventDefault(); ev.stopPropagation();
    if (act === 'cqOpen') { window.openCourse(id); return; }
    var x = find(id); if (!x) return;
    if (act === 'cqOk') {
      // 共用取消確認框：會列出是否遞補、48 小時內先問；取消後申請自動標為「已同意」，學員收到取消信
      window.wcpCancelFlow([x.reg_id], function () { refresh(); }, '學員申請取消：' + x.kind + (x.message ? '（' + x.message + '）' : ''));
      return;
    }
    if (act === 'cqReply') {
      var ta = document.querySelector('[data-cqd="' + id + '"]'), text = ((ta && ta.value) || '').trim();
      if (!text) { window.toast('請先填寫回覆內容'); if (ta) ta.focus(); return; }
      window.wcpAsk({ title: '回覆 ' + e(x.name) + ' 的取消申請？', body: '<b>只能回覆一次</b>，學員會收到信，報名維持正取。<br>學員如果還是要取消，可以再送一次申請。',
        more: '回覆內容：<div style="white-space:pre-line;margin-top:4px">' + e(text) + '</div>', ok: '送出回覆' }, function () {
        H.busy[id] = true; paintHome(); paintCourse();
        A.rpc('admin_cancel_req_reply', { p_req: Number(id), p_text: text }).then(function (r) {
          H.busy[id] = false; delete H.draft[id];
          window.toast(r && r.mailed ? '已回覆，學員會收到信' : '已回覆（這位學員沒有信箱，請另外通知）');
          refresh();
        }, function (er) { H.busy[id] = false; paintHome(); paintCourse(); window.showError(er); });
      });
    }
  }, true);

  // 手動新增：有人候補時，先說明會跳過候補名單並要求填理由（理由記在學員紀錄）
  var W = { why: '' };
  document.addEventListener('input', function (ev) { if (ev.target && ev.target.id === 'wl-why') W.why = ev.target.value; }, true);
  var addReg0 = window.WCP_API && window.WCP_API.api_addReg;
  if (addReg0) window.WCP_API.api_addReg = function (t, id, input) {
    var self = this, args = [].slice.call(arguments);
    if (!input || input.reason) return addReg0.apply(self, args);
    return A.rpc('admin_waitlist_check', { p_course: id, p_job: input.job_category || '' }).then(function (x) {
      if (!x || !x.count) return addReg0.apply(self, args);
      W.why = ''; var okd = false;
      return new Promise(function (resolve, reject) {
        window.wcpAsk({ title: '目前有 ' + x.count + ' 位' + (x.pool_label ? x.pool_label : '') + '學員在候補',
          body: '手動新增會讓 <b>' + e(input.name || input.emp_id || '') + '</b> 直接成為正取，<b>跳過候補名單</b>。<br>如果是名額有空，建議改用「遞補」照候補順序補上。',
          more: '<label style="display:flex;flex-direction:column;gap:6px;margin-top:6px"><b>理由（必填，會記在學員紀錄）</b>' +
            '<textarea id="wl-why" rows="2" maxlength="200" placeholder="例如：講師指定助教、主管核准" style="font:inherit;font-size:16px;border:1px solid #ddd5cb;border-radius:8px;padding:8px 10px"></textarea></label>',
          ok: '仍要新增' }, function () {
          okd = true; var why = String(W.why || '').trim();
          if (!why) { window.toast('請填寫理由'); reject({ ok: false, code: 'VALIDATION', message: '未新增：請填寫理由', details: ['有人候補時手動新增，要填寫理由'] }); return; }
          args[2] = Object.assign({}, input, { reason: why });
          addReg0.apply(self, args).then(resolve, reject);
        });
        // 按「再看看」或關閉：不新增
        var tick = setInterval(function () {
          if (!document.getElementById('wa-ov')) { clearInterval(tick); if (!okd) setTimeout(function () { reject({ ok: false, code: 'VALIDATION', message: '未新增', details: ['已取消新增'] }); }, 0); }
        }, 400);
      });
    });
  };

  // 國定假日清單（工作坊型「前一個工作日」會跳過）
  document.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-act="cqHol"]'); if (!b) return;
    ev.preventDefault(); ev.stopPropagation();
    A.rpc('admin_holidays_get').then(function (list) {
      W.hol = (list || []).join('\n');
      window.wcpAsk({ title: '國定假日', body: '一行一個日期（例如 2027-01-01）。工作坊型課程的自行取消期限「開課前一個工作日 17:00」，會跳過週末和這些日子。',
        more: '<textarea id="wl-hol" rows="12" style="width:100%;box-sizing:border-box;font:inherit;font-size:16px;border:1px solid #ddd5cb;border-radius:8px;padding:8px 10px">' + e(W.hol) + '</textarea>',
        ok: '儲存' }, function () {
        var days = String(W.hol || '').split(/[\s,，、]+/).map(function (x) { return x.trim(); }).filter(Boolean);
        A.rpc('admin_holidays_set', { p_days: days }).then(function (r) { window.toast('已儲存 ' + r.count + ' 天國定假日'); }, function (er) { window.showError(er); });
      });
    }, function (er) { window.showError(er); });
  }, true);
  document.addEventListener('input', function (ev) { if (ev.target && ev.target.id === 'wl-hol') W.hol = ev.target.value; }, true);

  var css = document.createElement('style');
  css.textContent =
    '.cq{display:flex;flex-direction:column;gap:10px;margin:0 0 16px;background:#fff;border-radius:14px;padding:12px 14px;box-shadow:inset 0 0 0 1.5px #f0c46a;border-left:6px solid #e9a300}' +
    '.cq-hd{display:flex;flex-wrap:wrap;align-items:baseline;gap:10px}.cq-hd b{font-size:16px;color:#7a4a00}' +
    '.cq-i{display:flex;flex-direction:column;gap:6px;padding:10px 12px;border-radius:12px;background:#faf8f5}.cq-i.p{background:#fffaf0;box-shadow:inset 0 0 0 1px #f3dca6}' +
    '.cq-h{display:flex;flex-wrap:wrap;align-items:center;gap:8px;font-size:15px}.cq-h .sp{flex:1}.cq-u{color:#5e5750;font-size:14px}.cq-t{color:#6b6257;font-size:13px}' +
    '.cq-nm{all:unset;cursor:pointer;font-weight:700;border-bottom:1.5px dotted #c9a35a}.cq-nm:focus-visible{outline:2px solid #8a5a00}' +
    '.cq-c{all:unset;cursor:pointer;font-weight:700;color:#a65a2a;font-size:14px}.cq-c small{font-weight:400;color:#6b6257;margin-left:4px}' +
    '.cq-pill{font-size:12.5px;font-weight:700;border-radius:999px;padding:1px 9px;background:#ece7df;color:#4b453e}.cq-pill.w{background:#fde7b5;color:#7a4a00}.cq-pill.g{background:#efe3d9;color:#a65a2a}' +
    '.cq-r{font-size:15px;line-height:1.6}.cq-k{display:inline-block;font-weight:700;color:#7a4a00;margin-right:8px}' +
    '.cq-ta{width:100%;box-sizing:border-box;font:inherit;font-size:14px;border:1px solid #d9cdb8;border-radius:10px;padding:8px 10px;resize:vertical}' +
    '.cq-a{display:flex;justify-content:flex-end;gap:8px}.cq-rp{font-size:14px;color:#a65a2a;white-space:pre-line}' +
    '.cq-done summary{cursor:pointer;font-size:14px;color:#5e5750;padding:4px 0}.cq-done .cq-i{margin-top:6px}';
  document.head.appendChild(css);
})();
