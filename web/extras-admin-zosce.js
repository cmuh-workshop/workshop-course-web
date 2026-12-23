// 12/21 學員出席：分組演練（OSCE，臨床教練工作坊格式）
// - 自動分組：醫師、醫事分開；同一組盡量不同科別（從單位判斷）；組內順序決定每一輪的角色
// - 手動調整：點一位學員、再點另一位，兩人互換
// - 確定分組後：學員在學習專區與報到後看得到自己的組別、動線與角色；Facilitator 用診間 QR 開啟自己的診間頁
// - 議程：上傳學員版／教師版 Word，在瀏覽器讀出「時間／主題／講員」表格後存起來
(function () {
  'use strict';
  var A = window.WCP_ADMIN;
  if (!A || !window.st) return;
  var S = window.st, O = window.OSCE;
  function e(s) { return window.esc(s == null ? '' : String(s)); }
  var Z = { cid: '', d: null, sel: null, busy: false, open: true, cfgOpen: false, ask: '', view: 'cards' };
  var POOL = { doctor: '醫師', medical: '醫事' };
  function poolOf(job) { job = String(job || ''); return job === '醫師' ? 'doctor' : (job === '護理' || /^醫事職類/.test(job)) ? 'medical' : ''; }
  function dept(u) { return String(u || '').replace(/[\s　]+/g, ' ').trim().split(' ')[0] || '未填'; }
  function site() { return location.href.replace(/admin\.html.*$/, ''); }

  function load(cid) {
    Z.cid = cid;
    A.rpc('admin_osce_swaps', { p_course: cid }).then(function (w) { if (Z.cid === cid) { Z.swaps = w || []; if (Z.d) paint(); } }, function () { /* 舊版資料庫 */ });
    window.wcpFacKeys = function () {
      return A.rpc('admin_osce_fac_keys', { p_course: cid }).then(function (L) { if (Z.cid === cid) { Z.facKeys = {}; (L || []).forEach(function (x) { Z.facKeys[x.room] = x.key; }); } return L; });
    };
        return A.rpc('admin_osce_get', { p_course: cid }).then(function (d) { if (Z.cid === cid) { Z.d = d; paint(); if (d && d.cfg && String(d.cfg.on) === 'true') window.wcpFacKeys().catch(function () { /* 舊版 */ }); } }, function (er) { if (Z.cid === cid) { Z.d = { error: (er && er.message) || '讀取失敗' }; paint(); } });
  }
  function cfg() { return Z.d && Z.d.cfg; }

  // ---------- 自動分組 ----------
  function autoGroups() {
    var c = cfg(), out = [], people = Z.d.people || [];
    ['doctor', 'medical'].forEach(function (pool) {
      var gs = (c.groups || []).filter(function (g) { return g.pool === pool; }).map(function (g) { return g.g; });
      var ps = people.filter(function (p) { return poolOf(p.job) === pool; });
      if (!gs.length) return;
      // 依科別排序後輪流發到各組 → 同一科別的人分散到不同組
      ps.sort(function (a, b) { return dept(a.unit) < dept(b.unit) ? -1 : dept(a.unit) > dept(b.unit) ? 1 : String(a.name) < String(b.name) ? -1 : 1; });
      var fill = gs.map(function () { return 0; });
      ps.forEach(function (p, i) { var gi = i % gs.length; fill[gi]++; out.push({ reg_id: p.reg_id, g: gs[gi], p: fill[gi] }); });
    });
    people.filter(function (p) { return !poolOf(p.job); }).forEach(function (p) { out.push({ reg_id: p.reg_id, g: '', p: '' }); });
    return out;
  }
  function save(rows, msg) {
    Z.busy = true; paint();
    return A.rpc('admin_osce_assign', { p_course: Z.cid, p_rows: rows }).then(function () { Z.busy = false; Z.sel = null; if (msg) window.toast(msg); return load(Z.cid); },
      function (er) { Z.busy = false; paint(); window.showError(er); });
  }
  function saveCfg(c, msg) {
    return A.rpc('admin_osce_save', { p_course: Z.cid, p_cfg: c }).then(function () { if (msg) window.toast(msg); return load(Z.cid); }, window.showError);
  }

  // ---------- 議程 Word：瀏覽器內解壓 docx，讀出議程表 ----------
  function u16(b, o) { return b[o] | (b[o + 1] << 8); }
  function u32(b, o) { return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0; }
  function unzipEntry(buf, name) {
    var b = new Uint8Array(buf), eocd = -1;
    for (var i = b.length - 22; i >= 0; i--) if (u32(b, i) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) return Promise.reject(new Error('不是 Word（.docx）檔'));
    var n = u16(b, eocd + 10), off = u32(b, eocd + 16);
    for (var k = 0; k < n; k++) {
      var nl = u16(b, off + 28), el = u16(b, off + 30), cl = u16(b, off + 32), method = u16(b, off + 10), csize = u32(b, off + 20), lho = u32(b, off + 42);
      var fname = new TextDecoder().decode(b.subarray(off + 46, off + 46 + nl));
      if (fname === name) {
        var start = lho + 30 + u16(b, lho + 26) + u16(b, lho + 28), data = b.subarray(start, start + csize);
        if (method === 0) return Promise.resolve(new TextDecoder().decode(data));
        var ds = new DecompressionStream('deflate-raw');
        return new Response(new Blob([data]).stream().pipeThrough(ds)).text();
      }
      off += 46 + nl + el + cl;
    }
    return Promise.reject(new Error('Word 檔裡找不到內容'));
  }
  function parseAgenda(xml) {
    var doc = new DOMParser().parseFromString(xml, 'application/xml'), NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
    var cellText = function (tc) { return Array.prototype.map.call(tc.getElementsByTagNameNS(NS, 'p'), function (p) { return Array.prototype.map.call(p.getElementsByTagNameNS(NS, 't'), function (t) { return t.textContent; }).join('').trim(); }).filter(Boolean).join('\n'); };
    var best = [];
    Array.prototype.forEach.call(doc.getElementsByTagNameNS(NS, 'tbl'), function (tbl) {
      var rows = [];
      Array.prototype.forEach.call(tbl.getElementsByTagNameNS(NS, 'tr'), function (tr) {
        var cells = Array.prototype.filter.call(tr.childNodes, function (n) { return n.localName === 'tc'; }).map(cellText);
        var t = (cells[0] || '').replace(/\s+/g, '').replace(/：/g, ':');
        if (/^\d{1,2}:\d{2}/.test(t)) rows.push({ time: t.replace(/^(\d{1,2}:\d{2})-?(\d{1,2})(\d{2})$/, '$1-$2:$3'), min: cells[1] || '', topic: (cells[2] || '').replace(/\n/g, '／'), speaker: (cells[3] || '').replace(/\n/g, '、') });
        else if (rows.length && !t && cells[2]) rows.push({ time: '', min: '', topic: cells[2].replace(/\n/g, '／'), speaker: (cells[3] || '').replace(/\n/g, '、') });
      });
      if (rows.filter(function (r) { return r.time; }).length > best.filter(function (r) { return r.time; }).length) best = rows;
    });
    return best;
  }
  function uploadAgenda(kind, file) {
    file.arrayBuffer().then(function (buf) { return unzipEntry(buf, 'word/document.xml'); }).then(function (xml) {
      var rows = parseAgenda(xml);
      if (!rows.length) throw new Error('這份 Word 找不到「時間｜分鐘｜主題｜講員」的議程表');
      var c = JSON.parse(JSON.stringify(cfg())); c.agenda = c.agenda || {}; c.agenda[kind] = rows;
      return saveCfg(c, '已讀入' + (kind === 'learner' ? '學員版' : '教師版') + '議程 ' + rows.length + ' 列');
    }).catch(function (er) { window.showError({ message: er.message || String(er) }); });
  }

  // ---------- 分場表（照 Word 分場表的樣子：病史詢問、病情解釋各一張，每間診間一欄） ----------
  var COLS = ['#8e3b45', '#9a5410', '#6e5320', '#3d5719', '#38576e'];
  var TINT = ['#f8e9eb', '#fcefe1', '#f4eee2', '#ebf1e3', '#e6eef4'];  // 內容格用淡色底、深色字
  function roleOf(p, slot, round) { var a = round === 0 ? [1, 2] : [3, 4]; if (slot === 1) a = [a[1], a[0]]; return p === a[0] ? 'SR' : p === a[1] ? 'Supervisor' : 'Observer'; }
  // 依多媒體學習認知理論（CTML）設計：
  //  分段（segmenting）＝每個時段拆成「第 1 輪／第 2 輪」兩列，輪次與時間標在最左
  //  提示（signaling）＝這一輪要動作的 SR、Supervisor 放最上面、標籤醒目；Observer 收成一行、淡化
  //  一致（coherence）＝去掉重複資訊（組別放在時段第一列、圖例只放一次）；空間鄰近＝角色標籤緊貼姓名
  function sheetHtml() {
    var c = cfg(), people = Z.d.people || [], rn = c.rounds || 2;
    var byG = {}; people.forEach(function (p) { if (p.g) (byG[p.g] = byG[p.g] || []).push(p); });
    var ids = Object.keys(c.rooms || {}).sort(function (a, b) { return (c.rooms[a].ord || 0) - (c.rooms[b].ord || 0); });
    var mi = function (t) { var m = /^(\d{1,2}):(\d{2})/.exec(t || ''); return m ? +m[1] * 60 + +m[2] : null; };
    var hm = function (n) { return ('0' + Math.floor(n / 60)).slice(-2) + ':' + ('0' + n % 60).slice(-2); };
    var roundsOf = function (sl) {
      var a = mi(sl.start), b = mi(sl.end), len = a != null && b != null ? Math.round((b - a) / rn) : 0;
      return Array.apply(null, { length: rn }).map(function (_, i) { return a == null ? { start: '', end: '' } : { start: hm(a + len * i), end: hm(i === rn - 1 ? b : a + len * (i + 1)) }; });
    };
    var block = function (station) {
      var rs = ids.filter(function (r) { return c.rooms[r].station === station; });
      if (!rs.length) return '';
      var mentorOf = function (r) { var g = (c.groups || []).filter(function (x) { return (x.rooms || []).indexOf(r) >= 0; })[0]; return g ? (c.mentors || {})[g.pool] || '' : ''; };
      var label = String((c.stations || {})[station] || station);
      var head = '<tr><th class="os-sk os-ttl" colspan="3">' + e(label) + '</th>' + rs.map(function (r, i) { return '<th style="background:' + COLS[i % 5] + '">' + e(r.replace('OSCE', 'OSCE ')) + '</th>'; }).join('') + '</tr>' +
        '<tr><th class="os-sk" colspan="3">Facilitator</th>' + rs.map(function (r, i) { return '<td class="os-fh" style="background:' + TINT[i % 5] + ';color:#1e1b18;border-left:4px solid ' + COLS[i % 5] + '">' + e(c.rooms[r].fac || '（未填）') + '</td>'; }).join('') + '</tr>' +
        '<tr><th class="os-sk" colspan="3">Mentor Facilitator</th>' + rs.map(function (r, i) { return '<td class="os-fh os-mf" style="background:' + TINT[i % 5] + ';color:#1e1b18;border-left:4px solid ' + COLS[i % 5] + '">' + e(mentorOf(r)) + '</td>'; }).join('') + '</tr>';
      var body = (c.slots || []).map(function (sl, si) {
        var rr = roundsOf(sl);
        return rr.map(function (rd, ri) {
          return '<tr class="' + (ri === 0 ? 'os-s0' : '') + '">' + (ri === 0 ? '<th class="os-tm" rowspan="' + rn + '"><b>' + e(sl.start) + '</b><br>｜<br><b>' + e(sl.end) + '</b></th>' : '') +
            '<th class="os-rd" colspan="2">第 ' + (ri + 1) + ' 輪<small>' + e(rd.start) + (rd.end ? '–' + e(rd.end) : '') + '</small></th>' +
            rs.map(function (r, i) {
              var g = (c.groups || []).filter(function (x) { return (x.rooms || [])[si] === r; })[0];
              var ms = g ? (byG[g.g] || []).slice().sort(function (a, b) { return (a.p || 9) - (b.p || 9); }) : [];
              var who = function (ro) { return ms.filter(function (m) { return roleOf(m.p, si, ri) === ro; }); };
              var line = function (ro, tag) { return who(ro).map(function (m) { return '<div class="os-l ' + ro + '"><span class="os-rl">' + tag + '</span>' + e(m.name) + '</div>'; }).join(''); };
              var obs = who('Observer');
              return '<td class="os-c" style="background:' + TINT[i % 5] + ';border-left:4px solid ' + COLS[i % 5] + '">' + (ri === 0 && g ? '<div class="os-gt">第 ' + g.g + ' 組</div>' : '') + line('SR', 'SR') + line('Supervisor', 'SV') +
                (obs.length ? '<div class="os-l Observer"><span class="os-rl">OB</span>' + obs.map(function (m) { return e(m.name); }).join('・') + '</div>' : '') + '</td>';
            }).join('') + '</tr>';
        }).join('');
      }).join('');
      return '<table class="os-sheet"><colgroup><col style="width:74px"><col style="width:58px"><col style="width:58px">' + rs.map(function () { return '<col>'; }).join('') + '</colgroup><tbody>' + head + body + '</tbody></table>';
    };
    return '<div class="os-sheets"><div class="os-lg"><span class="os-l SR"><span class="os-rl">SR</span>扮演住院醫師</span><span class="os-l Supervisor"><span class="os-rl">SV</span>Supervisor 臨床教練</span><span class="os-l Observer"><span class="os-rl">OB</span>Observer 觀察者</span><span class="os-lgn">每一輪只有 SR、SV 兩人上場，其他人觀察</span></div>' +
      block('history') + block('counseling') + '</div>';
  }
  // ---------- 識別證（9 × 13 公分，正反兩面；依 CTML 設計）----------
  //  正面：只放「我是誰」— 課名、姓名（最大）、身分、組別（提示重點，避免多餘資訊）
  //  背面：我的分場表 — 依時間分段（兩個時段 × 兩輪），自己的角色用色塊標出（提示），
  //        診間與站別放在同一列（空間鄰近）；最下方 QR 看即時動線與完整議程
  //  雙面列印：背面頁左右對調，長邊翻轉時正反面對齊
  function hexSvg(color) {
    var hx = function (x, y, r, f) { var p = []; for (var i = 0; i < 6; i++) { var a = Math.PI / 3 * i + Math.PI / 6; p.push((x + r * Math.cos(a)).toFixed(1) + ',' + (y + r * Math.sin(a)).toFixed(1)); } return '<polygon points="' + p.join(' ') + '" fill="' + (f ? color : 'none') + '" fill-opacity="' + (f ? '.35' : '0') + '" stroke="' + color + '" stroke-opacity=".7" stroke-width="1.2"/>'; };
    var cells = [[10, 10, 0], [30, 10, 1], [50, 10, 0], [20, 27, 1], [40, 27, 0], [60, 27, 0], [10, 44, 0], [30, 44, 1], [250, 160, 0], [270, 160, 1], [290, 160, 0], [260, 177, 1], [280, 177, 0], [240, 177, 0], [270, 194, 1], [290, 194, 0]];
    return '<svg class="hx" viewBox="0 0 300 210" preserveAspectRatio="none">' + cells.map(function (c) { return hx(c[0], c[1], 10, c[2]); }).join('') + '</svg>';
  }
  function badges(only) {
    var c = cfg(), title = S.detail.course.title, st = c.stations || {};
    var people = (Z.d.people || []).filter(function (p) { return p.g; }).sort(function (a, b) { return a.g - b.g || a.p - b.p; });
    var byG = {}; people.forEach(function (p) { (byG[p.g] = byG[p.g] || []).push(p); });
    var stName = function (r) { return String(st[(c.rooms[r] || {}).station] || ''); };
    var stEn = function (r) { return stName(r).replace(/^[^A-Za-z]*/, ''); }, stZh = function (r) { return stName(r).replace(/\s*[A-Za-z].*$/, ''); };
    var mi = function (t) { var m = /^(\d{1,2}):(\d{2})/.exec(t || ''); return m ? +m[1] * 60 + +m[2] : null; };
    var hm = function (n) { return ('0' + Math.floor(n / 60)).slice(-2) + ':' + ('0' + n % 60).slice(-2); };
    var rn = c.rounds || 2;
    var rounds = function (sl) { var a = mi(sl.start), b = mi(sl.end), len = Math.round((b - a) / rn); return Array.apply(null, { length: rn }).map(function (_, i) { return hm(a + len * i); }); };
    var RT = { SR: 'SR', Supervisor: 'Supervisor', Observer: 'Observer' };
    var front = function (name, sub, kind, big) {
      return '<div class="b fr ' + kind + '">' + hexSvg('#8fd3d6') + '<div class="ft">' + e(title) + '</div><div class="fn">' + e(name || '　') + '</div><div class="fs">' + e(sub || '') + '</div>' +
        (big ? '<div class="fg">' + e(big) + '</div>' : '') + '<div class="rb">' + (kind === 'fac' ? 'FACILITATOR' : 'PARTICIPANT') + '</div></div>';
    };
    var stationBlock = function (r, si, roleRows) {
      var sl = c.slots[si], fac = (c.rooms[r] || {}).fac || '';
      return '<div class="sb ' + e((c.rooms[r] || {}).station) + '"><div class="sh"><span class="tm">' + e(sl.start) + '–' + e(sl.end) + '</span><span class="rm">' + e(r) + '</span></div>' +
        '<div class="sn">' + e(stZh(r)) + ' <small>' + e(stEn(r)) + '</small>' + (fac ? '<span class="fc">Facilitator：' + e(fac) + '</span>' : '') + '</div>' + roleRows + '</div>';
    };
    // 精簡議程（演練時段以外的項目；演練時段由下方個人分場表說明）
    var agenda = ((c.agenda || {}).learner || []).filter(function (a) { return a.time && !/病史|病情|History|Counseling/.test(a.topic || ''); });
    var agHtml = agenda.length ? '<div class="ag">' + agenda.map(function (a) { return '<span><b>' + e(String(a.time).split('-')[0]) + '</b> ' + e(String(a.topic).replace(/[（(].*?[）)]/g, '').replace(/^(.{9}).+$/, '$1…')) + '</span>'; }).join('') + '</div>' : '';
    var backLearner = function (p) {
      var g = (c.groups || []).filter(function (x) { return x.g === p.g; })[0] || { rooms: [] };
      var mates = (byG[p.g] || []).slice().sort(function (a, b) { return a.p - b.p; });
      var blocks = g.rooms.map(function (r, si) {
        var rr = rounds(c.slots[si]).map(function (t, ri) {
          var me = roleOf(p.p, si, ri), sr = mates.filter(function (m) { return roleOf(m.p, si, ri) === 'SR'; })[0], sv = mates.filter(function (m) { return roleOf(m.p, si, ri) === 'Supervisor'; })[0];
          return '<div class="rd"><span class="rt">第' + (ri + 1) + '輪 ' + t + '</span><span class="me ' + me + '">我：' + RT[me] + '</span>' +
            (me === 'Observer' ? '<span class="ot">看 ' + e(sr ? sr.name : '') + '（SR）・' + e(sv ? sv.name : '') + '（SV）</span>' : '') + '</div>';
        }).join('');
        return stationBlock(r, si, rr);
      }).join('<div class="mv">⬇ 茶敘後換到對面診間</div>');
      return '<div class="b bk"><div class="bh"><b>我的分場表</b><span>第 ' + p.g + ' 組・' + e(p.name) + '</span></div>' + agHtml + blocks +
        '<div class="qr"><img src="' + window.qrDataUrl(site() + 'osce.html?k=' + p.key) + '"><div><b>手機掃描</b><br>即時動線・完整議程・組員角色・課後問卷</div></div></div>';
    };
    var backFac = function (r) {
      var blocks = [0, 1].map(function (si) {
        var g = (c.groups || []).filter(function (x) { return (x.rooms || [])[si] === r; })[0];
        var ms = g ? (byG[g.g] || []).slice().sort(function (a, b) { return a.p - b.p; }) : [];
        var rr = rounds(c.slots[si]).map(function (t, ri) {
          var sr = ms.filter(function (m) { return roleOf(m.p, si, ri) === 'SR'; })[0], sv = ms.filter(function (m) { return roleOf(m.p, si, ri) === 'Supervisor'; })[0];
          return '<div class="rd"><span class="rt">第' + (ri + 1) + '輪 ' + t + '</span><span class="me SR">SR ' + e(sr ? sr.name : '') + '</span><span class="me Supervisor">SV ' + e(sv ? sv.name : '') + '</span></div>';
        }).join('');
        return stationBlock(r, si, (g ? '<div class="gl">第 ' + g.g + ' 組</div>' : '') + rr);
      }).join('');
      return '<div class="b bk"><div class="bh"><b>診間分場表</b><span>' + e(r) + '・' + e(stZh(r)) + '</span></div>' + blocks +
        '<div class="qr"><img src="' + window.qrDataUrl(site() + 'fac.html?k=' + ((Z.facKeys || {})[r] || c.rooms[r].key)) + '"><div><b>Facilitator 個人 QR</b><br>倒數與輪次・學員角色・回報問題給承辦人</div></div></div>';
    };
    var list = only ? people.filter(function (p) { return only.indexOf(p.reg_id) >= 0; }) : people;
    if (!list.length) { window.toast('沒有需要補印的識別證'); return; }
    var items = list.map(function (p) {
      var g = (c.groups || []).filter(function (x) { return x.g === p.g; })[0] || { rooms: [] };
      return { f: front(p.name, p.unit, 'lp', '第 ' + p.g + ' 組　' + g.rooms.join(' → ')), b: backLearner(p) };
    });
    var ids = Object.keys(c.rooms).sort(function (a, b) { return c.rooms[a].ord - c.rooms[b].ord; });
    if (!only) items = items.concat(ids.map(function (r) { return { f: front(c.rooms[r].fac, '', 'fac', r + '　' + stZh(r)), b: backFac(r) }; }));
    // 每頁 4 張（2×2）：正面一頁、背面一頁（左右對調）
    var pages = '';
    for (var i = 0; i < items.length; i += 4) {
      var grp = items.slice(i, i + 4); while (grp.length < 4) grp.push({ f: '<div class="b blank"></div>', b: '<div class="b blank"></div>' });
      pages += '<div class="pg">' + grp.map(function (x) { return x.f; }).join('') + '</div>' +
        '<div class="pg">' + [grp[1], grp[0], grp[3], grp[2]].map(function (x) { return x.b; }).join('') + '</div>';
    }
    var w = window.open('', '_blank'); if (!w) { window.toast('請允許彈出視窗'); return; }
    w.document.write('<!DOCTYPE html><meta charset="utf-8"><title>識別證（雙面）</title><style>' +
      '@page{size:A4;margin:0}body{margin:0;font-family:"Microsoft JhengHei","Noto Sans TC",sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}' +
      '.pg{width:210mm;height:297mm;display:grid;grid-template-columns:repeat(2,90mm);grid-template-rows:repeat(2,130mm);gap:12mm 10mm;justify-content:center;align-content:center;page-break-after:always;box-sizing:border-box}' +
      '.b{width:90mm;height:130mm;box-sizing:border-box;border:.3mm dashed #bbb;position:relative;overflow:hidden}.blank{border-color:transparent}' +
      '.fr{background:#3e5c78;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:0 6mm}.fr.fac{background:#2e2a26}' +
      '.hx{position:absolute;inset:0;width:100%;height:100%}.fr>*:not(.hx){position:relative}' +
      '.ft{font-size:15pt;font-weight:800;letter-spacing:1px;margin-bottom:6mm}.fn{font-size:40pt;font-weight:900;line-height:1.15;letter-spacing:2px}' +
      '.fs{font-size:10pt;opacity:.85;margin-top:2mm;max-width:76mm;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
      '.fg{margin-top:6mm;background:#fff;color:#1e1b18;border-radius:2.5mm;padding:1.5mm 4mm;font-size:13pt;font-weight:800}' +
      '.rb{position:absolute!important;right:0;bottom:24mm;background:#fff;color:#3e5c78;font-weight:900;font-size:13pt;letter-spacing:1.5px;padding:2mm 5mm 2mm 7mm;border-radius:2mm 0 0 2mm}.fac .rb{color:#2e2a26}' +
      '.bk{background:#fff;color:#1e1b18;padding:4mm 4.5mm 3.5mm;display:flex;flex-direction:column;gap:1.6mm}' +
      '.bh{display:flex;justify-content:space-between;align-items:baseline;border-bottom:.6mm solid #3e5c78;padding-bottom:1.5mm}.bh b{font-size:13pt}.bh span{font-size:9pt;color:#5e5750}' +
      '.sb{border-radius:2mm;padding:1.4mm 2.5mm;border-left:2mm solid #2b6a9b;background:#e9f1f8}.sb.counseling{border-left-color:#5b3fa8;background:#f0ecf9}' +
      '.sh{display:flex;justify-content:space-between;align-items:baseline}.tm{font-size:9.5pt;font-weight:700}.rm{font-size:13.5pt;font-weight:900}' +
      '.sn{font-size:9.5pt;font-weight:700}.sn small{font-weight:400;color:#5e5750}.fc{display:block;font-weight:400;font-size:8.5pt;color:#5e5750}.gl{font-size:8.5pt;color:#5e5750;margin-top:.5mm}' +
      '.rd{display:flex;flex-wrap:wrap;align-items:center;gap:.6mm 2mm;margin-top:.8mm;font-size:8.3pt}.rt{color:#5e5750;min-width:19mm}' +
      '.me{font-weight:900;border-radius:1.2mm;padding:.1mm 1.6mm;font-size:9pt}.me.SR{background:#b42318;color:#fff}.me.Supervisor{background:#1f4e79;color:#fff}.me.Observer{background:#ddd5cb;color:#2e2a26}' +
      '.ot{color:#5e5750;font-size:7.8pt}.mv{text-align:center;font-size:7.8pt;color:#a65a2a;font-weight:700;margin:-1.2mm 0}' +
      '.ag{display:grid;grid-template-columns:1fr 1fr;gap:.2mm 3mm;font-size:7.2pt;white-space:nowrap;overflow:hidden;color:#2e2a26;background:#faf8f5;border-radius:1.5mm;padding:1.5mm 2mm}.ag b{color:#3e5c78}' +
      '.qr{margin-top:auto;display:flex;gap:3mm;align-items:center;border-top:.3mm solid #ddd5cb;padding-top:1.5mm}.qr img{width:21mm;height:21mm}.qr div{font-size:8.5pt;color:#5e5750;line-height:1.5}.qr b{font-size:11pt;color:#1e1b18}' +
      '</style>' + pages);
    w.document.close(); setTimeout(function () { w.print(); }, 700);
    // 記錄這次印了誰（組:號），之後有人被移動或遞補，就能只補印那幾張
    A.rpc('admin_osce_badge_mark', { p_course: Z.cid, p_rows: list.map(function (p) { return { reg_id: p.reg_id, gp: p.g + ':' + p.p }; }) }).then(function () { load(Z.cid); }, function () { /* 記錄失敗不影響列印 */ });
  }
  function printSheet() {
    var w = window.open('', '_blank'); if (!w) { window.toast('請允許彈出視窗'); return; }
    var css = [].map.call(document.querySelectorAll('style'), function (x) { return x.textContent; }).filter(function (t) { return t.indexOf('.os-sheet') >= 0; }).join('\n');
    w.document.write('<!DOCTYPE html><meta charset="utf-8"><title>分場表 ' + e(S.detail.course.title) + '</title><style>body{font-family:"Microsoft JhengHei",sans-serif;margin:12px}@page{size:A4 landscape;margin:10mm}' + css +
      '.os-sheets{gap:0}.os-sheet{page-break-after:always;width:100%}</style><h2 style="margin:0 0 8px;font-size:18px">分場表（for Facilitator）・' + e(S.detail.course.title) + '</h2>' + sheetHtml());
    w.document.close(); setTimeout(function () { w.print(); }, 400);
  }

  // ---------- 畫面 ----------
  function memberChip(p) {
    var sel = Z.sel === p.reg_id;
    return '<button class="os-m' + (sel ? ' sel' : '') + '" data-act="osPick" data-v="' + e(p.reg_id) + '"' + (cfg().locked ? ' disabled' : '') + '>' +
      '<span class="os-p">' + (p.p || '–') + '</span><span class="os-n"><b>' + e(p.name) + '</b><small>' + e(dept(p.unit)) + '</small></span>' + (p.in ? '<span class="os-in" title="已報到">●</span>' : '') + '</button>';
  }
  // 識別證印過之後，組別或號碼有變的人（含新遞補的人）
  function changed() {
    var c = cfg(), b = (c && c.badges) || null; if (!b) return [];
    return (Z.d.people || []).filter(function (p) { return p.g && b[p.reg_id] !== p.g + ':' + p.p; }).map(function (p) { return p.reg_id; });
  }
  // 空位與未分組提醒
  function alerts() {
    var c = cfg(); if (!c || !c.groups) return '';
    var people = Z.d.people || [], gaps = [];
    c.groups.forEach(function (g) {
      var ps = people.filter(function (p) { return p.g === g.g; }).map(function (p) { return p.p; });
      [1, 2, 3, 4].forEach(function (n) { if (ps.indexOf(n) < 0) gaps.push('第 ' + g.g + ' 組 ' + n + ' 號'); });
    });
    var un = people.filter(function (p) { return !p.g; }).length;
    if (!gaps.length && !un) return '';
    return '<div class="os-alert">⚠ ' + (gaps.length ? '空位：' + e(gaps.join('、')) + '。' : '') + (un ? '未分組 ' + un + ' 人' + (gaps.length ? '可遞補' : '') + '。' : '') +
      (c.locked ? '要遞補請先按「解除確定」，點未分組的人，再點空位。' : '點未分組的人，再點空位就能遞補。') + '</div>';
  }
  // ---------- 當天缺席調整（系統建議、人工確認） ----------
  function absentHtml() {
    var c = cfg(), people = Z.d.people || [];
    if (!c || !c.locked || !people.some(function (p) { return p.in; })) return '';  // 有人報到（上課當天）才出現
    var sw = Z.swaps || [], rn = c.rounds || 2, out = [];
    var findSw = function (g, sl, ri) { return sw.filter(function (x) { return x.g === g && x.slot === sl && x.round === ri; })[0]; };
    (c.groups || []).forEach(function (g) {
      var ms = people.filter(function (p) { return p.g === g.g; });
      [0, 1].forEach(function (sl) {
        for (var ri = 0; ri < rn; ri++) {
          var s0 = findSw(g.g, sl, ri);
          if (s0) {
            var who = function (n) { return (ms.filter(function (m) { return m.p === n; })[0] || {}).name || n + ' 號'; };
            out.push('<li>第 ' + g.g + ' 組・第 ' + (sl + 1) + ' 站第 ' + (ri + 1) + ' 輪：<b>' + e(who(s0.b)) + '</b> 代替 ' + e(who(s0.a)) + ' 擔任 ' + roleOf(s0.a, sl, ri) +
              '<button class="btn sm ghost" data-act="osSwap" data-v="' + g.g + ':' + sl + ':' + ri + ':x">還原</button></li>');
            continue;
          }
          ['SR', 'Supervisor'].forEach(function (ro) {
            var holder = ms.filter(function (m) { return roleOf(m.p, sl, ri) === ro; })[0];
            if (!holder || holder.in) return;
            var cand = ms.filter(function (m) { return m.in && roleOf(m.p, sl, ri) === 'Observer'; })[0];
            out.push('<li class="w">第 ' + g.g + ' 組・第 ' + (sl + 1) + ' 站第 ' + (ri + 1) + ' 輪：' + e(holder.name) + '（' + holder.p + ' 號，' + ro + '）未報到。' +
              (cand ? '建議由 <b>' + e(cand.name) + '</b>（' + cand.p + ' 號，Observer）代替<button class="btn sm primary" data-act="osSwap" data-v="' + g.g + ':' + sl + ':' + ri + ':' + holder.p + ':' + cand.p + '">確認調整</button>'
                : '組內沒有已報到的 Observer 可代替，請現場調整。') + '</li>');
          });
        }
      });
    });
    if (!out.length) return '';
    return '<div class="os-abs"><b>當天缺席調整</b><span class="os-sub">只改那一輪的角色，識別證不用重印；學員與 Facilitator 的畫面會自動更新</span><ul>' + out.join('') + '</ul></div>';
  }
  function html() {
    var wsTitle = /臨床教練工作坊/.test((S.detail && S.detail.course && S.detail.course.title) || '');
    if (!Z.d) return wsTitle ? '<div class="card os" id="os-card">分組演練載入中…</div>' : '';
    if (Z.d.error) return '<div class="card os" id="os-card"><div class="alert err">' + e(Z.d.error) + '</div></div>';
    var c = cfg();
    // 12/22：還沒開啟時，只有課程名稱含「臨床教練工作坊」才出現開啟卡片；已開啟的課照常顯示
    if (!c && !/臨床教練工作坊/.test((S.detail && S.detail.course && S.detail.course.title) || '')) return '';
    if (!c) return '<div class="card os os-off" id="os-card"><b>分組演練（OSCE）</b><span class="muted">需要把學員分組、輪站演練時使用（例：臨床教練工作坊）。</span><span class="sp"></span>' +
      '<button class="btn sm" data-act="osOn">用臨床教練工作坊格式開啟</button></div>';
    var people = Z.d.people || [], st = (c.stations || {});
    var byG = {}; people.forEach(function (p) { if (p.g) (byG[p.g] = byG[p.g] || []).push(p); });
    var un = people.filter(function (p) { return !p.g; });
    var cnt = function (pool) { return people.filter(function (p) { return poolOf(p.job) === pool; }).length; };
    var gcount = function (pool) { return (c.groups || []).filter(function (g) { return g.pool === pool; }).length; };
    var head = '<div class="os-h"><h2>分組演練（OSCE）</h2>' + (c.locked ? '<span class="os-tag ok">✓ 已確定' + (c.locked_at ? ' ' + e(String(c.locked_at).slice(5)) : '') + '</span>' : '<span class="os-tag">尚未確定</span>') +
      '<span class="sp"></span>' + (c.locked ? '<button class="btn sm" data-act="osLock" data-v="0">解除確定</button>'
        : '<button class="btn sm" data-act="osAuto"' + (Z.busy ? ' disabled' : '') + '>自動分組</button><button class="btn sm primary" data-act="osLock" data-v="1"' + (un.length === people.length ? ' disabled' : '') + '>確定分組</button>') + '</div>' +
      '<div class="os-sum">正取 ' + people.length + ' 人：醫師 ' + cnt('doctor') + ' 人分 ' + gcount('doctor') + ' 組、醫事 ' + cnt('medical') + ' 人分 ' + gcount('medical') + ' 組' +
      (un.length ? '・<b class="w">未分組 ' + un.length + ' 人</b>' : '') + (c.locked ? '・學員與 Facilitator 已經看得到分組' : '・確定後學員與 Facilitator 才看得到') + '</div>';
    if (Z.ask === 'auto') head += '<div class="os-ask">重新自動分組會取代目前的分組（醫師、醫事分開，同一組盡量不同科別）。確定？<span class="sp"></span><button class="btn sm" data-act="osAsk" data-v="">取消</button><button class="btn sm primary" data-act="osAutoGo">重新分組</button></div>';
    head += '<div class="os-vw"><button class="' + (Z.view === 'cards' ? 'on' : '') + '" data-act="osView" data-v="cards">分組卡片（可調整）</button><button class="' + (Z.view === 'sheet' ? 'on' : '') + '" data-act="osView" data-v="sheet">分場表</button>' +
      '<span class="sp"></span>' + (Z.view === 'sheet' ? '<button class="btn sm" data-act="osPrint">列印分場表</button>' : '') + '<button class="btn sm' + (c.locked ? '' : ' os-dim') + '" data-act="osBadge" title="' + (c.locked ? '' : '確定分組後才能列印') + '">列印識別證（含 QR）</button>' +
      (changed().length && c.badges ? '<button class="btn sm primary" data-act="osBadgeCh">只印變動的識別證（' + changed().length + '）</button>' : '') + '</div>' + alerts() + absentHtml();
    var fm = c.forms || {}, okS = function (st2) { var x = fm[st2] || {}; return (x.items || []).length && x.keys && x.keys.A && x.keys.B; };
    var stns = Object.keys(st);
    head += '<div class="os-sum" style="margin-top:6px">現場評量（觀察者記錄表・SR 回饋單・Answer Key）：' +
      stns.map(function (k2) { return e(st[k2]) + (okS(k2) ? ' <b style="color:#2f6b3a">✓ 教材已載入</b>' : ' <b class="w">尚未載入教材</b>'); }).join('・') +
      ((fm.tips || []).length ? '・回饋問句 ✓' : '') +
      '　<button class="btn sm" data-act="osExport">匯出評量（Excel）</button></div>';
    if (Z.view === 'sheet') return '<div class="card os" id="os-card">' + head + sheetHtml() + '</div>';
    var tip = c.locked ? '' : '<div class="os-tip">手動調整：點一位學員，再點另一位，兩人互換（組別與順序一起換）；有人取消留下「空位」時，點未分組的人，再點空位就能遞補。組內順序決定角色：第一站 1 號先當 SR、2 號 Supervisor，第 2 輪換 3、4 號；第二站互換。</div>';
    var grid = '<div class="os-g">' + (c.groups || []).map(function (g) {
      var ms = (byG[g.g] || []).sort(function (a, b) { return (a.p || 9) - (b.p || 9); });
      var rr = (g.rooms || []).map(function (r) { var s2 = (c.rooms[r] || {}).station; return '<span class="os-r ' + e(s2) + '">' + e(r) + '</span>'; }).join('<span class="os-ar">→</span>');
      // 空位（有人取消）：解除確定後可以點「未分組」的人，再點空位遞補
      var has = {}; ms.forEach(function (m) { has[m.p] = 1; });
      var slots = [1, 2, 3, 4].map(function (n) {
        var m = ms.filter(function (x) { return x.p === n; })[0];
        return m ? memberChip(m) : '<button class="os-m os-empty' + (Z.sel ? ' can' : '') + '" data-act="osPick" data-v="slot:' + g.g + ':' + n + '"' + (c.locked ? ' disabled' : '') + '><span class="os-p">' + n + '</span><span class="os-n"><b>空位</b><small>' + (c.locked ? '解除確定後可遞補' : Z.sel ? '點這裡放進來' : '先點未分組的人') + '</small></span></button>';
      }).join('') + ms.filter(function (x) { return !(x.p >= 1 && x.p <= 4); }).map(memberChip).join('');
      return '<div class="os-gc ' + g.pool + '"><div class="os-gh"><b>第 ' + g.g + ' 組</b><small>' + POOL[g.pool] + '・' + ms.length + ' 人</small></div><div class="os-rooms">' + rr + '</div>' + slots + '</div>';
    }).join('') + '</div>';
    var unBox = un.length ? '<div class="os-un"><b>未分組</b>' + un.map(memberChip).join('') + '</div>' : '';
    // 診間與 Facilitator、議程
    var roomIds = Object.keys(c.rooms || {}).sort(function (a, b) { return (c.rooms[a].ord || 0) - (c.rooms[b].ord || 0); });
    var rooms = '<div class="os-sec"><button class="os-fold" data-act="osCfg" aria-expanded="' + Z.cfgOpen + '">' + (Z.cfgOpen ? '▾' : '▸') + ' 診間、Facilitator 與議程</button>' + (Z.cfgOpen ?
      '<div class="table-wrap"><table class="os-t"><thead><tr><th>診間</th><th>站別</th><th>Facilitator</th><th>Facilitator 專屬連結</th></tr></thead><tbody>' + roomIds.map(function (r) {
        var x = c.rooms[r], url = site() + 'fac.html?k=' + x.key;
        return '<tr><td><b>' + e(r) + '</b></td><td>' + e(st[x.station] || x.station) + '</td><td><input type="text" class="os-fac" data-room="' + e(r) + '" value="' + e(x.fac || '') + '" placeholder="姓名"></td>' +
          '<td><button class="btn sm" data-copy="' + e(url) + '">複製連結</button> <button class="btn sm" data-act="osQr" data-v="' + e(r) + '">QR</button></td></tr>';
      }).join('') + '</tbody></table></div>' +
      '<div class="os-row"><label>Mentor（醫師）<input type="text" class="os-men" data-pool="doctor" value="' + e((c.mentors || {}).doctor || '') + '"></label>' +
      '<label>Mentor（醫事）<input type="text" class="os-men" data-pool="medical" value="' + e((c.mentors || {}).medical || '') + '"></label>' +
      '<label>演練時段 <input type="text" class="os-slot" data-i="0" value="' + e(c.slots[0].start + '-' + c.slots[0].end) + '" style="width:120px"></label>' +
      '<label><input type="text" class="os-slot" data-i="1" value="' + e(c.slots[1].start + '-' + c.slots[1].end) + '" style="width:120px"></label>' +
      '<button class="btn sm primary" data-act="osSaveCfg">儲存</button><button class="btn sm" data-act="osQrAll">列印全部診間 QR</button></div>' +
      '<div class="os-row"><span>議程：學員版 <b>' + ((c.agenda || {}).learner || []).length + '</b> 列、教師版 <b>' + ((c.agenda || {}).teacher || []).length + '</b> 列</span>' +
      '<label class="btn sm">上傳學員版議程 Word<input type="file" accept=".docx" class="os-ag" data-k="learner" hidden></label>' +
      '<label class="btn sm">上傳教師版議程 Word<input type="file" accept=".docx" class="os-ag" data-k="teacher" hidden></label>' +
      (people[0] && people[0].key ? '<a class="btn sm" target="_blank" rel="noopener" href="' + e(site() + 'osce.html?k=' + people[0].key) + '">預覽學員畫面</a>' : '') + '</div>' : '') + '</div>';
    return '<div class="card os" id="os-card">' + head + tip + grid + unBox + rooms + '</div>';
  }
  function paint() {
    if (S.view !== 'course' || !S.detail || S.tab !== 'attend') return;
    var body = document.querySelector('.mod-body'); if (!body) return;
    var old = document.getElementById('os-card'), h = html();
    if (old) old.outerHTML = h; else body.insertAdjacentHTML('afterbegin', h);
    [].forEach.call(document.querySelectorAll('.os-ag'), function (f) { f.onchange = function () { if (f.files[0]) uploadAgenda(f.getAttribute('data-k'), f.files[0]); }; });
  }
  var renderCourse0 = window.renderCourse;
  window.renderCourse = function () {
    var r = renderCourse0.apply(this, arguments);
    try {
      if (S.detail && S.tab === 'attend') { var cid = S.detail.course.course_id; if (Z.cid !== cid) { Z.d = null; Z.sel = null; load(cid); } paint(); }
    } catch (er) { if (window.console) console.warn('分組演練', er); }
    return r;
  };
  function qrWin(list) {
    var w = window.open('', '_blank'); if (!w) { window.toast('請允許彈出視窗'); return; }
    var c = cfg();
    w.document.write('<!DOCTYPE html><meta charset="utf-8"><title>診間 QR</title><style>body{font-family:"Microsoft JhengHei",sans-serif;margin:0}.q{width:48%;display:inline-block;text-align:center;padding:24px 0;page-break-inside:avoid;border:1px dashed #ccc;margin:1%}h1{margin:0;font-size:36px}p{margin:4px 0;font-size:18px}img{width:260px}</style>' +
      list.map(function (r) { var x = c.rooms[r]; return '<div class="q"><h1>' + e(r) + '</h1><p>' + e((c.stations || {})[x.station] || '') + '</p><img src="' + window.qrDataUrl(site() + 'fac.html?k=' + x.key) + '"><p>Facilitator ' + e(x.fac || '') + ' 掃描開啟診間頁</p></div>'; }).join(''));
    w.document.close();
  }
  // 匯出：每份記錄表一列（課後成果分析、評鑑用）
  function exportForms() {
    var c = cfg(), cid = Z.cid;
    Promise.all([A.rpc('admin_osce_export', { p_course: cid }), window.wcpLoadXlsx()]).then(function (r) {
      var rows = r[0] || [], X = r[1], st = c.stations || {};
      if (!rows.length) { window.toast('還沒有任何評量資料'); return; }
      var base = function (x) { return { '時段': x.slot, '輪次': x.round, '影片': x.video, '診間': x.room, '站別': st[(c.rooms[x.room] || {}).station] || '', '組別': x.group || '', '角色': x.role, '員工代號': x.emp_id, '姓名': x.name, '單位': x.unit, '職類': x.job, '狀態': x.status === 'submitted' ? '已送出' : '草稿', '送出時間': x.submitted_at }; };
      var L5 = { 1: '1 見習', 2: '2 直接督導', 3: '3 間接督導', 4: '4 獨立執行', 5: '5 指導他人' }, L4 = { 1: '只能觀察', 2: '直接監督', 3: '間接監督', 4: '無監督' };
      var obs = rows.filter(function (x) { return x.kind === 'obs'; }).map(function (x) { var d = x.data || {}, o = base(x);
        o['個人督導層級(5級)'] = L5[d.lvl5] || ''; o['1 表現良好'] = d.q1g || ''; o['1 不足/錯誤'] = d.q1b || ''; o['2 優先回饋'] = d.q2 || ''; o['3 整體摘要'] = d.q3 || ''; o['4 督導層級(4級)'] = L4[d.q4] || ''; o['5 行動計畫'] = d.q5 || ''; return o; });
      var sr = rows.filter(function (x) { return x.kind === 'sr'; }).map(function (x) { var d = x.data || {}, o = base(x); o['1 接受回饋的感受'] = d.s1 || ''; o['2 最有幫助的回饋'] = d.s2 || ''; o['3 行動計畫'] = d.s3 || ''; return o; });
      var fac = rows.filter(function (x) { return x.kind === 'fac'; }).map(function (x) { return { '時段': x.slot, '輪次': x.round, '影片': x.video, '診間': x.room, 'Facilitator': (c.rooms[x.room] || {}).fac || '', '口說回饋': (x.data || {}).note || '' }; });
      // 彙整（系統統計，不經過 AI）
      var lvT = function (t) { t = String(t || ''); return /間接/.test(t) ? 3 : /直接/.test(t) ? 2 : /無監督|獨立/.test(t) ? 4 : /觀察/.test(t) ? 1 : 0; };
      var fms = c.forms || {}, stOf = function (x) { return (c.rooms[x.room] || {}).station; };
      var expOf = function (x) { var k = ((fms[stOf(x)] || {}).keys || {})[x.video] || {}; return lvT(((k.nar || [])[5] || {}).t); };
      var grp = {};
      rows.filter(function (x) { return x.kind === 'obs'; }).forEach(function (x) {
        var k = stOf(x) + '|' + x.video, g = grp[k] || (grp[k] = { st: st[stOf(x)] || stOf(x), v: x.video, exp: expOf(x), n: 0, c5: [0, 0, 0, 0, 0], c4: [0, 0, 0, 0], eq: 0, hi: 0, lo: 0 });
        var d = x.data || {}, v = +d.lvl5; g.n++;
        if (v >= 1 && v <= 5) { g.c5[v - 1]++; if (g.exp) { if (v === g.exp) g.eq++; else if (v > g.exp) g.hi++; else g.lo++; } }
        if (+d.q4 >= 1 && +d.q4 <= 4) g.c4[+d.q4 - 1]++;
      });
      var sum = Object.keys(grp).sort().map(function (k) { var g = grp[k], o = { '站別': g.st, '影片': g.v, '記錄表份數': g.n };
        [1, 2, 3, 4, 5].forEach(function (i) { o[L5[i]] = g.c5[i - 1]; });
        o['專家建議'] = L5[g.exp] || ''; o['與專家相同'] = g.eq; o['偏高'] = g.hi; o['偏低'] = g.lo;
        var den = g.eq + g.hi + g.lo; o['一致率'] = den ? Math.round(g.eq / den * 100) + '%' : '';
        [1, 2, 3, 4].forEach(function (i) { o['第4題 ' + L4[i]] = g.c4[i - 1]; }); return o; });
      var per = {};
      rows.filter(function (x) { return x.kind !== 'fac' && x.emp_id; }).forEach(function (x) {
        var p = per[x.emp_id] || (per[x.emp_id] = { '員工代號': x.emp_id, '姓名': x.name, '單位': x.unit, '職類': x.job, '組別': x.group || '', '記錄表已送出': 0, 'SR 回饋單': '', '與專家相同': 0, '偏高': 0, '偏低': 0 });
        if (x.kind === 'sr') { p['SR 回饋單'] = x.status === 'submitted' ? '已送出' : '草稿'; return; }
        if (x.status === 'submitted') p['記錄表已送出']++;
        var v = +(x.data || {}).lvl5, e2 = expOf(x);
        p['第' + x.slot + '站第' + x.round + '輪 層級'] = L5[v] || '';
        if (v && e2) { if (v === e2) p['與專家相同']++; else if (v > e2) p['偏高']++; else p['偏低']++; }
      });
      var wb = X.utils.book_new();
      X.utils.book_append_sheet(wb, X.utils.json_to_sheet(sum.length ? sum : [{ '': '（無資料）' }]), '彙整_督導層級');
      var pl = Object.keys(per).map(function (k) { return per[k]; });
      X.utils.book_append_sheet(wb, X.utils.json_to_sheet(pl.length ? pl : [{ '': '（無資料）' }]), '彙整_個人');
      [['觀察者記錄表', obs], ['SR回饋單', sr], ['Facilitator回饋', fac]].forEach(function (t) { X.utils.book_append_sheet(wb, X.utils.json_to_sheet(t[1].length ? t[1] : [{ '': '（無資料）' }]), t[0]); });
      X.writeFile(wb, '現場評量_' + cid + '.xlsx');
    }, window.showError);
  }
  document.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-act^="os"]'); if (!b || b.disabled) return;
    var a = b.getAttribute('data-act'), v = b.getAttribute('data-v') || '';
    if (a === 'osView') { ev.preventDefault(); ev.stopPropagation(); Z.view = v; paint(); return; }
    if (a === 'osBadge') {
      ev.preventDefault(); ev.stopPropagation();
      if (!cfg().locked) { window.toast('識別證要先「確定分組」才能列印（學員的 QR 會連到確定後的分組）；議程、Facilitator 沒填也可以先印學員的', 7000); return; }
      // Facilitator 名牌背面印「個人 QR」（載入分組時已取得；彈出視窗要在點擊當下開，所以不在這裡等網路）
      badges(); return;
    }
    if (a === 'osPrint') { ev.preventDefault(); ev.stopPropagation(); printSheet(); return; }
    if (a === 'osBadgeCh') { ev.preventDefault(); ev.stopPropagation(); badges(changed()); return; }
    if (a === 'osSwap') {
      ev.preventDefault(); ev.stopPropagation();
      var q = v.split(':'), clear = q[3] === 'x';
      A.rpc('admin_osce_swap_set', { p_course: Z.cid, p_g: +q[0], p_slot: +q[1], p_round: +q[2], p_a: clear ? null : +q[3], p_b: clear ? null : +q[4] })
        .then(function () { window.toast(clear ? '已還原這一輪的角色' : '已調整這一輪的角色'); load(Z.cid); }, window.showError);
      return;
    }
    if (a === 'osExport') { ev.preventDefault(); ev.stopPropagation(); exportForms(); return; }
    if (['osOn', 'osAuto', 'osAutoGo', 'osAsk', 'osLock', 'osPick', 'osCfg', 'osSaveCfg', 'osQr', 'osQrAll'].indexOf(a) < 0) return;
    ev.preventDefault(); ev.stopPropagation();
    if (a === 'osOn') { saveCfg(Z.d.default, '已開啟分組演練（臨床教練工作坊格式）'); return; }
    if (a === 'osCfg') { Z.cfgOpen = !Z.cfgOpen; paint(); return; }
    if (a === 'osAsk') { Z.ask = v; paint(); return; }
    if (a === 'osAuto') { if ((Z.d.people || []).some(function (p) { return p.g; })) { Z.ask = 'auto'; paint(); return; } save(autoGroups(), '已自動分組，請檢查後按「確定分組」'); return; }
    if (a === 'osAutoGo') { Z.ask = ''; save(autoGroups(), '已重新分組'); return; }
    if (a === 'osLock') {
      var lock = v === '1';
      window.wcpAsk({ title: lock ? '確定分組？' : '解除確定？', body: lock ? '確定後，學員在學習專區與報到後會看到自己的組別、動線與角色；Facilitator 的診間頁也會顯示學員。之後要調整請先「解除確定」。' : '解除後可以再調整分組；學員與 Facilitator 會暫時看不到分組。', ok: lock ? '確定分組' : '解除確定' },
        function () { A.rpc('admin_osce_lock', { p_course: Z.cid, p_lock: lock }).then(function () { window.toast(lock ? '已確定分組' : '已解除確定'); load(Z.cid); }, window.showError); });
      return;
    }
    if (a === 'osPick' && /^slot:/.test(v)) {
      if (!Z.sel) { window.toast('先點「未分組」或其他組的學員，再點這個空位'); return; }
      var sp = v.split(':'), who = Z.d.people.filter(function (p) { return p.reg_id === Z.sel; })[0], gg = (cfg().groups || []).filter(function (x) { return String(x.g) === sp[1]; })[0];
      if (who && gg && poolOf(who.job) && poolOf(who.job) !== gg.pool) window.toast('注意：' + who.name + ' 的職類和第 ' + sp[1] + ' 組不同（醫師／醫事）', 5000);
      save([{ reg_id: who.reg_id, g: +sp[1], p: +sp[2] }], '已把 ' + who.name + ' 放到第 ' + sp[1] + ' 組 ' + sp[2] + ' 號');
      return;
    }
    if (a === 'osPick') {
      if (!Z.sel) { Z.sel = v; paint(); return; }
      if (Z.sel === v) { Z.sel = null; paint(); return; }
      var P = Z.d.people, x = P.filter(function (p) { return p.reg_id === Z.sel; })[0], y = P.filter(function (p) { return p.reg_id === v; })[0];
      if (x && y && poolOf(x.job) !== poolOf(y.job)) window.toast('注意：' + x.name + ' 與 ' + y.name + ' 的職類不同（醫師／醫事）', 5000);
      save([{ reg_id: x.reg_id, g: y.g || '', p: y.p || '' }, { reg_id: y.reg_id, g: x.g || '', p: x.p || '' }], '已互換 ' + x.name + ' 與 ' + y.name);
      return;
    }
    if (a === 'osSaveCfg') {
      var c = JSON.parse(JSON.stringify(cfg()));
      [].forEach.call(document.querySelectorAll('.os-fac'), function (i) { c.rooms[i.getAttribute('data-room')].fac = i.value.trim(); });
      [].forEach.call(document.querySelectorAll('.os-men'), function (i) { c.mentors = c.mentors || {}; c.mentors[i.getAttribute('data-pool')] = i.value.trim(); });
      var bad = false;
      [].forEach.call(document.querySelectorAll('.os-slot'), function (i) { var m = /^(\d{1,2}:\d{2})\s*[-–~]\s*(\d{1,2}:\d{2})$/.exec(i.value.trim()); if (!m) { bad = true; return; } c.slots[+i.getAttribute('data-i')] = { start: m[1], end: m[2] }; });
      if (bad) { window.toast('演練時段請寫成 14:30-15:50'); return; }
      saveCfg(c, '已儲存'); return;
    }
    if (a === 'osQr') { qrWin([v]); return; }
    if (a === 'osQrAll') { var c2 = cfg(); qrWin(Object.keys(c2.rooms).sort(function (p, q) { return c2.rooms[p].ord - c2.rooms[q].ord; })); }
  }, true);

  var css = document.createElement('style');
  css.textContent = [
    '.os{display:flex;flex-direction:column;gap:10px}.os-off{flex-direction:row;flex-wrap:wrap;align-items:center;gap:10px}.os .sp,.os-off .sp{flex:1}',
    '.os-h{display:flex;flex-wrap:wrap;gap:8px;align-items:center}.os-h h2{margin:0;font-size:18px}',
    '.os-tag{font-size:13px;border-radius:999px;padding:2px 10px;background:#faefd9;color:#86560a;font-weight:700}.os-tag.ok{background:#e6efe3;color:#2f6b3a}',
    '.os-sum{font-size:15px;color:#5e5750}.os-sum .w{color:#86560a}',
    '.os-ask{display:flex;flex-wrap:wrap;gap:8px;align-items:center;background:#faefd9;border-radius:12px;padding:10px 14px;font-size:15px}',
    '.os-tip{font-size:14px;color:#5e5750;background:#faf8f5;border-radius:10px;padding:8px 12px}',
    '.os-g{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:10px}',
    '.os-gc{border:1px solid #ddd5cb;border-radius:14px;padding:10px;display:flex;flex-direction:column;gap:4px;background:#fff}.os-gc.doctor{border-top:4px solid #2b6a9b}.os-gc.medical{border-top:4px solid #2f6b3a}',
    '.os-gh{display:flex;justify-content:space-between;align-items:baseline}.os-gh b{font-size:16px}.os-gh small{color:#5e5750}',
    '.os-rooms{display:flex;align-items:center;gap:4px;margin:0 0 4px}.os-r{font-size:12px;font-weight:700;border-radius:8px;padding:1px 6px}.os-r.history{background:#e3eef8;color:#2b6a9b}.os-r.counseling{background:#ece6fa;color:#5b3fa8}.os-ar{color:#8a837b;font-size:12px}',
    '.os-alert{margin:8px 0;padding:8px 12px;border-radius:10px;background:#f7e5e3;color:#a33a3a;font-size:14px;font-weight:600}',
    '.os-abs{margin:8px 0;padding:10px 14px;border-radius:12px;background:#faefd9;color:#5a3d0a;font-size:14px}.os-abs b{color:#86560a}.os-abs .os-sub{margin-left:8px;font-size:12px;color:#86560a}',
    '.os-abs ul{margin:6px 0 0;padding-left:18px}.os-abs li{margin:4px 0}.os-abs li .btn{margin-left:8px}',
    '.os-empty{border:1.5px dashed #c9bfb3!important;background:#fff!important}.os-empty b{color:#8a7f74}.os-empty.can{border-color:#a65a2a!important;background:#fbf6f1!important}',
    '.os-m{display:flex;align-items:center;gap:8px;border:1px solid #f2eee8;background:#faf8f5;border-radius:10px;padding:5px 8px;font:inherit;text-align:left;cursor:pointer}.os-m:hover:not(:disabled){border-color:#a65a2a}.os-m:disabled{cursor:default}',
    '.os-m.sel{border:2px solid #a65a2a;background:#f6e9df}.os-p{width:22px;height:22px;border-radius:50%;background:#2e2a26;color:#fff;display:inline-grid;place-items:center;font-size:12px;flex:none}',
    '.os-n{display:flex;flex-direction:column;line-height:1.3;flex:1;min-width:0}.os-n b{font-size:15px}.os-n small{font-size:12px;color:#5e5750;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.os-in{color:#2f6b3a;font-size:12px}',
    '.os-un{display:flex;flex-wrap:wrap;gap:6px;align-items:center;background:#faefd9;border-radius:12px;padding:8px}',
    '.os-sec{border-top:1px solid #f2eee8;padding-top:8px}.os-fold{background:none;border:0;font:inherit;font-weight:700;cursor:pointer;padding:4px 0;color:#7a3f1a}',
    '.os-t{width:100%;border-collapse:collapse;font-size:15px}.os-t th,.os-t td{padding:6px;border-bottom:1px solid #f2eee8;text-align:left}.os-t input{font:inherit;border:1px solid #b8ad9f;border-radius:8px;padding:4px 8px;width:100%;max-width:200px}',
    '.os-dim{opacity:.55}.os-vw{display:flex;gap:6px;align-items:center;border-bottom:2px solid #efe3d9}.os-vw button{border:0;background:none;font:inherit;font-weight:700;color:#5e5750;padding:8px 14px;cursor:pointer;border-bottom:3px solid transparent;margin-bottom:-2px}.os-vw button.on{color:#a65a2a;border-bottom-color:#a65a2a}.os-vw .sp{flex:1}',
    '.os-sheets{display:flex;flex-direction:column;gap:16px;overflow-x:auto}',
    '.os-sheet{border-collapse:collapse;font-size:13px;min-width:900px}.os-sheet th,.os-sheet td{border:1px solid #6b6b6b;padding:4px 6px;vertical-align:top;color:#fff}',
    '.os-sheet th{font-size:15px;text-align:center;font-weight:700}.os-sheet .os-sk{background:#fff;color:#1e1b18;font-size:13px;white-space:nowrap}',
    '.os-sheet .os-fh{text-align:center;font-weight:700;font-size:14px}.os-sheet .os-mf{font-weight:500;font-size:13px}',
    '.os-sheet .os-tm{background:#fff;color:#1e1b18;font-size:14px;vertical-align:middle;text-align:center;white-space:nowrap;line-height:1.3}',
    '.os-sheet .os-ttl{font-size:15px;text-align:left;color:#7a3f1a}.os-sheet .os-rd{background:#faf8f5;color:#1e1b18;font-size:13px;vertical-align:middle;text-align:center;white-space:nowrap}.os-sheet .os-rd small{display:block;color:#5e5750;font-weight:400}',
    '.os-sheet tr.os-s0 td,.os-sheet tr.os-s0 th{border-top:3px solid #2e2a26}',
    '.os-sheet{table-layout:fixed;width:100%}.os-sheet .os-gt{font-size:11px;opacity:.85;margin-bottom:2px}',
    '.os-l{display:flex;align-items:center;gap:6px;line-height:1.3;padding:2px 0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.os-rl{display:inline-block;min-width:30px;text-align:center;border-radius:6px;font-size:11px;font-weight:800;padding:1px 4px;flex:none}',
    '.os-sheet td.os-c{color:#1e1b18}.os-sheet td.os-c .os-gt{color:#5e5750;opacity:1}',
    '.os-l.SR .os-rl{background:#b42318;color:#fff}.os-l.SR{font-weight:800;color:#1e1b18;font-size:14px}',
    '.os-l.Supervisor .os-rl{background:#1f4e79;color:#fff}.os-l.Supervisor{font-weight:800;color:#1e1b18;font-size:14px}',
    '.os-l.Observer .os-rl{background:#ddd5cb;color:#2e2a26}.os-l.Observer{color:#5e5750;font-weight:400;white-space:normal;align-items:flex-start}',
    '.os-lg .os-l{color:#fff}.os-lg .os-l.Observer{color:#fff}',
    '.os-lg{display:flex;gap:16px;flex-wrap:wrap;align-items:center;margin:0;font-size:13px;background:#5e5750;color:#fff;border-radius:8px;padding:6px 10px;width:max-content;max-width:100%}.os-lgn{opacity:.85}',
    '.os-row{display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;margin-top:10px;font-size:15px}.os-row input[type=text]{font:inherit;border:1px solid #b8ad9f;border-radius:8px;padding:4px 8px;margin-left:6px;width:130px}'
  ].join('\n');
  document.head.appendChild(css);
})();
