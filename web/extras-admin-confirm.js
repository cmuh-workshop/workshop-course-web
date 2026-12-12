// 課前確認信「範例二」＝報名確認信（12/11 設計稿）：與開課通知同一套海報風格
// - 右側是實際寄出的信件預覽；按「✎ 修改信件內容」可在預覽裡直接改開頭、報到時間、課前準備、LINE 群組說明、上課須知，
//   左側可改主旨、LINE 邀請連結、QR 圖片網址；儲存後這門課寄出的報名確認信都套用
// - 上課日期時間、地點、時數、課程說明由課程設定自動帶入
// - 先寄測試信給我（副本：這門課的「測試信另寄給」）→ 寄給報名名單上勾選的人，一人一封
(function () {
  'use strict';
  var A = window.WCP_ADMIN;
  if (!A || !window.st) return;
  var S = window.st;
  function e(s) { return window.esc(s); }
  function rpc(fn, args) { return A.rpc(fn, args || {}); }
  function $(id) { return document.getElementById(id); }

  function state() {
    var cid = S.detail.course.course_id;
    if (!S.rcf || S.rcf.cid !== cid) { S.rcf = { cid: cid, pv: null, edit: null, busy: false, msg: '', ask: false }; loadPv(); }
    return S.rcf;
  }
  function loadPv() {
    var w = S.rcf, cid = w.cid;
    A.mailFn({ action: 'confirm_preview', course_id: cid }).then(function (r) {
      if (S.rcf === w) { w.pv = r; window.renderCourse(); }
    }, function (er) { if (S.rcf === w) { w.pv = { err: (er && er.message) || '預覽載入失敗' }; window.renderCourse(); } });
  }
  var THEMES = [['navy', '藍', '#1f4a8f'], ['teal', '綠', '#17635f'], ['purple', '紫', '#4f3d8f'], ['wine', '紅', '#8a2f45']];
  function loadEdit(theme) {
    var w = S.rcf, cid = w.cid, keep = theme && w.edit && w.edit.f;
    if (keep) readFields();
    var texts = keep ? w.edit.texts : {}, f0 = keep ? w.edit.f : null;
    if (keep) { var fr = $('rcf-ed'), doc = fr && fr.contentDocument; if (doc) doc.querySelectorAll('[data-edit]').forEach(function (el) { texts[el.getAttribute('data-edit')] = el.innerText; }); }
    w.edit = { loading: true, texts: texts, f: f0 }; window.renderCourse();
    A.mailFn({ action: 'confirm_preview', course_id: cid, editable: true, theme: theme || '' }).then(function (r) {
      if (S.rcf !== w || !w.edit) return;
      var c = r.content || {};
      var f = f0 || { subject: c.subject || r.subject || '', line_url: c.line_url || '', line_qr: c.line_qr || '' };
      f.theme = r.theme;
      w.edit = { html: r.html, texts: texts, f: f };
      window.renderCourse();
    }, function (er) { if (S.rcf === w) { w.edit = null; window.renderCourse(); window.showError(er); } });
  }
  function bindEdit() {
    var w = S.rcf, f = $('rcf-ed'); if (!w || !w.edit || !f) return;
    var hook = function () {
      var doc = f.contentDocument; if (!doc) return;
      doc.querySelectorAll('[data-edit]').forEach(function (el) {
        var k = el.getAttribute('data-edit');
        try { el.contentEditable = 'plaintext-only'; } catch (er) { el.contentEditable = 'true'; }
        if (el.contentEditable !== 'plaintext-only') el.contentEditable = 'true';
        if (w.edit.texts[k] !== undefined) el.innerText = w.edit.texts[k];
        el.addEventListener('input', function () { w.edit.texts[k] = el.innerText; });
      });
    };
    if (f.contentDocument && f.contentDocument.readyState === 'complete' && f.contentDocument.querySelector('[data-edit]')) hook(); else f.addEventListener('load', hook);
  }
  function readFields() {
    var w = S.rcf; if (!w.edit || !w.edit.f) return;
    ['subject', 'line_url', 'line_qr'].forEach(function (k) { var el = $('rcf-' + k); if (el) w.edit.f[k] = el.value; });
  }
  function saveEdit(reset) {
    var w = S.rcf, ed = w.edit; if (!ed || ed.busy) return;
    readFields();
    var f = $('rcf-ed'), doc = f && f.contentDocument, p = {};
    if (!reset) {
      ['lead', 'checkin', 'prep', 'line_text', 'notes'].forEach(function (k) {
        var el = doc && doc.querySelector('[data-edit="' + k + '"]');
        p[k] = el ? el.innerText.trim() : (ed.texts[k] || '');
      });
      p.subject = (ed.f.subject || '').trim(); p.line_url = (ed.f.line_url || '').trim(); p.line_qr = (ed.f.line_qr || '').trim(); p.theme = ed.f.theme || '';
    }
    ed.busy = true; window.renderCourse();
    rpc('admin_confirm_mail_set', { p_course: w.cid, p: p }).then(function () {
      w.edit = null; w.pv = null; loadPv();
      window.toast(reset ? '已還原預設內容' : '已儲存報名確認信內容');
    }, function (er) { ed.busy = false; window.renderCourse(); window.showError(er); });
  }
  function send(test, ids) {
    var w = S.rcf; if (w.busy) return;
    w.busy = true; w.msg = ''; window.renderCourse();
    rpc('admin_reg_confirm_send', { p_course: w.cid, p_regs: ids || [], p_test: !!test }).then(function (r) {
      w.busy = false; w.ask = false;
      if (test) w.msg = '✓ 測試信已寄到 ' + e(r.to) + (r.cc ? '、' + e(r.cc.split(',').join('、')) : '') + '，約 1 分鐘內收到（主旨開頭為【測試】）。';
      else { w.msg = ''; window.toast('已排入 ' + r.queued + ' 封報名確認信，約 1 分鐘內寄出' + ((r.noEmail || []).length ? '；沒有信箱：' + r.noEmail.join('、') : '')); }
      window.renderCourse();
    }, function (er) { w.busy = false; window.renderCourse(); window.showError(er); });
  }

  function cardHtml(selRows) {
    var w = state(), to = selRows.filter(function (r) { return r.email && r.status !== 'cancelled'; }), n = window.noticeState();
    var ex = function (k, label) { return '<button class="btn sm' + (n.ex === k ? ' on' : '') + '" data-act="ntEx" data-ex="' + k + '">' + label + '</button>'; };
    var head = '<div class="row" style="justify-content:space-between"><h2 style="font-size:16px;margin:0">課前確認信<span class="small muted" style="font-weight:400">（寄給上方勾選的報名者）</span></h2>' +
      '<div class="row">' + ex('1', '範例一') + ex('2', '範例二・報名確認信') + ex('3', '範例三・出席確認信') + '</div></div>';
    var left, right;
    if (w.edit) {
      var ed = w.edit, f = ed.f || {};
      left = '<div class="stack rcf-l">' +
        '<div class="rcf-tip"><b>修改信件內容</b><br>右側虛線框可直接打字（開頭、報到時間、課前準備、LINE 群組說明、上課須知）；課前準備與上課須知每行一項，課前準備格式為「圖示 標題｜說明」。</div>' +
        (ed.loading ? '' : '<div class="f"><span>配色</span><div class="rcf-th">' + THEMES.map(function (t) {
            return '<button class="rcf-sw' + (f.theme === t[0] ? ' on' : '') + '" data-act="rcfTheme" data-v="' + t[0] + '" style="--c:' + t[2] + '" aria-pressed="' + (f.theme === t[0]) + '"><i></i>' + t[1] + '</button>'; }).join('') +
          '</div><span class="small muted">同時段的課選不同顏色，學員比較好區分</span></div>' +
          '<label class="f"><span>主旨</span><input type="text" id="rcf-subject" value="' + e(f.subject) + '"></label>' +
          '<label class="f"><span>LINE 群組邀請連結（選填）</span><input type="url" id="rcf-line_url" value="' + e(f.line_url) + '" placeholder="https://line.me/ti/g/…"></label>' +
          '<label class="f"><span>LINE 群組 QR Code 圖片網址（選填）</span><input type="url" id="rcf-line_qr" value="' + e(f.line_qr) + '" placeholder="https://…/line-qr.png"></label>' +
          '<p class="small muted" style="margin:0">有邀請連結，信裡會出現綠色「加入 LINE 群組」按鈕；QR Code 需要可公開開啟的圖片網址。</p>') +
        '<div class="row"><button class="btn sm ghost" data-act="rcfReset"' + (ed.busy ? ' disabled' : '') + '>還原預設</button><span style="flex:1"></span>' +
          '<button class="btn sm" data-act="rcfCancel">取消</button><button class="btn sm primary" data-act="rcfSave"' + (ed.busy || ed.loading ? ' disabled' : '') + '>' + (ed.busy ? '儲存中…' : '儲存信件內容') + '</button></div></div>';
      right = '<div class="rcf-pv editing"><div class="rcf-pv-h"><b>修改中</b><span>預覽以 ○○○ 代替姓名</span></div>' +
        (ed.loading ? '<div class="rcf-empty">載入中…</div>' : '<iframe id="rcf-ed" class="rcf-frame" sandbox="allow-same-origin" title="修改信件內容" srcdoc="' + e(ed.html) + '"></iframe>') + '</div>';
    } else {
      var p = w.pv;
      left = '<div class="stack rcf-l">' +
        '<div class="rcf-tip">報名確認信：上課資訊、課前準備、LINE 共學群組、上課須知，一人一封寄給勾選的報名者；信裡有「查看或取消報名」（3 天內免登入）和「加入行事曆」。</div>' +
        (p && p.subject ? '<div class="small"><span class="muted">主旨</span>　<b>' + e(p.subject) + '</b></div>' : '') +
        '<div class="small muted">測試信寄給：你' + (S.rcfCc ? '、' + e(S.rcfCc.split(',').join('、')) : '') + '</div>' +
        (w.msg ? '<div class="rcf-msg">' + w.msg + '</div>' : '') +
        (w.ask ? '<div class="rcf-ask">確定寄出報名確認信給勾選的 <b>' + to.length + '</b> 人？一人一封。' + (window.wcpNamesHtml ? window.wcpNamesHtml(to.map(function (r) { return r.name; })) : '') + '<div class="row" style="margin-top:8px"><button class="btn sm" data-act="rcfAsk" data-v="0">再看看</button><button class="btn sm primary" data-act="rcfSend"' + (w.busy ? ' disabled' : '') + '>' + (w.busy ? '排入中…' : '確定寄出') + '</button></div></div>'
          : '<div class="row"><button class="btn" data-act="rcfTest"' + (w.busy ? ' disabled' : '') + '>先寄測試信給我</button>' +
            '<button class="btn primary" data-act="rcfAsk" data-v="1"' + (to.length && !w.busy ? '' : ' disabled') + '>' + (to.length ? '一鍵寄出報名確認信（' + to.length + ' 人）' : '請先在上方勾選報名者') + '</button></div>') +
        '</div>';
      right = '<div class="rcf-pv"><div class="rcf-pv-h"><b>信件預覽</b><span>實際寄出的樣子（姓名以 ○○○ 代替）</span><span style="flex:1"></span>' +
        (p && p.html ? '<button class="btn sm" data-act="rcfEdit">✎ 修改信件內容</button>' : '') + '</div>' +
        (!p ? '<div class="rcf-empty">預覽載入中…</div>' : p.err ? '<div class="rcf-empty" style="color:#a32d2d">' + e(p.err) + '</div>'
          : '<iframe class="rcf-frame" sandbox="" title="信件預覽" srcdoc="' + e(p.html) + '"></iframe>') +
        '<div class="rcf-pv-f">預覽中的按鈕不會動作；實際信件的「查看或取消報名」會帶每位學員自己的免登入連結。</div></div>';
    }
    return '<div class="card stack" id="nt-card">' + head + '<div class="rcf-cols">' + left + right + '</div></div>';
  }

  var noticeCard0 = window.noticeCard;
  window.noticeCard = function (selRows) {
    if (!S.detail || window.noticeState().ex !== '2') return noticeCard0.apply(this, arguments);
    return cardHtml(selRows || []);
  };
  var renderCourse0 = window.renderCourse;
  window.renderCourse = function () {
    if (S.rcf && S.rcf.edit && S.rcf.edit.f) readFields();
    renderCourse0.apply(this, arguments);
    if (S.rcf && S.rcf.edit) bindEdit();
  };
  var openCourse0 = window.openCourse;
  window.openCourse = function (id) {
    S.rcf = null; S.rcfCc = '';
    rpc('admin_course_test_cc', { p_course: id }).then(function (r) { S.rcfCc = r.test_cc || ''; }, function () { /* 略過 */ });
    return openCourse0.apply(this, arguments);
  };

  document.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-act^="rcf"]'); if (!b || b.disabled) return;
    ev.preventDefault(); ev.stopPropagation();
    var w = S.rcf, act = b.getAttribute('data-act');
    switch (act) {
      case 'rcfEdit': loadEdit(); break;
      case 'rcfTheme': if (w.edit && w.edit.f && w.edit.f.theme !== b.getAttribute('data-v')) loadEdit(b.getAttribute('data-v')); break;
      case 'rcfCancel': w.edit = null; window.renderCourse(); break;
      case 'rcfSave': saveEdit(false); break;
      case 'rcfReset': saveEdit(true); break;
      case 'rcfTest': send(true); break;
      case 'rcfAsk': w.ask = b.getAttribute('data-v') === '1'; window.renderCourse(); break;
      case 'rcfSend': {
        var ids = (S.regs || []).filter(function (r) { return S.regSel && S.regSel[r.reg_id] && r.status !== 'cancelled' && r.email; }).map(function (r) { return r.reg_id; });
        send(false, ids); break;
      }
    }
  }, true);

  var css = document.createElement('style');
  css.textContent =
    '.rcf-cols{display:flex;flex-wrap:wrap;gap:16px;align-items:flex-start}.rcf-l{flex:1 1 300px;min-width:0}' +
    '.rcf-tip{font-size:14px;line-height:1.7;background:#f3f7fd;color:#2b4a72;border-radius:12px;padding:10px 14px}' +
    '.rcf-msg{font-size:14px;background:#eef7ea;color:#1f6b33;border-radius:10px;padding:8px 12px}' +
    '.rcf-ask{font-size:14px;background:#fff6e0;border-radius:12px;padding:10px 14px;box-shadow:inset 0 0 0 1.5px #f0861a}' +
    '.rcf-pv{flex:999 1 480px;min-width:0;background:#fff;border-radius:14px;box-shadow:inset 0 0 0 1px #c5d6ea;overflow:hidden}.rcf-pv.editing{box-shadow:inset 0 0 0 2px #2b6a9b}' +
    '.rcf-pv-h{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:10px 14px;background:#eaf1fa;border-bottom:1px solid #c5d6ea;color:#2b4a72;font-size:13px}.rcf-pv-h b{font-size:14px;color:#1d3d63}' +
    '.rcf-frame{display:block;width:100%;height:620px;border:0;background:#eef2f8}.rcf-empty{padding:40px 16px;text-align:center;color:#5b7698;font-size:14px}' +
    '.rcf-pv-f{padding:8px 14px;font-size:12px;color:#5b7698;border-top:1px solid #eef3f9}' +
    '.rcf-th{display:flex;gap:8px;flex-wrap:wrap;margin:4px 0}.rcf-sw{display:inline-flex;align-items:center;gap:6px;min-height:38px;padding:0 12px;border-radius:999px;border:0;background:#fff;box-shadow:inset 0 0 0 1px #d9c9b2;font:inherit;font-size:14px;cursor:pointer}' +
    '.rcf-sw i{width:16px;height:16px;border-radius:50%;background:var(--c)}.rcf-sw.on{box-shadow:inset 0 0 0 2px var(--c);font-weight:700}';
  document.head.appendChild(css);
})();
