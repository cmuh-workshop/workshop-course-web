// 語音轉文字（瀏覽器內建；只留文字，不存錄音）
// iPhone Safari 的連續辨識常常沒有結果，所以在 iPhone 改成「一句一句聽、聽完自動再開」，
// 並把每一段最後的暫存文字也收進來；任何錯誤都用看得懂的話告訴使用者。
(function () {
  'use strict';
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  var IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var KB = '改用鍵盤上的麥克風：\n1. 點上面的文字框\n2. 按鍵盤上的麥克風（iPhone 在右下角；Android 在右上角或空白鍵旁）\n3. 說完按「完成」\n已輸入的內容不會消失。';
  function fail(why) { return '目前無法使用網頁語音\n原因：' + why + '\n' + KB; }
  var MSG = {
    'not-allowed': fail('這個網頁沒有麥克風權限（請在瀏覽器允許使用麥克風）。'),
    'service-not-allowed': fail('這支手機沒有開啟「聽寫」，或正在用私密瀏覽（iPhone：設定 → 一般 → 鍵盤 → 啟用聽寫）。'),
    'audio-capture': fail('找不到麥克風，或麥克風正被其他 App 使用。'),
    'network': fail('網路不穩，語音辨識需要連線。'),
    'language-not-supported': fail('這個瀏覽器不支援中文語音辨識。')
  };
  window.WCPSpeech = {
    supported: !!SR,
    hint: KB,
    // o: { base: 原本的文字, onText(全文, 是否暫定), onStatus(訊息), onEnd(有沒有收到文字) }
    start: function (o) {
      if (!SR) { o.onStatus && o.onStatus(fail('這個瀏覽器不支援網頁語音（例如 LINE 內建瀏覽器）；請用 Safari 或 Chrome 開啟，或用鍵盤的麥克風。')); o.onEnd && o.onEnd(false); return null; }
      var n = 0, stopped = false, got = false, done = o.base || '', fatal = false, rec = null, t0 = Date.now(), sess = '', interim = '';
      var sep = function (s) { return s && !/[\s，。！？、\n]$/.test(s) ? s + '，' : s; };
      done = sep(done);
      function one() {
        rec = new SR(); rec.lang = 'zh-TW'; rec.interimResults = true; rec.continuous = !IOS; rec.maxAlternatives = 1;
        sess = ''; interim = ''; n++;
        rec.onresult = function (e) {
          var f = '', t = '';
          for (var i = 0; i < e.results.length; i++) { if (e.results[i].isFinal) f += e.results[i][0].transcript; else t += e.results[i][0].transcript; }
          sess = f; interim = t;
          if (f || t) { got = true; o.onStatus && o.onStatus('🎙 聽寫中…說完請按 ■'); }
          o.onText(done + f + t, !!t);
        };
        rec.onerror = function (e) {
          if (e.error === 'no-speech') { if (!got) o.onStatus && o.onStatus('沒有聽到聲音，請靠近手機說話。'); return; }
          if (e.error === 'aborted') return;
          fatal = true;
          // iPhone 有時不讓網頁自動接著聽：不是權限問題，只是這一段結束了
          if (n > 1 && /not-allowed/.test(e.error)) { o.onStatus && o.onStatus(got ? '' : '已停止聆聽，要繼續請再按麥克風按鈕。'); return; }
          o.onStatus && o.onStatus(MSG[e.error] || fail('語音辨識服務沒有回應（' + e.error + '）。'));
        };
        rec.onend = function () {
          // 這一段的文字（含 iPhone 沒標成定稿的暫存文字）收進來
          var seg = sess + interim; if (seg) { done = sep(done + seg); o.onText(done.replace(/，$/, ''), false); }
          sess = ''; interim = '';
          if (!stopped && !fatal && Date.now() - t0 < 10 * 60 * 1000) { try { one(); return; } catch (er) { /* 無法自動再開就結束 */ } }
          rec = null;
          if (!got && !fatal) o.onStatus && o.onStatus('沒有收到文字（可能太小聲或環境太吵）。可以再按一次麥克風按鈕，或' + KB);
          else if (got && !fatal) o.onStatus && o.onStatus('已轉成文字，可以直接修改。');
          o.onEnd && o.onEnd(got);
        };
        rec.start();
      }
      try { one(); o.onStatus && o.onStatus('🎙 請開始說話…說完請按 ■'); }
      catch (er) { o.onStatus && o.onStatus(fail('無法啟動語音辨識。')); o.onEnd && o.onEnd(false); return null; }
      return { stop: function () { stopped = true; try { rec && rec.stop(); } catch (er) { /* 略過 */ } } };
    }
  };
})();
