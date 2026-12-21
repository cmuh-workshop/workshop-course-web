// 12/21 學員出席：修改紀錄（誰、什麼時候、改了哪位學員的簽到／簽退）
// 學員自己掃 QR 簽到不算修改；只列承辦人輸入、清除、勾選全程出席、匯入的變更
(function () {
  'use strict';
  var A = window.WCP_ADMIN;
  if (!A || !window.st) return;
  var S = window.st;
  function e(s) { return window.esc(s == null ? '' : String(s)); }
  var L = { cid: '', open: false, rows: null, err: '' };

  function hm(t) { return String(t || '').slice(11, 16); }
  function change(r) {
    if (r.action === 'insert') return '新增：簽到 ' + (hm(r.a_in) || '—') + (r.a_out ? '、簽退 ' + hm(r.a_out) : '');
    if (r.action === 'delete') return '清除紀錄（原簽到 ' + (hm(r.b_in) || '—') + (r.b_out ? '、簽退 ' + hm(r.b_out) : '') + '）';
    var out = [];
    if (r.b_in !== r.a_in) out.push('簽到 ' + (hm(r.b_in) || '—') + ' → ' + (hm(r.a_in) || '—'));
    if (r.b_out !== r.a_out) out.push('簽退 ' + (hm(r.b_out) || '—') + ' → ' + (hm(r.a_out) || '—'));
    if (!out.length) out.push(r.qualified ? '改為達標' : '改為未達標');
    return out.join('；');
  }
  var SRC = { manual: '手動', teams: 'Teams 匯入', walkin: '現場', video: '影片', qr: 'QR' };
  function html() {
    var n = L.rows ? L.rows.length : null;
    var head = '<div class="al-h"><b>修改紀錄</b><span class="small muted">承辦人輸入、清除或匯入的出席時間；學員自己掃 QR 簽到不列在這裡</span><span class="sp"></span>' +
      '<button class="btn sm" data-act="alToggle" aria-expanded="' + L.open + '">' + (L.open ? '收合 ▴' : '展開' + (n !== null ? '（' + n + ' 筆）' : '') + ' ▾') + '</button></div>';
    if (!L.open) return '<div class="card al" id="al-card">' + head + '</div>';
    var body = L.err ? '<div class="alert err">' + e(L.err) + '</div>' : !L.rows ? '<div class="small muted">載入中…</div>' : !L.rows.length ? '<div class="small muted">這門課還沒有人修改過出席紀錄。</div>' :
      '<div class="table-wrap"><table class="al-t"><thead><tr><th>時間</th><th>修改人</th><th>學員</th><th>單元</th><th>變更</th></tr></thead><tbody>' + L.rows.map(function (r) {
        return '<tr><td class="nw">' + e(String(r.at).slice(5).replace('-', '/')) + '</td><td>' + e(String(r.actor).split('@')[0]) + '</td><td>' + e(r.name) + '<div class="small muted">' + e(r.emp_id) + '</div></td>' +
          '<td class="nw">' + (r.seq ? '第 ' + r.seq + ' 單元' : '') + '<div class="small muted">' + e(r.date) + '</div></td><td>' + e(change(r)) + (r.source && r.source !== 'qr' ? '<span class="al-src">' + e(SRC[r.source] || r.source) + '</span>' : '') + '</td></tr>';
      }).join('') + '</tbody></table></div>';
    return '<div class="card al" id="al-card">' + head + body + '</div>';
  }
  function load() {
    var cid = L.cid;
    A.rpc('admin_att_log', { p_course: cid }).then(function (r) { if (L.cid === cid) { L.rows = r || []; L.err = ''; paint(); } },
      function (er) { if (L.cid === cid) { L.err = (er && er.message) || '讀取失敗'; paint(); } });
  }
  function paint() {
    if (S.view !== 'course' || !S.detail || S.tab !== 'attend') return;
    var body = document.querySelector('.mod-body'); if (!body) return;
    var old = document.getElementById('al-card');
    if (old) old.outerHTML = html(); else body.insertAdjacentHTML('beforeend', html());
  }
  var renderCourse0 = window.renderCourse;
  window.renderCourse = function () {
    var r = renderCourse0.apply(this, arguments);
    try {
      if (S.detail && S.tab === 'attend') {
        var cid = S.detail.course.course_id;
        if (L.cid !== cid) { L = { cid: cid, open: false, rows: null, err: '' }; load(); }
        paint();
      }
    } catch (er) { if (window.console) console.warn('出席修改紀錄', er); }
    return r;
  };
  document.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-act="alToggle"]'); if (!b) return;
    ev.preventDefault(); ev.stopPropagation();
    L.open = !L.open; if (L.open) load(); paint();
  }, true);
  // 出席有變動（輸入時間、清除、勾選）後，下次展開會重新讀
  document.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-act="attSave"],[data-act="attClear"],.att-ck,.att-all'); if (b && L.cid) setTimeout(load, 1500);
  }, true);

  var css = document.createElement('style');
  css.textContent = '.al-h{display:flex;flex-wrap:wrap;gap:10px;align-items:center}.al-h b{font-size:16px}.al-h .sp{flex:1}' +
    '.al-t{width:100%;border-collapse:collapse;font-size:15px;margin-top:8px}.al-t th,.al-t td{text-align:left;padding:7px 8px;border-bottom:1px solid #f2eee8;vertical-align:top}.al-t th{font-size:14px;color:#5e5750}' +
    '.al-src{display:inline-block;margin-left:8px;font-size:12px;background:#f2eee8;color:#5e5750;border-radius:999px;padding:1px 8px}';
  document.head.appendChild(css);
})();
