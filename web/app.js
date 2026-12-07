// 工作坊課程平台：報名首頁（第一版：只顯示課程清單）
// config.js 由部署流程產生：window.APP_CONFIG = { url, key }（只含可公開的專案網址與 publishable key）
(function () {
  'use strict';
  var CFG = window.APP_CONFIG || {};
  var TYPES = [['all', '全部課程', 'n'], ['lecture', '面授課程', 'b'], ['online', '線上課程', 'g'], ['workshop', '工作坊', 'a']];
  var MODE_TEXT = { onsite: '實體', online: '線上直播', async: '線上自學', hybrid: '混合' };
  var WD = ['日', '一', '二', '三', '四', '五', '六'];
  var courses = null, curType = 'all';
  try { curType = sessionStorage.getItem('wcp-type') || 'all'; } catch (e) { /* 部分瀏覽器不允許 */ }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  // 時間一律以台灣時間顯示
  function taipei(iso) {
    if (!iso) return null;
    var d = new Date(iso);
    if (isNaN(d)) return null;
    var p = {};
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
      .formatToParts(d).forEach(function (x) { p[x.type] = x.value; });
    return { m: +p.month, d: +p.day, hm: (p.hour === '24' ? '00' : p.hour) + ':' + p.minute };
  }
  function md(ymd) { var p = String(ymd || '').split('-'); return p.length === 3 ? (+p[1]) + '/' + (+p[2]) : ''; }

  function api(fn) {
    var h = { apikey: CFG.key, 'Content-Type': 'application/json' };
    if (/^eyJ/.test(CFG.key || '')) h.Authorization = 'Bearer ' + CFG.key; // 舊式 anon key 需同時放在 Authorization
    return fetch(CFG.url + '/rest/v1/rpc/' + fn, { method: 'POST', headers: h, body: '{}' }).then(function (r) {
      if (!r.ok) throw new Error('伺服器回應 ' + r.status);
      return r.json();
    });
  }

  function count(t) { return t === 'all' ? courses.length : courses.filter(function (c) { return c.course_type === t; }).length; }
  function tabsHtml() {
    return '<div class="hc-tabs" role="tablist">' + TYPES.map(function (t) {
      var on = t[0] === curType;
      return '<button type="button" role="tab" class="' + t[2] + (on ? ' on' : '') + '" data-type="' + t[0] + '" aria-selected="' + on + '">' +
        esc(t[1]) + (courses ? '<b>' + count(t[0]) + '</b>' : '') + '</button>';
    }).join('') + '</div>';
  }
  function calHtml(ymd) {
    var p = String(ymd || '').split('-');
    if (p.length !== 3) return '<div class="hc-cal"><div class="m">日期</div><div class="d" style="font-size:22px;padding:10px 0">待定</div><div class="w">&nbsp;</div></div>';
    return '<div class="hc-cal"><div class="m">' + (+p[1]) + ' 月</div><div class="d">' + (+p[2]) + '</div><div class="w">週' +
      WD[new Date(+p[0], +p[1] - 1, +p[2]).getDay()] + '</div></div>';
  }
  function goBtn(c) {
    // 第一版尚未開放報名：依報名狀態顯示，但按鈕都不可點
    if (c.window === 'not_open') { var o = taipei(c.reg_open_at); return '<span class="hc-go off">' + (o ? o.m + '/' + o.d + ' 開放' : '尚未開放') + '</span>'; }
    if (c.window === 'closed') return '<span class="hc-go off">報名截止</span>';
    if (c.seats_left <= 0) return '<span class="hc-go off">' + (c.waitlist_on ? '登記候補' : '名額已滿') + '</span>';
    return '<span class="hc-go off" title="測試版暫不開放報名">報名（建置中）</span>';
  }
  function cardHtml(c) {
    var ss = c.sessions && c.sessions.length ? c.sessions : [{ date: c.first_date }], s0 = ss[0];
    var t = TYPES.filter(function (x) { return x[0] === c.course_type; })[0];
    var left = Math.max(0, c.seats_left), full = c.seats_left <= 0, low = !full && c.capacity && left <= Math.max(3, c.capacity * 0.1);
    var place = s0.venue || c.venue || MODE_TEXT[c.mode] || '';
    var when = (s0.start_time ? s0.start_time + '–' + s0.end_time : '') + (place ? (s0.start_time ? '．' : '') + place : '');
    var close = taipei(c.reg_close_at);
    var cert = c.cert_item ? c.cert_item + (c.cert_hours ? '．' + Number(c.cert_hours) + ' 小時' : '') : '';
    return '<div class="hc-card" role="listitem">' + calHtml(s0.date) +
      '<div>' + (t ? '<div class="hc-type ' + t[2] + '">' + esc(t[1]) + '</div>' : '') +
        '<div class="hc-name">' + esc(c.title) + '</div><div class="hc-when">' + esc(when || '時間地點待公告') + '</div>' +
        (ss.length > 1 ? '<div class="hc-more">共 ' + ss.length + ' 次：' + esc(ss.map(function (x) { return md(x.date); }).join('、')) + '</div>' : '') +
        (cert ? '<span class="hc-cert">' + esc(cert) + '</span>' : '') + '</div>' +
      '<div class="hc-quota' + (full ? ' full' : low ? ' low' : '') + '"><div class="k">剩餘名額</div><b>' + esc(left) + '</b><small> / ' + esc(c.capacity) + '</small>' +
        '<div class="p">' + (close ? '報名至 ' + close.m + '/' + close.d + ' ' + close.hm : '即日起報名') + '</div></div>' +
      '<div>' + goBtn(c) + '</div></div>';
  }
  function listHtml() {
    if (!courses) return '<div class="hc-empty">載入中…</div>';
    var list = courses.filter(function (c) { return curType === 'all' || c.course_type === curType; });
    var name = (TYPES.filter(function (t) { return t[0] === curType; })[0] || TYPES[0])[1];
    if (!list.length) return '<div class="hc-empty">目前沒有報名中的' + esc(curType === 'all' ? '課程' : name) + '</div>';
    return '<div class="hc-list" role="list">' + list.map(cardHtml).join('') + '</div>';
  }
  function render() {
    document.getElementById('tabs').innerHTML = tabsHtml();
    document.getElementById('list').innerHTML = listHtml();
  }

  document.getElementById('tabs').addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-type]'); if (!b) return;
    curType = b.getAttribute('data-type');
    try { sessionStorage.setItem('wcp-type', curType); } catch (e) { /* 忽略 */ }
    render();
  });

  render();
  if (!CFG.url || !CFG.key) {
    document.getElementById('list').innerHTML = '<div class="hc-empty err">網站設定尚未完成（缺少連線設定），請聯絡承辦人。</div>';
    return;
  }
  api('open_courses').then(function (list) { courses = Array.isArray(list) ? list : []; render(); }, function (e) {
    document.getElementById('list').innerHTML = '<div class="hc-empty err">課程清單暫時讀不到，請稍後重新整理。（' + esc(e.message) + '）</div>';
  });
})();
