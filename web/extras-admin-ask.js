// 共用的「寄信／取消前確認框」（防呆盤點 12/18 前第 ② 項）
// - 取代瀏覽器內建的 confirm()：內建瀏覽器會自動按取消，且無法列出收件人
// - window.wcpAsk({ title, body, names, more, ok, danger }, onOk)
//   names：收件人姓名清單（可展開查看）；more：額外說明（例如會遞補誰）
// - window.wcpNamesHtml(names) 給其他畫面內的確認區塊共用
(function () {
  'use strict';
  function e(s) { return window.esc ? window.esc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  window.wcpNamesHtml = function (names, label) {
    names = (names || []).filter(Boolean);
    if (!names.length) return '';
    return '<details class="wa-names"><summary>' + e(label || '顯示收件人') + '（' + names.length + ' 位）</summary><div>' +
      names.map(function (n, i) { return '<span>' + (i + 1) + '. ' + e(n) + '</span>'; }).join('') + '</div></details>';
  };

  var cur = null;
  function close() { var el = document.getElementById('wa-ov'); if (el) el.remove(); cur = null; document.removeEventListener('keydown', onKey, true); }
  function onKey(ev) { if (ev.key === 'Escape') { ev.preventDefault(); close(); } }
  window.wcpAsk = function (o, onOk) {
    close();
    cur = { onOk: onOk, onAlt: o.alt && o.alt.run };
    var html = '<div class="wa-ov" id="wa-ov" role="dialog" aria-modal="true" aria-labelledby="wa-t"><div class="wa-card">' +
      '<h2 id="wa-t">' + e(o.title || '確定要執行嗎？') + '</h2>' +
      (o.body ? '<p class="wa-body">' + o.body + '</p>' : '') +
      (o.more ? '<div class="wa-more">' + o.more + '</div>' : '') +
      window.wcpNamesHtml(o.names, o.namesLabel) +
      '<div class="wa-act"><button class="btn" data-wa="no">再看看</button>' + (o.alt ? '<button class="btn" data-wa="alt">' + e(o.alt.label) + '</button>' : '') + '<button class="btn primary' + (o.danger ? ' wa-danger' : '') + '" data-wa="ok">' + e(o.ok || '確定') + '</button></div>' +
      '</div></div>';
    document.body.insertAdjacentHTML('beforeend', html);
    document.addEventListener('keydown', onKey, true);
    var ok = document.querySelector('#wa-ov [data-wa="ok"]'); if (ok) ok.focus();
  };
  document.addEventListener('click', function (ev) {
    if (!cur) return;
    var ov = document.getElementById('wa-ov'); if (!ov) return;
    var b = ev.target.closest && ev.target.closest('[data-wa]');
    if (!b) { if (ev.target === ov) { ev.preventDefault(); close(); } return; }
    ev.preventDefault(); ev.stopPropagation();
    var which = b.getAttribute('data-wa'), fn = which === 'ok' ? cur.onOk : which === 'alt' ? cur.onAlt : null;
    close();
    if (fn) fn();
  }, true);

  /* 承辦人取消報名（防呆④）：先算出會遞補誰、距離開課多久，再讓承辦人決定
     done(result)：result = { cancelled, promoted, skipped } */
  window.wcpCancelFlow = function (regIds, done, reason) {
    var A = window.WCP_ADMIN; if (!A || !regIds || !regIds.length) return;
    A.rpc('admin_cancel_preview', { p_regs: regIds }).then(function (P) {
      var items = P.items || [], pn = P.promote_names || [], n = items.length;
      if (!n) { window.toast('這些報名都已經取消'); return; }
      var head = '課程：' + e(P.course_title) + (P.first_txt ? '（' + e(P.first_txt) + ' 開課）' : '') + '<br>被取消的人會收到取消通知信。';
      function run(promote) {
        var res = { cancelled: 0, promoted: 0, skipped: 0 };
        window.setBusy && window.setBusy(true);
        regIds.reduce(function (p, id) {
          return p.then(function () {
            return A.rpc('admin_cancel_registration', { p_reg: id, p_reason: reason || '承辦人取消', p_promote: promote }).then(function (r) {
              if (r && r.ok === false) return;
              res.cancelled++; if (r.promoted_reg_id) res.promoted++; if (r.promote_skipped) res.skipped++;
              (res.ids = res.ids || []).push(id);
            });
          });
        }, Promise.resolve()).then(function () {
          window.setBusy && window.setBusy(false);
          window.toast('已取消 ' + res.cancelled + ' 筆' + (res.promoted ? '，' + res.promoted + ' 位候補已轉正並收到通知' : '') + (res.skipped && !res.promoted ? '，未遞補候補' : ''));
          // 10 分鐘內可復原：記下剛取消的報名，學員報名分頁上方會出現「復原」
          if (res.ids && res.ids.length) window.wcpLastCancel = { cid: (window.st && window.st.detail && window.st.detail.course.course_id) || '', ids: res.ids, at: Date.now(),
            names: items.filter(function (x) { return res.ids.indexOf(x.reg_id) >= 0; }).map(function (x) { return x.name; }) };
          if (done) done(res);
        }, function (er) { window.setBusy && window.setBusy(false); window.showError(er); if (done) done(res); });
      }
      var title = '取消 ' + n + ' 筆報名？';
      if (P.started) {
        window.wcpAsk({ title: title, body: head, more: '課程已經開始，<b>不會遞補候補</b>。', names: items.map(function (x) { return x.name; }), namesLabel: '顯示要取消的人', ok: '確定取消', danger: true }, function () { run(false); });
      } else if (!pn.length) {
        window.wcpAsk({ title: title, body: head, more: P.waitlisted ? '同名額的候補已經沒有人，名額會空出來。' : '目前沒有候補，名額會空出來，報名頁可以再報名。', names: items.map(function (x) { return x.name; }), namesLabel: '顯示要取消的人', ok: '確定取消', danger: true }, function () { run(false); });
      } else if (P.within48) {
        window.wcpAsk({ title: title, body: head, more: '距離開課只剩約 <b>' + e(P.hours_left) + ' 小時</b>，臨時遞補的人可能來不及安排。<br>若遞補，會依序轉正：<b>' + pn.map(e).join('、') + '</b>，並寄轉正通知信。', names: items.map(function (x) { return x.name; }), namesLabel: '顯示要取消的人', ok: '取消並遞補 ' + pn.length + ' 位', alt: { label: '只取消、不遞補', run: function () { run(false); } } }, function () { run(true); });
      } else {
        window.wcpAsk({ title: title, body: head, more: '會依序遞補：<b>' + pn.map(e).join('、') + '</b>，他們會收到轉正通知信。', names: items.map(function (x) { return x.name; }), namesLabel: '顯示要取消的人', ok: '取消並遞補', danger: true }, function () { run(null); });
      }
    }, function (er) { window.showError(er); });
  };

  var css = document.createElement('style');
  css.textContent =
    '.wa-ov{position:fixed;inset:0;background:rgba(32,27,22,.42);display:flex;align-items:center;justify-content:center;z-index:9999;padding:16px}' +
    '.wa-card{background:#fff;border-radius:16px;max-width:520px;width:100%;padding:20px 22px;box-shadow:0 12px 40px rgba(0,0,0,.25);display:flex;flex-direction:column;gap:12px;max-height:86vh;overflow:auto}' +
    '.wa-card h2{margin:0;font-size:20px;line-height:1.4;color:#201b16}' +
    '.wa-body{margin:0;font-size:16px;line-height:1.7;color:#2d2620}' +
    '.wa-more{font-size:15px;line-height:1.7;background:#fff6e0;color:#5c3800;border-radius:12px;padding:10px 14px;box-shadow:inset 0 0 0 1.5px #f0b45a}' +
    '.wa-names{font-size:15px;background:#f7f3ee;border-radius:12px;padding:8px 14px}.wa-names summary{cursor:pointer;font-weight:700;color:#2d2620}' +
    '.wa-names div{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:4px 12px;margin-top:8px;max-height:220px;overflow:auto;color:#2d2620}' +
    '.wa-act{display:flex;justify-content:flex-end;gap:8px;margin-top:4px}.wa-act .btn{min-height:42px}.wa-danger{background:#a32d2d!important;color:#fff!important}';
  document.head.appendChild(css);
})();
