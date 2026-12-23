// 舊系統版面移植：把舊頁面呼叫的 google.script.run.pub_xxx(...) 轉給新平台（Supabase 資料庫與後台函式），
// 並把回傳資料整理成舊頁面原本的格式。舊頁面（index／register／my）的畫面與互動程式不需要改。
(function () {
  'use strict';
  var CFG = window.APP_CONFIG || {};
  var CAT = window.WCP_CATALOG || { CERT_CATALOG: {}, COURSE_TYPES: [] };

  /* ---------- 連線 ---------- */
  function err(code, message, details) { return { ok: false, code: code || 'INTERNAL', message: message || '系統發生錯誤，請稍後再試', details: details || [] }; }
  function rpc(fn, args) {
    return fetch(CFG.url + '/rest/v1/rpc/' + fn, {
      method: 'POST', headers: { apikey: CFG.key, Authorization: 'Bearer ' + CFG.key, 'Content-Type': 'application/json' },
      body: JSON.stringify(args || {}),
    }).then(function (r) {
      return r.json().catch(function () { return null; }).then(function (d) {
        if (!r.ok) throw err('NETWORK', (d && d.message) || '連線失敗，請稍後再試');
        return d;
      });
    });
  }
  function learner(action, body) {
    body = Object.assign({ action: action }, body || {});
    return fetch(CFG.url + '/functions/v1/learner', {
      method: 'POST', headers: { apikey: CFG.key, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (d && d.ok === false) {
          var e = err(d.code, d.message, d.details || (d.message ? [d.message] : []));
          if (d.code === 'UNAUTHORIZED' || d.code === 'TOKEN') e.code = 'UNAUTHENTICATED';
          throw e;
        }
        if (!r.ok) throw err('NETWORK', '連線失敗，請稍後再試');
        return d;
      });
    });
  }

  /* ---------- 時間與格式（一律台灣時間） ---------- */
  function p2(n) { return ('0' + n).slice(-2); }
  function tpStr(iso) { // timestamptz → 'YYYY-MM-DD HH:mm'
    if (!iso) return '';
    var d = new Date(iso); if (isNaN(d)) return String(iso);
    var t = new Date(d.getTime() + 8 * 3600000);
    return t.getUTCFullYear() + '-' + p2(t.getUTCMonth() + 1) + '-' + p2(t.getUTCDate()) + ' ' + p2(t.getUTCHours()) + ':' + p2(t.getUTCMinutes());
  }
  function nowStr() { return tpStr(new Date().toISOString()); }
  function plusDays(s, days) {
    var m = s.match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})/);
    var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) + days * 86400000);
    return d.getUTCFullYear() + '-' + p2(d.getUTCMonth() + 1) + '-' + p2(d.getUTCDate()) + ' ' + p2(d.getUTCHours()) + ':' + p2(d.getUTCMinutes());
  }
  function at(d, t) { return d ? d + ' ' + (t || '00:00') : ''; }
  function rocYear(ymd) { var y = Number(String(ymd || '').slice(0, 4)); return y > 1911 ? y - 1911 : 0; }
  function addDays(ymd, n) { var d = new Date(ymd + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function num(v) { var n = Number(v); return isFinite(n) ? n : 0; }
  // 認證項目可複選（以「、」分隔）：時數平均分配，取到小數一位，最後一項補足差額（總數不變）
  function certSplit(item, hours) {
    var items = String(item || '').split('、').map(function (x) { return x.trim(); }).filter(String);
    if (items.length <= 1) return [{ item: items[0] || '', hours: num(hours) }];
    var t = Math.round(num(hours) * 10), b = Math.floor(t / items.length);
    return items.map(function (it, i) { return { item: it, hours: (i === items.length - 1 ? t - b * (items.length - 1) : b) / 10 }; });
  }
  window.wcpCertSplit = certSplit;
  var MODE_TEXT = { onsite: '實體課程', online: '線上直播', async: '線上自學', hybrid: '混合課程' };
  function typeText(c) {
    var t = (CAT.COURSE_TYPES || []).filter(function (x) { return x[0] === c.course_type; })[0];
    return t ? t[1] : (MODE_TEXT[c.mode] || '課程');
  }
  function certText(cat, item, hours) {
    var C = CAT.CERT_CATALOG[cat], h = Number(hours) > 0 ? ' ' + Number(hours) + ' 小時' : '';
    if (!item) return '';
    return C ? C.label + h + '－' + item : item + h;
  }
  function lecText(c) {
    return (c.lecturers || []).map(function (l) { return [l.name, l.title].filter(Boolean).join(' '); }).join('、');
  }
  function page(p, q) { return window.wcpPageUrl ? window.wcpPageUrl(p, q) : '?page=' + p; }

  /* ---------- 課程清單（快取 10 秒，課程頁與我的學習專區共用） ---------- */
  var oc = null, ocAt = 0;
  function openCourses(fresh) {
    if (!fresh && oc && Date.now() - ocAt < 10000) return Promise.resolve(oc);
    // 測試課程不出現在課程列表（直接用連結仍可開啟，給學員視角預覽用）
    return Promise.all([rpc('open_courses'), rpc('wcp_test_courses').catch(function () { return []; })]).then(function (v) {
      var t = Array.isArray(v[1]) ? v[1] : [], list = Array.isArray(v[0]) ? v[0] : [];
      oc = list; oc.testIds = t; ocAt = Date.now(); return oc;
    });
  }
  function byId(list) { var m = {}; list.forEach(function (c) { m[c.course_id] = c; }); return m; }
  function sortedSessions(c) { return (c.sessions || []).slice().sort(function (a, b) { return num(a.seq) - num(b.seq); }); }

  var API = {};
  API.pub_captcha = function () { return learner('captcha').then(function (r) { return { id: r.id, svg: r.svg }; }); };
  API.pub_login = function (empId, name, email, capId, capAnswer, pin) {
    return learner('login', { emp_id: empId, name: name, email: email, cap_id: capId, cap_answer: capAnswer, pin: pin || '' }).then(function (r) {
      return { emp_id: r.emp_id, name: r.name, email: r.email || '', unit: r.unit || '', title: r.title || '', job: r.job || '', verified: !!r.verified, token: r.token };
    });
  };
  // 信件按鈕的一鍵登入（3 天內有效）：換回身分與學員權杖
  API.pub_tokenMe = function (t) {
    return learner('link', { k: t }).then(function (r) {
      return { emp_id: r.emp_id, name: r.name, email: r.email || '', token: r.token, unit: r.unit || '', title: r.title || '', job: r.job || '', verified: !!r.verified };
    });
  };
  API.pub_openCourses = function () {
    return openCourses(true).then(function (list) {
      return list.filter(function (c) { return c.status === 'open' && (list.testIds || []).indexOf(c.course_id) < 0; }).map(function (c) {
        var ss = sortedSessions(c), dates = ss.map(function (s) { return s.date || ''; }).filter(String).sort();
        return {
          course_id: c.course_id, host: c.host || '師培中心', title: c.title, first_date: dates[0] || '', last_date: dates[dates.length - 1] || '',
          sessions: ss.map(function (s) { return { date: s.date || '', start_time: s.start_time || '', end_time: s.end_time || '' }; }),
          venue: c.venue || '', mode: c.mode, course_type: c.course_type, seats_left: c.seats_left, capacity: num(c.capacity),
          waitlist_on: !!c.waitlist_on, window: c.window, reg_open_at: tpStr(c.reg_open_at), reg_close_at: tpStr(c.reg_close_at),
          register_url: page('register', { cid: c.course_id }),
          // 新平台加的欄位（找課篩選用）
          lecturers: c.lecturers || [], cert_item: c.cert_item || '', description: c.description || '',
        };
      }).sort(function (a, b) { return a.first_date < b.first_date ? -1 : a.first_date > b.first_date ? 1 : 0; });
    });
  };
  API.pub_courseInfo = function (courseId) {
    return openCourses(true).then(function (list) {
      var c = byId(list)[String(courseId || '')];
      if (!c) throw err('NOT_FOUND', '找不到課程');
      var ss = sortedSessions(c), lt = lecText(c);
      return {
        course: {
          course_id: c.course_id, host: c.host || '師培中心', title: c.title, description: c.description || '', mode: c.mode, venue: c.venue || '',
          capacity: num(c.capacity), seats_left: c.seats_left, waitlist_on: !!c.waitlist_on,
          reg_open_at: tpStr(c.reg_open_at), reg_close_at: tpStr(c.reg_close_at),
          audience_rule: { job_categories: (c.allow_lists && c.allow_lists.length ? ['限' + c.allow_lists.join('、') + '（認證效期內）'] : [])
              .concat(c.quota ? ['醫師 ' + c.quota.doctor.cap + ' 名', '醫事人員 ' + c.quota.medical.cap + ' 名'] : [])
              .concat(c.exclude_lists && c.exclude_lists.length ? [c.exclude_lists.join('、') + '除外'] : []), units: [] },
          quota: c.quota || null,
          cert_text: certText(c.cert_category, c.cert_item, c.cert_hours != null && c.cert_hours !== '' ? c.cert_hours
            : ss.reduce(function (t, s) { return t + num(s.hours); }, 0)),
          lecturers: c.lecturers || [], // 新平台：講師簡介
        },
        sessions: ss.map(function (s) {
          return { session_id: s.session_id, seq: s.seq, title: s.title || '', date: s.date || '', start_time: s.start_time || '', end_time: s.end_time || '',
            hours: s.hours, venue: s.venue || c.venue || '', lecturers: lt };
        }),
        window: c.window,
        job_categories: ['醫師', '護理', '醫事職類（含醫技、藥師、治療師等）', '行政', '其他'],
      };
    });
  };
  function myToken() { try { return (JSON.parse(localStorage.getItem('wcp_me') || '{}') || {}).ltoken || ''; } catch (e) { return ''; } }
  API.pub_register = function (input) {
    input = input || {};
    return learner('register', { token: myToken(), course_id: input.course_id, email: input.email, alt_email: input.alt_email || '',
      unit: input.unit || '', job: input.job_category || '', needs: input.needs || '', session_ids: input.session_ids || null }).then(function (r) {
      return { reg_id: r.reg_id, status: r.status, waitlist_no: r.waitlist_no || '' };
    });
  };
  // 報名頁：查自己在這門課有沒有報名（已報名／候補／待審核），有的話不再顯示報名表
  API.pub_myReg = function (courseId) {
    var t = myToken(); if (!t) return Promise.resolve(null);
    return learner('mine', { token: t }).then(function (r) {
      return (r.list || []).filter(function (x) { return x.course_id === courseId && x.status !== 'cancelled'; })[0] || null;
    });
  };
  // 有分組演練的課：我的分組與動線連結
  API.pub_osceMine = function () { var t = myToken(); if (!t) return Promise.resolve([]); return learner('osce', { token: t }).then(function (r) { return r.list || []; }); };
  // 報名受阻時通知承辦人
  API.pub_inquiryCtx = function (courseId) { return learner('inquiry_ctx', { token: myToken(), course_id: courseId }); };
  API.pub_inquirySend = function (courseId, kind, message, email) {
    return learner('inquiry', { token: myToken(), course_id: courseId, kind: kind, message: message, email: email });
  };
  API.pub_cancelMine = function (token, regId, reason) { return learner('cancel', { token: token, reg_id: regId, reason: reason || '' }); };
  API.pub_cancelReq = function (token, regId, kind, message) { return learner('cancel_req', { token: token, reg_id: regId, kind: kind, message: message }); };
  API.pub_cancelReqWithdraw = function (token, reqId) { return learner('cancel_req_withdraw', { token: token, req_id: reqId }); };
  API.pub_setAltEmail = function (token, email) {
    return learner('alt_email', { token: token, email: email }).then(function (r) { return { alt_email: r.alt_email, updated: r.updated }; });
  };

  /* ---------- 我的學習專區（舊系統 LearnerService.dashboard 的新平台版：出席、問卷、課前確認單之後轉換） ---------- */
  API.pub_dashboard = function (token) {
    return Promise.all([learner('mine', { token: token }), openCourses(), learner('me', { token: token })]).then(function (res) {
      var regs = res[0].list || [], cmap = byId(res[1]), who = res[2] || {};
      var me = {}; try { me = JSON.parse(localStorage.getItem('wcp_me') || '{}') || {}; } catch (e) { /* 忽略 */ }
      var now = nowStr(), today = now.slice(0, 10), thisYear = rocYear(today);
      var cards = [], tasks = [], upcoming = [], records = [], earnedYear = 0, pendingYear = 0, byItem = {};
      regs.forEach(function (r) {
        var cc = cmap[r.course_id] || {};
        var c = { course_id: r.course_id, title: r.title, course_type: r.course_type, mode: r.mode, venue: r.venue || cc.venue || '',
          cert_category: r.cert_category || cc.cert_category || '', cert_item: r.cert_item || '', cert_hours: r.cert_hours };
        var ss = (r.sessions || []).slice().sort(function (a, b) { return (a.date || '') < (b.date || '') ? -1 : 1; });
        var first = ss.length ? at(ss[0].date, ss[0].start_time) : '';
        var last = ss.length ? at(ss[ss.length - 1].date, ss[ss.length - 1].end_time || '23:59') : '';
        var registered = r.status === 'registered';
        var sessions = ss.map(function (s) {
          var end = at(s.date, s.end_time || '23:59');
          if ((registered || r.status === 'waitlisted' || r.status === 'pending') && end > now) {
            upcoming.push({ course_id: c.course_id, title: c.title, session_title: s.title || '', date: s.date || '', start_time: s.start_time || '',
              end_time: s.end_time || '', venue: s.venue || c.venue, status: r.status, waitlist_no: r.waitlist_no,
              remind_days: r.remind_days || [], mail_sent_at: r.mail_sent_at || '' });
          }
          return { session_id: s.session_id, title: s.title || '', date: s.date || '', start_time: s.start_time || '', end_time: s.end_time || '', venue: s.venue || c.venue,
            hours: num(s.hours), check_in: s.check_in || '', check_out: s.check_out || '', minutes: s.minutes === '' || s.minutes == null ? '' : num(s.minutes),
            qualified: !!s.qualified, checked: !!s.check_in, att_final: !!s.att_final, survey_done: !!s.survey_done,
            survey_open: s.survey_open || '', survey_due: s.survey_due || '' };
        });
        // 時數：出席達 80% 且填完該單元問卷才核給；達 80% 但問卷未填 → 待認證
        var plannedH = ss.reduce(function (sum, s) { return sum + num(s.hours); }, 0);
        var factor = num(c.cert_hours) > 0 && plannedH > 0 ? num(c.cert_hours) / plannedH : 1;
        var earned = 0, pend = 0, svTask = null;
        if (registered) sessions.forEach(function (x) {
          var open = x.checked && !x.survey_done && (!x.survey_open || now >= x.survey_open) && (!x.survey_due || now < x.survey_due);
          if (x.qualified && x.survey_done) earned += x.hours * factor;
          else if (x.qualified && open) pend += x.hours * factor;
          if (open) {
            var t = { kind: 'survey', course_id: c.course_id, title: c.title + (ss.length > 1 ? '（' + (x.title || '第 ' + (sessions.indexOf(x) + 1) + ' 單元') + '）' : ''),
              url: page('survey', { session: x.session_id }), due: x.survey_due, soon: !!x.survey_due && x.survey_due.slice(0, 10) <= addDays(today, 2) };
            tasks.push(t); if (!svTask) svTask = t;
          }
        });
        earned = Math.round(earned * 10) / 10; pend = Math.round(pend * 10) / 10;
        // 課前確認單：正取、需要填、第一單元開始前
        var preUrl = page('preconfirm', { cid: c.course_id }), preOpen = registered && !!r.pre_needed && (!first || now < first);
        // 期限：承辦人在出席確認設定的回覆期限（沒設時用開課時間）；過了期限仍可回覆，標成逾期
        var preDue = r.pre_due || first || '';
        if (preOpen && !r.pre) tasks.push({ kind: 'preconfirm', course_id: c.course_id, title: c.title, url: preUrl, due: preDue, set: !!r.pre_due,
          over: !!preDue && now >= preDue, soon: !!preDue && preDue.slice(0, 10) <= addDays(today, 3) });
        var lastDate = ss.length ? ss[ss.length - 1].date || '' : '';
        var stage;
        if (r.status === 'cancelled') stage = 'cancelled';
        else if (r.status === 'waitlisted') stage = 'waitlist';
        else if (r.status === 'pending') stage = 'pending';
        else if (!first || now < first) stage = 'registered';
        else if (now < last) stage = ss.some(function (s) { return s.date === today; }) ? 'today' : 'ongoing';
        else stage = svTask ? 'after' : earned > 0 ? 'done' : 'not_ok';
        if (registered && earned > 0 && rocYear(lastDate) === thisYear) earnedYear += earned;
        if (registered && pend > 0 && rocYear(lastDate) === thisYear) pendingYear += pend;
        if (registered && earned > 0) records.push({ course_id: c.course_id, title: c.title, cert_item: c.cert_item, date: lastDate, hours: earned, year: rocYear(lastDate) });
        if (registered && (earned > 0 || pend > 0)) {
          var pe = certSplit(c.cert_item, pend);
          certSplit(c.cert_item, earned).forEach(function (x, i) {
            (byItem[c.cert_category + '|' + x.item] = byItem[c.cert_category + '|' + x.item] || []).push({ earned: x.hours, pending: pe[i].hours, date: lastDate, title: c.title });
          });
        }
        var planned = ss.reduce(function (sum, s) { return sum + num(s.hours); }, 0);
        var C = CAT.CERT_CATALOG[c.cert_category];
        cards.push({
          reg_id: r.reg_id, course_id: c.course_id, title: c.title, type_text: typeText(c), status: r.status, stage: stage,
          waitlist_no: r.waitlist_no, waitlist_ahead: r.status === 'waitlisted' ? Math.max(0, num(r.waitlist_no) - 1) : 0,
          cert_item: c.cert_item, cert_label: c.cert_item ? (C ? C.label + '．' : '') + c.cert_item : '',
          hours: num(c.cert_hours) || planned, earned: earned, pending: pend, first: first, last: last, sessions: sessions,
          preconfirm: preOpen ? { url: preUrl } : null,
          pre_reply: r.pre ? { attend: !!r.pre.attend, at: r.pre.at, url: preUrl } : null,
          survey: svTask ? { url: svTask.url, due: svTask.due } : null,
          course_url: page('register', { cid: c.course_id }),
          // 取消規則：一般課程型開課前都可自行取消；工作坊型過了期限（前一個工作日 17:00）正取改為「申請取消」
          can_cancel: r.status !== 'cancelled' && !(first && now >= first) &&
            !(r.status === 'registered' && r.cancel_mode === 'workshop' && r.cancel_deadline && now >= r.cancel_deadline),
          can_request: r.status === 'registered' && r.cancel_mode === 'workshop' && !!r.cancel_deadline && now >= r.cancel_deadline && !(last && now >= last),
          cancel_mode: r.cancel_mode || 'general', cancel_deadline: r.cancel_deadline || '', cancel_req: r.cancel_req || null,
          cancel_reason: r.cancel_reason || '', cancelled_at: r.cancelled_at || '',
          reopen: r.status === 'cancelled' && cc.status === 'open' && cc.window === 'open' ? (num(cc.seats_left) > 0 ? 'seat' : cc.waitlist_on ? 'wait' : 'full') : '',
          attended: sessions.some(function (x) { return x.checked; }),
          remind_days: r.remind_days || [], mail_sent_at: r.mail_sent_at || '', created_at: r.created_at,
        });
      });
      upcoming.sort(function (a, b) { var x = a.date + a.start_time, y = b.date + b.start_time; return x < y ? -1 : x > y ? 1 : 0; });
      var ORDER = { today: 0, prep: 1, after: 2, ongoing: 3, registered: 4, pending: 5, waitlist: 6, done: 7, not_ok: 8, cancelled: 9 };
      cards.sort(function (a, b) {
        var d = ORDER[a.stage] - ORDER[b.stage]; if (d) return d;
        var x = a.first || '9999', y = b.first || '9999', past = ORDER[a.stage] >= ORDER.done;
        return x === y ? 0 : (x < y) !== past ? -1 : 1;
      });
      var breakdown = Object.keys(CAT.CERT_CATALOG).map(function (cat) {
        var C = CAT.CERT_CATALOG[cat];
        return { key: cat, label: C.label, earned: 0, pending: 0, groups: C.groups.map(function (g) {
          return { name: g.name, earned: 0, items: g.items.map(function (it) { return { name: it, earned: 0, pending: 0, courses: [] }; }) };
        }) };
      });
      var other = { key: 'other', label: '其他', earned: 0, pending: 0, groups: [{ name: '', earned: 0, items: [] }] };
      breakdown.push(other);
      var r1 = function (v) { return Math.round(v * 10) / 10; };
      Object.keys(byItem).forEach(function (k) {
        var cat = k.split('|')[0], item = k.slice(cat.length + 1), B = breakdown.filter(function (b) { return b.key === cat; })[0], hit = null, grp = null;
        if (B && B !== other) B.groups.forEach(function (g) { g.items.forEach(function (it) { if (!hit && (it.name === item || (g.name && g.name + '－' + it.name === item))) { hit = it; grp = g; } }); });
        if (!hit) { B = other; grp = other.groups[0]; hit = grp.items.filter(function (it) { return it.name === (item || '未分類'); })[0];
          if (!hit) { hit = { name: item || '未分類', earned: 0, pending: 0, courses: [] }; grp.items.push(hit); } }
        byItem[k].forEach(function (x) {
          if (rocYear(x.date) !== thisYear) return;
          hit.earned = r1(hit.earned + x.earned); hit.pending = r1(hit.pending + x.pending); grp.earned = r1(grp.earned + x.earned);
          B.earned = r1(B.earned + x.earned); B.pending = r1(B.pending + x.pending);
          if (x.earned) hit.courses.push({ date: x.date, title: x.title });
        });
      });
      records.sort(function (a, b) { return a.date < b.date ? 1 : -1; });
      var regsUp = {};
      upcoming.forEach(function (u) { if (u.status === 'registered') regsUp[u.course_id] = true; });
      var nextUp = upcoming.filter(function (u) { return u.status === 'registered'; })[0] || null;
      var latest = regs.slice().sort(function (a, b) { return String(a.created_at) < String(b.created_at) ? 1 : -1; })[0] || {};
      return {
        profile: { emp_id: who.emp_id || me.emp_id, name: me.name || who.name, unit: me.unit || '', title: me.title || '', email: me.email || '', alt_email: latest.alt_email || '' },
        year: thisYear, now: now,
        stats: { earned: Math.round(earnedYear * 10) / 10, pending: Math.round(pendingYear * 10) / 10, upcoming: Object.keys(regsUp).length,
          next: nextUp, tasks: tasks.length, soon: 0 },
        tasks: tasks, upcoming: upcoming, courses: cards, records: records, breakdown: breakdown,
      };
    });
  };
  // 當天課程（我的學習專區點開某一天）：講師由課程資料帶入；講義、簽到、問卷之後轉換
  API.pub_coursePage = function (courseId, empId, name) {
    var mats = empId ? rpc('course_materials', { p_course: courseId, p_emp: empId, p_name: name || '' }).then(function (r) { return (r && r.materials) || []; }, function () { return []; }) : Promise.resolve([]);
    return Promise.all([openCourses(), mats]).then(function (res) {
      var list = res[0], ms = res[1];
      var c = byId(list)[courseId];
      if (!c) throw err('NOT_FOUND', '找不到課程');
      return { sessions: sortedSessions(c).map(function (s) {
        return { session_id: s.session_id, seq: s.seq, title: s.title, date: s.date, start_time: s.start_time, end_time: s.end_time, hours: num(s.hours),
          lecturers: (c.lecturers || []).map(function (l) { return { name: l.name, title: l.title || '', unit: '' }; }),
          venue: s.venue || c.venue || '', online_url: '', recording_url: '', phase: 'before',
          materials: ms.filter(function (m) { return m.session_id === s.session_id; }).map(function (m) { return { title: m.title, kind: m.kind, file_url: matUrl(m), visible_phase: m.visible_phase }; }),
          survey: { url: '', done: false }, attendance: null };
      }) };
    });
  };

  /* ---------- 掃碼簽到、簽退、現場報名（QR 權杖保護，不需登入） ---------- */
  function ckResult(r) {
    if (!r || r.ok === false) throw err((r && r.code) || 'ERROR', (r && r.message) || '簽到失敗，請洽承辦人', r && r.details);
    return r;
  }
  API.pub_checkin = function (s, m, t, empId, name, pin) {
    return rpc('checkin_scan', { p_session: s, p_mode: m, p_tok: t, p_emp: empId, p_name: name, p_pin: pin || '' }).then(ckResult).then(function (r) {
      // 有分組演練的課（例：臨床教練工作坊）：簽到畫面直接顯示 OSCE 組別與「我的分組與動線」，稍後自動開啟
      if (m === 'out' || !r || r.result !== 'checked_in' && r.result !== 'already') return r;
      return rpc('wcp_osce_by_checkin', { p_session: s, p_tok: t, p_emp: empId, p_name: name, p_pin: pin || '' }).then(function (o) {
        if (o && o.ok && o.key) r.osce = { key: o.key, g: o.g || null };
        return r;
      }, function () { return r; });
    });
  };
  API.pub_walkin = function (s, m, t, input) {
    return rpc('checkin_walkin', { p_session: s, p_mode: m, p_tok: t, p: input || {} }).then(ckResult);
  };

  /* ---------- 課後問卷（員工代號＋姓名，需有這個單元的簽到紀錄） ---------- */
  API.pub_surveyForm = function (s, empId, name) {
    return rpc('survey_form', { p_session: s, p_emp: empId, p_name: name }).then(ckResult);
  };
  API.pub_submitSurvey = function (s, empId, name, answers) {
    return rpc('survey_submit', { p_session: s, p_emp: empId, p_name: name, p_answers: answers || {} }).then(ckResult);
  };

  /* ---------- 互動白板：投影／控制（白板券或承辦人登入）、學員手機 ---------- */
  function boardRpc(fn, auth, args) {
    args = Object.assign({ p_ticket: (auth && auth.ticket) || null }, args);
    if (!(auth && auth.ticket)) {
      if (!window.WCP_ADMIN) return Promise.reject(err('UNAUTHENTICATED', '請先登入'));
      return window.WCP_ADMIN.rpc(fn, args);
    }
    return rpc(fn, args);
  }
  API.board_ticket = function (auth, s) { return rpc('board_ticket', { p_session: s, p_key: (auth && auth.key) || '' }).then(okResult); };
  API.board_list = function (auth, s) { return boardRpc('board_list', auth, { p_session: s }); };
  API.board_state = function (auth, s, since) { return boardRpc('board_state', auth, { p_session: s, p_since: since || '' }); };
  API.board_create = function (auth, s, input) { return boardRpc('board_create', auth, { p_session: s, p: input || {} }); };
  API.board_start = function (auth, id) { return boardRpc('board_set', auth, { p_activity: id, p_status: 'live' }); };
  API.board_close = function (auth, id) { return boardRpc('board_set', auth, { p_activity: id, p_status: 'closed' }); };
  API.board_hide = function (auth, id, v) { return boardRpc('board_flag', auth, { p_resp: id, p_field: 'hidden', p_value: !!v }); };
  API.board_pick = function (auth, id, v) { return boardRpc('board_flag', auth, { p_resp: id, p_field: 'picked', p_value: !!v }); };
  API.pub_joinState = function (s, empId, name, since) {
    return rpc('board_join', { p_session: s, p_emp: empId, p_name: name, p_since: since || '' }).then(function (r) {
      if (!r || r.ok === false) throw err((r && r.code) || 'ERROR', (r && r.message) || '連線失敗，請稍後再試');
      return r;
    });
  };
  API.pub_respond = function (s, empId, name, input) {
    return rpc('board_respond', { p_session: s, p_emp: empId, p_name: name, p: input || {} }).then(function (r) {
      if (!r || r.ok === false) throw err((r && r.code) || 'ERROR', (r && r.message) || '送出失敗，請稍後再試');
      return r;
    });
  };

  /* ---------- 學員課前確認單（員工代號＋姓名，需為正取） ---------- */
  API.pub_preconfirmForm = function (c, empId, name) {
    return rpc('pre_form', { p_course: c, p_emp: empId, p_name: name }).then(function (r) {
      if (!r || r.ok === false) throw err((r && r.code) || 'ERROR', (r && r.message) || '發生錯誤，請洽承辦人', r && r.details);
      return r;
    });
  };
  API.pub_submitPreconfirm = function (c, empId, name, input) {
    return rpc('pre_submit', { p_course: c, p_emp: empId, p_name: name, p: input || {} }).then(function (r) {
      if (!r || r.ok === false) throw err((r && r.code) || 'ERROR', (r && r.message) || '送出失敗，請稍後再試', r && r.details);
      return r;
    });
  };

  /* ---------- 講師專區（專屬連結的金鑰驗證，不需登入） ---------- */
  function okResult(r) { if (!r || r.ok === false) throw err((r && r.code) || 'ERROR', (r && r.message) || '發生錯誤，請洽承辦人', r && r.details); return r; }
  // 講義的檔案網址：存在 Storage 的用公開網址
  function matUrl(m) { return m.storage_path ? CFG.url + '/storage/v1/object/public/materials/' + m.storage_path.split('/').map(encodeURIComponent).join('/') : m.file_url; }
  window.wcpMatUrl = matUrl;
  // 上傳一個檔案到 Storage（路徑 t/<上傳碼>/<亂數>.<副檔名>；檔名保留在講義名稱）
  function uploadFile(ticket, input, bearer) {
    var ext = (String(input.file_name || '').match(/\.([A-Za-z0-9]{1,8})$/) || [, 'bin'])[1].toLowerCase();
    var path = 't/' + ticket + '/' + Math.random().toString(36).slice(2, 10) + '.' + ext;
    var bin = atob(input.base64 || ''), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return fetch(CFG.url + '/storage/v1/object/materials/' + path, {
      method: 'POST', headers: { apikey: CFG.key, Authorization: 'Bearer ' + (bearer || CFG.key), 'Content-Type': input.mime || 'application/octet-stream', 'x-upsert': 'false', 'cache-control': '3600' },
      body: new Blob([bytes], { type: input.mime || 'application/octet-stream' }),
    }).then(function (r) {
      if (r.ok) return path;
      return r.json().catch(function () { return {}; }).then(function (d) {
        throw err('UPLOAD', /size|large|exceed/i.test((d && (d.message || d.error)) || '') ? '檔案超過 50 MB，請改貼雲端連結' : '檔案上傳失敗，請稍後再試或改貼雲端連結');
      });
    });
  }
  window.wcpUploadMaterial = uploadFile;
  function matInput(input, path) {
    return { session_id: input.session_id, title: input.title, visible_phase: input.visible_phase, kind: input.kind, url: input.url || '', storage_path: path || '' };
  }
  API.lec_open = function (c, k) {
    return rpc('lec_open', { p_course: c, p_key: k }).then(okResult).then(function (r) {
      r.materials.forEach(function (m) { m.file_url = matUrl(m); });
      return r;
    });
  };
  API.lec_submitPrep = function (c, k, ans) { return rpc('lec_submit_prep', { p_course: c, p_key: k, p_answers: ans || {} }).then(okResult); };
  API.lec_submitReply = function (c, k, text) { return rpc('lec_submit_reply', { p_course: c, p_key: k, p_text: text }).then(okResult); };
  API.lec_upload = function (c, k, input) {
    var go = function (path) { return rpc('lec_add_material', { p_course: c, p_key: k, p: matInput(input, path) }).then(okResult); };
    if (input.url) return go('');
    return rpc('lec_ticket', { p_course: c, p_key: k }).then(okResult).then(function (t) { return uploadFile(t.ticket, input); }).then(go);
  };
  API.lec_deleteMaterial = function (c, k, mid) { return rpc('lec_delete_material', { p_course: c, p_key: k, p_mid: mid }).then(okResult); };

  /* ---------- 模擬 google.script.run ---------- */
  function runner(ok, fail) {
    var target = {
      withSuccessHandler: function (f) { return runner(f, fail); },
      withFailureHandler: function (f) { return runner(ok, f); },
      withUserObject: function () { return runner(ok, fail); },
    };
    return new Proxy(target, {
      get: function (t, name) {
        if (name in t) return t[name];
        return function () {
          var args = Array.prototype.slice.call(arguments);
          var fn = API[name];
          var p = fn ? Promise.resolve().then(function () { return fn.apply(null, args); })
            : Promise.reject(err('NOT_READY', '這項功能正在轉換到新平台，暫時無法使用'));
          p.then(function (data) { if (ok) ok({ ok: true, data: data }); }, function (e) {
            if (e && e.ok === false) { if (ok) ok(e); }
            else if (fail) fail(e); else if (ok) ok(err('NETWORK', '連線失敗，請檢查網路後再試'));
          });
        };
      },
    });
  }
  window.google = window.google || {};
  window.google.script = { run: runner(null, null), url: null };
  window.WCP_API = API; // 新功能（即時名額等）直接用
  /* ---------- 身分證後四碼：承辦人開啟驗證時，登入與簽到表單多一欄（不記在手機上） ---------- */
  try { window.WCP_PIN_ON = localStorage.getItem('wcp_pin_on') === '1'; } catch (e) { window.WCP_PIN_ON = false; }
  function pinField() {
    return '<label class="f wcp-pin"><span>身分證後四碼</span><input type="password" name="pin" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="例如：1234">' +
      '<small class="muted" style="font-size:12px">保護您的報名資料；沒有身分證資料（院外、新進）請洽承辦人取得登入碼</small></label>';
  }
  function addPinFields() {
    if (!window.WCP_PIN_ON) return;
    ['login-form', 'who'].forEach(function (id) {
      var f = document.getElementById(id); if (!f || f.querySelector('input[name=pin]')) return;
      var at = f.querySelector('input[name=name]'); at = at && at.closest('label');
      if (at) at.insertAdjacentHTML('afterend', pinField());
    });
  }
  window.wcpAddPinFields = addPinFields;
  rpc('pub_settings', {}).then(function (r) {
    window.WCP_PIN_ON = !!(r && r.pin);
    try { localStorage.setItem('wcp_pin_on', window.WCP_PIN_ON ? '1' : '0'); } catch (e) { /* 不影響 */ }
    if (window.WCP_PIN_ON) addPinFields();
    else [].forEach.call(document.querySelectorAll('.wcp-pin'), function (x) { x.remove(); });
  }, function () { /* 讀不到設定就照上次的 */ });
  document.addEventListener('DOMContentLoaded', function () {
    var app = document.getElementById('app'); if (!app) return;
    new MutationObserver(addPinFields).observe(app, { childList: true, subtree: true });
    addPinFields();
  });

  // 可加到手機主畫面：只快取畫面，不快取報名資料
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () { /* 不影響使用 */ }); });
  }
})();
