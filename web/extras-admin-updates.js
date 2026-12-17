// 階段二（12/12）：承辦人通知與取消復原
// - 總控台首頁「報名異動」：學員自行取消、回無法出席、候補轉正，看過按「知道了」
// - 學員報名分頁：承辦人剛取消的報名，10 分鐘內上方出現「復原」
(function () {
  'use strict';
  var A = window.WCP_ADMIN;
  if (!A || !window.st) return;
  var S = window.st;
  function e(s) { return window.esc(s); }
  var F = { d: null, at: 0, busy: false };
  var KIND = { self_cancel: ['學員自行取消', 'bad'], pre_no_cancel: ['回無法出席，已取消', 'bad'], pre_no: ['回無法出席（還沒取消，請處理）', 'warn'], promoted: ['候補轉正', 'ok'] };

  function load(force) {
    if (!force && F.d && Date.now() - F.at < 60000) return;
    F.at = Date.now();
    A.rpc('admin_events_feed').then(function (d) { F.d = d; paint(); }, function () { /* 舊版資料庫：不顯示 */ });
  }
  function html() {
    var d = F.d; if (!d || !d.items || !d.items.length) return '<div id="ev2"></div>';
    var by = {}, order = [];
    d.items.forEach(function (x) { if (!by[x.course_id]) { by[x.course_id] = []; order.push(x.course_id); } by[x.course_id].push(x); });
    return '<div id="ev2" class="ev2"><div class="ev2-h"><b>📣 報名異動</b><span>' + d.unseen + ' 則還沒看過</span><span class="sp"></span>' +
      '<button class="mb2-b" data-act="evSeenAll"' + (F.busy ? ' disabled' : '') + '>全部知道了</button></div>' +
      order.map(function (cid) {
        var list = by[cid];
        return '<div class="ev2-c"><button class="ev2-t" data-act="evOpen" data-v="' + e(cid) + '">' + e(list[0].title || cid) + ' <small>' + e(list[0].first_txt || '') + ' 開課 ›</small></button>' +
          list.map(function (x) {
            var k = KIND[x.kind] || [x.kind, ''];
            return '<div class="ev2-r"><span class="t">' + e(String(x.at || '').slice(5).replace('-', '/')) + '</span><span class="n">' + e(x.name || '') + '</span>' +
              '<span class="k ' + k[1] + '">' + e(k[0]) + '</span>' + (x.kind === 'self_cancel' && x.reason && x.reason !== '學員自行取消' ? '<span class="r">原因：' + e(String(x.reason).replace(/^學員自行取消：/, '')) + '</span>' : '') +
              '<button class="ev2-x" data-act="evSeen" data-v="' + x.id + '" title="知道了">✓</button></div>';
          }).join('') + '</div>';
      }).join('') + '</div>';
  }
  function paint() {
    if (S.view !== 'list') return;
    var old = document.getElementById('ev2'), anchor = document.getElementById('mb2');
    if (old) { old.outerHTML = html(); return; }
    if (anchor) anchor.insertAdjacentHTML('afterend', html());
    else { var pg = document.querySelector('#app .pg2'); if (pg) pg.insertAdjacentHTML('afterbegin', html()); }
  }
  var renderList0 = window.renderList;
  window.renderList = function () { var r = renderList0.apply(this, arguments); paint(); load(false); return r; };

  // 學員報名分頁上方：剛取消的報名 10 分鐘內可復原
  function undoBar(c) {
    var L = window.wcpLastCancel;
    if (!L || !c || L.cid !== c.course_id) return '';
    var left = 10 * 60000 - (Date.now() - L.at);
    if (left <= 0) { window.wcpLastCancel = null; return ''; }
    return '<div class="ev2-undo"><span>剛取消 <b>' + L.ids.length + '</b> 筆報名（' + e(L.names.slice(0, 5).join('、')) + (L.names.length > 5 ? ' 等' : '') + '）。' +
      Math.ceil(left / 60000) + ' 分鐘內可以復原。</span><span class="sp"></span><button class="btn sm" data-act="evUndo">復原取消</button><button class="btn sm ghost" data-act="evUndoX">不用了</button></div>';
  }
  var pcw0 = window.pcwPanel;
  window.wcpUndoBar = undoBar;
  window.pcwPanel = function (c, all) { return undoBar(c) + (pcw0 ? pcw0.apply(this, arguments) : ''); };

  document.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-act^="ev"]'); if (!b || b.disabled) return;
    var act = b.getAttribute('data-act');
    if (['evSeenAll', 'evSeen', 'evOpen', 'evUndo', 'evUndoX'].indexOf(act) < 0) return;
    ev.preventDefault(); ev.stopPropagation();
    if (act === 'evOpen') { window.openCourse(b.getAttribute('data-v')); setTimeout(function () { var t = document.querySelector('[data-tab=reg]'); if (t) t.click(); }, 1500); return; }
    if (act === 'evSeen' || act === 'evSeenAll') {
      F.busy = true; paint();
      A.rpc('admin_events_seen', { p_ids: act === 'evSeen' ? [Number(b.getAttribute('data-v'))] : null }).then(function () { F.busy = false; load(true); },
        function (er) { F.busy = false; paint(); window.showError(er); });
      return;
    }
    if (act === 'evUndoX') { window.wcpLastCancel = null; window.renderCourse(); return; }
    if (act === 'evUndo') {
      var L = window.wcpLastCancel; if (!L) return;
      window.wcpAsk({ title: '復原剛才的取消？', body: '會恢復這 ' + L.ids.length + ' 位的報名：<b>' + L.names.map(e).join('、') + '</b>',
        more: '因這次取消而轉正的人：轉正信<b>還沒寄出</b>就退回候補第一位；<b>已經寄出</b>就保留正取（可能超過名額）。<br>取消信還沒寄出就不寄；已經寄出的話，請另外告知學員報名已恢復。', ok: '確定復原' }, function () {
        var out = [];
        window.setBusy && window.setBusy(true);
        L.ids.reduce(function (p, id) {
          return p.then(function () { return A.rpc('admin_undo_cancel', { p_reg: id }).then(function (r) { out.push(r); }, function (er) { out.push({ ok: false, message: er.message }); }); });
        }, Promise.resolve()).then(function () {
          window.setBusy && window.setBusy(false); window.wcpLastCancel = null;
          var ok = out.filter(function (r) { return r.ok; }), msg = [];
          msg.push('已復原 ' + ok.length + ' 筆');
          var back = ok.filter(function (r) { return r.promoted_back; }).map(function (r) { return r.promoted_name; });
          var kept = ok.filter(function (r) { return r.promoted_kept; }).map(function (r) { return r.promoted_name; });
          var sent = ok.filter(function (r) { return r.cancel_mail_sent; }).map(function (r) { return r.name; });
          if (back.length) msg.push(back.join('、') + ' 退回候補第一位');
          if (kept.length) msg.push(kept.join('、') + ' 已收到轉正信，保留正取');
          if (sent.length) msg.push(sent.join('、') + ' 已收到取消信，請另行告知');
          var bad = out.filter(function (r) { return !r.ok; });
          if (bad.length) msg.push(bad.length + ' 筆沒有復原：' + bad[0].message);
          window.toast(msg.join('；'), 9000);
          if (window.loadRegs) window.loadRegs(); else window.renderCourse();
        });
      });
    }
  }, true);

  // 學員紀錄側欄：點名單上的姓名，滑出這位學員在這門課的完整時間軸
  var RH = { open: false, d: null, err: '' };
  var TONE = { reg: '#1f5b55', event: '#a33a3a', audit: '#5e5750', mail: '#0c447c', pre: '#86560a', att: '#2f6b3a' };
  var TYPE = { reg: '報名', event: '異動', audit: '承辦人', mail: '寄信', pre: '出席確認', att: '簽到' };
  var ST = { registered: '正取', pending: '待審核', waitlisted: '候補', cancelled: '已取消', rejected: '未通過' };
  function rhPaint() {
    var ov = document.getElementById('rh-ov');
    if (!RH.open) { if (ov) ov.remove(); return; }
    if (!ov) { ov = document.createElement('div'); ov.id = 'rh-ov'; document.body.appendChild(ov); }
    var d = RH.d, h;
    if (RH.err) h = '<div class="alert err">' + e(RH.err) + '</div>';
    else if (!d) h = '<div class="muted">載入中…</div>';
    else {
      var stx = (ST[d.status] || d.status) + (d.status === 'waitlisted' && d.waitlist_no ? ' 第 ' + d.waitlist_no + ' 位' : '');
      h = '<div class="rh-who"><b>' + e(d.name) + '</b><span>' + e([d.emp_id, d.unit, d.job].filter(Boolean).join('．')) + '</span></div>' +
        '<div class="rh-kv"><span>報名狀態</span><b>' + e(stx) + '</b>' + (d.cancel_reason && d.status === 'cancelled' ? '<span>取消原因</span><b>' + e(d.cancel_reason) + '</b>' : '') +
        '<span>信箱</span><b>' + (d.email ? e(d.email) : '<i style="color:#a33a3a">沒有信箱，收不到通知</i>') + (d.alt_email ? '<br><small>副本：' + e(d.alt_email) + '</small>' : '') + '</b></div>' +
        '<h3>時間軸</h3>' + (d.items.length ? '<ol class="rh-tl">' + d.items.slice().reverse().map(function (x) {
          return '<li><i style="background:' + (TONE[x.type] || '#5e5750') + '"></i><div><span class="t">' + e(x.at) + '．' + (TYPE[x.type] || '') + '</span><div>' + e(x.text) + (x.by ? '<small>（' + e(x.by) + '）</small>' : '') + '</div></div></li>';
        }).join('') + '</ol>' : '<div class="muted">沒有紀錄</div>');
    }
    ov.innerHTML = '<div class="rh-bg" data-act="rhClose"></div><aside class="rh-p" role="dialog" aria-modal="true" aria-label="學員紀錄"><div class="rh-h"><b>學員紀錄</b><button class="btn sm ghost" data-act="rhClose" aria-label="關閉">✕ 關閉</button></div>' + h + '</aside>';
  }
  document.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-act="rhOpen"],[data-act="rhClose"]'); if (!b) return;
    ev.preventDefault(); ev.stopPropagation();
    if (b.getAttribute('data-act') === 'rhClose') { RH.open = false; rhPaint(); return; }
    RH = { open: true, d: null, err: '' }; rhPaint();
    A.rpc('admin_reg_history', { p_reg: b.getAttribute('data-v') }).then(function (d) { if (RH.open) { RH.d = d; rhPaint(); } },
      function (er) { RH.err = (er && er.message) || '讀取失敗'; rhPaint(); });
  }, true);
  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && RH.open) { RH.open = false; rhPaint(); } });

  var css = document.createElement('style');
  css.textContent =
    '.ev2{display:flex;flex-direction:column;gap:8px;margin:0 0 16px;background:#fff;border-radius:14px;padding:12px 14px;box-shadow:inset 0 0 0 1.5px #e3ece8}' +
    '.ev2-h{display:flex;align-items:center;gap:10px;font-size:15px}.ev2-h b{font-size:16px;color:#1f5b55}.ev2-h .sp{flex:1}' +
    '.ev2-c{display:flex;flex-direction:column;gap:2px;padding:6px 0;border-top:1px solid #eee4d6}' +
    '.ev2-t{all:unset;cursor:pointer;font-weight:700;font-size:15px;color:#1f5b55;padding:2px 0}.ev2-t small{font-weight:400;color:#6b6257;margin-left:6px}' +
    '.ev2-r{display:flex;flex-wrap:wrap;align-items:center;gap:10px;font-size:15px;padding:3px 0}.ev2-r .t{color:#6b6257;min-width:86px}.ev2-r .n{font-weight:700;min-width:70px}' +
    '.ev2-r .k{font-weight:700}.ev2-r .k.bad{color:#a33a3a}.ev2-r .k.warn{color:#86560a}.ev2-r .k.ok{color:#2f6b3a}.ev2-r .r{color:#6b6257;font-size:14px}' +
    '.ev2-x{margin-left:auto;border:0;background:#e3ece8;color:#1f5b55;border-radius:999px;width:30px;height:30px;cursor:pointer;font-weight:700}' +
    '.ev2-undo{display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:10px 14px;border-radius:12px;background:#fff6e0;color:#7a4a00;font-size:15px;margin:0 0 12px;box-shadow:inset 0 0 0 1.5px #f0b45a}.ev2-undo .sp{flex:1}';
  css.textContent +=
    '.rg2-nm{all:unset;cursor:pointer;color:inherit;font-weight:700;border-bottom:1.5px dotted #9fbdb6}.rg2-nm:hover,.rg2-nm:focus-visible{color:#1f5b55;border-bottom-style:solid}' +
    '#rh-ov{position:fixed;inset:0;z-index:60}.rh-bg{position:absolute;inset:0;background:rgba(30,27,24,.28)}' +
    '.rh-p{position:absolute;top:0;right:0;bottom:0;width:min(460px,100vw);background:#fff;box-shadow:-8px 0 24px rgba(0,0,0,.12);padding:18px 22px;overflow:auto;display:flex;flex-direction:column;gap:12px;animation:rhIn .18s ease-out}' +
    '@keyframes rhIn{from{transform:translateX(30px);opacity:.4}to{transform:none;opacity:1}}' +
    '.rh-h{display:flex;align-items:center;justify-content:space-between;font-size:17px}.rh-who b{display:block;font-size:22px;color:#1e1b18}.rh-who span{font-size:15px;color:#5e5750}' +
    '.rh-kv{display:grid;grid-template-columns:84px 1fr;gap:6px 10px;font-size:15px;background:#faf8f5;border-radius:12px;padding:12px 14px}.rh-kv span{color:#5e5750}.rh-kv small{color:#5e5750;font-weight:400}' +
    '.rh-p h3{margin:6px 0 0;font-size:17px}.rh-tl{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:12px}' +
    '.rh-tl li{display:flex;gap:10px;font-size:15px}.rh-tl i{flex:none;width:10px;height:10px;border-radius:50%;margin-top:7px}.rh-tl .t{font-size:13px;color:#5e5750}.rh-tl small{color:#5e5750;margin-left:4px}';
  document.head.appendChild(css);
})();
