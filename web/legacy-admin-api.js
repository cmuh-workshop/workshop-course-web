// 舊系統版面移植（總控台）：把舊總控台呼叫的 google.script.run.api_xxx(token, ...) 轉給新平台，
// 回傳舊頁面原本的資料格式。登入改用新平台的承辦人帳號（Supabase），與新版總控台共用登入狀態。
// 需先載入 legacy-api.js（提供 google.script.run 模擬與 WCP_API）。
(function () {
  'use strict';
  var CFG = window.APP_CONFIG || {};
  var API = window.WCP_API;
  var CAT = window.WCP_CATALOG || {};
  var DOMAIN = '@tool.caaumed.org.tw';   // 帳號只填員工代號時補上院內信箱網域

  /* ---------- 登入狀態（與新版總控台共用 localStorage 'wcp-admin'） ---------- */
  var session = null;
  try { session = JSON.parse(localStorage.getItem('wcp-admin') || 'null'); } catch (e) { session = null; }
  function saveSession(s) {
    session = s;
    try { if (s) localStorage.setItem('wcp-admin', JSON.stringify(s)); else localStorage.removeItem('wcp-admin'); } catch (e) { /* 只在本次有效 */ }
  }
  // 舊頁面用 sessionStorage 的 wcp_token 判斷是否已登入：有新平台登入就先放一個標記
  try { if (session) sessionStorage.setItem('wcp_token', 'sb'); else sessionStorage.removeItem('wcp_token'); } catch (e) { /* 無痕模式 */ }

  function err(code, message, details) { return { ok: false, code: code || 'INTERNAL', message: message || '系統發生錯誤，請稍後再試', details: details || undefined }; }
  // 有時限的 fetch：逾時就中止，畫面不會一直停在「載入中」
  function tfetch(url, opt, ms) {
    if (typeof AbortController === 'undefined') return fetch(url, opt);
    var c = new AbortController(), t = setTimeout(function () { c.abort(); }, ms || 30000);
    opt = Object.assign({}, opt, { signal: c.signal });
    return fetch(url, opt).then(function (r) { clearTimeout(t); return r; }, function (e) { clearTimeout(t); throw e; });
  }
  function authFetch(path, body, method, token) {
    var h = { apikey: CFG.key, 'Content-Type': 'application/json' };
    if (token) h.Authorization = 'Bearer ' + token;
    return tfetch(CFG.url + '/auth/v1/' + path, { method: method || 'POST', headers: h, body: body ? JSON.stringify(body) : undefined }, 15000)
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok) throw d; return d; }); });
  }
  function keep(d) { saveSession({ access_token: d.access_token, refresh_token: d.refresh_token, expires_at: Date.now() + (d.expires_in || 3600) * 1000 }); }
  // 更新登入：同一時間只送一次（多個請求共用），逾時再試一次；連線問題不會把人登出
  var refreshing = null;
  function refresh() {
    if (refreshing) return refreshing;
    var rt = session && session.refresh_token;
    var go = function () { return authFetch('token?grant_type=refresh_token', { refresh_token: rt }); };
    refreshing = go().catch(function (e) { if (e && e.name === 'AbortError') return go(); throw e; }).then(function (d) {
      refreshing = null; keep(d); return d.access_token;
    }, function (e) {
      refreshing = null;
      if (e && (e.name === 'AbortError' || e instanceof TypeError)) throw err('NETWORK', '連線逾時，請檢查網路後再按一次');
      if (session && session.refresh_token !== rt) return session.access_token;  // 別的分頁已經更新過
      saveSession(null); throw err('UNAUTHENTICATED', '登入已逾時，請重新登入');
    });
    return refreshing;
  }
  function token() {
    if (!session) return Promise.reject(err('UNAUTHENTICATED', '請重新登入'));
    try { var ls = JSON.parse(localStorage.getItem('wcp-admin') || 'null'); if (ls && ls.expires_at > session.expires_at) session = ls; } catch (e) { /* 略過 */ }
    if (session.expires_at - Date.now() > 60000) return Promise.resolve(session.access_token);
    return refresh();
  }
  // 頁面開著或切回來時，登入快到期就先更新，回來操作不用等
  function warm() { if (session && session.expires_at - Date.now() < 10 * 60000 && !refreshing) refresh().catch(function () { /* 下次操作時再處理 */ }); }
  setInterval(warm, 5 * 60000);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') warm(); });
  window.addEventListener('focus', warm);
  // 資料庫錯誤訊息「標題：項目一；項目二」→ 舊頁面的 {message, details}
  function dbErr(msg, status) {
    msg = String(msg || '');
    if (/沒有權限/.test(msg)) return err('UNAUTHENTICATED', '請用承辦人帳號重新登入');
    if (/JWT expired|invalid JWT/i.test(msg)) return err('UNAUTHENTICATED', '登入已逾時，請重新登入');
    // 系統層的英文錯誤改成白話（中文訊息是後台寫好的說明，照原樣顯示）
    if (/duplicate key|already exists/i.test(msg)) return err('ERROR', '這筆資料已經存在，請重新整理畫面確認');
    if (/violates not-null|null value in column/i.test(msg)) return err('VALIDATION', '有必填的欄位沒有填，請檢查後再送出');
    if (/violates check constraint|invalid input syntax|out of range/i.test(msg)) return err('VALIDATION', '有欄位的格式不正確，請檢查後再送出');
    if (/statement timeout|canceling statement|deadlock|could not serialize/i.test(msg)) return err('BUSY', '系統忙碌，這次沒有完成，請稍後再按一次');
    if (/Could not find the function|schema cache/i.test(msg)) return err('ERROR', '系統正在更新，請等 1 分鐘後重新整理畫面');
    if (!msg) return err('ERROR', status >= 500 ? '伺服器暫時沒有回應，這次沒有完成，請稍後再試' : '系統發生錯誤，請稍後再試');
    var m = /^([^：]{1,20})：(.+)$/.exec(msg);
    if (m && /有誤|還不能發布|請檢查以下題目|請選擇這門課的講師/.test(m[1])) return err('VALIDATION', m[1], m[2].split('；'));
    return err('ERROR', msg);
  }
  // 只讀取資料的函式：連線中斷時自動再試一次（不會重複寫入）
  var READ_ONLY = /^admin_lg_(course|courses|regs|cfd_sync_status)$|_(info|overview|preview|lookup|log|list|status|vacancies|content|get|dash|stats|summary)$|^admin_(require|me)$/;
  function once(fn, args, t) {
    return tfetch(CFG.url + '/rest/v1/rpc/' + fn, { method: 'POST', headers: { apikey: CFG.key, Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' },
      body: JSON.stringify(args || {}) }, 60000);
  }
  function rpc(fn, args) {
    var ro = READ_ONLY.test(fn);
    return token().then(function (t) {
      return once(fn, args, t).then(function (r) {
        if (ro && r.status >= 502 && r.status <= 504) return new Promise(function (ok) { setTimeout(ok, 1200); }).then(function () { return once(fn, args, t); });
        return r;
      }, function (e) {
        if (ro) return new Promise(function (ok) { setTimeout(ok, 1200); }).then(function () { return once(fn, args, t); });
        throw e;
      });
    }).then(function (r) {
      return r.json().catch(function () { return null; }).then(function (d) {
        if (r.status === 401) { saveSession(null); throw err('UNAUTHENTICATED', '登入已逾時，請重新登入'); }
        if (!r.ok) throw dbErr(d && d.message, r.status);
        return d;
      });
    }, function (e) {
      if (e && e.ok === false) throw e;
      throw ro ? err('NETWORK', '連線不穩，已自動重試一次仍失敗。請檢查網路後重新整理畫面')
               : err('NETWORK_UNSURE', '連線中斷，系統無法確定這次操作有沒有完成。請先重新整理畫面確認結果，再決定要不要重做');
    });
  }
  function mailFn(body) {
    return token().then(function (t) {
      return tfetch(CFG.url + '/functions/v1/mail', { method: 'POST', headers: { apikey: CFG.key, Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' },
        body: JSON.stringify(body) }, 45000);
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (d && d.ok === false) throw err('MAIL', d.message || '寄信服務發生錯誤');
        if (!r.ok) throw err('MAIL', '寄信服務回應 ' + r.status + '，請稍後再試');
        return d;
      });
    }, function (e) {
      if (e && e.ok === false) throw e;
      throw err('NETWORK', e && e.name === 'AbortError' ? '寄信服務太久沒有回應，請再按一次' : '連線不穩，請檢查網路後再按一次');
    });
  }
  window.WCP_ADMIN = { rpc: rpc, mailFn: mailFn, token: token, logout: function () { saveSession(null); }, hasSession: function () { return !!session; } };

  function siteBase() { return location.href.split('#')[0].split('?')[0].replace(/[^/]*$/, ''); }
  function pageUrl(p, q) { return window.wcpPageUrl ? new URL(window.wcpPageUrl(p, q), location.href).href : siteBase() + '?page=' + p; }
  function p2(n) { return ('0' + n).slice(-2); }
  function tpStr(iso) {
    if (!iso) return '';
    var d = new Date(iso); if (isNaN(d)) return String(iso);
    var t = new Date(d.getTime() + 8 * 3600000);
    return t.getUTCFullYear() + '-' + p2(t.getUTCMonth() + 1) + '-' + p2(t.getUTCDate()) + ' ' + p2(t.getUTCHours()) + ':' + p2(t.getUTCMinutes());
  }
  function str(v) { return v === undefined || v === null ? '' : String(v).trim(); }

  /* ---------- 課程表單檢查（與舊系統 CourseService 相同規則，錯誤一次列出） ---------- */
  var MODES = ['onsite', 'online', 'async', 'hybrid'];
  function certErrors(cat, item, hours) {
    var C = (CAT.forClient || {})[str(cat)], e = [];
    if (!str(cat)) return e;
    if (!C) return ['認證類別不正確'];
    if (!str(item)) e.push('請選擇認證項目');
    else if (C.items.indexOf(str(item)) < 0) e.push('認證項目不正確，請重新選擇');
    if (str(hours) !== '' && !(Number(hours) > 0)) e.push('認證時數需大於 0');
    return e;
  }
  function draftErrors(p) {
    var e = [];
    if (!str(p.title)) e.push('請填課程名稱');
    if (!/^\d+$/.test(str(p.capacity)) || !(Number(p.capacity) > 0)) e.push('名額需為正整數');
    if (str(p.reg_open_at) && str(p.reg_close_at) && str(p.reg_close_at) <= str(p.reg_open_at)) e.push('報名截止時間需晚於開始時間');
    if (MODES.indexOf(str(p.mode)) < 0) e.push('上課方式不正確');
    e = e.concat(certErrors(p.cert_category, p.cert_item, p.cert_hours));
    (Array.isArray(p.presurvey_questions) ? p.presurvey_questions : []).forEach(function (q, i) {
      if (!str(q.text)) e.push('課前調查第 ' + (i + 1) + ' 題沒有題目');
      if ((q.type === 'single' || q.type === 'multi') && (q.opts || []).length < 2) e.push('課前調查第 ' + (i + 1) + ' 題至少要有 2 個選項');
    });
    if (Array.isArray(p.presurvey_questions) && p.presurvey_questions.length > 10) e.push('課前調查最多 10 題');
    return e;
  }
  function publishErrors(p) {
    var e = draftErrors(p), ss = p.sessions || [], isAsync = p.mode === 'async';
    if (!ss.length) e.push('請填上課日期與時間');
    ss.forEach(function (s, i) {
      var ok = Number(s.hours) > 0 && (isAsync || (str(s.date) && str(s.start_time) && str(s.end_time)));
      if (!ok) e.push(ss.length > 1 ? '第 ' + (i + 1) + ' 單元缺少日期、時間或時數' : '上課時間缺少日期、開始／結束時間或時數');
    });
    if (!str(p.reg_open_at) || !str(p.reg_close_at)) e.push('請設定報名開始與截止時間');
    return e;
  }

  /* ---------- 登入 ---------- */
  API.api_login = function (email, password) {
    var e = str(email).toLowerCase();
    if (!e || !password) return Promise.reject(err('BAD_LOGIN', '請輸入帳號與密碼'));
    if (e.indexOf('@') < 0) e += DOMAIN;
    return authFetch('token?grant_type=password', { email: e, password: String(password) }).then(function (d) {
      keep(d);
      return rpc('admin_me');
    }, function (d) {
      var m = (d && (d.error_description || d.msg || d.message)) || '';
      throw err('BAD_LOGIN', /not confirmed/i.test(m) ? '信箱尚未確認，請先到院內信箱點確認連結' : /rate|too many/i.test(m) ? '嘗試次數太多，請稍後再試' : '帳號或密碼錯誤');
    }).then(function (me) {
      if (!me || !me.is_admin) { saveSession(null); throw err('BAD_LOGIN', '這個帳號不是承辦人，請聯絡系統管理者'); }
      return { token: 'sb', email: me.email, role: 'organizer', name: me.name || '' };
    });
  };

  /* ---------- 課程 ---------- */
  API.api_listCourses = function () { return rpc('admin_lg_courses'); };
  API.api_getCourse = function (t, id) {
    return rpc('admin_lg_course', { p_course: id }).then(function (d) {
      var c = encodeURIComponent(id);
      d.links = {
        register: pageUrl('register', { cid: id }), course: pageUrl('register', { cid: id }),
        preconfirm: d.course.preconfirm_on === true || (Array.isArray(d.course.presurvey_questions) && d.course.presurvey_questions.length) ? pageUrl('preconfirm', { cid: id }) : '',
        sessions: d.sessions.map(function (s) {
          return { session_id: s.session_id, label: d.sessions.length > 1 ? '第 ' + s.seq + ' 單元' : '',
            survey: siteBase() + '?page=survey&session=' + encodeURIComponent(s.session_id),
            checkin: siteBase() + '?page=qr&session=' + encodeURIComponent(s.session_id) + '&mode=in',
            checkout: siteBase() + '?page=qr&session=' + encodeURIComponent(s.session_id) + '&mode=out',
            board: siteBase() + '?page=board&session=' + encodeURIComponent(s.session_id) };
        }),
      };
      void c;
      return d;
    });
  };
  API.api_checkPublish = function (t, input) { return Promise.resolve(publishErrors(input || {})); };
  API.api_saveDraft = function (t, input) {
    input = input || {};
    var e = draftErrors(input);
    var cur = window.st && window.st.form; // 已發布的課程修改時，發布條件也要符合
    if (input.course_id && cur && cur.status && cur.status !== 'draft') e = publishErrors(input);
    if (e.length) return Promise.reject(err('VALIDATION', '資料有誤', e));
    return rpc('admin_lg_save', { p: input });
  };
  API.api_publish = function (t, id) { return rpc('admin_lg_publish', { p_course: id }); };
  API.api_copyCourse = function (t, id) { return rpc('admin_lg_copy', { p_course: id }); };
  API.api_finish = function (t, id) { return rpc('admin_lg_finish', { p_course: id }); };
  API.api_listLecturers = function () { return rpc('admin_lg_lecturers'); };
  API.api_addLecturer = function (t, input) { return rpc('admin_lg_lecturer_save', { p: Object.assign({}, input, { lecturer_id: '' }) }); };
  API.api_updateLecturer = function (t, id, input) { return rpc('admin_lg_lecturer_save', { p: Object.assign({}, input, { lecturer_id: id }) }); };
  API.api_addTask = function (t, id, input) { return rpc('admin_lg_task_add', { p_course: id, p_title: str(input && input.title), p_due: str(input && input.due_date) }); };
  API.api_toggleTask = function (t, id, done) { return rpc('admin_lg_task_toggle', { p_task: id, p_done: !!done }); };
  API.api_removeTask = function (t, id) { return rpc('admin_lg_task_remove', { p_task: id }); };
  // 可貼到 LINE、信件的純文字課程卡片
  API.api_courseCard = function (t, id) {
    return Promise.all([API.api_getCourse(t, id), rpc('admin_lg_lecturers'), rpc('admin_lg_regs', { p_course: id })]).then(function (r) {
      var d = r[0], c = d.course, names = {}, taken = r[2].filter(function (x) { return x.status === 'registered'; }).length;
      r[1].forEach(function (l) { names[l.lecturer_id] = l.name + (l.title ? ' ' + l.title : ''); });
      var WD = '日一二三四五六', lines = ['【' + c.title + '】'];
      d.sessions.forEach(function (s) {
        var p = String(s.date || '').split('-'), when = p.length === 3 ? (+p[1]) + '/' + (+p[2]) + '（' + WD[new Date(+p[0], +p[1] - 1, +p[2]).getDay()] + '）' : '日期待定';
        var who = (s.lecturer_ids || []).map(function (x) { return names[x]; }).filter(Boolean).join('、');
        lines.push('・' + (d.sessions.length > 1 ? '第 ' + s.seq + ' 單元 ' : '') + when + (s.start_time ? ' ' + s.start_time + '–' + s.end_time : '') + (who ? '（' + who + '）' : ''));
      });
      if (c.venue) lines.push('地點：' + c.venue);
      lines.push('名額：' + c.capacity + ' 人（尚餘 ' + Math.max(0, Number(c.capacity) - taken) + ' 位）');
      if (c.reg_close_at) lines.push('報名截止：' + c.reg_close_at);
      lines.push('報名連結：' + d.links.register);
      return lines.join('\n');
    });
  };
  // 首頁儀表板：舊版面只用來顯示寄信失敗的提醒
  API.api_dashboard = function () {
    return rpc('admin_mail_overview').then(function (m) {
      return { kpi: { mail_queued: Number(m.queued) || 0, mail_failed: Number(m.failed) || 0, mail_quota_out: false }, week: [], overdue: [] };
    }, function () { return { kpi: { mail_queued: 0, mail_failed: 0, mail_quota_out: false }, week: [], overdue: [] }; });
  };
  API.api_retryAllFailed = function () { return rpc('admin_mail_retry', { p_ids: null }).then(function (r) { return { retried: r.count }; }); };

  /* ---------- 報名名單 ---------- */
  API.api_listRegs = function (t, id) { return rpc('admin_lg_regs', { p_course: id }); };
  API.api_addReg = function (t, id, input) { return rpc('admin_lg_reg_add', { p_course: id, p: input || {} }); };
  API.api_updateReg = function (t, regId, patch) { return rpc('admin_lg_reg_update', { p_reg: regId, p: patch || {} }); };
  API.api_cancelReg = function (t, regId) {
    return rpc('admin_cancel_registration', { p_reg: regId, p_reason: '承辦人取消' }).then(function (r) {
      if (r && r.ok === false) throw err('ERROR', r.message);
      return r;
    });
  };
  API.api_cancelRegs = function (t, ids) {
    var n = 0, promoted = 0;
    return (ids || []).reduce(function (p, id) {
      return p.then(function () { return API.api_cancelReg(t, id).then(function (r) { n++; if (r && r.promoted_reg_id) promoted++; }); });
    }, Promise.resolve()).then(function () { return { cancelled: n, promoted: promoted }; });
  };
  API.api_approveRegs = function (t, id, ids, mail) {
    var m = mail || 'reg_ok';
    return rpc('admin_lg_approve', { p_course: id, p_regs: ids || null, p_mail: m === 'none' ? 'none' : 'reg_ok' })
      .then(function (r) { return { approved: r.approved, mail: m === 'none' ? 'none' : 'reg_ok' }; });
  };
  API.api_importRegs = function (t, id, rows) { return rpc('admin_lg_reg_import', { p_course: id, p_rows: rows || [] }); };
  API.api_regFillFromStaff = function (t, id) { return rpc('admin_lg_fill_staff', { p_course: id }); };
  API.api_regNotice = function (t, id, ids, subject, body) {
    return rpc('admin_lg_notice', { p_course: id, p_regs: ids || [], p_subject: subject, p_body: body }).then(function (r) {
      return { queued: r.queued, sent: r.queued, noEmail: r.noEmail || [], failed: [] }; // 寄出由寄信服務在背景處理（約 1 分鐘內）
    });
  };
  function csvCell(v) {
    var s = v === undefined || v === null ? '' : String(v);
    if (/^[=+\-@]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  }
  var ST_TEXT = { registered: '正取', waitlisted: '候補中', pending: '待審核', cancelled: '已取消' };
  API.api_exportRegs = function (t, id) {
    return Promise.all([API.api_getCourse(t, id), API.api_listRegs(t, id)]).then(function (r) {
      var seqOf = {}; r[0].sessions.forEach(function (s) { seqOf[s.session_id] = Number(s.seq); });
      var lines = [['報名編號', '員工代號', '姓名', '單位', '職類', '信箱', '個人信箱', '狀態', '候補序號', '組別', '報名單元', '報名時間', '取消時間'].map(csvCell).join(',')];
      r[1].forEach(function (x) {
        var seqs = (x.session_ids || []).map(function (s) { return seqOf[s]; }).filter(Boolean).sort(function (a, b) { return a - b; });
        lines.push([x.reg_id, x.emp_id, x.name, x.unit, x.job_category, x.email, x.alt_email, ST_TEXT[x.status] || x.status, x.waitlist_no,
          x.group_no, seqs.length ? '第 ' + seqs.join('、') + ' 單元' : '', x.created_at, x.cancelled_at].map(csvCell).join(','));
      });
      return { filename: id + '_報名名單.csv', csv: '﻿' + lines.join('\r\n') + '\r\n' };
    });
  };
  API.api_staffImport = function (t, rows) {
    return rpc('admin_lg_staff_import', { p_rows: rows || [] }).then(function (r) { return { imported: r.count, skipped: Math.max(0, (rows || []).length - r.count) }; });
  };
  API.api_learningRecord = function (t, emp) { return rpc('admin_lg_learner', { p_emp: emp }); };

  /* ---------- 講師資訊：講師準備問卷、講義、專屬連結、感謝信 ---------- */
  function lecLink(id, key) { return new URL(window.wcpPageUrl('lecturer', { cid: id, key: key }), location.href).href; }
  API.api_lecturerDashboard = function (t, id) {
    return rpc('admin_lg_lec_dash', { p_course: id }).then(function (rows) {
      return rows.map(function (l) {
        l.link = lecLink(id, l.key); delete l.key;
        l.mats.forEach(function (m) { m.file_url = window.wcpMatUrl(m); });
        return l;
      });
    });
  };
  API.api_lecturerReplies = function (t, id) { return rpc('admin_lg_lec_replies', { p_course: id }); };
  API.api_prepQuestions = function (t, id, lid) { return rpc('admin_lg_prep_editor', { p_course: id, p_lid: lid || null }); };
  API.api_savePrepQuestions = function (t, id, qs, asDefault, lid) {
    return rpc('admin_lg_prep_save', { p_course: id, p_qs: qs === null ? null : qs, p_default: !!asDefault && !lid, p_lid: lid || null });
  };
  API.api_addMaterial = function (t, id, lid, input) {
    var go = function (path) {
      return rpc('admin_lg_mat_add', { p_course: id, p_lid: lid, p: { session_id: input.session_id, title: input.title, visible_phase: input.visible_phase, kind: input.kind, url: input.url || '', storage_path: path || '' } });
    };
    if (input.url) return go('');
    return rpc('admin_lg_mat_ticket', { p_course: id, p_lid: lid }).then(function (tk) {
      return token().then(function (bearer) { return window.wcpUploadMaterial(tk.ticket, input, bearer); });
    }).then(go);
  };
  API.api_deleteMaterial = function (t, mid) {
    return rpc('admin_lg_mat_delete', { p_mid: mid }).then(function (r) {
      if (!r.storage_path) return r;
      // 一併刪除 Storage 裡的檔案（失敗不影響：紀錄已刪除）
      return token().then(function (bearer) {
        return fetch(CFG.url + '/storage/v1/object/materials', { method: 'DELETE', headers: { apikey: CFG.key, Authorization: 'Bearer ' + bearer, 'Content-Type': 'application/json' },
          body: JSON.stringify({ prefixes: [r.storage_path] }) });
      }).then(function () { return r; }, function () { return r; });
    });
  };
  API.api_nudgePreconfirm = function (t, id, ids) {
    return rpc('admin_lg_nudge_pre', { p_course: id, p_regs: ids || [] }).then(function (r) { return { queued: r.queued, sent: r.queued, left: 0 }; });
  };
  API.api_staffSearch = function (t, q) { return rpc('admin_lg_staff_search', { p_q: q }); };
  API.api_lecUnits = function (t, id, lid, sids) { return rpc('admin_lg_lec_units', { p_course: id, p_lid: lid, p_sessions: sids || [] }); };
  API.api_sendThanks = function (t, id, ids) { return rpc('admin_lg_send_thanks', { p_course: id, p_ids: ids || [] }); };

  /* ---------- 簽到 QR、當日看板、出席 ---------- */
  // 承辦人頁面（投影 QR、當日看板）與總控台共用同一個登入，不需要交接碼
  API.api_handoff = function () { return token().then(function () { return { code: 'sb' }; }); };
  API.api_redeemHandoff = function () { return token().then(function () { return { token: 'sb' }; }); };
  API.api_qr = function (t, s, m) {
    return rpc('admin_lg_qr', { p_session: s, p_mode: m }).then(function (p) {
      p.url = new URL(window.wcpPageUrl('checkin', { session: s, mode: m, tok: p.token }), location.href).href;
      return p;
    });
  };
  API.api_live = function (t, s) { return rpc('admin_lg_live', { p_session: s }); };
  API.api_manualCheckin = function (t, s, regId, hm) { return rpc('admin_lg_manual_checkin', { p_session: s, p_reg: regId, p_hm: str(hm) }); };
  API.api_manualCheckout = function (t, s, regId, hm, note) { return rpc('admin_lg_manual_checkout', { p_session: s, p_reg: regId, p_hm: str(hm), p_note: str(note) }); };
  API.api_changeGroup = function (t, regId, g) { return rpc('admin_lg_change_group', { p_reg: regId, p_group: str(g) }); };
  API.api_remindAbsent = function (t, s) { return rpc('admin_lg_remind_absent', { p_session: s }); };
  API.api_attendance = function (t, id) { return rpc('admin_lg_attendance', { p_course: id }); };
  API.api_setOntime = function (t, s, m) { return rpc('admin_session_ontime', { p_session: s, p_min: m }); };
  API.api_setTimes = function (t, s, regId, i, o) { return rpc('admin_lg_set_times', { p_session: s, p_reg: regId, p_in: str(i), p_out: str(o) }); };
  API.api_setPresence = function (t, s, ids, on) { return rpc('admin_lg_set_presence', { p_session: s, p_regs: Array.isArray(ids) ? ids : [ids], p_present: !!on }); };
  API.api_exportAttendance = function (t, id) {
    return API.api_attendance(t, id).then(function (a) {
      var TEXT = { ok: '達標', not_ok: '未達標', in: '已簽到、未簽退', absent: '未到', na: '—' };
      var lines = [['員工代號', '姓名', '單位', '組別'].concat(a.sessions.map(function (s) { return '第 ' + s.seq + ' 單元'; })).map(csvCell).join(',')];
      a.rows.forEach(function (r) {
        lines.push([r.emp_id, r.name, r.unit, r.group_no].concat(a.sessions.map(function (s) {
          var c = r.cells[s.session_id] || { state: 'na' };
          return TEXT[c.state] + ((c.state === 'ok' || c.state === 'not_ok') && c.minutes_present !== '' ? '（' + c.minutes_present + ' 分）' : '');
        })).map(csvCell).join(','));
      });
      return { filename: id + '_出席紀錄.csv', csv: '\ufeff' + lines.join('\r\n') + '\r\n' };
    });
  };

  /* ---------- 迷你 Excel 產生器：sheets = [{ name, rows: [[...]] }]，第一列為表頭（粗體、凍結） ---------- */
  window.wcpXlsx = function (sheets) {
    var enc = new TextEncoder();
    var x = function (v) { return String(v).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, ''); };
    var col = function (i) { var s = ''; i++; while (i) { var m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = (i - m - 1) / 26; } return s; };
    var sheetXml = function (rows) {
      var w = [];
      rows.forEach(function (r) { r.forEach(function (v, i) { var l = String(v == null ? '' : v).length; w[i] = Math.min(60, Math.max(w[i] || 6, l * 1.6 + 2)); }); });
      return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
        '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
        (w.length ? '<cols>' + w.map(function (n, i) { return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + Math.round(n) + '" customWidth="1"/>'; }).join('') + '</cols>' : '') +
        '<sheetData>' + rows.map(function (r, ri) {
          return '<row r="' + (ri + 1) + '">' + r.map(function (v, ci) {
            var ref = col(ci) + (ri + 1), st = ri === 0 ? ' s="1"' : '';
            if (typeof v === 'number' && isFinite(v)) return '<c r="' + ref + '"' + st + '><v>' + v + '</v></c>';
            if (v == null || v === '') return '';
            return '<c r="' + ref + '"' + st + ' t="inlineStr"><is><t xml:space="preserve">' + x(v) + '</t></is></c>';
          }).join('') + '</row>';
        }).join('') + '</sheetData></worksheet>';
    };
    var files = [
      ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
        sheets.map(function (s, i) { return '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'; }).join('') + '</Types>'],
      ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
      ['xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
        sheets.map(function (s, i) { return '<sheet name="' + x(String(s.name).replace(/[\\/?*\[\]:]/g, ' ').slice(0, 31)) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>'; }).join('') + '</sheets></workbook>'],
      ['xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        sheets.map(function (s, i) { return '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>'; }).join('') +
        '<Relationship Id="rId' + (sheets.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'],
      ['xl/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
        '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
        '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
        '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
        '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>']
    ].concat(sheets.map(function (s, i) { return ['xl/worksheets/sheet' + (i + 1) + '.xml', sheetXml(s.rows)]; }));
    // ZIP（不壓縮）
    var T = window.wcpXlsx.crcT || (window.wcpXlsx.crcT = (function () { var t = new Uint32Array(256); for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })());
    var crc = function (b) { var c = 0xFFFFFFFF; for (var i = 0; i < b.length; i++) c = T[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
    var parts = [], central = [], off = 0;
    var u16 = function (v) { return [v & 255, (v >>> 8) & 255]; }, u32 = function (v) { return [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255]; };
    files.forEach(function (f) {
      var name = enc.encode(f[0]), data = enc.encode(f[1]), c = crc(data);
      var common = [].concat(u16(20), u16(0x0800), u16(0), u16(0), u16(0x21), u32(c), u32(data.length), u32(data.length), u16(name.length), u16(0));
      var head = new Uint8Array([0x50, 0x4b, 3, 4].concat(common));
      parts.push(head, name, data);
      central.push(new Uint8Array([0x50, 0x4b, 1, 2].concat(u16(20), common, u16(0), u16(0), u16(0), u32(0), u32(off))), name);
      off += head.length + name.length + data.length;
    });
    var cdSize = central.reduce(function (n, b) { return n + b.length; }, 0);
    var end = new Uint8Array([0x50, 0x4b, 5, 6].concat(u16(0), u16(0), u16(files.length), u16(files.length), u32(cdSize), u32(off), u16(0)));
    return new Blob(parts.concat(central, [end]), { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  };

  /* ---------- Teams 出席報表匯入：解析規則同舊系統 AttendanceImport.parseTeams ---------- */
  var TEAMS_HEAD = {
    email: ['email', 'e-mail', '電子郵件', '電子郵件地址', '電郵'],
    join: ['first join', 'join time', 'first join time', '第一次加入', '首次加入', '加入時間'],
    leave: ['last leave', 'leave time', 'last leave time', '上次離開', '最後離開', '離開時間'],
    name: ['name', 'full name', '名稱', '姓名', '全名'],
  };
  function p2(n) { return ('0' + n).slice(-2); }
  function teamsTime(v) {
    v = String(v || '').replace(/ | /g, ' ').trim();
    var m = v.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})[ T]+(上午|下午)?\s*(\d{1,2}):(\d{2})/);
    if (m) { var h = +m[5]; if (m[4] === '下午' && h < 12) h += 12; if (m[4] === '上午' && h === 12) h = 0; return m[1] + '-' + p2(m[2]) + '-' + p2(m[3]) + ' ' + p2(h) + ':' + m[6]; }
    m = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4}),?\s+(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?/i);
    if (m) { var y = m[3].length === 2 ? 2000 + +m[3] : +m[3], hh = +m[4], ap = (m[6] || '').toUpperCase(); if (ap === 'PM' && hh < 12) hh += 12; if (ap === 'AM' && hh === 12) hh = 0;
      return y + '-' + p2(m[1]) + '-' + p2(m[2]) + ' ' + p2(hh) + ':' + m[5]; }
    return '';
  }
  function splitLine(line, d) {
    if (d === '\t') return line.split('\t').map(function (x) { return x.trim(); });
    var out = [], cur = '', q = false;
    for (var i = 0; i < line.length; i++) {
      var ch = line[i];
      if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
      else if (ch === '"') q = true; else if (ch === d) { out.push(cur.trim()); cur = ''; } else cur += ch;
    }
    out.push(cur.trim()); return out;
  }
  function parseTeams(text) {
    var lines = String(text || '').replace(/^﻿/, '').split(/\r?\n/);
    var col = function (cells, names) { var low = cells.map(function (c) { return c.toLowerCase(); }); for (var i = 0; i < low.length; i++) if (names.indexOf(low[i]) >= 0) return i; return -1; };
    for (var i = 0; i < lines.length; i++) {
      var d = lines[i].indexOf('\t') >= 0 ? '\t' : ',', cells = splitLine(lines[i], d);
      var ci = { email: col(cells, TEAMS_HEAD.email), join: col(cells, TEAMS_HEAD.join), leave: col(cells, TEAMS_HEAD.leave), name: col(cells, TEAMS_HEAD.name) };
      if (ci.email < 0 || ci.join < 0 || ci.leave < 0) continue;
      var rows = [];
      for (var j = i + 1; j < lines.length; j++) {
        if (!lines[j].trim() || /^\d+\.\s/.test(lines[j])) break; // 空行或下一段（3. In-Meeting Activities）就停
        var c = splitLine(lines[j], d), email = String(c[ci.email] || '').trim().toLowerCase();
        if (!email) continue;
        rows.push({ email: email, name: ci.name >= 0 ? c[ci.name] : '', join_at: teamsTime(c[ci.join]), leave_at: teamsTime(c[ci.leave]) });
      }
      return rows;
    }
    throw err('VALIDATION', '看不懂這份報表：找不到「Email／電子郵件」「加入時間」「離開時間」欄位', ['請上傳 Teams 會議的出席報表 CSV']);
  }
  window.wcpParseTeams = parseTeams;
  API.api_importTeams = function (t, sid, text) {
    var rows;
    try { rows = parseTeams(text); } catch (e) { return Promise.reject(e); }
    return rpc('admin_lg_import_teams', { p_session: sid, p_rows: rows });
  };

  /* ---------- 匯出：時數清冊（CSV）、評鑑匯出（Excel，瀏覽器直接產生） ---------- */
  var ST_TEXT = { ok: '符合', not_ok: '未達 80%', in: '已簽到、未簽退', absent: '未到' };
  function hoursData(f) { return rpc('admin_lg_hours', { p_course: f.course_id || null, p_from: f.from || null, p_to: f.to || null }); }
  var ROSTER_HEAD = ['員工代號', '姓名', '單位', '職類', '信箱', '課程代碼', '課程名稱', '單元', '日期', '時間', '認證類別', '認證項目', '單元時數',
    '出席狀態', '簽到時間', '簽退時間', '在場分鐘', '是否符合', '核給時數', '課後問卷'];
  function certLabel(k) { var c = (window.WCP_CATALOG || {}).CERT_CATALOG || {}; return c[k] ? c[k].label : k || ''; }
  function rosterRows(d) {
    var by = {}; d.sessions.forEach(function (s) { by[s.session_id] = s; });
    var split = window.wcpCertSplit || function (it, h) { return [{ item: it, hours: h }]; }, out = [];
    // 認證項目複選時一個項目一列，單元時數與核給時數平均分配
    d.rows.forEach(function (r) {
      var s = by[r.session_id] || {}, hs = split(s.cert_item, Number(s.hours) || 0);
      split(s.cert_item, Number(r.earned) || 0).forEach(function (x, i) {
        out.push([r.emp_id, r.name, r.unit, String(r.job_category || '').replace(/（.*）$/, ''), r.email, s.course_id, s.course_title,
          s.unit_label || s.session_title || '', s.date, s.time, certLabel(s.cert_category), x.item, hs[i].hours,
          ST_TEXT[r.state] || r.state, r.check_in, r.check_out, r.minutes === '' ? '' : Number(r.minutes), r.qualified ? '是' : '否', x.hours,
          r.survey_done ? '已填' : '未填']);
      });
    });
    return out;
  }
  API.api_surveyTemplates = function () { return rpc('admin_survey_templates'); };
  API.api_hoursData = function (t, f) { return hoursData(f); };
  API.api_hoursRoster = function (t, f) {
    return hoursData(f).then(function (d) {
      var lines = [ROSTER_HEAD.map(csvCell).join(',')].concat(rosterRows(d).map(function (r) { return r.map(csvCell).join(','); }));
      return { filename: (f.course_id || f.from + '_' + f.to) + '_時數清冊.csv', csv: '﻿' + lines.join('\r\n') + '\r\n', count: d.rows.length };
    });
  };
  API.api_evaluationExport = function (t, f) {
    return hoursData(f).then(function (d) {
      if (!d.sessions.length) { var e = new Error('這段期間沒有已發布課程的單元'); e.details = [e.message]; throw e; }
      var pct = function (a, b) { return b ? Math.round(a / b * 1000) / 10 : ''; };
      var list = [['日期', '時間', '課程代碼', '課程名稱', '單元', '認證類別', '認證項目', '單元時數', '報名人數', '出席人數', '符合時數人數', '出席率 %', '問卷回收', '回收率 %（以出席計）', '滿意度平均（1–5）']]
        .concat(d.sessions.map(function (s) {
          return [s.date, s.time, s.course_id, s.course_title, s.unit_label || s.session_title || '', certLabel(s.cert_category), s.cert_item, Number(s.hours) || 0,
            s.registered, s.attended, s.qualified, pct(s.attended, s.registered), s.responses, pct(s.responses, s.attended), s.satisfaction == null ? '' : Number(s.satisfaction)];
        }));
      var ppl = {}, order = [];
      d.rows.forEach(function (r) {
        var k = r.emp_id; if (!ppl[k]) { ppl[k] = [r.emp_id, r.name, r.unit, String(r.job_category || '').replace(/（.*）$/, ''), 0, 0, 0, 0]; order.push(k); }
        var p = ppl[k]; p[4]++; if (r.state !== 'absent') p[5]++; if (r.qualified) p[6]++; p[7] = Math.round((p[7] + (Number(r.earned) || 0)) * 100) / 100;
      });
      var sum = [['員工代號', '姓名', '單位', '職類', '報名單元數', '出席單元數', '符合單元數', '核給時數合計']].concat(order.map(function (k) { return ppl[k]; }));
      var blob = window.wcpXlsx([
        { name: '課程清單', rows: list }, { name: '出席與時數', rows: [ROSTER_HEAD].concat(rosterRows(d)) }, { name: '個人時數彙總', rows: sum }]);
      return { blob: blob, filename: '評鑑匯出_' + (f.course_id ? f.course_id : f.from + '_' + f.to) + '.xlsx', sessions: d.sessions.length };
    });
  };

  /* ---------- 互動白板：互動紀錄匯出 ---------- */
  API.api_exportBoard = function (t, sid) {
    var TYPE = { question: '匿名提問', poll: '投票', quiz: '小測驗', group_report: '小組回報' };
    return rpc('admin_lg_board_export', { p_session: sid }).then(function (rows) {
      var lines = [['活動', '類型', '時間', '員工代號', '姓名', '組別', '內容', '隱藏'].map(csvCell).join(',')].concat(rows.map(function (r) {
        return [r.prompt, TYPE[r.type] || r.type, r.at, r.emp_id, r.name, r.group_no, r.content, r.hidden ? '是' : ''].map(csvCell).join(',');
      }));
      return { filename: sid + '_互動紀錄.csv', csv: '\ufeff' + lines.join('\r\n') + '\r\n' };
    });
  };

  /* ---------- 結案報告：下載 Word 檔（.doc，Word 可直接開啟編修），內容同舊系統 closingReport ---------- */
  API.api_closingReport = function (t, id) {
    return Promise.all([rpc('admin_lg_closing', { p_course: id }), hoursData({ course_id: id })]).then(function (r) {
      var c = r[0], h = r[1];
      var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"]/g, function (x) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[x]; }); };
      var pct = function (a, b) { return b ? Math.round(a / b * 100) + '%' : '—'; };
      var table = function (rows) {
        return '<table border="1" cellspacing="0" cellpadding="6" style="border-collapse:collapse;width:100%">' + rows.map(function (row, i) {
          return '<tr>' + row.map(function (v) { return (i ? '<td>' : '<th style="background:#f3e6d2">') + esc(v) + (i ? '</td>' : '</th>'); }).join('') + '</tr>';
        }).join('') + '</table>';
      };
      var dates = h.sessions.map(function (s) { return s.date; }).filter(String).sort();
      var label = function (s) { return s.unit_label || s.session_title || '全程'; };
      var cert = c.cert_item ? certLabel(c.cert_category) + '－' + c.cert_item + (Number(c.cert_hours) > 0 ? ' ' + c.cert_hours + ' 小時' : '') : '不認證';
      var tags = Object.keys(c.tags || {}).sort(function (a, b) { return c.tags[b] - c.tags[a]; });
      var now = new Date(), stamp = now.getFullYear() + '-' + p2(now.getMonth() + 1) + '-' + p2(now.getDate()) + ' ' + p2(now.getHours()) + ':' + p2(now.getMinutes());
      var html = '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">' +
        '<head><meta charset="utf-8"><title>' + esc(c.title) + ' 結案報告</title><style>body{font-family:"Microsoft JhengHei",sans-serif;font-size:12pt;line-height:1.6}h1{font-size:20pt}h2{font-size:15pt;margin-top:18pt}h3{font-size:13pt}td,th{font-size:11pt}</style></head><body>' +
        '<h1>' + esc(c.title) + ' 結案報告</h1>' +
        '<h2>課程基本資料</h2>' +
        '<p>課程編號：' + esc(c.course_id) + '</p>' +
        '<p>日期：' + esc(dates.length ? (dates[0] === dates[dates.length - 1] ? dates[0] : dates[0] + '～' + dates[dates.length - 1]) : '—') + '；共 ' + h.sessions.length + ' 個單元</p>' +
        '<p>地點：' + esc(c.venue || '—') + '；講師：' + esc(c.lecturers.join('、') || '—') + '</p>' +
        '<p>課程認證：' + esc(cert) + '</p>' +
        '<p>名額 ' + esc(c.capacity || '—') + ' 人；正取報名 ' + c.registered + ' 人；候補 ' + c.waitlisted + ' 人；取消 ' + c.cancelled + ' 人</p>' +
        '<h2>出席與時數</h2>' +
        table([['單元', '日期', '時間', '報名', '出席', '出席率', '符合時數人數', '單元時數']].concat(h.sessions.map(function (s) {
          return [label(s), s.date, s.time, s.registered, s.attended, pct(s.attended, s.registered), s.qualified, s.hours];
        }))) +
        '<h2>課後問卷</h2>' +
        table([['單元', '簽到', '回收', '回收率', '整體滿意度（5 分）']].concat(h.sessions.map(function (s) {
          return [label(s), s.attended, s.responses, pct(s.responses, s.attended), s.satisfaction == null ? '—' : s.satisfaction];
        }))) +
        '<h3>意見標籤統計</h3>' + (tags.length ? tags.map(function (k) { return '<p>' + esc(k) + '：' + c.tags[k] + ' 則</p>'; }).join('') : '<p>（尚未標記）</p>') +
        (c.lecturer_replies.length ? '<h2>講師回覆</h2>' + c.lecturer_replies.map(function (x) { return '<p><b>' + esc(x.name) + '</b>：' + esc(x.text).replace(/\n/g, '<br>') + '</p>'; }).join('') : '') +
        '<p style="color:#777">產出時間：' + stamp + '</p></body></html>';
      return { blob: new Blob(['﻿', html], { type: 'application/msword' }), filename: id + ' ' + c.title + ' 結案報告.doc' };
    });
  };

  /* ---------- 課後問卷：統計沿用舊系統 SurveyService 的算法（資料由 admin_lg_survey_raw 一次取回） ---------- */
  var SV_TYPES = ['text', 'single', 'scale', 'prepost', 'textarea'];
  function svRaw(sid) { return rpc('admin_lg_survey_raw', { p_session: sid }); }
  function svLink(sid) { return new URL(window.wcpPageUrl('survey', { session: sid }), location.href).href; }
  function avg(arr) { return arr.length ? Math.round(arr.reduce(function (a, b) { return a + b; }, 0) / arr.length * 10) / 10 : null; }
  function mean2(arr) { var v = arr.filter(function (x) { return typeof x === 'number' && isFinite(x); }); return v.length ? Math.round(v.reduce(function (a, b) { return a + b; }, 0) / v.length * 100) / 100 : null; }
  function tagsOf(r) { var t = r.tags; return t && typeof t === 'object' && !Array.isArray(t) ? t : {}; }
  function versionQs(s) {
    var map = {}, h = s.history || {};
    Object.keys(h).forEach(function (v) { map[Number(v)] = h[v] || []; });
    map[Number(s.version) || 1] = s.questions || [];
    return map;
  }
  function questionStats(q, rows) {
    var vals = rows.map(function (r) { return (r.answers || {})[q.id]; }).filter(function (v) { return v !== undefined && v !== null && v !== ''; });
    var o = { id: q.id, text: q.text, type: q.type, section: q.section || '', aspect: q.aspect || '', answered: vals.length };
    if (q.type === 'scale') {
      var nums = vals.map(Number).filter(function (v) { return v >= 1 && v <= 5; });
      o.avg = avg(nums); o.dist = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
      nums.forEach(function (v) { o.dist[v]++; });
    } else if (q.type === 'single') {
      o.counts = {}; o.other_texts = [];
      (q.opts || []).forEach(function (k) { o.counts[k] = 0; });
      vals.forEach(function (v) {
        var m = String(v).match(/^其他[：:]\s*(.*)$/);
        if (m && q.other) { o.counts['其他'] = (o.counts['其他'] || 0) + 1; o.other_texts.push(m[1]); }
        else if (String(v) in o.counts) o.counts[String(v)]++;
      });
    } else if (q.type === 'prepost') {
      o.pre_avg = avg(vals.map(function (v) { return Number(v.pre); }).filter(Boolean));
      o.post_avg = avg(vals.map(function (v) { return Number(v.post); }).filter(Boolean));
    }
    return o;
  }
  function comments(qs, rows) {
    var out = [];
    rows.forEach(function (r) {
      qs.forEach(function (q) {
        if (q.type !== 'textarea') return;
        var t = str((r.answers || {})[q.id]);
        if (t) out.push({ response_id: r.response_id, question_id: q.id, question_text: q.text, text: t, tags: tagsOf(r)[q.id] || [] });
      });
    });
    return out;
  }
  function kpi(qs, rows) {
    var A = rows.map(function (r) { return r.answers || {}; });
    var scale = qs.filter(function (q) { return q.type === 'scale'; }), pp = qs.filter(function (q) { return q.type === 'prepost'; });
    var nums = function (q) { return A.map(function (a) { return Number(a[q.id]); }).filter(function (v) { return v >= 1 && v <= 5; }); };
    var overallQs = scale.filter(function (q) { return q.aspect === '整體'; });
    var overall = [].concat.apply([], overallQs.map(nums));
    var aspects = [];
    scale.forEach(function (q) { if (q.aspect && q.aspect !== '整體' && aspects.indexOf(q.aspect) < 0) aspects.push(q.aspect); });
    var gains = pp.map(function (q) {
      var pre = mean2(A.map(function (a) { return a[q.id] && Number(a[q.id].pre); })), post = mean2(A.map(function (a) { return a[q.id] && Number(a[q.id].post); }));
      return { id: q.id, pre: pre, post: post, gain: pre === null || post === null ? null : Math.round((post - pre) * 100) / 100 };
    });
    var g = gains.map(function (x) { return x.gain; }).filter(function (v) { return v !== null; });
    var high = pp.length ? A.filter(function (a) {
      var v = pp.map(function (q) { return a[q.id] && Number(a[q.id].post); }).filter(function (n) { return n >= 1 && n <= 5; });
      return v.length === pp.length && v.reduce(function (t, n) { return t + n; }, 0) / v.length >= 4;
    }).length : 0;
    var last = gains[gains.length - 1];
    return {
      n: A.length,
      overall: { id: overallQs.map(function (q) { return q.id; }).join('、'), mean: mean2(overall),
        satisfied_pct: overall.length ? Math.round(overall.filter(function (v) { return v >= 4; }).length / overall.length * 1000) / 10 : null },
      aspects: aspects.map(function (k) { return { name: k, mean: mean2([].concat.apply([], scale.filter(function (q) { return q.aspect === k; }).map(nums))) }; }),
      prepost: gains, gain_avg: g.length ? mean2(g) : null, gain_min: g.length ? Math.min.apply(null, g) : null,
      high_pct: A.length && pp.length ? Math.round(high / A.length * 1000) / 10 : null,
      last_post: last ? { id: last.id, text: (pp[pp.length - 1] || {}).text, mean: last.post } : null,
    };
  }
  function svMissing(d) {
    var done = {}; d.responses.forEach(function (r) { done[r.reg_id] = true; });
    return d.regs.filter(function (r) { return r.status === 'registered' && r.in_unit && !done[r.reg_id]; })
      .map(function (r) { return { reg_id: r.reg_id, emp_id: r.emp_id, name: r.name, email: r.email }; })
      .sort(function (a, b) { return a.emp_id < b.emp_id ? -1 : a.emp_id > b.emp_id ? 1 : 0; });
  }
  function svTemplate(s) {
    return { subject: '【提醒】' + s.course_title + '｜課後問卷填寫（約 3 分鐘）',
      body: '{姓名} 您好：\n\n感謝您參加「' + s.course_title + '」。\n我們尚未收到您的課後問卷，您的回饋將作為課程改善與師資培育成效評估的重要依據，懇請撥冗填寫（約 3 分鐘）：\n\n{問卷連結}\n\n若您已填寫，請忽略此信，謝謝！\n\n教學部 師資培育中心 敬上' };
  }
  function svCheckedIn(d) { var ok = {}; d.regs.forEach(function (r) { if (r.status === 'registered' && r.checked) ok[r.reg_id] = true; }); return Object.keys(ok).length; }
  API.api_surveyStats = function (t, sid) {
    return svRaw(sid).then(function (d) {
      var s = d.session, vq = versionQs(s), byV = {}, tagCounts = {}, rows = d.responses, current = Number(s.version) || 1;
      rows.forEach(function (r) { var v = Number(r.survey_version) || 1; (byV[v] = byV[v] || []).push(r); });
      rows.forEach(function (r) { var tg = tagsOf(r); Object.keys(tg).forEach(function (k) { (tg[k] || []).forEach(function (x) { tagCounts[x] = (tagCounts[x] || 0) + 1; }); }); });
      if (!byV[current]) byV[current] = [];
      var versions = Object.keys(byV).map(Number).sort(function (a, b) { return b - a; }).map(function (v) {
        var qs = vq[v] || s.questions || [];
        return { version: v, current: v === current, responses: byV[v].length, questions: qs.map(function (q) { return questionStats(q, byV[v]); }), comments: comments(qs, byV[v]) };
      });
      var checked = svCheckedIn(d), denom = Number(s.denom) || checked;
      return { session_id: s.session_id, session_title: s.title || ('第 ' + s.seq + ' 單元'), due_at: s.due_at, open_at: s.open_at, open_custom: !!s.open_custom, checked_in: checked,
        denom: denom, denom_source: s.denom ? '實到人數（手動設定）' : '簽到人數', responses: rows.length,
        rate: denom ? Math.round(rows.length / denom * 1000) / 10 : 0, tag_counts: tagCounts, kpi: kpi(s.questions || [], byV[current]), legacy_unit: 0,
        questions: s.questions || [], version: current, versions: versions };
    });
  };
  API.api_surveyMissing = function (t, sid) {
    return svRaw(sid).then(function (d) {
      var nm = {}, names = {};
      d.regs.forEach(function (r) { nm[r.reg_id] = r.name; });
      d.responses.forEach(function (r) { names[r.response_id] = nm[r.reg_id] || '（名單外）'; });
      return { list: svMissing(d), template: svTemplate(d.session), link: svLink(sid), last_sent: d.session.remind_last || '', names: names };
    });
  };
  API.api_surveyPanel = function (t, sid) {
    return svRaw(sid).then(function (d) {
      var s = d.session, qs = s.questions || [], regs = {}, regCount = 0;
      d.regs.forEach(function (r) { regs[r.reg_id] = r; if (r.status === 'registered' && r.in_unit) regCount++; });
      var checked = svCheckedIn(d), resp = d.responses;
      var att = s.denom ? { count: Number(s.denom), source: '實到人數', manual: true } : checked ? { count: checked, source: '簽到人數', manual: false } : { count: regCount || null, source: '暫用報名人數', manual: false };
      var k = kpi(qs, resp), scale = qs.filter(function (q) { return q.type === 'scale'; });
      var numsOf = function (id) { return resp.map(function (r) { return Number((r.answers || {})[id]); }).filter(function (v) { return v >= 1 && v <= 5; }); };
      var tabs = d.sessions.map(function (x) { var p = String(x.date || '').split('-');
        return { sid: x.session_id, label: '第' + '一二三四五六七八九十'.charAt(Number(x.seq) - 1) + '單元' + (p.length === 3 ? '（' + Number(p[1]) + '/' + Number(p[2]) + '）' : '') }; });
      var tpl = svTemplate(s), link = svLink(sid);
      return {
        session_id: s.session_id, course_id: s.course_id, title: s.course_title + '｜' + (s.title || ('第 ' + s.seq + ' 單元')) + '｜課後問卷', tabs: tabs,
        questions: qs, attended: att,
        stats: { n: resp.length, responseRate: att.count ? Math.round(resp.length / att.count * 1000) / 10 : null,
          overall: { id: k.overall.id, mean: k.overall.mean, satisfiedPct: k.overall.satisfied_pct },
          facets: k.aspects, items: scale.map(function (q) { return { id: q.id, label: q.text, mean: mean2(numsOf(q.id)) }; }),
          retro: k.prepost.map(function (p) { var q = qs.filter(function (z) { return z.id === p.id; })[0] || {}; return { id: p.id, label: q.text, pre: p.pre, post: p.post, gain: p.gain }; }),
          highPct: k.high_pct, lastPost: k.last_post, byFirstUnit: null },
        rows: resp.map(function (r) { var g = regs[r.reg_id]; return { response_id: r.response_id, name: g ? g.name : '', id: g ? g.emp_id : '', status: g ? '名單內' : '名單外', at: r.submitted_at, revisions: 1, answers: r.answers || {} }; }),
        missing: svMissing(d).map(function (m) { return { reg_id: m.reg_id, id: m.emp_id, name: m.name, email: m.email }; }),
        urls: tabs.map(function (x) { return { label: x.label, url: svLink(x.sid) }; }), url: link, sheetUrl: '',
        remind: { subject: tpl.subject, body: tpl.body, url: link, last: s.remind_last || '' },
      };
    });
  };
  API.api_surveyRemind = function (t, sid, ids, subject, body) {
    return rpc('admin_lg_survey_remind', { p_session: sid, p_regs: ids || [], p_subject: subject, p_body: body, p_link: svLink(sid) });
  };
  API.api_surveyWindow = function (t, sid, open, due) { return rpc('admin_lg_survey_window', { p_session: sid, p_open: str(open), p_due: str(due) }); };
  API.api_surveyDenominator = function (t, sid, n) { return rpc('admin_lg_survey_denom', { p_session: sid, p_n: Math.floor(Number(n) || 0) }); };
  API.api_surveyReset = function (t, sid) { return rpc('admin_lg_survey_reset', { p_session: sid }); };
  API.api_reopenSurvey = function (t, sid, empId, date) { return rpc('admin_lg_survey_reopen', { p_session: sid, p_emp: empId, p_date: date }); };
  API.api_setCommentTags = function (t, rid, qid, tags) { return rpc('admin_lg_survey_tags', { p_response: rid, p_question: qid, p_tags: tags || [] }); };
  API.api_aiLatest = function () { return Promise.resolve(null); };
  API.api_saveSurveyQuestions = function (t, sid, questions) {
    var qs = Array.isArray(questions) ? questions : [], errs = [], seen = {}, used = {}, out = [], n = 0;
    if (!qs.length) errs.push('至少要有 1 題');
    qs.forEach(function (q) { if (q && str(q.id)) seen[str(q.id)] = true; });
    qs.forEach(function (q, i) {
      q = q || {};
      var label = '第 ' + (i + 1) + ' 題', id = str(q.id);
      if (!str(q.text)) errs.push(label + '缺少題目');
      if (SV_TYPES.indexOf(q.type) < 0) errs.push(label + '題型不正確');
      var opts = (Array.isArray(q.opts) ? q.opts : []).map(str).filter(String);
      if (q.type === 'single' && opts.length < 2) errs.push(label + '至少要 2 個選項');
      if (id && used[id]) errs.push(label + '的代號 ' + id + ' 重複');
      if (id) used[id] = true;
      var o = { id: id, section: str(q.section), type: q.type, text: str(q.text), req: q.req === true };
      if (str(q.aspect)) o.aspect = str(q.aspect);
      if (q.type === 'single') { o.opts = opts; if (q.other === true) o.other = true; }
      out.push(o);
    });
    if (errs.length) return Promise.reject(err('VALIDATION', '題目有問題', errs));
    out.forEach(function (o) { if (!o.id) { do { n++; } while (seen['Q' + n] || used['Q' + n]); o.id = 'Q' + n; used[o.id] = true; } });
    return rpc('admin_lg_survey_save', { p_session: sid, p_questions: out });
  };
  API.api_exportResponses = function (t, sid, hideNames) {
    return svRaw(sid).then(function (d) {
      var s = d.session, regs = {};
      d.regs.forEach(function (r) { regs[r.reg_id] = r; });
      var qs = (s.questions || []).filter(function (q) { return !(hideNames && q.type === 'text' && /員工代號|姓名/.test(q.text)); });
      var head = (hideNames ? [] : ['員工代號', '姓名']).concat(['送出時間']);
      qs.forEach(function (q) { if (q.type === 'prepost') head.push(q.id + ' 課前', q.id + ' 課後'); else head.push(q.id + ' ' + q.text); });
      var lines = [head.map(csvCell).join(',')];
      d.responses.forEach(function (r) {
        var g = regs[r.reg_id] || {}, a = r.answers || {};
        var row = (hideNames ? [] : [g.emp_id || '', g.name || '']).concat([r.submitted_at]);
        qs.forEach(function (q) { var v = a[q.id]; if (q.type === 'prepost') row.push(v ? v.pre : '', v ? v.post : ''); else row.push(v === undefined || v === null ? '' : v); });
        lines.push(row.map(csvCell).join(','));
      });
      return { filename: s.course_id + '_' + s.session_id + '_課後問卷全部回覆.csv', csv: '﻿' + lines.join('\r\n') + '\r\n' };
    });
  };
  API.api_exportComments = function (t, sid) {
    return API.api_surveyStats(t, sid).then(function (st) {
      var lines = [['題目', '意見', '標籤'].map(csvCell).join(',')];
      st.versions.forEach(function (v) { v.comments.forEach(function (c) { lines.push([c.question_text, c.text, c.tags.join('、')].map(csvCell).join(',')); }); });
      return { filename: st.session_id + '_課後意見.csv', csv: '﻿' + lines.join('\r\n') + '\r\n' };
    });
  };

  /* ---------- 寄信設定（院內 365 信箱） ---------- */
  function mailSettings() {
    return Promise.all([rpc('admin_mail_overview'), rpc('admin_mail_log', { p: { limit: 300 } })]).then(function (r) {
      var o = r[0] || {}, log = r[1] || [], today = tpStr(new Date().toISOString()).slice(0, 10), since = Date.now() - 14 * 86400000;
      var groups = {}, up = {}, nextAt = '';
      log.forEach(function (q) {
        var at = q.sent_at || q.created_at, key = tpStr(at).slice(0, 13) + '|' + q.course_id + '|' + q.kind;
        if (q.status === 'sent' && new Date(at).getTime() >= since) {
          var g = groups[key] || (groups[key] = { at: tpStr(at), course_id: q.course_id, title: q.course_title || '', type: q.kind, ms: 0, gmail: 0, fallback: 0 });
          g.ms++;
        }
        if (q.status === 'queued' || q.status === 'sending') {
          var u = up[q.course_id + '|' + q.kind] || (up[q.course_id + '|' + q.kind] = { at: tpStr(q.next_at || q.created_at), course_id: q.course_id, title: q.course_title || '', type: q.kind, n: 0 });
          u.n++;
          if (!nextAt || tpStr(q.next_at || q.created_at) < nextAt) nextAt = tpStr(q.next_at || q.created_at);
        }
      });
      var recent = Object.keys(groups).map(function (k) { return groups[k]; }).sort(function (a, b) { return a.at < b.at ? 1 : -1; }).slice(0, 6);
      var upcoming = Object.keys(up).map(function (k) { return up[k]; }).sort(function (a, b) { return a.at < b.at ? -1 : 1; }).slice(0, 6);
      return {
        configured: true, linked: !!o.linked, sender: o.sender || '', sender_name: o.sender_name || '', linked_at: tpStr(o.linked_at),
        provider: o.enabled ? 'ms365' : 'paused', enabled: !!o.enabled, want: o.enabled ? 'ms365' : 'paused', gmail_left: 0,
        token_error: o.token_error || '', test_sent_at: tpStr(o.test_sent_at), held: Number(o.held) || 0,
        remind_d3: o.remind_d3 !== false, remind_d1: o.remind_d1 !== false,
        activity: { today_sent: Number(o.sent_today) || 0, queued: Number(o.queued) || 0, next_at: nextAt, today_fallback: 0, failed: Number(o.failed) || 0,
          upcoming: upcoming, recent: recent },
        today: today, log: log,
      };
    });
  }
  API.api_mailSettings = function () { return mailSettings(); };
  API.api_msAuthUrl = function () { return mailFn({ action: 'auth_start' }).then(function (d) { return { url: d.url }; }); };
  API.api_msTest = function () {
    return mailFn({ action: 'test', kind: 'reg_ok', name: '' }).then(function (d) {
      if (d.ok === false) throw err('MAIL', d.message || '測試信寄送失敗');
      return { to: d.to || '' };
    });
  };
  API.api_msUnlink = function () { return rpc('admin_mail_unlink').then(mailSettings); };
  API.api_setMailProvider = function (t, v) { return rpc('admin_mail_enable', { p_on: v === 'ms365' }).then(mailSettings); };
  API.api_mailRemind = function (t, d3, d1) { return rpc('admin_mail_settings_set', { p: { remind_d3: !!d3, remind_d1: !!d1 } }).then(mailSettings); };

  /* ---------- 公告信與變更紀錄（新功能） ---------- */
  API.api_sendNotice = function (t, id, subject, body, wait) {
    return rpc('admin_send_notice', { p_course: id, p_subject: subject, p_body: body, p_include_wait: !!wait });
  };
  API.api_courseAudit = function (t, id) { return rpc('admin_course_audit', { p_course: id }); };
  API.api_regStats = function () { return rpc('admin_dashboard'); };
})();
