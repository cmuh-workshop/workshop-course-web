// 12/21 人群統一（前端）：課程頁的人數分配長條、名單篩選、出席確認標籤、寄信頁「寄給誰」人數
// 全部改用後端 admin_course_segments（與寄信對象、通知排程同一支 wcp_seg_regs）。
// 後端資料還沒到之前，暫時用畫面原本的算法（兩者 12/21 已比對一致）。
(function () {
  'use strict';
  var A = window.WCP_ADMIN;
  if (!A || !window.st) return;
  var S = window.st;
  var G = { cid: '', regsRef: null, mem: null, busy: false };

  // 這位學員在不在某個人群；資料還沒載入時回傳 null，由呼叫端用原本的算法
  window.wcpSegHas = function (seg, regId) {
    if (!G.mem || !S.detail || G.cid !== S.detail.course.course_id || !G.mem[seg]) return null;
    return G.mem[seg].has(regId);
  };
  window.wcpSegN = function (seg) {
    if (!G.mem || !S.detail || G.cid !== S.detail.course.course_id || !G.mem[seg]) return null;
    return G.mem[seg].size;
  };

  function load(cid) {
    if (G.busy) return;
    G.busy = true; G.regsRef = S.regs;
    A.rpc('admin_course_segments', { p_course: cid }).then(function (r) {
      G.busy = false;
      if (!S.detail || S.detail.course.course_id !== cid) return;
      var mem = {};
      Object.keys(r || {}).forEach(function (k) { mem[k] = new Set((r[k] && r[k].regs) || []); });
      var changed = !G.mem || G.cid !== cid || Object.keys(mem).some(function (k) { return !G.mem[k] || G.mem[k].size !== mem[k].size; });
      G.mem = mem; G.cid = cid;
      if (changed && S.view === 'course') { var y = window.scrollY; window.renderCourse(); window.scrollTo(0, y); }
    }, function () { G.busy = false; });
  }

  var renderCourse0 = window.renderCourse;
  window.renderCourse = function () {
    var r = renderCourse0.apply(this, arguments);
    try {
      if (S.detail && S.view === 'course') {
        var cid = S.detail.course.course_id;
        if (cid !== G.cid) { G.mem = null; G.cid = cid; load(cid); }
        else if (S.regs && S.regs !== G.regsRef) load(cid);  // 名單重新讀取（新報名、取消、寄信後）就重算
      }
    } catch (er) { if (window.console) console.warn('人群', er); }
    return r;
  };
})();
