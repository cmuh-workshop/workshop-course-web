// 舊系統版面移植：把 legacy/html 的舊頁面樣板（原樣複製自 Apps Script 第 70 版）組成新平台的靜態網頁。
//   node tools/build-legacy.mjs   → web/index.html（課程報名首頁）、web/register.html（報名頁）、web/my.html（我的學習專區）、web/admin.html（承辦總控台）
// 舊頁面的程式不改；資料改由 web/legacy-api.js 轉給新平台，新功能放在 web/extras-*.js。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const SRC = path.join(ROOT, 'legacy', 'html');
const OUT = path.join(ROOT, 'web');
const read = (n) => fs.readFileSync(path.join(SRC, n + '.html'), 'utf8');

function resolve(html, depth = 0) {
  if (depth > 5) throw new Error('include 太深');
  return html.replace(/<\?!=\s*include\('html\/([\w-]+)'\)\s*\?>/g, (_, n) => resolve(read(n), depth + 1));
}
const HEAD = `<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#5c4a3a">
<meta name="description" content="中國醫藥大學附設醫院 教學部 師資培育中心：工作坊、面授與線上課程報名。">
<meta property="og:title" content="師資培育中心 課程報名">
<meta property="og:description" content="教學部 師資培育中心的工作坊、面授與線上課程，線上報名、即時名額、認證時數。">
<link rel="manifest" href="manifest.webmanifest"><link rel="icon" href="icon-192.png"><link rel="apple-touch-icon" href="apple-touch-icon.png">
<script src="config.js"></script><script src="preview.js"></script><script src="catalog.js"></script><script src="legacy-api.js"></script>`;

// 總控台：不需要分享預覽與加到主畫面；多載入總控台的轉接程式
const ADMIN_HEAD = `<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<link rel="icon" href="icon-192.png">
<script src="config.js"></script><script src="catalog.js"></script><script src="legacy-api.js"></script><script src="legacy-admin-api.js"></script>`;

const PAGES = [
  { src: 'home', out: 'index.html', title: '工作坊課程平台｜課程報名' },
  { src: 'register', out: 'register.html', title: '工作坊課程平台｜課程報名' },
  { src: 'my', out: 'my.html', title: '工作坊課程平台｜我的學習專區' },
  { src: 'admin', out: 'admin.html', title: '承辦總控台', admin: true },
  { src: 'checkin', out: 'checkin.html', title: '課程簽到' },
  { src: 'qr', out: 'qr.html', title: '投影簽到 QR', admin: true },
  { src: 'live', out: 'live.html', title: '當日看板', admin: true },
  { src: 'survey', out: 'survey.html', title: '課後問卷' },
  { src: 'lecturer', out: 'lecturer.html', title: '講師專區', noindex: true },
  { src: 'preconfirm', out: 'preconfirm.html', title: '課前確認單', noindex: true },
  { src: 'board', out: 'board.html', title: '互動白板', admin: true },
  { src: 'join', out: 'join.html', title: '互動白板｜學員', noindex: true },
];
for (const p of PAGES) {
  let h = resolve(read(p.src));
  h = h.replace(/<base target="_top">\s*/, '')
    .replace(/<meta name="viewport"[^>]*>\s*/g, '')
    .replace(/<meta charset="utf-8">/, `<meta charset="utf-8">\n<title>${p.title}</title>\n${p.admin ? ADMIN_HEAD : HEAD}`)
    .replace(/<html>/, '<html lang="zh-Hant">')
    .replace('</head>', p.noindex ? '<meta name="robots" content="noindex">\n</head>' : '</head>')
    .replace(/data-base="<\?= data\.base \?>"/g, 'data-base="index.html"')
    .replace(/data-c="<\?= data\.c \?>"/g, 'data-c=""')
    .replace(/data-(\w+)="<\?= data\.\w+ \?>"/g, 'data-$1=""')
    .replace(/(<div[^>]*id="app"[^>]*>(?:<div class="empty">[^<]*<\/div>)?<\/div>)/, '$1\n<script>window.wcpFillApp && window.wcpFillApp();</script>')
    .replace("app.getAttribute('data-c') || ''", "(new URLSearchParams(location.search).get('cid') || '')")
    .replace('<?!= JSON.stringify(CertCatalog.forClient()) ?>', 'window.WCP_CATALOG.forClient')
    .replace('<?!= JSON.stringify(COURSE_TYPES) ?>', 'window.WCP_CATALOG.COURSE_TYPES')
    // 互動白板 QR：學員加入網址要用完整網址
    .replace("function joinUrl() { return BASE + '?page=join&session=' + encodeURIComponent(S); }", "function joinUrl() { return new URL(window.wcpPageUrl('join', { session: S }), location.href).href; }");
  // 舊頁面的網址（?page=xxx）換成新平台的檔案
  h = h.replace('</head>', '<script src="wcp-pages.js"></script>\n</head>')
    .replace(/<body>/, '<body>\n<script>window.pageUrl = window.wcpPageUrl;</script>');
  // 頁面的新功能：extras-頁面.js，以及 extras-頁面-*.js（例：extras-admin-notify.js 通知中心），依檔名順序載入
  const extras = [`extras-${p.src}.js`].concat(fs.readdirSync(OUT).filter((f) => f.startsWith(`extras-${p.src}-`) && f.endsWith('.js')).sort())
    .filter((f) => fs.existsSync(path.join(OUT, f)));
  if (extras.length) h = h.replace(/<\/body>\s*<\/html>\s*$/, extras.map((f) => `<script src="${f}"></script>\n`).join('') + `</body>\n</html>\n`);
  // 程式檔加上版本號（內容雜湊）：更新後瀏覽器立即讀到新版，不會沿用快取的舊檔
  h = h.replace(/src="((?:legacy-api|legacy-admin-api|catalog|wcp-pages|extras-[\w-]+)\.js)"/g, (m, f) => {
    const fp = path.join(OUT, f);
    if (f === 'catalog.js') return m; // catalog.js 在下面才產生，內容很少變動
    return fs.existsSync(fp) ? `src="${f}?v=${crypto.createHash('sha256').update(fs.readFileSync(fp)).digest('hex').slice(0, 8)}"` : m;
  });
  if (/<\?/.test(h)) throw new Error(p.src + ' 還有未處理的樣板語法：' + h.match(/<\?[^>]*>/)[0]);
  fs.writeFileSync(path.join(OUT, p.out), `<!-- 由 tools/build-legacy.mjs 產生（舊系統第 70 版版面），請改 legacy/html 或 web/extras-*.js 後重新產生 -->\n` + h);
  console.log('已產生 web/' + p.out, Math.round(h.length / 1024) + ' KB');
}
const cat = JSON.parse(fs.readFileSync(path.join(ROOT, 'legacy', 'catalog.json'), 'utf8'));
fs.writeFileSync(path.join(OUT, 'catalog.js'), '// 由 tools/build-legacy.mjs 產生：舊系統的課程類型與師培認證項目\nwindow.WCP_CATALOG = ' + JSON.stringify({ CERT_CATALOG: cat.CERT_CATALOG, COURSE_TYPES: cat.COURSE_TYPES, forClient: cat.forClient }) + ';\n');
