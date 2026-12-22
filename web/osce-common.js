// OSCE 分組共用：角色輪換、時間計算（學員頁、Facilitator 頁、總控台共用）
(function () {
  'use strict';
  var W = '日一二三四五六';
  // 角色：一組 4 人。第一個時段：第 1 輪 1 號 SR、2 號 Supervisor；第 2 輪 3 號 SR、4 號 Supervisor。
  // 第二個時段角色互換：第 1 輪 1 號 Supervisor、2 號 SR；第 2 輪 3 號 Supervisor、4 號 SR。其餘為 Observer。
  // 當天缺席調整：某組某時段某輪 a 號與 b 號角色互換（OSCE.swaps 由頁面載入）；不帶組別時用原本的安排
  function roleOf(p, slot, round, g) {
    if (g != null) {
      var w = (window.OSCE.swaps || []).filter(function (x) { return x.g === g && x.slot === slot && x.round === round; })[0];
      if (w) p = p === w.a ? w.b : p === w.b ? w.a : p;
    }
    var a = round === 0 ? [1, 2] : [3, 4];  // [SR, Supervisor]（第一時段）
    if (slot === 1) a = [a[1], a[0]];
    if (p === a[0]) return 'SR';
    if (p === a[1]) return 'Supervisor';
    return 'Observer';
  }
  function mins(t) { var m = /^(\d{1,2}):(\d{2})/.exec(t || ''); return m ? +m[1] * 60 + +m[2] : null; }
  function hm(n) { return ('0' + Math.floor(n / 60)).slice(-2) + ':' + ('0' + n % 60).slice(-2); }
  function rounds(slot, n) {  // 把一個時段平均切成 n 輪
    var a = mins(slot.start), b = mins(slot.end), out = [];
    if (a == null || b == null) return out;
    var len = Math.round((b - a) / n);
    for (var i = 0; i < n; i++) out.push({ start: hm(a + len * i), end: hm(i === n - 1 ? b : a + len * (i + 1)) });
    return out;
  }
  function md(ymd) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd || ''); if (!m) return ''; var d = new Date(+m[1], +m[2] - 1, +m[3]); return (+m[2]) + '/' + (+m[3]) + '（' + W.charAt(d.getDay()) + '）'; }
  // 台灣時間的「今天日期」與「現在幾分」
  function nowTP() {
    var d = new Date(Date.now() + 8 * 3600000), iso = d.toISOString();
    return { date: iso.slice(0, 10), min: d.getUTCHours() * 60 + d.getUTCMinutes() };
  }
  var ROLE_TXT = { SR: 'SR（扮演住院醫師）', Supervisor: 'Supervisor（臨床教練）', Observer: 'Observer（觀察者）' };
  window.OSCE = { swaps: [], roleOf: roleOf, mins: mins, hm: hm, rounds: rounds, md: md, nowTP: nowTP, ROLE_TXT: ROLE_TXT };
})();
