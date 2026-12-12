// 報名頁（舊系統版面）加上的新功能：
//  ③ 剩餘名額「即時」：每 15 秒更新，有變動時標示（只改這一格，不打斷正在填的報名資料）
//  ④ 新增一列「行事曆／分享」：加入行事曆、複製連結、寄信分享給同仁
//  ⑤ 課程講師下方：講師簡介（承辦人有填才顯示）
(function () {
  'use strict';
  var css = document.createElement('style');
  css.textContent =
    '.wrap.pub{max-width:1040px}' +  // 12/9：報名頁加寬，課程說明的表格比較好閱讀
    '.rg-live{display:inline-flex;align-items:center;gap:5px;font-size:12px;font-weight:700;color:#0f5c4a;margin-left:8px;vertical-align:2px}' +
    '.rg-live::before{content:"";width:7px;height:7px;border-radius:50%;background:#1f9e6b;box-shadow:0 0 0 3px rgba(31,158,107,.18)}' +
    '.rg-hot{font-size:13px;color:#a65f00;font-weight:700;margin-left:8px}' +
    '.rg-acts{display:flex;gap:8px;flex-wrap:wrap}' +
    '.rg-acts button{display:inline-flex;align-items:center;gap:6px;border:0;border-radius:999px;padding:8px 16px;font:inherit;font-size:14px;font-weight:700;cursor:pointer;background:#fff;color:#8a5a00;box-shadow:inset 0 0 0 1.5px #e3d6c3}' +
    '.rg-acts button.cal{color:#0c447c;box-shadow:inset 0 0 0 1.5px #c9dcef}' +
    '.rg-acts button:hover{background:#fbf6ee}' +
    '.rg-bio{margin-top:8px;padding-top:8px;border-top:1px dashed #d8c7b4;font-size:14px;color:#5f5243;line-height:1.7}' +
    '.rg-bio b{color:#2b2116}' +
    '.rg-mine-h{display:flex;gap:12px;align-items:flex-start}.rg-mine-h>span{font-size:28px;line-height:1}.rg-mine-h b{font-size:18px}' +
    '.rg-mine-pre{display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:10px 14px;border-radius:12px;background:#fff6e0;color:#7a4a00;font-weight:700}.rg-mine-pre.ok{background:#eaf3de;color:#27500a}';
  document.head.appendChild(css);
  var hot = '';

  function rowOf(label) {
    var th = [].slice.call(app.querySelectorAll('table.ct th')).filter(function (x) { return x.textContent.trim() === label; })[0];
    return th ? th.parentElement : null;
  }
  function seatsHtml() {
    var c = info.course;
    // 依名額池顯示：剩幾位／已滿（可候補）／暫停受理
    var pool = function (q, l) {
      if (!q) return '';
      if (q.paused) return l + ' <small style="color:#a33a3a;font-weight:700">已滿・暫停受理</small>';
      if (Number(q.left) > 0) return l + ' ' + esc(q.left) + ' <small>/ ' + esc(q.cap) + '</small>';
      return l + ' <small style="color:#86560a;font-weight:700">已滿' + (c.waitlist_on ? '・可登記候補' : '') + '</small>';
    };
    if (c.quota) return pool(c.quota.doctor, '醫師') + '　' + pool(c.quota.medical, '醫事') + '<span class="rg-live">即時</span>' +
      (hot ? '<span class="rg-hot">' + esc(hot) + '</span>' : '');
    return esc(Math.max(0, c.seats_left)) + ' <small>/ ' + esc(c.capacity) + '</small><span class="rg-live">即時</span>' +
      (hot ? '<span class="rg-hot">' + esc(hot) + '</span>' : '');
  }
  function patch() {
    if (!info || !app.querySelector('table.ct')) return;
    var seats = app.querySelector('.seats-cell'); if (seats) seats.innerHTML = seatsHtml();
    var sr = rowOf('剩餘名額');
    if (sr && !app.querySelector('.rg-acts')) {
      var tr = document.createElement('tr');
      tr.innerHTML = '<th scope="row">行事曆／分享</th><td><div class="rg-acts">' +
        '<button type="button" class="cal" data-rg="ics">📅 加入行事曆</button>' +
        '<button type="button" data-rg="copy">🔗 複製連結</button>' +
        '<button type="button" data-rg="mail">✉ 寄信分享給同仁</button></div></td>';
      sr.after(tr);
    }
    var lr = rowOf('課程講師'), bios = (info.course.lecturers || []).filter(function (l) { return l.bio; });
    if (lr && bios.length && !lr.querySelector('.rg-bio')) {
      lr.children[1].insertAdjacentHTML('beforeend', '<div class="rg-bio">' + bios.map(function (l) {
        return '<div><b>' + esc(l.name) + (l.title ? ' ' + esc(l.title) : '') + '</b>：' + esc(l.bio) + '</div>';
      }).join('') + '</div>');
    }
  }
  // ⑥ 已經報名（正取／候補／待審核）的人打開課程頁：顯示自己的報名狀態，不再出現「名額已滿，確認候補」的報名表
  var MINE, mineWho = '';
  function mineHtml(r) {
    var my = esc(pageUrl('my')), pre = r.pre, preUrl = esc(pageUrl('preconfirm', { cid: COURSE_ID }));
    var head = r.status === 'registered' ? ['✅', '您已報名這門課（正取）', '上課前會寄提醒信到您的院內信箱。']
      : r.status === 'waitlisted' ? ['⏳', '您目前是候補第 ' + esc(r.waitlist_no || '–') + ' 位', '有名額釋出時會依序遞補，並寄信通知您。']
      : ['📨', '已送出報名，待承辦人審核', '審核通過後會寄報名確認信到您的院內信箱。'];
    var preLine = r.status === 'registered' && r.pre_needed
      ? (pre ? '<div class="rg-mine-pre ok">✓ 已回覆出席確認：' + (pre.attend ? '會出席' : '無法出席') + '</div>'
        : '<div class="rg-mine-pre">還沒回覆出席確認 <a class="btn sm" href="' + preUrl + '">現在回覆 ›</a></div>') : '';
    return '<div class="card stack rg-mine"><div class="rg-mine-h"><span>' + head[0] + '</span><div><b>' + head[1] + '</b><div class="small muted">' + esc(getMe().name || '') + '・' + head[2] + '</div></div></div>' +
      preLine + '<div class="row"><a class="btn primary" href="' + my + '">前往我的學習專區</a>' +
      (r.status === 'registered' && pre ? '<a class="btn" href="' + preUrl + '">修改出席回覆</a>' : '') + '</div>' +
      '<p class="small muted" style="margin:0">需要取消報名，請到「我的學習專區」該課程卡片操作。</p></div>';
  }
  function checkMine() {
    var who = loggedIn() ? (getMe().emp_id || '') : '';
    if (who === mineWho && MINE !== undefined) return;
    mineWho = who; MINE = who ? 'loading' : null;
    if (!who) return;
    call('pub_myReg', COURSE_ID).then(function (r) { if (mineWho === who) { MINE = r || null; render(); } },
      function () { if (mineWho === who) { MINE = null; render(); } });
  }
  var _formHtml = formHtml;
  formHtml = function (err) {
    if (info && loggedIn()) {
      checkMine();
      if (MINE === 'loading') return '<div class="card"><div class="empty">確認您的報名狀態中…</div></div>';
      if (MINE) return mineHtml(MINE);
    }
    return _formHtml(err);
  };
  var _done = done;
  done = function (r) { MINE = { status: r.status, waitlist_no: r.waitlist_no }; return _done(r); };
  var _render = render;
  render = function (err) { _render(err); patch(); };

  function stamp(d, t) { return String(d).replace(/-/g, '') + 'T' + String(t || '00:00').replace(':', '') + '00'; }
  function icsEsc(x) { return String(x || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n'); }
  function ics() {
    var c = info.course, url = location.href.split('#')[0];
    var L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//CMUH CFD//Workshop Course//ZH', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
      'BEGIN:VTIMEZONE', 'TZID:Asia/Taipei', 'BEGIN:STANDARD', 'DTSTART:19700101T000000', 'TZOFFSETFROM:+0800', 'TZOFFSETTO:+0800', 'TZNAME:CST', 'END:STANDARD', 'END:VTIMEZONE'];
    info.sessions.forEach(function (s, i) {
      if (!s.date) return;
      L.push('BEGIN:VEVENT', 'UID:' + c.course_id + '-' + (s.seq || i) + '@cmuh-workshop', 'DTSTAMP:' + new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z'),
        'DTSTART;TZID=Asia/Taipei:' + stamp(s.date, s.start_time), 'DTEND;TZID=Asia/Taipei:' + stamp(s.date, s.end_time || s.start_time),
        'SUMMARY:' + icsEsc(c.title + (info.sessions.length > 1 && s.title ? '（' + s.title + '）' : '')), 'LOCATION:' + icsEsc(s.venue || c.venue),
        'DESCRIPTION:' + icsEsc('教學部 師資培育中心課程：' + url), 'URL:' + url,
        'BEGIN:VALARM', 'TRIGGER:-PT30M', 'ACTION:DISPLAY', 'DESCRIPTION:' + icsEsc('上課提醒'), 'END:VALARM', 'END:VEVENT');
    });
    L.push('END:VCALENDAR');
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([L.join('\r\n') + '\r\n'], { type: 'text/calendar' }));
    a.download = c.course_id + '.ics'; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 800);
  }
  app.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-rg]'); if (!b || !info) return;
    var c = info.course, url = location.href.split('#')[0];
    if (b.dataset.rg === 'ics') ics();
    else if (b.dataset.rg === 'copy') {
      (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(function () { toast('已複製課程連結'); },
        function () { window.prompt('請複製這個連結', url); });
    } else if (b.dataset.rg === 'mail') {
      var when = info.sessions.map(function (s) { return dateText(s.date) + (s.start_time ? ' ' + s.start_time + '–' + s.end_time : ''); }).join('、');
      var body = '推薦一門師資培育中心的課程給你：\n\n' + c.title + '\n時間：' + (when || '待公告') + '\n地點：' + (c.venue || '待公告') +
        (c.cert_text ? '\n認證：' + c.cert_text : '') + '\n\n報名：' + url;
      location.href = 'mailto:?subject=' + encodeURIComponent('【課程推薦】' + c.title) + '&body=' + encodeURIComponent(body);
    }
  });

  // 即時名額：每 15 秒更新這一格
  setInterval(function () {
    if (document.hidden || !info || !app.querySelector('.seats-cell')) return;
    WCP_API.pub_courseInfo(COURSE_ID).then(function (d) {
      var before = info.course.seats_left, after = d.course.seats_left;
      if (before === after) return;
      hot = after < before ? (after <= 0 ? '剛額滿' : '快額滿・剛有人報名') : '有名額釋出';
      if (after < before && after > Math.max(3, d.course.capacity * 0.1)) hot = '剛有人報名';
      info.course.seats_left = after; info.course.quota = d.course.quota;
      var el = app.querySelector('.seats-cell'); if (el) el.innerHTML = seatsHtml();
    }, function () { /* 下次再試 */ });
  }, 15000);
})();

// 課程說明：承辦人用排版編輯器寫的說明（HTML）過濾後顯示；舊的純文字說明照原本方式顯示
(function () {
  'use strict';
  var css = document.createElement('style');
  css.textContent = '.ct-desc.rt{white-space:normal;line-height:1.8}.ct-desc.rt p{margin:0 0 .4em}.ct-desc.rt h2{font-size:18px;margin:.6em 0 .3em;color:#3d2f20}.ct-desc.rt h3{font-size:16px;margin:.5em 0 .3em;color:#3d2f20}' +
    '.ct-desc.rt img{max-width:100%;height:auto;border-radius:8px;margin:6px 0}.ct-desc.rt ol,.ct-desc.rt ul{margin:.2em 0 .6em;padding-left:1.6em}' +
    '.ct-desc.rt .rt-tw{overflow-x:auto;-webkit-overflow-scrolling:touch;margin:8px 0}.ct-desc.rt table{border-collapse:collapse;width:100%;min-width:420px}' +
    '.ct-desc.rt td,.ct-desc.rt th{border:1px solid #cdbba5;padding:6px 10px;vertical-align:top;text-align:left}.ct-desc.rt th{background:#f3e7d6;font-weight:700;text-align:center}' +
    '.ct-desc.rt img[style*="margin-left: auto"]{display:block}' +
    '.ct-desc.rt .ql-size-small{font-size:13px}.ct-desc.rt .ql-size-large{font-size:18px}.ct-desc.rt .ql-size-huge{font-size:22px}.ct-desc.rt .ql-align-center{text-align:center}.ct-desc.rt .ql-align-right{text-align:right}.ct-desc.rt .ql-align-justify{text-align:justify}.ct-desc.rt a{word-break:break-all}';
  document.head.appendChild(css);
  var purify = null;
  function loadPurify() {
    if (window.DOMPurify) return Promise.resolve(window.DOMPurify);
    return purify || (purify = new Promise(function (ok, no) {
      var sc = document.createElement('script'); sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/dompurify/3.1.6/purify.min.js';
      sc.onload = function () { ok(window.DOMPurify); }; sc.onerror = no; document.head.appendChild(sc);
    }));
  }
  function fix() {
    [].forEach.call(document.querySelectorAll('.ct-desc:not([data-rt])'), function (el) {
      el.setAttribute('data-rt', '1');
      var raw = el.textContent;
      if (!/^\s*</.test(raw)) return;
      el.textContent = '';
      loadPurify().then(function (P) {
        el.innerHTML = P.sanitize(raw, { ALLOWED_TAGS: ['p', 'br', 'h2', 'h3', 'strong', 'b', 'em', 'i', 'u', 'span', 'a', 'ol', 'ul', 'li', 'img',
            'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'colgroup', 'col'],
          ALLOWED_ATTR: ['href', 'target', 'rel', 'src', 'alt', 'class', 'style', 'width', 'colspan', 'rowspan', 'scope', 'span'] });
        [].forEach.call(el.querySelectorAll('table'), function (t) {  // 表格太寬時可左右滑動
          var w = document.createElement('div'); w.className = 'rt-tw'; t.parentNode.insertBefore(w, t); w.appendChild(t);
        });
        [].forEach.call(el.querySelectorAll('a'), function (a) { a.target = '_blank'; a.rel = 'noopener'; });
        el.classList.add('rt');
      }, function () { el.textContent = raw.replace(/<[^>]+>/g, ' '); });
    });
  }
  new MutationObserver(fix).observe(document.getElementById('app') || document.body, { childList: true, subtree: true });
  fix();
})();
