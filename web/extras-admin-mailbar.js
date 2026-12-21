// 總控台首頁頂端的「寄信狀態列」：一眼看到寄信是否正常、是否暫停、有沒有失敗，並可直接暫停或恢復寄信（防呆盤點 12/18 前第 ① 項）
// - 寄信暫停時，新的通知信會記為「暫停中」保留，不會遺失；恢復後可在通知中心補寄
// - 暫停／恢復都先出現畫面內的兩段式確認（內建瀏覽器會自動取消 confirm()）
(function () {
  'use strict';
  var A = window.WCP_ADMIN;
  if (!A || !window.st) return;
  var S = window.st;
  function e(s) { return window.esc(s); }
  var M = { o: null, at: 0, busy: false, ask: '', err: '', vac: [], noe: [] };

  function load(force) {
    if (!force && M.o && Date.now() - M.at < 60000) return;
    M.at = Date.now();
    A.rpc('admin_noemail').then(function (v) { M.noe = v || []; paint(); }, function () { M.noe = []; });
    A.rpc('admin_vacancies').then(function (v) { M.vac = v || []; paint(); }, function () { M.vac = []; });
    A.rpc('admin_nc_overview').then(function (o) { M.o = o; M.err = ''; paint(); }, function (er) { M.err = (er && er.message) || '讀取失敗'; paint(); });
  }
  function n(v) { return Number(v) || 0; }
  function html() {
    var o = M.o;
    if (M.err) return '<div class="mb2 bad"><b>寄信狀態讀取失敗</b><span>' + e(M.err) + '</span><span class="sp"></span><button class="mb2-b" data-act="mbReload">重新讀取</button></div>';
    if (!o) return '<div class="mb2"><span>寄信狀態讀取中…</span></div>';
    var held = n(o.held), failed = n(o.failed), queued = n(o.queued);
    var open = '<button class="mb2-b" data-act="mbOpen">前往通知中心</button>';
    var rows = [];
    if (!o.linked) rows.push(['bad', '還沒連結院內信箱', '所有通知信都不會寄出。', open]);
    else if (o.token_error) rows.push(['bad', '院內信箱授權失效', '通知信暫時寄不出去，請到通知中心「寄件設定」重新連結。', open]);
    else if (!o.enabled) rows.push(['warn', '寄信已暫停', '新的通知信會記為「暫停中」保留，不會遺失' + (held ? '；目前保留 ' + held + ' 封' : '') + '。恢復後可在通知中心補寄。',
      '<button class="mb2-b main" data-act="mbAsk" data-v="on"' + (M.busy ? ' disabled' : '') + '>恢復寄送</button>' + open]);
    if (failed) rows.push(['bad', failed + ' 封信寄送失敗', '請到通知中心查看原因並重寄。', open]);
    if (!rows.length) rows.push(['ok', '寄信正常', '今天已寄 ' + n(o.sent_today) + ' 封' + (queued ? '・排隊中 ' + queued + ' 封' : '') + (held ? '・暫停中 ' + held + ' 封' : '') + '。',
      '<button class="mb2-b" data-act="mbAsk" data-v="off"' + (M.busy ? ' disabled' : '') + '>暫停所有寄信</button>']);
    // 有空位又有候補的課：開課前 48 小時內系統不自動遞補，由承辦人決定
    (M.vac || []).forEach(function (v) {
      rows.push(['warn', '「' + v.title + '」有 ' + v.n + ' 個空位可遞補',
        (v.within48 ? '距離開課約 ' + v.hours_left + ' 小時（' + v.first_txt + '），系統不自動遞補。' : '有空位也有候補（' + v.first_txt + ' 開課）。') + '要遞補的話按右側按鈕。',
        '<button class="mb2-b main" data-act="mbFill" data-v="' + e(v.course_id) + '"' + (M.busy ? ' disabled' : '') + '>遞補候補…</button>']);
    });
    // 沒有信箱的報名者：收不到任何通知
    (M.noe || []).forEach(function (v) {
      var nm = (v.names || []).slice(0, 6).map(e).join('、') + ((v.names || []).length > 6 ? ' 等' : '');
      rows.push(['warn', '「' + v.title + '」有 ' + v.n + ' 位報名者沒有信箱', nm + '：收不到任何通知信。' + (v.fillable ? '其中 ' + v.fillable + ' 位可以從全院名冊補上。' : '全院名冊也沒有他們的信箱，請個別聯絡或在名單裡手動填寫。'),
        v.fillable ? '<button class="mb2-b main" data-act="mbMail" data-v="' + e(v.course_id) + '"' + (M.busy ? ' disabled' : '') + '>從名冊補上信箱</button>' : '<button class="mb2-b" data-act="mbOpenC" data-v="' + e(v.course_id) + '">開啟名單</button>']);
    });
    // 12/21：一切正常時不佔版面，改成頂端「通知中心」旁的小標示；有異常才在首頁顯示整列
    var okOnly = rows.length === 1 && rows[0][0] === 'ok';
    M.chip = okOnly ? ['ok', '✓ 寄信正常・今天 ' + n(o.sent_today) + ' 封'] : ['bad', '⚠ 寄信要處理 ' + rows.filter(function (r) { return r[0] !== 'ok'; }).length + ' 項'];
    if (okOnly && !M.ask && !M.expand) return '';
    var out = rows.map(function (r) {
      return '<div class="mb2 ' + r[0] + '"><b>' + (r[0] === 'ok' ? '✓ ' : r[0] === 'warn' ? '⏸ ' : '⚠ ') + e(r[1]) + '</b><span>' + e(r[2]) + '</span><span class="sp"></span>' + r[3] + '</div>';
    }).join('');
    if (M.ask === 'off') out += '<div class="mb2-ask">確定暫停所有寄信？暫停後，報名確認、候補、上課提醒、出席確認等所有通知信都會先保留不寄，直到你按「恢復寄送」。已經寄出的信不受影響。' +
      '<div class="row" style="margin-top:8px"><button class="btn sm" data-act="mbAsk" data-v="">再看看</button><button class="btn sm primary" data-act="mbSet" data-v="off">確定暫停</button></div></div>';
    if (M.ask === 'on') out += '<div class="mb2-ask">確定恢復寄送？之後的新通知信會正常寄出；暫停期間保留的 ' + held + ' 封不會自動寄出，請到通知中心確認後補寄。' +
      '<div class="row" style="margin-top:8px"><button class="btn sm" data-act="mbAsk" data-v="">再看看</button><button class="btn sm primary" data-act="mbSet" data-v="on">確定恢復</button></div></div>';
    return '<div class="mb2-wrap" id="mb2">' + out + '</div>';
  }
  function paint() {
    if (S.view !== 'list') return;
    var pg = document.querySelector('#app .pg2'); if (!pg) return;
    var old = document.getElementById('mb2'), h = html();
    if (old) { if (h) old.outerHTML = h; else old.remove(); } else if (h) pg.insertAdjacentHTML('afterbegin', h);
    // 頂端小標示（放在「通知中心」左邊）
    var bar = document.querySelector('.topbar2'), chip = document.getElementById('mb2-chip');
    if (bar && M.chip) {
      var ch = '<button id="mb2-chip" class="mb2-chip ' + M.chip[0] + '" data-act="mbChip" aria-expanded="' + !!M.expand + '" title="' + (M.chip[0] === 'ok' ? '點一下顯示寄信狀態與「暫停所有寄信」' : '寄信有狀況，詳情在下方') + '">' + e(M.chip[1]) + '</button>';
      if (chip) chip.outerHTML = ch;
      else { var ref = bar.querySelector('[data-act="toggleMail"]'); if (ref) ref.insertAdjacentHTML('beforebegin', ch); else bar.insertAdjacentHTML('beforeend', ch); }
    }
  }
  var renderList0 = window.renderList;
  window.renderList = function () { var r = renderList0.apply(this, arguments); paint(); load(false); return r; };

  document.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-act^="mb"]'); if (!b || b.disabled) return;
    var act = b.getAttribute('data-act');
    if (['mbReload', 'mbOpen', 'mbAsk', 'mbSet', 'mbFill', 'mbMail', 'mbOpenC', 'mbChip'].indexOf(act) < 0) return;
    ev.preventDefault(); ev.stopPropagation();
    if (act === 'mbChip') { M.expand = !M.expand; paint(); var w = document.getElementById('mb2'); if (w) w.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); return; }
    if (act === 'mbReload') { load(true); return; }
    if (act === 'mbAsk') { M.ask = b.getAttribute('data-v') || ''; paint(); return; }
    if (act === 'mbOpen') {
      S.showMail = true; S.ncTab = M.o && (!M.o.linked || M.o.token_error) ? 'cfg' : 'ov';
      window.renderList();
      setTimeout(function () { var el = document.getElementById('wcp-mail'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 50);
      return;
    }
    if (act === 'mbOpenC') { window.openCourse(b.getAttribute('data-v')); setTimeout(function () { var t = document.querySelector('[data-tab=reg]'); if (t) t.click(); }, 1500); return; }
    if (act === 'mbMail') {
      var mc = b.getAttribute('data-v'); M.busy = true; paint();
      A.rpc('admin_fill_blank_emails', { p_course: mc }).then(function (r) {
        M.busy = false;
        window.toast('已補上 ' + (r.filled || 0) + ' 位的院內信箱' + ((r.left || []).length ? '；還有 ' + r.left.length + ' 位名冊也沒有信箱：' + r.left.join('、') : ''), 8000);
        load(true);
      }, function (er) { M.busy = false; paint(); window.showError(er); });
      return;
    }
    if (act === 'mbFill') {
      var cid = b.getAttribute('data-v'), v = (M.vac || []).filter(function (x) { return x.course_id === cid; })[0]; if (!v) return;
      window.wcpAsk({ title: '遞補 ' + v.n + ' 位候補？', body: '課程：' + e(v.title) + '（' + e(v.first_txt) + ' 開課，約 ' + e(v.hours_left) + ' 小時後）',
        more: '會依序轉正，並寄轉正通知信' + '：<b>' + (v.names || []).map(e).join('、') + '</b>', ok: '確定遞補' }, function () {
        M.busy = true; paint();
        A.rpc('admin_fill_vacancy', { p_course: cid }).then(function (r) {
          M.busy = false; window.toast('已遞補 ' + ((r && r.promoted) || 0) + ' 位，轉正通知信已排入寄送'); load(true);
        }, function (er) { M.busy = false; paint(); window.showError(er); });
      });
      return;
    }
    if (act === 'mbSet') {
      var on = b.getAttribute('data-v') === 'on';
      M.busy = true; paint();
      A.rpc('admin_mail_enable', { p_on: on }).then(function () {
        M.busy = false; M.ask = ''; window.toast(on ? '已恢復寄送通知信' : '已暫停所有寄信，新的通知信會先保留');
        load(true); if (window.loadMailCfg) try { window.loadMailCfg(); } catch (er) { /* 通知中心沒開時略過 */ }
      }, function (er) { M.busy = false; paint(); window.showError(er); });
    }
  }, true);

  var css = document.createElement('style');
  css.textContent = '.mb2-chip{border:0;border-radius:999px;padding:8px 14px;font:inherit;font-size:14px;font-weight:700;cursor:pointer;white-space:nowrap}.mb2-chip.ok{background:#e6efe3;color:#2f6b3a}.mb2-chip.bad{background:#f7e5e3;color:#a33a3a}' +
    '.mb2-wrap{display:flex;flex-direction:column;gap:8px;margin:0 0 16px}' +
    '.mb2{display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:10px 14px;border-radius:12px;font-size:15px;line-height:1.6;background:#eaf3de;color:#27500a}' +
    '.mb2 b{font-size:16px}.mb2 .sp{flex:1}.mb2.warn{background:#fff6e0;color:#7a4a00;box-shadow:inset 0 0 0 1.5px #f0b45a}.mb2.bad{background:#fcebeb;color:#a32d2d;box-shadow:inset 0 0 0 1.5px #e7a3a3}' +
    '.mb2-b{min-height:36px;padding:0 14px;border-radius:999px;border:0;background:#fff;color:inherit;font:inherit;font-size:14px;font-weight:700;cursor:pointer;box-shadow:inset 0 0 0 1px currentColor}' +
    '.mb2-b.main{background:#7a4a00;color:#fff;box-shadow:none}.mb2-b:disabled{opacity:.5;cursor:default}' +
    '.mb2-ask{font-size:15px;line-height:1.7;background:#fff6e0;border-radius:12px;padding:10px 14px;box-shadow:inset 0 0 0 1.5px #f0861a}';
  document.head.appendChild(css);
})();
