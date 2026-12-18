// 12/18 課程異動中心（第一步：延期）
// - 課程總覽「課程異動」：每個還沒上課的單元有「延期」按鈕 → 填原因 → 日期改為待公告、保留原日期、停寄這個單元的自動信
//   → 自動打開寄信頁並選好「延期通知」（正取＋候補），承辦人預覽、確認後才寄
// - 延期中的課：「延期通知追蹤」顯示已確認／未確認／寄送失敗／未寄送，可展開名單
(function () {
  'use strict';
  var A = window.WCP_ADMIN;
  if (!A || !window.st) return;
  var S = window.st;
  function e(s) { return window.esc(s); }
  var P = { cid: '', track: null, loading: false, open: false, reason: '', reasonKind: '' };
  var WEEK = '日一二三四五六';
  function dt(ymd) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd || ''); if (!m) return '';
    return (+m[2]) + '/' + (+m[3]) + '（' + WEEK.charAt(new Date(+m[1], +m[2] - 1, +m[3]).getDay()) + '）';
  }
  function hm(t) { return String(t || '').slice(0, 5); }
  function startOf(x) { return new Date(x.date + 'T' + (hm(x.start_time) || '23:59') + ':00+08:00'); }

  window.wcpPostponeOpen = function (cid) { return !!(P.track && P.cid === cid); };

  function load(cid) {
    P.cid = cid; P.loading = true;
    return A.rpc('admin_change_track', { p_course: cid }).then(function (t) {
      if (P.cid !== cid) return;
      P.track = t || null; P.loading = false; paint();
    }, function () { P.loading = false; P.track = null; paint(); });
  }

  function card() {
    var c = S.detail.course, ss = S.detail.sessions || [], now = new Date();
    var future = ss.filter(function (x) { return x.date && startOf(x) > now; });
    var t = P.track, h = '';
    if (t) {
      var i = t.info || {}, when = dt(i.old_date) + (i.old_start ? ' ' + i.old_start + (i.old_end ? '–' + i.old_end : '') : '');
      var pct = t.total ? Math.round(t.acked / t.total * 1000) / 10 : 0;
      var kp = function (n, label, tone) { return '<div class="pp-k ' + tone + '"><b>' + n + '</b><span>' + label + '</span></div>'; };
      var stTxt = { acked: '已確認', unacked: '未確認', failed: '寄送失敗', pending: '寄送中', unsent: '未寄送' };
      var people = P.open ? '<ul class="pp-list">' + (t.people || []).map(function (x) {
        return '<li><span>' + e(x.name) + (x.waitlisted ? '（候補）' : '') + '</span><em class="pp-s ' + x.state + '">' + stTxt[x.state] + (x.ack_at ? ' ' + e(x.ack_at) : '') + '</em></li>';
      }).join('') + '</ul>' : '';
      h += '<div class="pp-card" id="pp-card"><div class="pp-hd"><b>📅 延期中：原訂 ' + e(when) + '</b>' +
        '<span class="pp-sub">新日期待公告' + (i.reason ? '｜原因：' + e(i.reason) : '') + '</span></div>' +
        (t.unsent && t.unsent === t.total ? '<div class="pp-warn">課程已延期，但<b>延期通知還沒寄出</b>（' + t.total + ' 人）。</div>' : '') +
        '<div class="pp-kp">' + kp(t.acked, '已確認', 'ok') + kp(t.unacked, '未確認', 'warn') + kp(t.failed, '寄送失敗', 'bad') + kp(t.unsent + t.pending, '未寄送／寄送中', 'mute') + '</div>' +
        '<div class="pp-row"><span class="pp-sub">共 ' + t.total + ' 人（正取＋候補），確認率 ' + pct + '%。「已寄送」不代表學員已讀，按了「我已收到」才算確認。</span></div>' +
        '<div class="pp-row"><button class="btn sm primary" data-act="ppMail">' + (t.unsent ? '寄延期通知' : '再寄一次延期通知') + '</button>' +
        '<button class="btn sm" data-act="ppReason">修改原因</button>' +
        '<button class="btn sm" data-act="ppList">' + (P.open ? '收合名單' : '顯示名單') + '</button></div>' + people + '</div>';
    }
    if (future.length) {
      h += '<div class="pp-line" id="pp-line"><b>課程異動</b><span class="pp-sub">單元要延期時按「延期」：日期改為待公告、停寄上課提醒，接著寄延期通知。</span>' +
        future.map(function (x) {
          return '<button class="btn sm" data-act="ppAsk" data-v="' + e(x.session_id) + '">延期 ' + e(dt(x.date) + ' ' + hm(x.start_time)) + '</button>';
        }).join('') + '</div>';
    }
    return h ? '<div id="pp-wrap">' + h + '</div>' : '';
  }

  function paint() {
    if (S.view !== 'course' || !S.detail || S.tab !== 'overview' || P.cid !== S.detail.course.course_id) return;
    var old = document.getElementById('pp-wrap'), h = card();
    if (old) { if (h) old.outerHTML = h; else old.remove(); return; }
    if (!h) return;
    var body = document.querySelector('.mod-body'); if (!body) return;
    var anchor = document.getElementById('cq-course') || document.getElementById('nx2-wrap') || body.querySelector(':scope > .wcp-panel');
    if (anchor) anchor.insertAdjacentHTML('afterend', h); else body.insertAdjacentHTML('afterbegin', h);
  }

  var css = document.createElement('style');
  css.textContent = [
    '#pp-wrap{display:flex;flex-direction:column;gap:12px;margin:12px 0}',
    '.pp-card{background:#fff;border:1.5px solid #d98a2b;border-radius:16px;padding:16px 18px}',
    '.pp-hd{display:flex;flex-direction:column;gap:2px;margin-bottom:10px}.pp-hd b{font-size:18px;color:#1e1b18}',
    '.pp-sub{font-size:15px;color:#5e5750}',
    '.pp-warn{background:#faefd9;color:#86560a;border-radius:10px;padding:8px 12px;margin:0 0 10px;font-size:16px}',
    '.pp-kp{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}.pp-k{border-radius:12px;padding:8px 12px;display:flex;flex-direction:column}',
    '.pp-k b{font-size:24px;line-height:1.2}.pp-k span{font-size:15px}',
    '.pp-k.ok{background:#e6efe3;color:#2f6b3a}.pp-k.warn{background:#faefd9;color:#86560a}.pp-k.bad{background:#f7e5e3;color:#a33a3a}.pp-k.mute{background:#f2eee8;color:#5e5750}',
    '.pp-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:10px}',
    '.pp-list{list-style:none;margin:10px 0 0;padding:0;columns:2;font-size:16px}.pp-list li{display:flex;gap:8px;justify-content:space-between;break-inside:avoid;padding:3px 0;border-bottom:1px solid #f2eee8}',
    '.pp-s{font-style:normal;font-size:14px}.pp-s.acked{color:#2f6b3a}.pp-s.unacked{color:#86560a}.pp-s.failed{color:#a33a3a}.pp-s.pending,.pp-s.unsent{color:#5e5750}',
    '.pp-line{display:flex;gap:8px;flex-wrap:wrap;align-items:center;background:#f2eee8;border-radius:12px;padding:10px 14px}.pp-line b{color:#1e1b18}',
    '.pp-f{display:flex;flex-direction:column;gap:6px;margin-top:8px}.pp-f select,.pp-f textarea{font:inherit;font-size:16px;border:1px solid #b8ad9f;border-radius:10px;padding:8px 10px}',
    '@media (max-width:760px){.pp-kp{grid-template-columns:repeat(2,1fr)}.pp-list{columns:1}}'
  ].join('\n');
  document.head.appendChild(css);

  var renderCourse0 = window.renderCourse;
  window.renderCourse = function () {
    var r = renderCourse0.apply(this, arguments);
    try {  // 這裡出錯也不能影響課程頁
      if (S.detail) {
        var cid = S.detail.course.course_id;
        if (P.cid !== cid) { P.track = null; P.open = false; load(cid); } else paint();
      }
    } catch (er) { if (window.console) console.warn('延期卡片', er); }
    return r;
  };

  var REASONS = ['講師行程調整', '報名人數不足', '場地或設備因素', '其他原因'];
  document.addEventListener('input', function (ev) { if (ev.target && ev.target.id === 'pp-why') P.reason = ev.target.value; }, true);
  document.addEventListener('change', function (ev) { if (ev.target && ev.target.id === 'pp-kind') P.reasonKind = ev.target.value; }, true);

  document.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-act^="pp"]'); if (!b || b.disabled) return;
    var act = b.getAttribute('data-act'), v = b.getAttribute('data-v') || '';
    ev.preventDefault(); ev.stopPropagation();
    if (act === 'ppList') { P.open = !P.open; paint(); return; }
    if (act === 'ppMail') { window.wcpGoMail({ group: 'reg', segs: ['registered', 'waitlisted'], kind: 'postpone' }); return; }
    if (act === 'ppReason' && P.track) {
      var info = P.track.info || {};
      P.reason = info.reason || '';
      window.wcpAsk({
        title: '修改延期原因？',
        body: '改完後，<b>之後寄出</b>的延期通知與學員的確認頁都會用新原因；已經寄出的信不會改。原本的原因會留在異動紀錄。',
        more: '<div class="pp-f"><label for="pp-why"><b>延期原因</b></label><textarea id="pp-why" rows="3" maxlength="200">' + e(info.reason || '') + '</textarea></div>',
        ok: '儲存原因'
      }, function () {
        var reason = (P.reason || '').trim();
        if (!reason) { window.toast('請填寫延期原因'); return; }
        A.rpc('admin_change_reason', { p_change: Number(info.change_id), p_reason: reason }).then(function () {
          window.toast('已更新延期原因'); load(P.cid);
        }, function (er) { window.showError(er); });
      });
      return;
    }
    if (act !== 'ppAsk') return;
    var s = (S.detail.sessions || []).filter(function (x) { return x.session_id === v; })[0]; if (!s) return;
    P.reason = ''; P.reasonKind = REASONS[0];
    var when = dt(s.date) + ' ' + hm(s.start_time) + (s.end_time ? '–' + hm(s.end_time) : '');
    window.wcpAsk({
      title: '把 ' + when + ' 的單元延期？',
      body: '日期會改為<b>待公告</b>，原日期會保留在異動紀錄；這個單元還沒寄的上課提醒、出席確認、問卷信會停寄。報名資格全部保留。<br>按「確定延期」後會打開寄信頁，選好「延期通知」，<b>你確認後才會寄出</b>。',
      more: '<div class="pp-f"><label for="pp-kind"><b>延期原因</b>（會寫進延期通知）</label><select id="pp-kind">' +
        REASONS.map(function (x) { return '<option>' + e(x) + '</option>'; }).join('') + '</select>' +
        '<label for="pp-why">補充說明（選填；填了就用這段當原因）</label><textarea id="pp-why" rows="2" maxlength="200" placeholder="例：因講師行程調整，預計延至 1 月"></textarea></div>',
      ok: '確定延期'
    }, function () {
      var reason = (P.reason || '').trim() || (P.reasonKind === '其他原因' ? '' : P.reasonKind);
      if (!reason) { window.toast('選「其他原因」時請填寫補充說明'); return; }
      A.rpc('admin_session_postpone', { p_session: s.session_id, p_reason: reason }).then(function (r) {
        s.date = null;  // 先更新畫面，背景重新讀課程
        window.toast('已延期：' + r.registered + ' 位正取、' + r.waitlisted + ' 位候補的報名保留' + (r.skipped ? '，停寄 ' + r.skipped + ' 封自動信' : ''));
        load(S.detail.course.course_id).then(function () {
          window.wcpGoMail({ group: 'reg', segs: ['registered', 'waitlisted'], kind: 'postpone' });
        });
      }, function (er) { window.showError(er); });
    });
  }, true);
})();
