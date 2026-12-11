// 報名受阻時的立即回饋（12/10 設計稿）：報名資格不符（NOT_ELIGIBLE）時跳出對話框，
// 系統帶入報名者資料與被擋原因，報名者選狀況、補充說明後寄信給承辦人（副本給本人）。同一門課 24 小時內一次。
(function () {
  'use strict';
  if (typeof render !== 'function' || !window.WCP_API) return;
  var API = window.WCP_API;
  var css = document.createElement('style');
  css.textContent = [
    '.iq-ov{position:fixed;inset:0;background:rgba(43,33,22,.42);z-index:900;display:flex;justify-content:center;align-items:flex-start;overflow:auto;padding:56px 14px 24px}',
    '.iq{width:100%;max-width:640px;background:#fff;border-radius:24px;box-shadow:0 18px 48px rgba(43,33,22,.28);overflow:hidden;color:#2b2116}',
    '.iq-h{background:#fde2e0;padding:20px 24px;display:flex;gap:14px;align-items:flex-start}',
    '.iq-h svg{flex:none;margin-top:2px}.iq-h .t{flex:1}.iq-h b{display:block;font-size:19px;color:#7a1a12;margin-bottom:4px}',
    '.iq-h p{margin:0;font-size:15px;line-height:1.6;color:#6b1d16}',
    '.iq-x{all:unset;cursor:pointer;padding:6px;color:#7a1a12;border-radius:50%;display:inline-flex}.iq-x:hover{background:#f8cfcb}',
    '.iq-b{padding:18px 24px 22px;display:flex;flex-direction:column;gap:16px}',
    '.iq-s{display:flex;align-items:center;gap:8px;font-size:15px;font-weight:700;margin-bottom:8px}',
    '.iq-no{width:22px;height:22px;border-radius:50%;background:#a66a10;color:#fff;font-size:12px;display:inline-flex;align-items:center;justify-content:center;flex:none}',
    '.iq-g{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px 16px;background:#faf5ee;border-radius:14px;padding:12px 16px;font-size:14px}',
    '.iq-g span{color:#7a6a58;margin-right:8px}.iq-g .w{grid-column:1/-1}.iq-g .r{color:#b3261e;font-weight:700}',
    '.iq-ops{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px}',
    '.iq-op{all:unset;cursor:pointer;border:1px solid #e3d9ca;border-radius:999px;padding:8px 15px;font-size:14px;background:#fff}',
    '.iq-op:hover{border-color:#c9a874}.iq-op.on{border-color:#8db4ea;background:#eaf2fd;color:#1d4f96;font-weight:700}',
    '.iq label{display:flex;flex-direction:column;gap:6px;font-size:14px;color:#5f5243;margin-top:8px}',
    '.iq textarea,.iq input{border:1px solid #e3d2b6;border-radius:12px;padding:10px 12px;font:inherit;color:#2b2116;box-sizing:border-box;width:100%}',
    '.iq textarea{min-height:70px;resize:vertical}',
    '.iq-f{border-top:1px solid #f0e6d8;padding-top:14px;display:flex;flex-direction:column;gap:10px}',
    '.iq-to{display:flex;gap:8px;align-items:flex-start;font-size:13px;color:#5f5243;line-height:1.6}',
    '.iq-btns{display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap}',
    '.iq-btn{all:unset;cursor:pointer;border-radius:999px;padding:11px 24px;font-size:15px;border:1px solid #e3d2b6;color:#5c3800}',
    '.iq-btn.go{background:#a66a10;border-color:#a66a10;color:#fff;font-weight:700}.iq-btn.go:hover{background:#8f5a0b}.iq-btn[disabled]{opacity:.55;cursor:wait}',
    '.iq-err{color:#b3261e;font-size:14px}',
    '.iq-ok{background:#e7f5ea;border-radius:16px;padding:16px 18px;display:flex;gap:12px;align-items:flex-start;margin-top:12px}',
    '.iq-ok b{display:block;font-size:16px;color:#164f26;margin-bottom:4px}.iq-ok p{margin:0;font-size:14px;line-height:1.7;color:#1f4d2b}',
    '.iq-open{all:unset;cursor:pointer;display:inline-block;margin-top:10px;background:#fff;border:1px solid #e9b9b4;color:#8a1c14;border-radius:999px;padding:7px 16px;font-size:14px;font-weight:700}',
    '@media (max-width:560px){.iq-g{grid-template-columns:1fr}}',
  ].join('\n');
  document.head.appendChild(css);

  var KINDS = ['我是醫師／醫事人員，名冊職類不對', '我有臨床教師資格，但名單沒有我', '其他問題'];
  var st = null;     // 對話框狀態
  var sent = null;   // 已送出（顯示在報名資料區）
  function e(s) { return esc(s); }
  function md(ymd) { var p = String(ymd || '').slice(0, 10).split('-'); return p.length === 3 ? Number(p[1]) + '/' + Number(p[2]) : ''; }
  var ICON_ALERT = '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#b3261e" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><path d="M12 7.5v5.5"></path><path d="M12 16.3v.2"></path></svg>';
  var ICON_OK = '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#1f6b33" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex:none"><circle cx="12" cy="12" r="9"></circle><path d="m8 12.5 2.8 2.8L16.5 9.5"></path></svg>';
  var ICON_MAIL = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#a66a10" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex:none;margin-top:1px"><path d="M3 6.5h18v11H3z"></path><path d="m3.5 7 8.5 6.5L20.5 7"></path></svg>';

  function why(c) {
    var r = (c.reasons || []).join('、');
    var job = c.in_roster ? '全院名冊上您的職類是「' + (c.job_cat || c.job || '未填') + '」。' : '全院名冊裡查不到您的資料。';
    if (/非醫師或醫事人員/.test(r)) return '本課程僅開放醫師與醫事人員報名。' + job;
    if (/不在限定名單/.test(r)) return '本課程只開放特定名單上的教師報名，目前名單上沒有您。';
    return '依報名資格，您目前無法報名這門課（' + r + '）。';
  }
  function dlgHtml() {
    var c = st.ctx;
    if (!c) return '<div class="iq-ov" id="iq-ov"><div class="iq" role="dialog" aria-modal="true" aria-label="聯絡承辦人"><div class="iq-b">讀取中…</div></div></div>';
    var head = '<div class="iq-h">' + ICON_ALERT + '<div class="t"><b>目前無法報名這門課</b><p>' + e(why(c)) +
      '如果您確實符合資格，或有其他問題，可以直接在這裡通知承辦人。</p></div><button class="iq-x" data-iq="close" aria-label="關閉">' +
      '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"></path></svg></button></div>';
    if (!c.can_send) {
      return '<div class="iq-ov" id="iq-ov"><div class="iq" role="dialog" aria-modal="true" aria-label="聯絡承辦人">' + head + '<div class="iq-b">' +
        '<div class="iq-ok" style="margin:0">' + ICON_OK + '<div><b>您已在 ' + e(c.sent_at) + ' 通知過承辦人</b><p>承辦人確認後會回信給您，24 小時內不用再送。</p></div></div>' +
        '<div class="iq-btns"><button class="iq-btn" data-iq="close">關閉</button></div></div></div></div>';
    }
    var row = function (k, v, cls) { return '<div class="' + (cls || '') + '"><span>' + k + '</span>' + e(v || '—') + '</div>'; };
    var s1 = '<div><div class="iq-s"><span class="iq-no">1</span>您的資料（系統自動帶入）</div><div class="iq-g">' +
      row('員工代號', c.emp_id) + row('姓名', c.name || (getMe().name || '')) + row('單位', c.unit) +
      row('名冊職類', (c.job || (c.in_roster ? '' : '名冊查無資料')) + (c.license ? '（執登：' + c.license + '）' : '')) +
      row('報名課程', c.course_title + (c.first_date ? '（' + md(c.first_date) + '）' : ''), 'w') +
      '<div class="w"><span>系統判斷</span><b class="r">' + e((c.reasons || []).join('、') || '不符合報名資格') + '</b></div></div></div>';
    var s2 = '<div><div class="iq-s"><span class="iq-no">2</span>想告訴承辦人什麼？</div><div class="iq-ops">' +
      KINDS.map(function (k) { return '<button class="iq-op' + (st.kind === k ? ' on' : '') + '" data-iq="kind" data-v="' + e(k) + '" aria-pressed="' + (st.kind === k) + '">' + e(k) + '</button>'; }).join('') + '</div>' +
      '<label>補充說明（可空白）<textarea id="iq-msg" maxlength="1000" placeholder="例：我是 2 年前轉任的物理治療師，職類可能還沒更新。">' + e(st.msg) + '</textarea></label>' +
      '<label>回覆我的信箱<input type="email" id="iq-mail" maxlength="120" value="' + e(st.mail) + '"></label></div>';
    var to = (st.to || ['103620@tool.caaumed.org.tw', '033643@tool.caaumed.org.tw']).join('、');
    var foot = '<div class="iq-f"><div class="iq-to">' + ICON_MAIL + '<span>會寄給承辦人：' + e(to) + '，並寄一份副本給您</span></div>' +
      (st.err ? '<div class="iq-err" role="alert">' + e(st.err) + '</div>' : '') +
      '<div class="iq-btns"><button class="iq-btn" data-iq="close">先不用</button><button class="iq-btn go" data-iq="send"' + (st.busy ? ' disabled' : '') + '>' + (st.busy ? '送出中…' : '通知承辦人') + '</button></div></div>';
    return '<div class="iq-ov" id="iq-ov"><div class="iq" role="dialog" aria-modal="true" aria-label="聯絡承辦人">' + head + '<div class="iq-b">' + s1 + s2 + foot + '</div></div></div>';
  }
  function draw() {
    var old = document.getElementById('iq-ov');
    if (!st) { if (old) old.remove(); return; }
    var tmp = document.createElement('div'); tmp.innerHTML = dlgHtml();
    if (old) old.replaceWith(tmp.firstChild); else document.body.appendChild(tmp.firstChild);
    var m = document.getElementById('iq-msg'); if (m) m.oninput = function () { st.msg = m.value; };
    var a = document.getElementById('iq-mail'); if (a) a.oninput = function () { st.mail = a.value; };
  }
  function open() {
    st = { ctx: null, kind: KINDS[0], msg: '', mail: '', busy: false, err: '' };
    draw();
    API.pub_inquiryCtx(COURSE_ID).then(function (c) {
      if (!st) return;
      st.ctx = c; st.mail = c.email || getMe().email || '';
      if (/不在限定名單/.test((c.reasons || []).join(''))) st.kind = KINDS[1];
      draw();
    }, function (er) { st = null; draw(); toast(er.message || '暫時無法讀取，請稍後再試'); });
  }
  function send() {
    if (!st || st.busy) return;
    var mail = String(st.mail || '').trim();
    if (!/^[^@\s,;]+@[^@\s,;]+\.[^@\s,;]+$/.test(mail)) { st.err = '請填寫正確的回覆信箱'; draw(); return; }
    st.busy = true; st.err = ''; draw();
    API.pub_inquirySend(COURSE_ID, st.kind, st.msg, mail).then(function (r) {
      sent = { at: r.sent_at, reply: r.reply };
      st = null; draw(); render(lastErr);
    }, function (er) { st.busy = false; st.err = er.message || '送出失敗，請稍後再試'; draw(); });
  }
  document.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-iq]'); if (!b) return;
    ev.preventDefault();
    var a = b.getAttribute('data-iq');
    if (a === 'open') open();
    else if (a === 'close') { st = null; draw(); }
    else if (a === 'kind') { st.kind = b.getAttribute('data-v'); draw(); }
    else if (a === 'send') send();
  });
  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && st) { st = null; draw(); } });

  // 報名被擋下：提示框加上「通知承辦人」，第一次自動打開對話框
  var lastErr = null, autoShown = false;
  var _render = render;
  render = function (err) {
    _render(err);
    if (!err || err.code !== 'NOT_ELIGIBLE') return;
    lastErr = err;
    var box = document.querySelector('#f .alert.err');
    if (!box) return;
    if (sent) {
      box.insertAdjacentHTML('afterend', '<div class="iq-ok">' + ICON_OK + '<div><b>已通知承辦人（' + e(sent.at) + '）</b><p>您的資料與說明已寄給承辦人，副本寄到 ' + e(sent.reply) +
        '。承辦人確認後會回信給您；若確認符合資格，承辦人可以直接幫您完成報名，報名成功信會寄到院內信箱。</p></div></div>');
    } else {
      box.insertAdjacentHTML('beforeend', '<div><button class="iq-open" data-iq="open">我符合資格／有問題，通知承辦人</button></div>');
      if (!autoShown) { autoShown = true; open(); }
    }
    var go = document.querySelector('#f button[type=submit]'); if (go) go.style.display = 'none';
  };
})();
