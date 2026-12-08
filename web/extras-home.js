// 課程報名首頁（舊系統版面）加上的新功能：
//  ① 類型頁籤下方：搜尋課程或講師、月份、只看可報名
//  ② 剩餘名額旁「即時」：每 15 秒更新，名額有變動時標示
(function () {
  'use strict';
  var css = document.createElement('style');
  css.textContent =
    '.hc-find{display:flex;gap:10px;align-items:center;justify-content:flex-end;flex-wrap:wrap;margin:-6px 0 16px}' +
    '.hc-find input[type=search]{font:inherit;font-size:15px;padding:9px 16px;border-radius:999px;border:1.5px solid #e3d6c3;background:#fff;width:220px}' +
    '.hc-find select{font:inherit;font-size:15px;padding:9px 14px;border-radius:999px;border:1.5px solid #e3d6c3;background:#fff;width:150px}' +
    '.hc-find label{display:inline-flex;gap:6px;align-items:center;font-size:15px;font-weight:700;color:#5c4a3a;white-space:nowrap;cursor:pointer}' +
    '.hc-find label input{width:18px;height:18px}' +
    '.hc-live{display:inline-flex;align-items:center;gap:5px;font-size:12px;font-weight:700;color:#0f5c4a;margin-left:6px;vertical-align:1px}' +
    '.hc-live::before{content:"";width:7px;height:7px;border-radius:50%;background:#1f9e6b;box-shadow:0 0 0 3px rgba(31,158,107,.18)}' +
    '.hc-card.flash{box-shadow:inset 0 0 0 2px #f1c27a;background:#fffaf1}' +
    '.hc-quota .p.hot{color:#a65f00;font-weight:700}' +
    '@media (max-width:700px){.hc-find{justify-content:stretch}.hc-find input[type=search]{flex:1 1 100%;width:auto}.hc-find select{flex:1}}';
  document.head.appendChild(css);

  var F = { q: '', month: '', open: false };
  try { Object.assign(F, JSON.parse(sessionStorage.getItem('wcp-find') || '{}')); } catch (e) { /* 忽略 */ }
  function keep() { try { sessionStorage.setItem('wcp-find', JSON.stringify(F)); } catch (e) { /* 忽略 */ } }
  var changed = {}; // course_id → { dir, at }

  function ym(d) { return String(d || '').slice(0, 7); }
  function canReg(c) { return c.window === 'open' && (c.seats_left > 0 || c.waitlist_on); }
  function match(c) {
    var q = F.q.trim().toLowerCase();
    if (F.month && !(c.sessions || []).some(function (s) { return ym(s.date) === F.month; })) return false;
    if (F.open && !canReg(c)) return false;
    if (!q) return true;
    var lec = (c.lecturers || []).map(function (l) { return l.name + ' ' + (l.title || ''); }).join(' ');
    return [c.title, c.venue, lec, c.cert_item, c.description].join(' ').toLowerCase().indexOf(q) >= 0;
  }
  function findHtml() {
    var months = {};
    (courses || []).forEach(function (c) { (c.sessions || []).forEach(function (s) { if (s.date) months[ym(s.date)] = 1; }); });
    var ms = Object.keys(months).sort();
    return '<div class="hc-find" id="hc-find"><input type="search" id="hc-q" placeholder="搜尋課程、講師" aria-label="搜尋課程或講師" value="' + esc(F.q) + '">' +
      '<select id="hc-m" aria-label="月份"><option value="">全部月份</option>' + ms.map(function (m) {
        return '<option value="' + m + '"' + (F.month === m ? ' selected' : '') + '>' + (+m.slice(0, 4) - 1911) + ' 年 ' + (+m.slice(5, 7)) + ' 月</option>';
      }).join('') + '</select>' +
      '<label><input type="checkbox" id="hc-o"' + (F.open ? ' checked' : '') + '> 只看可報名</label></div>';
  }

  // 清單只顯示符合條件的課程；沒有符合的時候提示清除條件
  var _list = listHtml;
  listHtml = function () {
    if (!courses) return _list();
    var all = courses, any = F.q.trim() || F.month || F.open;
    courses = all.filter(match);
    var out = courses.length || !any ? _list() : '<div class="hc-empty">沒有符合條件的課程．<a href="#" data-clear-find="1">清除搜尋條件</a></div>';
    courses = all;
    return out;
  };
  // 剩餘名額加上「即時」；剛有變動的課程加底色與說明
  var _card = cardHtml;
  cardHtml = function (c) {
    var h = _card(c), ch = changed[c.course_id];
    h = h.replace('<div class="k">剩餘名額</div>', '<div class="k">剩餘名額<span class="hc-live">即時</span></div>');
    if (ch) {
      h = h.replace('<div class="hc-card', '<div class="hc-card flash');
      h = h.replace(/<div class="p">[^<]*<\/div>/, '<div class="p hot">' + (ch.dir < 0 ? (c.seats_left <= 0 ? '剛額滿' : '剛有人報名') : '有名額釋出') + '</div>');
    }
    return h.replace('<div class="hc-card', '<div data-cid="' + esc(c.course_id) + '" class="hc-card');
  };
  // 頁籤下方放搜尋列（換頁籤時保留條件）
  var _render = renderCourses;
  renderCourses = function () {
    _render();
    if (!courses) return;
    var tabs = main.querySelector('.hc-tabs');
    if (tabs) tabs.insertAdjacentHTML('afterend', findHtml());
  };
  function relist() { var el = document.getElementById('list'); if (el) el.innerHTML = listHtml(); }

  main.addEventListener('input', function (ev) {
    if (ev.target.id === 'hc-q' && !ev.isComposing) { F.q = ev.target.value; keep(); relist(); }
  });
  main.addEventListener('compositionend', function (ev) { if (ev.target.id === 'hc-q') { F.q = ev.target.value; keep(); relist(); } });
  main.addEventListener('change', function (ev) {
    if (ev.target.id === 'hc-m') { F.month = ev.target.value; keep(); relist(); }
    if (ev.target.id === 'hc-o') { F.open = ev.target.checked; keep(); relist(); }
  });
  main.addEventListener('click', function (ev) {
    if (ev.target.closest && ev.target.closest('[data-clear-find]')) { ev.preventDefault(); F = { q: '', month: '', open: false }; keep(); renderCourses(); }
  });

  // 即時名額：停在這頁時每 15 秒更新（只換清單，不打斷正在輸入的搜尋）
  setInterval(function () {
    if (document.hidden || !courses || !document.getElementById('list')) return;
    WCP_API.pub_openCourses().then(function (list) {
      var old = {}, now = Date.now();
      courses.forEach(function (c) { old[c.course_id] = c.seats_left; });
      list.forEach(function (c) {
        if (old[c.course_id] !== undefined && old[c.course_id] !== c.seats_left) changed[c.course_id] = { dir: c.seats_left < old[c.course_id] ? -1 : 1, at: now };
      });
      Object.keys(changed).forEach(function (k) { if (now - changed[k].at > 90000) delete changed[k]; });
      courses = list; relist();
    }, function () { /* 下次再試 */ });
  }, 15000);
})();
