// 線上課程（先修）完成比對：12/22 起併入「報名名單」——工具列按鈕展開設定與上傳，名單多一欄「線上課程」
// - 承辦人上傳線上課程平台匯出的完成名單（貼上 Excel 或選 CSV），在瀏覽器解析後只送「員工代號、姓名、是否完成」去比對
// - 上傳的名單不留存；資料庫只記錄本課程報名者各自有沒有完成
// - 完成期限後，可一鍵取消未完成的正取，由同職類候補依序遞補（共用取消確認框與 48 小時規則）
(function () {
  'use strict';
  var A = window.WCP_ADMIN;
  if (!A || !window.st) return;
  var S = window.st;
  function e(s) { return window.esc(s); }
  var P = { cid: '', info: null, busy: false, parsed: null, text: '', open: false, err: '' };

  // 給人數分配長條用：已比對過時，回傳「正取未完成線上課程」的 reg_id 對照；沒比對過回傳 null
  window.wcpPrereqNot = function (cid) {
    var I = P.info; if (!I || P.cid !== cid || !I.checked_at || !(I.cfg || {}).on) return null;
    var st = {}, out = {}; (I.items || []).forEach(function (x) { st[x.reg_id] = x; });
    (S.regs || []).forEach(function (r) { if ((r.status === 'registered' || r.status === 'pending') && !(st[r.reg_id] && st[r.reg_id].done)) out[r.reg_id] = 1; });
    return out;
  };
  // 名單用：這門課有沒有開比對、每個人的狀態
  window.wcpPrereq = function (c) {
    if (!c || !c.course_id) return null;
    if (P.cid !== c.course_id) { load(c.course_id); return null; }
    var I = P.info; if (!I) return null;
    var cfg = I.cfg || {}, st = {}; (I.items || []).forEach(function (x) { st[x.reg_id] = x; });
    return { on: !!cfg.on, checked: !!I.checked_at, label: cfg.label || '線上課程', st: st, show: !!P.open };
  };
  window.wcpPrereqCell = function (q, r) {
    if (r.status === 'cancelled') return '<span class="pq-c na">—</span>';
    if (!q.checked) return '<span class="pq-c na">尚未比對</span>';
    var x = q.st[r.reg_id];
    if (x && x.done) return '<span class="pq-c ok">✓ 已完成</span>';
    if (x && !x.matched_by) return '<span class="pq-c no">✗ 未完成</span><small class="pq-c-s">名單上沒有</small>';
    return '<span class="pq-c no">✗ 未完成</span>';
  };
  window.wcpPrereqPanel = function (c, all) { return P.open ? panel(c, all) : ''; };
  function load(cid) {
    P.cid = cid; P.info = null; P.parsed = null; P.text = ''; P.err = '';
    A.rpc('admin_prereq_info', { p_course: cid }).then(function (r) { if (P.cid === cid) { P.info = r; window.renderCourse(); } }, function () { /* 舊版資料庫：不顯示 */ });
  }

  // 解析貼上的表格或 CSV：找員工代號、姓名、完成狀態三欄（狀態欄可有可無；沒有就當作名單上的人都已完成）
  function parse(text) {
    text = String(text || '').replace(/^\s+/, '');
    if (!text) return { err: '沒有讀到任何資料' };
    var raw = text.indexOf('\t') >= 0 ? text.split(/\r\n|\r|\n/).map(function (l) { return l.split('\t'); }) : window.csvRows(text);
    var rows = raw.map(function (r) { return r.map(function (x) { return String(x || '').trim(); }); }).filter(function (r) { return r.some(Boolean); });
    if (!rows.length) return { err: '沒有讀到任何資料' };
    var EMP = /員工代號|員代|員工編號|職工編號|工號|員編|帳號|學號|^id$|^emp/i, NAME = /姓名|^名字$|^name$/i, DONE = /完成|狀態|進度|通過|結果|status|complete/i;
    var map = null, at = -1;
    for (var h = 0; h < Math.min(5, rows.length) && !map; h++) {
      var m = {};
      rows[h].forEach(function (c, i) {
        if (m.emp == null && EMP.test(c)) m.emp = i;
        else if (m.name == null && NAME.test(c)) m.name = i;
        else if (m.done == null && DONE.test(c)) m.done = i;
      });
      if (m.emp != null || m.name != null) { map = m; at = h; }
    }
    if (!map) return { err: '找不到「員工代號」或「姓名」欄位。請連同標題列一起複製。' };
    var heads = rows[at];
    var out = rows.slice(at + 1).map(function (r) {
      var v = map.done != null ? String(r[map.done] || '') : '';
      var done = map.done == null ? true : (/完成|通過|已修|^是$|^y(es)?$|^100\s*%?$|^v$|✓|✔/i.test(v) && !/未|不/.test(v));
      return { emp: map.emp != null ? r[map.emp] || '' : '', name: map.name != null ? String(r[map.name] || '').split(/[:：(（]/)[0].trim() : '', done: done };
    }).filter(function (x) { return x.emp || x.name; });
    return { rows: out, heads: { emp: map.emp != null ? heads[map.emp] : '', name: map.name != null ? heads[map.name] : '', done: map.done != null ? heads[map.done] : '' },
      done: out.filter(function (x) { return x.done; }).length };
  }

  function panel(c, all) {
    if (!c || !c.course_id) return '';
    if (P.cid !== c.course_id) { load(c.course_id); return ''; }
    var I = P.info; if (!I) return '';
    var cfg = I.cfg || {}, st = {};
    (I.items || []).forEach(function (x) { st[x.reg_id] = x; });

    var regs = (all || []).filter(function (r) { return r.status === 'registered' || r.status === 'pending'; });
    var wl = (all || []).filter(function (r) { return r.status === 'waitlisted'; });
    var checked = !!I.checked_at;
    var notDone = regs.filter(function (r) { return checked && !(st[r.reg_id] && st[r.reg_id].done); });
    var doneN = regs.length - notDone.length, wlDone = wl.filter(function (r) { return st[r.reg_id] && st[r.reg_id].done; });
    var names = function (list) { return list.map(function (r) { return '<span class="pq-n">' + e(r.name) + (st[r.reg_id] && !st[r.reg_id].matched_by ? '<small>名單上沒有</small>' : '') + '</span>'; }).join(''); };
    var tag = '<span class="pq-tag' + (cfg.due_past ? ' past' : '') + '">' + (cfg.due ? '完成期限 ' + e(cfg.due_txt) + (cfg.due_past ? '（已過）' : '') : '尚未設定完成期限') + '</span>';
    var h = '<div class="pq pq-in"><div class="pq-h"><h3>線上課程完成比對</h3>' + tag +
      (cfg.on ? '' : '<span class="small muted">需要學員先完成線上課程時使用：上傳完成名單，名單會多一欄「線上課程」</span>') + '<span class="sp"></span>' +
      (cfg.on ? '<button class="btn sm ghost" data-act="pqOff">關閉比對</button>' : '') +
      '<button class="pcw-fb" data-act="pqClose" aria-expanded="true">收起 ▴</button></div>';
    // 設定
    h += '<div class="pq-cfg"><label>線上課程名稱<input id="pq-label" maxlength="40" value="' + e(cfg.label || '線上課程') + '"></label>' +
      '<label>完成期限<input id="pq-due" type="datetime-local" value="' + e(cfg.due || '') + '"></label>' +
      '<button class="btn sm primary" data-act="pqSave"' + (P.busy ? ' disabled' : '') + '>' + (cfg.on ? '儲存設定' : '開啟比對') + '</button></div>';
    if (cfg.on) {
      // 狀況
      h += '<div class="pq-sum">' + (checked
        ? '<div><b>' + doneN + '</b><span>正取已完成</span></div><div class="' + (notDone.length ? 'warn' : '') + '"><b>' + notDone.length + '</b><span>正取未完成</span></div><div><b>' + wlDone.length + ' / ' + wl.length + '</b><span>候補已完成</span></div>' +
          '<p class="small muted">最近一次比對：' + e(I.checked_at) + '。之後報名的人要重新上傳名單才會比對到。</p>'
        : '<p class="small muted" style="margin:0">還沒有比對過。請從' + e(cfg.label || '線上課程') + '平台匯出完成名單，貼在下方或選擇 CSV 檔。</p>') + '</div>';
      if (checked && notDone.length) {
        h += '<div class="row"><button class="btn sm' + (cfg.due_past ? ' danger' : '') + '" data-act="pqCancel"' + (cfg.due_past && !P.busy ? '' : ' disabled') + '>取消未完成的 ' + notDone.length + ' 位正取並遞補…</button>' +
          '<span class="small muted">' + (cfg.due_past ? '會先列出要取消與會遞補的人，確認後才執行。建議先重新上傳最新名單再按。' : '完成期限過後才能使用，避免提早取消。') + '</span></div>';
      }
      // 上傳
      h += '<details class="pq-up"' + (P.text || !checked ? ' open' : '') + '><summary>' + (checked ? '重新上傳完成名單' : '上傳完成名單') + '</summary>' +
        '<p class="small muted">從 Excel 選取整個表格（含標題列）複製後貼上，或選擇 CSV 檔。需要「員工代號」或「姓名」欄；有「完成狀態」欄時，只算標示完成的人。名單只用來比對，不會存起來。</p>' +
        '<textarea id="pq-text" rows="4" placeholder="員工代號	姓名	完成狀態">' + e(P.text) + '</textarea>' +
        '<div class="row"><button class="btn sm" data-act="pqRead">讀取貼上的內容</button><label class="btn sm" style="cursor:pointer">選擇 CSV 檔<input type="file" accept=".csv,.txt" id="pq-file" hidden></label></div>';
      var p = P.parsed;
      if (p && p.err) h += '<div class="alert err">' + e(p.err) + '</div>';
      else if (p) h += '<div class="small">讀到 <b>' + p.rows.length + '</b> 筆，其中標示完成 <b>' + p.done + '</b> 筆．欄位：' +
        (p.heads.emp ? '<span class="badge">員工代號 ← 「' + e(p.heads.emp) + '」</span> ' : '') + (p.heads.name ? '<span class="badge">姓名 ← 「' + e(p.heads.name) + '」</span> ' : '') +
        (p.heads.done ? '<span class="badge">完成 ← 「' + e(p.heads.done) + '」</span>' : '<span class="badge">沒有狀態欄，名單上的人都算完成</span>') + '</div>' +
        (p.heads.emp ? '' : '<div class="small" style="color:#86560a">沒有員工代號欄，改用姓名比對；同名的人會比對不到，請留意。</div>') +
        '<div class="row"><button class="btn sm primary" data-act="pqGo"' + (p.rows.length && !P.busy ? '' : ' disabled') + '>開始比對</button></div>';
      h += '</details>';
    }
    if (P.err) h += '<div class="alert err">' + e(P.err) + '</div>';
    return h + '</div>';
  }

  function foldKey(cid) { return 'wcp.pqFold.' + cid; }
  function isFold(cid) { try { return localStorage.getItem(foldKey(cid)) === '1'; } catch (er) { return !!P.fold; } }
  function setFold(cid, on) { try { localStorage.setItem(foldKey(cid), on ? '1' : '0'); } catch (er) { P.fold = on; } }

  function cur() { return S.detail && S.detail.course; }
  document.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-act^="pq"]'); if (!b || b.disabled) return;
    var act = b.getAttribute('data-act'), c = cur(); if (!c) return;
    ev.preventDefault(); ev.stopPropagation();
    if (act === 'pqOpen') { P.open = !P.open; window.renderCourse(); return; }
    if (act === 'pqClose') { P.open = false; window.renderCourse(); return; }
    if (act === 'pqFold') { setFold(c.course_id, b.getAttribute('data-v') === '1'); window.renderCourse(); return; }
    if (act === 'pqSave' || act === 'pqOff') {
      var cfg = { on: act === 'pqSave', label: (document.getElementById('pq-label') || {}).value || (P.info.cfg || {}).label || '', due: (document.getElementById('pq-due') || {}).value || (P.info.cfg || {}).due || '' };
      var go = function () {
        P.busy = true; window.renderCourse();
        A.rpc('admin_prereq_cfg_set', { p_course: c.course_id, p: cfg }).then(function (r) {
          P.busy = false; P.info = r; P.open = !!cfg.on; window.toast(cfg.on ? '已儲存線上課程比對設定' : '已關閉線上課程比對'); window.renderCourse();
        }, function (er) { P.busy = false; window.renderCourse(); window.showError(er); });
      };
      if (act === 'pqOff') window.wcpAsk({ title: '關閉線上課程比對？', body: '面板會收起，已比對的結果保留，之後重新開啟還看得到。不會取消任何人的報名。', ok: '確定關閉' }, go); else go();
      return;
    }
    if (act === 'pqRead') { P.text = (document.getElementById('pq-text') || {}).value || ''; P.parsed = parse(P.text); window.renderCourse(); return; }
    if (act === 'pqGo') {
      var rows = (P.parsed && P.parsed.rows) || []; if (!rows.length) return;
      P.busy = true; window.renderCourse();
      A.rpc('admin_prereq_check', { p_course: c.course_id, p_rows: rows }).then(function (r) {
        P.busy = false; P.info = r; P.parsed = null; P.text = '';
        var s = r.summary || {};
        window.toast('比對完成：報名者 ' + s.regs + ' 人，已完成 ' + s.done + ' 人' + (s.not_in_list ? '，名單上找不到 ' + s.not_in_list + ' 人' : ''), 6000);
        window.renderCourse();
      }, function (er) { P.busy = false; window.renderCourse(); window.showError(er); });
      return;
    }
    if (act === 'pqCancel') {
      var stx = {}; (P.info.items || []).forEach(function (x) { stx[x.reg_id] = x; });
      var ids = (S.regs || []).filter(function (r) { return (r.status === 'registered' || r.status === 'pending') && !(stx[r.reg_id] && stx[r.reg_id].done); }).map(function (r) { return r.reg_id; });
      if (!ids.length) return;
      window.wcpCancelFlow(ids, function () { load(c.course_id); if (window.loadRegs) window.loadRegs(); }, '未在期限內完成' + ((P.info.cfg || {}).label || '線上課程'));
    }
  }, true);
  document.addEventListener('change', function (ev) {
    if (!ev.target || ev.target.id !== 'pq-file' || !ev.target.files[0]) return;
    var fr = new FileReader();
    fr.onload = function () {
      var text; try { text = new TextDecoder('utf-8', { fatal: true }).decode(fr.result); } catch (er) { text = new TextDecoder('big5').decode(fr.result); }
      P.text = ''; P.parsed = parse(text); window.renderCourse();
    };
    fr.readAsArrayBuffer(ev.target.files[0]);
  }, true);

  var css = document.createElement('style');
  css.textContent =
    '.pq{display:flex;flex-direction:column;gap:12px}.pq-h{display:flex;flex-wrap:wrap;align-items:center;gap:10px}.pq-h h2,.pq-h h3{margin:0}.pq-h .sp{flex:1}' +
    '.pq-in{background:#fbf6f1;border:1px solid #ead9c9;border-radius:16px;padding:14px 16px;margin:4px 0}' +
    '.pq-c{display:inline-block;border-radius:999px;padding:1px 9px;font-size:12px;font-weight:700;white-space:nowrap}.pq-c.ok{background:#e6efe3;color:#2f6b3a}.pq-c.no{background:#faefd9;color:#86560a}.pq-c.na{color:#8a7f74;font-weight:500;padding:0}' +
    '.pq-c-s{display:block;font-size:11px;color:#a33a3a;margin-top:2px}' +
    '.pq-tag{font-size:14px;font-weight:700;padding:4px 12px;border-radius:999px;background:#efe3d9;color:#a65a2a}.pq-tag.past{background:#fff6e0;color:#86560a}' +
    '.pq-cfg{display:flex;flex-wrap:wrap;gap:14px;align-items:flex-end}.pq-cfg label{display:flex;flex-direction:column;gap:6px;font-size:15px;font-weight:700;color:#2e2a26}' +
    '.pq-cfg input{box-sizing:border-box;height:48px;min-width:240px;padding:0 14px;border:1.5px solid #cfc3b3;border-radius:12px;background:#fff;font:inherit;font-size:16px;font-weight:400;color:#1e1b18}' +
    '.pq-cfg input:focus{outline:none;border-color:#a65a2a;box-shadow:0 0 0 3px rgba(166,90,42,.15)}.pq-cfg .btn{height:48px;padding:0 22px}' +
    '.pq-sum{display:flex;flex-wrap:wrap;gap:10px;align-items:stretch}.pq-sum>div{background:#faf8f5;border-radius:12px;padding:10px 16px;min-width:130px}.pq-sum>div.warn{background:#fff6e0}' +
    '.pq-sum b{display:block;font-size:26px;color:#a65a2a}.pq-sum .warn b{color:#86560a}.pq-sum span{font-size:14px;color:#5f5243}.pq-sum p{flex-basis:100%;margin:0}' +
    '.pq-list{display:flex;flex-wrap:wrap;gap:6px;align-items:center}.pq-list b{margin-right:6px}.pq-n{background:#fff6e0;color:#7a4a00;border-radius:999px;padding:3px 12px;font-size:14px}.pq-n small{margin-left:6px;color:#a33a3a}' +
    '.pq-up summary{cursor:pointer;font-weight:700;font-size:15px}.pq-up[open]{display:flex;flex-direction:column;gap:8px}';
  document.head.appendChild(css);
})();
