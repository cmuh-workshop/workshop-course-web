// 現場卡鐘（學員頁、Facilitator 頁共用）：依中控室卡鐘時程顯示「現在該做什麼」＋倒數＋語音提示文字
// 用法：OSCE_TIMER.mount(容器元素, key, { role: function (slot, round) { return '這一輪你是 …'; } })
// 時間以伺服器為準：每 15 秒向伺服器取一次（含伺服器現在時間），手機每秒自己倒數。
(function () {
  'use strict';
  var CFG = window.APP_CONFIG || {};
  var css = '.ot{border-radius:18px;padding:16px 18px;margin:0 0 14px;background:#1f2a24;color:#f4efe6;box-shadow:0 4px 14px rgba(0,0,0,.12)}' +
    '.ot small{display:block;color:#c9bfae;font-size:13px}.ot .ot-n{font-size:22px;font-weight:800;margin:2px 0 6px;line-height:1.3}' +
    '.ot .ot-c{font-size:46px;font-weight:800;letter-spacing:1px;font-variant-numeric:tabular-nums;line-height:1;color:#ffd27a}' +
    '.ot .ot-bar{height:8px;border-radius:5px;background:#3b4a41;margin:10px 0 8px;overflow:hidden}.ot .ot-bar i{display:block;height:100%;background:#ffd27a}' +
    '.ot .ot-role{font-size:16px;margin:6px 0 0}.ot .ot-role b{color:#ffd27a}.ot .ot-nx{font-size:14px;color:#c9bfae;margin-top:6px}' +
    '.ot .ot-cue{margin-top:10px;background:#ffd27a;color:#2b2116;border-radius:12px;padding:10px 12px;font-weight:700;font-size:16px}' +
    '.ot.wait .ot-c{font-size:30px}.ot.end{background:#e9efe9;color:#2b2116}.ot.end small{color:#5f6b62}';
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function hm(ms) { var d = new Date(ms + 8 * 3600000); return ('0' + d.getUTCHours()).slice(-2) + ':' + ('0' + d.getUTCMinutes()).slice(-2); }
  function mmss(sec) { sec = Math.max(0, Math.ceil(sec)); var m = Math.floor(sec / 60), s = sec % 60; return (m >= 60 ? Math.floor(m / 60) + ':' + ('0' + m % 60).slice(-2) : m) + ':' + ('0' + s).slice(-2); }
  // 卡鐘段落 → 第幾個時段（休息前 0、休息後 1）與第幾輪（名稱 x-2 開頭＝第 2 輪）
  function slotRound(phases, i) {
    var slot = 0; for (var k = 0; k < i; k++) if (/休息/.test(phases[k].name)) slot++;
    var m = /^\s*\d+-(\d+)/.exec(phases[i].name || '');
    return { slot: Math.min(slot, 1), round: m ? Math.max(0, +m[1] - 1) : null, rest: /休息/.test(phases[i].name || '') };
  }
  function mount(el, key, opt) {
    opt = opt || {};
    if (!document.getElementById('ot-css')) { var st = document.createElement('style'); st.id = 'ot-css'; st.textContent = css; document.head.appendChild(st); }
    var T = null, skew = 0, buzzed = {};
    function fetchT() {
      var t0 = Date.now();
      return fetch(CFG.url + '/rest/v1/rpc/wcp_osce_timer', { method: 'POST', headers: { apikey: CFG.key, Authorization: 'Bearer ' + CFG.key, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_key: key }) })
        .then(function (r) { return r.json(); }).then(function (d) {
          if (!d || !d.ok) return;
          var t1 = Date.now(); if (d.now) skew = new Date(d.now).getTime() - (t0 + t1) / 2;
          T = d; tick();
        }, function () { /* 連不上就沿用上一份時程繼續倒數 */ });
    }
    function tick() {
      if (!T || !T.on) { el.innerHTML = ''; return; }
      var now = Date.now() + skew, started = !!T.anchor, P = T.phases || [];
      if (!T.anchor && !T.planned_at) {  // 沒有上課日期（例：測試課程）且還沒開始：等中控室開始
        el.innerHTML = '<div class="ot wait"><small>情境演練' + (T.planned ? '預定 ' + esc(T.planned) + ' 開始' : '') + '</small><div class="ot-n">等待中控室開始</div><div class="ot-nx">開始後，這裡會自動倒數</div></div>'; return;
      }
      var base = new Date(T.anchor || T.planned_at).getTime();
      var startOf = function (i) { return base + P[i].o * 60000; }, endOf = function (i) { return base + (P[i].o + P[i].d) * 60000; };
      var last = P.length - 1, endAll = endOf(last), i = -1;
      for (var k = 0; k < P.length; k++) if (now >= startOf(k)) i = k;
      // 今天以外的日子不顯示
      var day = function (ms) { return new Date(ms + 8 * 3600000).toISOString().slice(0, 10); };
      if (day(now) !== day(base)) { el.innerHTML = ''; return; }
      var html;
      if (i < 0) {
        html = '<div class="ot wait"><small>' + (started ? '中控室已開始，即將進行' : '情境演練預定 ' + hm(base) + ' 開始（依中控室實際開始為準）') + '</small>' +
          '<div class="ot-n">' + esc(P[0].name) + '</div><div class="ot-c">' + mmss((startOf(0) - now) / 1000) + '</div>' +
          (started ? '' : '<div class="ot-nx">中控室開始後，這裡會自動倒數</div>') + '</div>';
      } else if (now >= endAll) {
        html = '<div class="ot end"><small>情境演練</small><div class="ot-n">已全部結束 ' + hm(endAll) + '</div></div>';
      } else {
        var p = P[i], left = (endOf(i) - now) / 1000, pct = Math.min(100, Math.max(0, (now - startOf(i)) / (p.d * 600)));
        var sr = slotRound(P, i), role = !sr.rest && sr.round != null && opt.role ? opt.role(sr.slot, sr.round) : '';
        var nx = P[i + 1];
        // 語音提示：提示時間起 90 秒內顯示
        var cue = (T.cues || []).filter(function (c) { var t = base + c.o * 60000; return now >= t && now < t + 90000; }).pop();
        if (cue && navigator.vibrate && !buzzed[cue.o]) { buzzed[cue.o] = 1; try { navigator.vibrate([300, 150, 300]); } catch (e) { /* 不支援 */ } }
        html = '<div class="ot"><small>現在・' + hm(startOf(i)) + '–' + hm(endOf(i)) + (started ? '' : '（預定時間）') + '</small>' +
          '<div class="ot-n">' + esc(p.name) + '</div><div class="ot-c">' + mmss(left) + '</div><div class="ot-bar"><i style="width:' + pct.toFixed(1) + '%"></i></div>' +
          (role ? '<div class="ot-role">' + role + '</div>' : '') +
          (nx ? '<div class="ot-nx">下一段 ' + hm(startOf(i + 1)) + '：' + esc(nx.name) + '</div>' : '<div class="ot-nx">這是最後一段</div>') +
          (cue ? '<div class="ot-cue">🔔 ' + esc(cue.text) + '</div>' : '') + '</div>';
      }
      if (el.innerHTML !== html) el.innerHTML = html;
    }
    fetchT();
    setInterval(tick, 1000);
    setInterval(function () { if (document.visibilityState !== 'hidden') fetchT(); }, 15000);
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') fetchT(); });
    return { refresh: fetchT };
  }
  window.OSCE_TIMER = { mount: mount, slotRound: slotRound };
})();
