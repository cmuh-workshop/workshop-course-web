// 現場卡鐘（承辦總控台・學員出席頁，分組演練卡片下方）
// 上傳中控室卡鐘時程（coaching_time.xls）→ 學員與 Facilitator 手機同步倒數；中控室開始時按「現在開始」，可整體延後／提前
(function () {
  'use strict';
  var S = window.st, A = window.WCP_ADMIN;
  if (!S || !A) return;
  var K = { cid: '', d: null, busy: false, open: false, err: '', skew: 0 };
  function e(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function hmMin(n) { n = Math.round(n); return ('0' + Math.floor(n / 60)).slice(-2) + ':' + ('0' + (n % 60)).slice(-2); }
  function hmMs(ms) { var d = new Date(ms + 8 * 3600000); return ('0' + d.getUTCHours()).slice(-2) + ':' + ('0' + d.getUTCMinutes()).slice(-2) + ':' + ('0' + d.getUTCSeconds()).slice(-2); }
  function load(cid) {
    var t0 = Date.now();
    return A.rpc('admin_osce_timer_get', { p_course: cid }).then(function (d) {
      if (K.cid !== cid) return;
      if (d && d.now) K.skew = new Date(d.now).getTime() - (t0 + Date.now()) / 2;
      K.d = d; paint();
    }, function () { /* 舊版資料庫：不顯示 */ });
  }
  // 解析卡鐘 Excel：「動作＝開始」的列是段落；有「播放音效說明」的列是語音提示
  function parse(X, buf, name) {
    var wb = X.read(buf, { type: 'array' }), ws = wb.Sheets['時程'] || wb.Sheets[wb.SheetNames[0]];
    var rows = X.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' });
    var num = function (v) { var n = Number(v); return isFinite(n) && v !== '' ? n : null; };
    var hh = num(rows[1] && rows[1][3]), mm = num(rows[1] && rows[1][4]);
    var phases = [], cues = [], base = null;
    rows.forEach(function (r, i) {
      if (i < 12) return;
      var t = num(r[2]);
      if (String(r[7]).trim() === '開始' && t != null) {
        var at = Math.round(t * 1440); if (base == null) base = at;
        phases.push({ at: at, d: num(r[9]) || 0, name: String(r[8] || '').trim() || '（未命名）' });
      }
      var ct = num(r[4]), tx = String(r[15] || '').trim();
      if (tx && ct != null) cues.push({ at: Math.round(ct * 1440), text: tx.replace(/^\d+\.\s*/, '') });
    });
    if (!phases.length) throw new Error('這份檔案沒有讀到「動作＝開始」的段落，請確認是中控室卡鐘的時程表');
    var planned = hh != null && mm != null ? hh * 60 + mm : base;
    // 段落長度以下一段的開始時間為準（最後一段用「時距」）
    phases.forEach(function (p, i) { var nx = phases[i + 1]; if (nx) p.d = nx.at - p.at; });
    return {
      src: name, planned: hmMin(planned),
      phases: phases.map(function (p) { return { o: p.at - planned, d: p.d, name: p.name }; }),
      cues: cues.map(function (c) { return { o: c.at - planned, text: c.text }; })
    };
  }
  function upload(file) {
    K.busy = true; K.err = ''; paint();
    window.wcpLoadXlsx().then(function (X) {
      return file.arrayBuffer().then(function (buf) { return parse(X, buf, file.name); });
    }).then(function (p) {
      return A.rpc('admin_osce_timer_save', { p_course: K.cid, p: p }).then(function (d) { K.d = d; K.busy = false; K.open = true; paint(); window.toast('已匯入卡鐘時程：' + p.phases.length + ' 段、' + p.cues.length + ' 則語音提示'); });
    }).catch(function (er) { K.busy = false; K.err = (er && er.message) || '匯入失敗'; paint(); });
  }
  function act(a, sec) {
    K.busy = true; paint();
    A.rpc('admin_osce_timer_anchor', { p_course: K.cid, p_act: a, p_sec: sec || 0 }).then(function (d) {
      K.d = d; K.busy = false; paint();
      window.toast(a === 'start' ? '已開始：所有人的手機會在 15 秒內同步' : a === 'clear' ? '已取消開始，改回預定時間' : (sec > 0 ? '已整體延後 ' : '已整體提前 ') + Math.abs(sec / 60) + ' 分鐘');
    }, function (er) { K.busy = false; paint(); window.showError(er); });
  }
  function html() {
    var d = K.d;
    var head = '<div class="row" style="justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><h2 style="font-size:16px;margin:0">⏱ 現場卡鐘<small class="muted" style="font-weight:400;font-size:13px">　同步到學員與 Facilitator 的手機</small></h2>' +
      '<label class="btn sm" style="cursor:pointer">' + (d && d.on ? '重新上傳時程' : '上傳卡鐘時程（.xls）') + '<input type="file" accept=".xls,.xlsx" id="kt-file" style="display:none"' + (K.busy ? ' disabled' : '') + '></label></div>';
    if (K.err) head += '<div class="alert warn" style="margin:8px 0 0">' + e(K.err) + '</div>';
    if (!d || !d.on) return '<section class="card stack" id="kt-card">' + head + '<p class="small muted" style="margin:0">上傳中控室卡鐘的時程表（與卡鐘同一份 coaching_time.xls），學員與 Facilitator 的頁面就會顯示「現在該做什麼」、倒數與語音提示文字。</p></section>';
    var P = d.phases || [], base = new Date(d.anchor || d.planned_at).getTime(), now = Date.now() + K.skew;
    if (!d.anchor && !d.planned_at) base = now + 1e12;  // 沒有上課日期且未開始：不倒數
    var planned = d.planned_at ? new Date(d.planned_at).getTime() : null, diff = d.anchor && planned ? Math.round((base - planned) / 60000) : 0;
    var cur = -1; P.forEach(function (p, i) { if (now >= base + p.o * 60000) cur = i; });
    var endAll = base + (P[P.length - 1].o + P[P.length - 1].d) * 60000;
    var status = d.anchor ? '<b style="color:#2f7d5b">已開始</b> ' + hmMs(base) + (diff ? '（比預定' + (diff > 0 ? '晚 ' : '早 ') + Math.abs(diff) + ' 分）' : '')
      : '<b>尚未開始</b>：手機先以預定時間 ' + e(d.planned) + ' 顯示；中控室開始時請按「現在開始」';
    var nowTxt = cur < 0 ? '' : now >= endAll ? '・已全部結束' : '・現在：' + e(P[cur].name) + '（剩 ' + Math.max(0, Math.ceil((base + (P[cur].o + P[cur].d) * 60000 - now) / 60000)) + ' 分）';
    var ctl = '<div class="row" style="gap:8px;flex-wrap:wrap;align-items:center">' +
      '<button class="btn sm primary" data-kt="start"' + (K.busy ? ' disabled' : '') + '>▶ 現在開始</button>' +
      '<button class="btn sm" data-kt="later"' + (K.busy ? ' disabled' : '') + '>整體延後 1 分</button>' +
      '<button class="btn sm" data-kt="earlier"' + (K.busy ? ' disabled' : '') + '>整體提前 1 分</button>' +
      (d.anchor ? '<button class="btn sm ghost" data-kt="clear"' + (K.busy ? ' disabled' : '') + '>取消開始</button>' : '') +
      '<span class="sp"></span><button class="btn sm ghost" data-kt="toggle">' + (K.open ? '收合時程 ▲' : '查看時程（' + P.length + ' 段）▼') + '</button></div>';
    var cueAt = {}; (d.cues || []).forEach(function (c) { (cueAt[c.o] = cueAt[c.o] || []).push(c.text); });
    var tbl = K.open ? '<table class="tbl"><thead><tr><th>時間</th><th>段落</th><th style="text-align:right">分鐘</th><th>語音提示</th></tr></thead><tbody>' + P.map(function (p, i) {
      var cs = (d.cues || []).filter(function (c) { return c.o >= p.o && c.o < p.o + p.d; }).map(function (c) { return hmMs(base + c.o * 60000).slice(0, 5) + ' ' + c.text; });
      return '<tr' + (i === cur && now < endAll ? ' style="background:#fff6df;font-weight:700"' : '') + '><td>' + hmMs(base + p.o * 60000).slice(0, 5) + '</td><td>' + e(p.name) + '</td><td style="text-align:right">' + p.d + '</td><td class="small">' + e(cs.join('；')) + '</td></tr>';
    }).join('') + '</tbody></table>' : '';
    return '<section class="card stack" id="kt-card">' + head +
      '<div class="small">' + e(d.src || '') + '・' + P.length + ' 段・預定 ' + e(d.planned) + (planned ? '–' + hmMs(planned + (P[P.length - 1].o + P[P.length - 1].d) * 60000).slice(0, 5) : '（單元沒有設定日期，以「現在開始」為準）') + '</div>' +
      '<div>' + status + nowTxt + '</div>' + ctl + tbl + '</section>';
  }
  function paint() {
    if (S.view !== 'course' || !S.detail || S.tab !== 'attend') return;
    var os = document.getElementById('os-card'); if (!os) return;
    var old = document.getElementById('kt-card'), h = html();
    if (old) old.outerHTML = h; else os.insertAdjacentHTML('afterend', h);
    var f = document.getElementById('kt-file'); if (f) f.onchange = function () { if (f.files[0]) upload(f.files[0]); };
  }
  var renderCourse0 = window.renderCourse;
  window.renderCourse = function () {
    var r = renderCourse0.apply(this, arguments);
    try {
      if (S.detail && S.tab === 'attend') { var cid = S.detail.course.course_id; if (K.cid !== cid) { K.cid = cid; K.d = null; K.err = ''; load(cid); } paint(); }
    } catch (er) { if (window.console) console.warn('現場卡鐘', er); }
    return r;
  };
  // 分組卡片是非同步畫出來的：稍後補畫；每 15 秒和伺服器對時一次、每 5 秒更新「現在」
  setInterval(function () { if (S.view === 'course' && S.tab === 'attend' && K.cid && !document.getElementById('kt-card')) paint(); }, 1000);
  setInterval(function () { if (S.view === 'course' && S.tab === 'attend' && K.cid && document.visibilityState !== 'hidden') load(K.cid); }, 15000);
  setInterval(function () { if (K.d && K.d.on && S.tab === 'attend') paint(); }, 5000);
  document.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-kt]'); if (!b) return;
    ev.preventDefault(); ev.stopPropagation();
    var a = b.getAttribute('data-kt');
    if (a === 'toggle') { K.open = !K.open; paint(); return; }
    if (a === 'later') { act('shift', 60); return; }
    if (a === 'earlier') { act('shift', -60); return; }
    if (a === 'start') {
      window.wcpAsk({ title: '中控室已開始卡鐘了嗎？', body: '按下後，所有學員與 Facilitator 手機上的倒數會從「現在」開始第一段（' + e(((K.d || {}).phases || [{}])[0].name || '') + '）。', ok: '現在開始' }, function () { act('start'); });
      return;
    }
    if (a === 'clear') { window.wcpAsk({ title: '取消開始？', body: '手機會改回以預定時間 ' + e((K.d || {}).planned || '') + ' 顯示。', ok: '取消開始' }, function () { act('clear'); }); return; }
  }, true);
})();
