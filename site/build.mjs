#!/usr/bin/env node
/**
 * M3EKRTA TV — static site builder
 * Generates: index.html, channels/*.html, channels.json, sitemap.xml, robots.txt
 * Run: node site/build.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = __dirname;
const SITE = process.env.SITE_URL || 'http://localhost:8080';

/* ---------- data ---------- */
// HTTPS-capable hosts (the old http://edge0*.cdn hosts refuse port 443 and get blocked as mixed content on GitHub Pages)
const HOSTS = ['https://fluss200.streamer.omxx.net'];
const PREFIX = '/live/ar/qa/bein/';
const SUFFIX = '/index.m3u8';

const BEIN = [
  ['bein_sport_hd', 'beIN Sports', 'HD', 'sports'],
  ['bein_sport_1_fhd', 'beIN Sports 1', 'FHD', 'sports'],
  ['bein_sport_2_fhd', 'beIN Sports 2', 'FHD', 'sports'],
  ['bein_sport_3_fhd', 'beIN Sports 3', 'HD', 'sports'],
  ['bein_sport_4_fhd', 'beIN Sports 4', 'FHD', 'sports'],
  ['bein_sport_5_fhd', 'beIN Sports 5', 'FHD', 'sports'],
  ['bein_sport_6_fhd', 'beIN Sports 6', 'FHD', 'sports'],
  ['bein_sport_7_fhd', 'beIN Sports 7', 'FHD', 'sports'],
  ['bein_sport_8_fhd', 'beIN Sports 8', 'FHD', 'sports'],
  ['bein_sport_9_fhd', 'beIN Sports 9', 'FHD', 'sports'],
  ['bein_sport_1_fr_hd', 'beIN Sports 1 France', 'FHD', 'sports'],
  ['bein_sport_2_fr_hd', 'beIN Sports 2 France', 'FHD', 'sports'],
  ['bein_sport_1_en_hd', 'beIN Sports English 1', 'FHD', 'sports'],
  ['bein_sport_2_en_hd', 'beIN Sports English 2', 'FHD', 'sports'],
  ['bein_sports_news', 'beIN Sports News', 'FHD', 'sports'],
  ['bein_sport_xtra_1_hd', 'beIN Sports Xtra 1', 'HD', 'sports'],
  ['bein_sport_xtra_2_hd', 'beIN Sports Xtra 2', 'FHD', 'sports'],
  ['bein_sport_nba', 'beIN Sports NBA', 'FHD', 'sports'],
  ['bein_movies_hd_1', 'beIN Movies 1 Premiere', 'HD', 'movies'],
  ['bein_movies_hd_2', 'beIN Movies 2 Action', 'HD', 'movies'],
  ['bein_movies_hd_3', 'beIN Movies 3 Drama', 'HD', 'movies'],
  ['bein_movies_hd_4', 'beIN Movies 4 Family', 'HD', 'movies'],
  ['bein_series_hd_1', 'beIN Series 1', 'HD', 'series'],
  ['bein_series_hd_2', 'beIN Series 2', 'HD', 'series'],
  ['bein_drama_hd', 'beIN Drama 1', 'HD', 'series'],
  ['bein_gourmet_hd', 'beIN Gourmet', 'HD', 'series'],
  ['bein_4k_hdr', 'beIN Sports 4K HDR', '4K', 'sports']
];

const LOGOS = {
  bein_sport_hd: 'https://i.imgur.com/RLrMBlm.png',
  bein_sport_1_fhd: 'https://i.imgur.com/Vtk2cGI.png',
  bein_sport_2_fhd: 'https://i.imgur.com/vUJZSvs.png',
  bein_sport_3_fhd: 'https://i.imgur.com/UYSMao3.png',
  bein_sport_4_fhd: 'https://i.imgur.com/vwAgJNi.png',
  bein_sport_5_fhd: 'https://i.imgur.com/2Rha5aY.png',
  bein_sport_6_fhd: 'https://i.imgur.com/0wBdLYb.png',
  bein_sport_7_fhd: 'https://i.imgur.com/iODFwZi.png',
  bein_sport_8_fhd: 'https://i.imgur.com/CaFEyVn.png',
  bein_sport_9_fhd: 'https://assets.bein.com/mena/sites/3/2023/09/logos-_beINSPORTS9.png',
  bein_sport_1_fr_hd: 'https://i.imgur.com/tXqMkzA.png',
  bein_sport_2_fr_hd: 'https://i.imgur.com/EG48QI7.png',
  bein_sport_1_en_hd: 'https://i.imgur.com/uqVwDrB.png',
  bein_sport_2_en_hd: 'https://i.imgur.com/dWNbCyx.png',
  bein_sports_news: 'https://i.imgur.com/ZNjQzR5.png',
  bein_sport_xtra_1_hd: 'https://i.imgur.com/O9lTxQA.png',
  bein_sport_xtra_2_hd: 'https://i.imgur.com/08Y2CW1.png',
  bein_sport_nba: 'https://i.imgur.com/QmSc6kh.png',
  bein_movies_hd_1: 'https://i.imgur.com/SmAq8yM.png',
  bein_movies_hd_2: 'https://i.imgur.com/jMGd93V.png',
  bein_movies_hd_3: 'https://i.imgur.com/STmIWSa.png',
  bein_movies_hd_4: 'https://i.imgur.com/CjFA3mj.png',
  bein_series_hd_1: 'https://i.imgur.com/nCkbPOD.png',
  bein_series_hd_2: 'https://i.imgur.com/c0B8bmf.png',
  bein_drama_hd: 'https://i.imgur.com/d6AGFro.png',
  bein_gourmet_hd: 'https://i.imgur.com/Iqvl7GS.png',
  bein_4k_hdr: 'https://assets.bein.com/mena/sites/3/2026/05/4K-HDR-200x200-1.png'
};

const FALLBACK_LOGO = 'https://icon.horse/icon/beinsports.com';

/* ---------- local SVG logo badges (self-hosted, no external deps) ---------- */
function logoSvg(c) {
  const isMovies = c.group === 'movies', isSeries = c.group === 'series';
  const accent = isMovies ? '#e5b30b' : isSeries ? '#3b82f6' : '#e50914';
  const label = c.name.replace(/^beIN\s*/i, '');
  const words = label.split(' ');
  const l1 = words.slice(0, 2).join(' ');
  const l2 = words.slice(2).join(' ');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="120" viewBox="0 0 200 120">
  <rect width="200" height="120" rx="14" fill="#111"/>
  <rect x="4" y="4" width="192" height="112" rx="11" fill="none" stroke="${accent}" stroke-width="2"/>
  <text x="100" y="44" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="900" font-size="26" fill="${accent}">beIN</text>
  <text x="100" y="72" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="800" font-size="19" fill="#fff">${esc(l1)}</text>
  ${l2 ? `<text x="100" y="94" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="700" font-size="15" fill="#bbb">${esc(l2)}</text>` : ''}
  <text x="100" y="112" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="700" font-size="10" fill="#666">${esc(c.quality)}</text>
</svg>`;
}

function urlsFor(slug) {
  const out = [];
  HOSTS.forEach(h => out.push(h + PREFIX + slug + SUFFIX));
  if (slug === 'bein_sport_hd') HOSTS.forEach(h => out.push(h + PREFIX + 'bein_sport_1_fhd' + SUFFIX));
  // alternate source: the HTTP-only edge host (works when the site is served over HTTP / locally)
  out.push('http://edge01.cdn.omxx.net' + PREFIX + slug + SUFFIX);
  return out;
}

const CHANNELS = BEIN.map(([slug, name, q, group]) => ({
  id: slug,
  slug,
  name,
  quality: q,
  group,
  country: 'QA',
  logo: LOGOS[slug] || '',
  streams: urlsFor(slug),
  page: `channels/${slug}.html`,
  player: `player.html?ch=${slug}`
}));

const GROUPS = {
  sports: { title: 'beIN Sports', desc: 'قنوات beIN Sports الرياضية' },
  movies: { title: 'beIN Movies', desc: 'قنوات beIN Movies' },
  series: { title: 'beIN Series / Drama', desc: 'قنوات beIN Series و Drama و Gourmet' }
};

/* ---------- helpers ---------- */
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const letterOf = name => name.replace(/^beIN\s*/i, '')[0] || 'B';
const write = (rel, content) => {
  const p = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
};
const logoImg = (c, cls = '', rel = '') => {
  const l = letterOf(c.name);
  if (!c.logo) return `<span class="ph ${cls}">${esc(l)}</span>`;
  return `<img class="${cls}" loading="lazy" src="${esc(rel)}${esc(c.logo)}" alt="${esc(c.name)}" data-fb="${esc(FALLBACK_LOGO)}" data-l="${esc(l)}" onerror="if(!this.dataset.tried){this.dataset.tried=1;this.src=this.dataset.fb}else{this.outerHTML='<span class=&apos;ph&apos;>'+this.dataset.l+'</span>'}">`;
};

/* ---------- shared CSS ---------- */
const CSS = `
:root{--bg:#050505;--card:#141414;--card2:#1d1d1d;--red:#e50914;--red2:#ff2b36;--tx:#f2f2f2;--mut:#8d8d8d;--bd:#2a2a2a}
*{box-sizing:border-box;margin:0;padding:0}
body{background:var(--bg);color:var(--tx);font-family:Tahoma,"Segoe UI",Arial,sans-serif;min-height:100vh;line-height:1.5}
a{color:inherit;text-decoration:none}
header{position:sticky;top:0;z-index:20;display:flex;gap:14px;align-items:center;flex-wrap:wrap;padding:10px 4%;background:rgba(5,5,5,.92);backdrop-filter:blur(10px);border-bottom:2px solid var(--red)}
.logo{display:flex;align-items:center;gap:8px;font-weight:900;font-size:22px;letter-spacing:1px;color:var(--tx)}
.logo b{color:var(--red)}
.search{flex:1;min-width:180px;max-width:460px;position:relative}
.search input{width:100%;padding:10px 16px;border-radius:30px;border:1px solid var(--bd);background:var(--card);color:var(--tx);font-size:15px;outline:none;transition:.2s}
.search input:focus{border-color:var(--red);box-shadow:0 0 0 3px rgba(229,9,20,.25)}
.nav{margin-inline-start:auto;display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.nav a,.nav button{background:var(--card);border:1px solid var(--bd);color:var(--tx);border-radius:30px;padding:8px 14px;cursor:pointer;font-size:13px;font-family:inherit}
.nav a:hover,.nav button:hover{border-color:var(--red)}
main{padding:18px 4% 40px;max-width:1500px;margin:auto}
h1{font-size:26px;margin:6px 0 4px}
h2{font-size:20px;margin:26px 0 10px;border-inline-start:4px solid var(--red);padding-inline-start:10px}
.sub{color:var(--mut);font-size:14px;margin-bottom:8px}
.tabs,.qf{display:flex;gap:8px;flex-wrap:wrap;margin:10px 0}
.tabs button,.qf button{background:var(--card);color:var(--tx);border:1px solid var(--bd);padding:8px 16px;border-radius:30px;cursor:pointer;font-size:14px;transition:.2s;font-family:inherit}
.tabs button:hover,.qf button:hover{border-color:var(--red)}
.tabs button.on,.qf button.on{background:var(--red);border-color:var(--red);font-weight:700}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:14px}
.ch{background:var(--card);border:1px solid var(--bd);border-radius:12px;padding:14px;text-align:center;position:relative;transition:.2s;display:block}
.ch:hover{transform:translateY(-4px);border-color:var(--red);box-shadow:0 8px 24px rgba(229,9,20,.2)}
.ch.act{border-color:var(--red);background:var(--card2)}
.ch .lg{height:64px;display:flex;align-items:center;justify-content:center;margin-bottom:8px}
.ch img{max-width:100%;max-height:64px;object-fit:contain}
.ph{width:56px;height:56px;border-radius:50%;background:var(--red);display:inline-flex;align-items:center;justify-content:center;font-weight:900;font-size:22px;color:#fff}
.ch .nm{font-size:13px;font-weight:700;line-height:1.3;min-height:34px}
.ch .meta{font-size:11px;color:var(--mut);margin-top:4px}
.q{position:absolute;top:8px;inset-inline-start:8px;background:#000;border:1px solid var(--red);color:var(--red2);font-size:10px;font-weight:800;padding:1px 6px;border-radius:4px}
.empty{color:var(--mut);padding:30px;text-align:center;grid-column:1/-1;background:var(--card);border-radius:12px}
.note{font-size:12px;color:var(--mut);margin:8px 0}
footer{border-top:1px solid var(--bd);padding:24px 4%;text-align:center;color:var(--mut);font-size:13px;margin-top:30px}
footer b{color:var(--red)}
footer a{color:var(--tx)}
/* player */
.player{display:grid;grid-template-columns:1fr;gap:12px;margin-bottom:18px}
.screen{position:relative;background:#000;border-radius:14px;overflow:hidden;aspect-ratio:16/9;border:1px solid var(--bd)}
video{width:100%;height:100%;background:#000;display:block}
.overlay{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;background:rgba(0,0,0,.72);text-align:center;padding:20px;font-size:15px}
.overlay.hide{display:none}
.spin{width:46px;height:46px;border:4px solid #333;border-top-color:var(--red);border-radius:50%;animation:sp .8s linear infinite}
@keyframes sp{to{transform:rotate(360deg)}}
.ctrl{position:absolute;bottom:0;inset-inline:0;display:flex;align-items:center;gap:10px;padding:10px 14px;background:linear-gradient(transparent,rgba(0,0,0,.9))}
.ctrl button,.ctrl select{background:rgba(255,255,255,.12);border:0;color:#fff;border-radius:8px;padding:7px 12px;cursor:pointer;font-size:14px;font-family:inherit}
.ctrl button:hover{background:var(--red)}.ctrl select{background:#222}
.ctrl input[type=range]{accent-color:var(--red);width:90px}
.ctrl .sp{flex:1}
.now{display:flex;align-items:center;gap:12px;background:var(--card);padding:12px 16px;border-radius:12px;border:1px solid var(--bd)}
.now .ph{width:48px;height:48px;font-size:20px}
.now img{width:48px;height:48px;object-fit:contain;background:#222;border-radius:8px;padding:4px}
.now small{color:var(--mut)}
.live{background:var(--red);color:#fff;font-size:11px;padding:2px 8px;border-radius:4px;font-weight:700}
.hero{display:flex;gap:18px;flex-wrap:wrap;align-items:center;background:linear-gradient(135deg,#1a0002,#0d0d0d);border:1px solid var(--bd);border-radius:16px;padding:22px;margin-bottom:20px}
.hero .big{width:90px;height:90px;border-radius:14px;background:#000;display:flex;align-items:center;justify-content:center;padding:8px;border:1px solid var(--bd)}
.hero .big img{max-width:100%;max-height:100%;object-fit:contain}
.hero .big .ph{width:64px;height:64px;font-size:26px}
.hero h1{margin:0}
.badges{display:flex;gap:8px;flex-wrap:wrap;margin:8px 0}
.badge{background:var(--card);border:1px solid var(--bd);border-radius:20px;padding:3px 10px;font-size:12px;color:var(--mut)}
.badge.red{border-color:var(--red);color:var(--red2);font-weight:700}
.btn{background:var(--red);color:#fff;border:0;padding:10px 20px;border-radius:30px;cursor:pointer;font-weight:700;font-size:14px;font-family:inherit}
.btn.ghost{background:var(--card);border:1px solid var(--bd);font-weight:400}
.row{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin:10px 0}
@media(min-width:1000px){.player{grid-template-columns:2fr 1fr}.now{grid-column:1}}
@media(max-width:600px){.grid{grid-template-columns:repeat(2,1fr)}.ctrl input[type=range]{display:none}h1{font-size:21px}}
`;

/* ---------- homepage ---------- */
function homepage() {
  const cards = CHANNELS.map(c => `
    <a class="ch" href="${c.player}" data-id="${c.id}" data-group="${c.group}" data-q="${c.quality}" data-name="${esc(c.name.toLowerCase())}">
      <span class="q">${c.quality}</span>
      <div class="lg">${logoImg(c)}</div>
      <div class="nm">${esc(c.name)}</div>
      <div class="meta">${c.country} · ${c.streams.length} مصدر</div>
    </a>`).join('\n');

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<title>M3EKRTA TV — كل قنوات beIN Sports</title>
<meta name="description" content="شاهد كل قنوات beIN Sports (رياضة، أفلام، مسلسلات) بث مباشر مجاني — M3EKRTA TV">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" href="favicon.svg">
<link rel="canonical" href="${SITE}/">
<script src="https://cdnjs.cloudflare.com/ajax/libs/hls.js/1.5.13/hls.min.js"></script>
<style>${CSS}</style>
</head>
<body>
<header>
  <a class="logo" href="./">
    <svg width="38" height="38" viewBox="0 0 40 40"><rect width="40" height="40" rx="9" fill="#e50914"/><path d="M8 29V11l6 9 6-9v18M24 11h9M24 20h7M24 29h9" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>
    <span>M3EKRTA <b>TV</b></span>
  </a>
  <div class="search"><input id="q" type="search" placeholder="ابحث عن قناة..."></div>
  <nav class="nav">
    <a href="player.html?ch=bein_sport_hd">▶ البث المباشر</a>
    <a href="channels.json">API</a>
  </nav>
</header>
<main>
  <div class="hero">
    <div class="big">${logoImg(CHANNELS[0])}</div>
    <div style="flex:1;min-width:220px">
      <h1>كل قنوات <span style="color:var(--red)">beIN Sports</span></h1>
      <p class="sub">${CHANNELS.length} قناة — رياضة، أفلام، مسلسلات — بث مباشر وجودات حتى 4K HDR.</p>
      <div class="row">
        <a class="btn" href="player.html?ch=bein_sport_hd">▶ ابدأ المشاهدة</a>
        <a class="btn ghost" href="#grid">تصفّح القنوات</a>
      </div>
    </div>
  </div>

  <div class="tabs" id="tabs">
    <button class="on" data-t="all">كل قنوات beIN</button>
    <button data-t="sports">beIN Sports</button>
    <button data-t="movies">beIN Movies</button>
    <button data-t="series">beIN Series/Drama</button>
    <button data-t="fh">FHD / 4K</button>
  </div>
  <div class="qf" id="qf">
    <button class="on" data-q="all">كل الجودات</button>
    <button data-q="FHD">FHD</button>
    <button data-q="HD">HD</button>
    <button data-q="4K">4K</button>
  </div>

  <h2 id="ttl">قنوات beIN (${CHANNELS.length})</h2>
  <div class="grid" id="grid">${cards}</div>
  <p class="note" id="info"></p>
</main>
<footer>© <span id="yr"></span> <b>M3EKRTA TV</b> — روابط القنوات ومصادرك الخاصة. لا نستضيف أي بث. <a href="sitemap.xml">sitemap</a></footer>
<script>
var YEAR=new Date().getFullYear();document.getElementById('yr').textContent=YEAR;
var tab='all',qual='all',term='';
var grid=document.getElementById('grid');
var cards=Array.prototype.slice.call(grid.querySelectorAll('.ch'));
function render(){
  var shown=0;
  cards.forEach(function(a){
    var ok=true;
    if(tab==='sports'&&a.dataset.group!=='sports')ok=false;
    if(tab==='movies'&&a.dataset.group!=='movies')ok=false;
    if(tab==='series'&&a.dataset.group!=='series')ok=false;
    if(tab==='fh'&&a.dataset.q!=='FHD'&&a.dataset.q!=='4K')ok=false;
    if(qual!=='all'&&a.dataset.q!==qual)ok=false;
    if(term&&a.dataset.name.indexOf(term)<0)ok=false;
    a.style.display=ok?'':'none';
    if(ok)shown++;
  });
  document.getElementById('ttl').textContent='قنوات beIN ('+shown+')';
  document.getElementById('info').textContent=shown===0?'لا توجد قنوات مطابقة.':'';
}
document.getElementById('tabs').addEventListener('click',function(e){
  var b=e.target.closest('button');if(!b)return;
  tab=b.dataset.t;[].forEach.call(this.querySelectorAll('button'),function(x){x.classList.toggle('on',x===b)});render();
});
document.getElementById('qf').addEventListener('click',function(e){
  var b=e.target.closest('button');if(!b)return;
  qual=b.dataset.q;[].forEach.call(this.querySelectorAll('button'),function(x){x.classList.toggle('on',x===b)});render();
});
document.getElementById('q').addEventListener('input',function(e){term=e.target.value.trim().toLowerCase();render()});
</script>
</body>
</html>`;
}

/* ---------- channel page (static detail page, links to player) ---------- */
function channelPage(c) {
  const rel = '../';
  const relOthers = CHANNELS.filter(x => x.group === c.group && x.id !== c.id).slice(0, 8);
  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<title>${esc(c.name)} — بث مباشر | M3EKRTA TV</title>
<meta name="description" content="مشاهدة ${esc(c.name)} بث مباشر بجودة ${c.quality} على M3EKRTA TV">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" href="${rel}favicon.svg">
<link rel="canonical" href="${SITE}/${c.page}">
<script src="https://cdnjs.cloudflare.com/ajax/libs/hls.js/1.5.13/hls.min.js"></script>
<style>${CSS}</style>
</head>
<body>
<header>
  <a class="logo" href="${rel}">
    <svg width="38" height="38" viewBox="0 0 40 40"><rect width="40" height="40" rx="9" fill="#e50914"/><path d="M8 29V11l6 9 6-9v18M24 11h9M24 20h7M24 29h9" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>
    <span>M3EKRTA <b>TV</b></span>
  </a>
  <nav class="nav"><a href="${rel}">← كل القنوات</a></nav>
</header>
<main>
  <div class="hero">
    <div class="big">${logoImg(c, "", rel)}</div>
    <div style="flex:1;min-width:220px">
      <h1>${esc(c.name)}</h1>
      <div class="badges">
        <span class="badge red">${c.quality}</span>
        <span class="badge">${c.country}</span>
        <span class="badge">${esc(GROUPS[c.group].title)}</span>
        <span class="badge">${c.streams.length} مصدر</span>
      </div>
      <div class="row">
        <a class="btn" href="../${c.player}">▶ تشغيل القناة</a>
      </div>
    </div>
  </div>

  <div class="screen" style="max-width:900px">
    <video id="v" playsinline></video>
    <div id="ov" class="overlay"><div class="spin"></div><div>جاري التحميل...</div></div>
    <div class="ctrl">
      <button id="pp" aria-label="play">▶</button>
      <button id="mu" aria-label="mute">🔊</button>
      <input id="vol" type="range" min="0" max="1" step="0.05" value="1">
      <span class="sp"></span>
      <select id="ql" title="الجودة"><option value="-1">تلقائي</option></select>
      <button id="fs" aria-label="fullscreen">⛶</button>
    </div>
  </div>

  <h2>قنوات مشابهة</h2>
  <div class="grid">
    ${relOthers.map(o => `<a class="ch" href="${o.slug}.html"><span class="q">${o.quality}</span><div class="lg">${logoImg(o, "", rel)}</div><div class="nm">${esc(o.name)}</div><div class="meta">${o.country}</div></a>`).join('\n    ')}
  </div>
</main>
<footer>© <span id="yr"></span> <b>M3EKRTA TV</b> — لا نستضيف أي بث.</footer>
<script>
var CH=${JSON.stringify({ name: c.name, quality: c.quality, country: c.country, streams: c.streams })};
document.getElementById('yr').textContent=new Date().getFullYear();
var v=document.getElementById('v'),hls=null;
function overlay(html,spin){var o=document.getElementById('ov');o.classList.remove('hide');o.innerHTML=(spin?'<div class="spin"></div>':'')+html}
function fail(m){overlay('<div>⚠️ '+m+'</div>')}
/* autoplay is often blocked without a click — fall back to muted autoplay */
function safePlay(){
  var p=v.play();
  if(p&&p.catch)p.catch(function(){
    v.muted=true;
    var m=document.getElementById('mu');if(m)m.textContent='🔇';
    v.play().catch(function(){});
  });
}
function play(i){
  if(i>=CH.streams.length){fail('تعذّر تشغيل هذا البث.');return}
  var url=CH.streams[i];
  overlay('<div>جاري التحميل...</div>',true);
  if(hls){hls.destroy();hls=null}
  var ql=document.getElementById('ql');ql.innerHTML='<option value="-1">تلقائي</option>';
  if(window.Hls&&Hls.isSupported()){
    hls=new Hls({maxBufferLength:20});
    hls.loadSource(url);hls.attachMedia(v);
    hls.on(Hls.Events.MANIFEST_PARSED,function(_,d){
      d.levels.forEach(function(l,k){ql.insertAdjacentHTML('beforeend','<option value="'+k+'">'+(l.height?l.height+'p':'مستوى '+(k+1))+'</option>')});
      safePlay();
    });
    hls.on(Hls.Events.ERROR,function(_,d){if(d.fatal){if(i+1<CH.streams.length)play(i+1);else fail('تعذّر تشغيل هذا البث.')}});
  }else if(v.canPlayType('application/vnd.apple.mpegurl')){
    v.src=url;safePlay();
    v.onerror=function(){if(i+1<CH.streams.length)play(i+1);else fail('تعذّر تشغيل هذا البث.')};
  }else fail('المتصفح لا يدعم HLS.');
}
play(0);
v.onplaying=function(){document.getElementById('ov').classList.add('hide');document.getElementById('pp').textContent='⏸'};
v.onwaiting=function(){overlay('',true)};
v.onpause=function(){document.getElementById('pp').textContent='▶'};
document.getElementById('pp').onclick=function(){return v.paused?v.play():v.pause()};
document.getElementById('mu').onclick=function(){v.muted=!v.muted;this.textContent=v.muted?'🔇':'🔊'};
document.getElementById('vol').oninput=function(e){v.volume=e.target.value;v.muted=false};
document.getElementById('ql').onchange=function(e){if(hls)hls.currentLevel=+e.target.value};
document.getElementById('fs').onclick=function(){var s=document.querySelector('.screen');document.fullscreenElement?document.exitFullscreen():(s.requestFullscreen||s.webkitRequestFullscreen||v.webkitEnterFullscreen).call(s)};
</script>
</body>
</html>`;
}

/* ---------- the original single-page player (player.html) ---------- */
function playerPage() {
  let src = fs.readFileSync(path.join(__dirname, '..', 'M3EKRTA-TV.html'), 'utf8');
  // inject deep-link support: ?ch=slug ; root-relative stays working because player.html sits next to it
  const inject = `
/* --- deep link support: player.html?ch=<slug> --- */
(function(){
  var want=new URLSearchParams(location.search).get('ch');
  if(!want)return;
  var tries=0;
  var t=setInterval(function(){
    if(++tries>100){clearInterval(t);return}
    var ch=(typeof all==='function')?all().find(function(x){return x.id===want}):null;
    if(ch){clearInterval(t);play(ch,0);render();window.scrollTo({top:0});
      /* autoplay fallback for deep links: mute + retry if the browser blocked sound */
      setTimeout(function(){
        try{ if(v.paused){ v.muted=true; var m=document.getElementById('mu'); if(m)m.textContent='🔇'; v.play().catch(function(){}); } }catch(e){}
      },1500);
    }
  },100);
})();
</script>`;
  src = src.replace('<meta name="viewport" content="width=device-width, initial-scale=1">', '<meta name="viewport" content="width=device-width, initial-scale=1">\n<link rel="icon" href="favicon.svg">');
  /* use self-hosted SVG logos in the single-page player too */
  src = src.replace(/const LOGOS=\{[\s\S]*?\};/, 'const LOGOS=' + JSON.stringify(Object.fromEntries(CHANNELS.map(c => [c.id, 'logos/' + c.slug + '.svg']))) + ';');
  return src.replace(/<\/script>\s*<\/body>/, inject + '\n</body>');
}

/* ---------- build ---------- */
fs.mkdirSync(path.join(OUT, 'channels'), { recursive: true });
fs.mkdirSync(path.join(OUT, 'logos'), { recursive: true });
/* self-hosted logo badge per channel */
CHANNELS.forEach(c => {
  c.logo = `logos/${c.slug}.svg`;
  write(`logos/${c.slug}.svg`, logoSvg(c));
});
write('index.html', homepage());
CHANNELS.forEach(c => write(`channels/${c.slug}.html`, channelPage(c)));
write('player.html', playerPage());
write('channels.json', JSON.stringify({
  site: SITE,
  updated: new Date().toISOString(),
  count: CHANNELS.length,
  channels: CHANNELS.map(c => ({ id: c.id, name: c.name, quality: c.quality, group: c.group, country: c.country, logo: c.logo, page: `${SITE}/${c.page}`, player: `${SITE}/${c.player}`, streams: c.streams }))
}, null, 2));
write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${SITE}/</loc><priority>1.0</priority></url>
  <url><loc>${SITE}/player.html</loc><priority>0.8</priority></url>
${CHANNELS.map(c => `  <url><loc>${SITE}/${c.page}</loc><priority>0.6</priority></url>`).join('\n')}
</urlset>
`);
write('robots.txt', `User-agent: *\nAllow: /\nSitemap: ${SITE}/sitemap.xml\n`);

write('favicon.svg', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" rx="9" fill="#e50914"/><path d="M8 29V11l6 9 6-9v18M24 11h9M24 20h7M24 29h9" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`);
console.log(`✔ built ${CHANNELS.length} channels → ${OUT}`);
console.log('  index.html, player.html, channels/*.html, channels.json, sitemap.xml, robots.txt');
