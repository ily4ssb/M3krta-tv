#!/usr/bin/env node
/**
 * M3EKRTA TV — static site builder
 * Generates:
 *   index.html                 IPTV home + TMDB hero / rails
 *   live.html                  Live TV page (original IPTV grid, extended)
 *   movies.html series.html anime.html trending.html search.html title.html
 *   channels/*.html            one page per IPTV channel (unchanged)
 *   player.html                IPTV player (original, preserved) + movie/series player
 *   channels.json  sitemap.xml  robots.txt  favicon.svg  logos/*.svg
 *   assets/tmdb-config.js      runtime config — TMDB proxy URL or key (from env)
 *
 * Run: node site/build.mjs
 * Env (all optional, see README):
 *   SITE_URL            public site URL (default http://localhost:8080)
 *   TMDB_API_KEY        TMDB v3 API key
 *   TMDB_READ_TOKEN     TMDB v4 read access token (preferred over v3 key)
 *   TMDB_PROXY_URL      origin of the worker/tmdb-proxy.js (preferred — key stays server-side)
 *   TMDB_LANG           default language (default en-US)
 *   TMDB_REQUIRED       "1" → fail the build when no TMDB config is provided
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = __dirname;

/* ---------- load .env (git-ignored) if present; real env vars win ---------- */
const ENV_FILE = path.join(__dirname, '..', '.env');
if (fs.existsSync(ENV_FILE)) {
  fs.readFileSync(ENV_FILE, 'utf8').split(/\r?\n/).forEach(function (line) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (!m) return;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  });
}

const SITE = (process.env.SITE_URL || 'http://localhost:8080').replace(/\/+$/, '');

/* ---------- TMDB runtime config (never hardcode a real key in source) ---------- */
const TMDB = {
  PROXY: (process.env.TMDB_PROXY_URL || '').replace(/\/+$/, ''),
  TMDB_API_KEY: process.env.TMDB_API_KEY || '',
  TMDB_READ_TOKEN: process.env.TMDB_READ_TOKEN || '',
  LANG: process.env.TMDB_LANG || 'en-US'
};
/* If no credential was provided (e.g. CI run without repo secrets), keep the
   previously generated runtime config instead of wiping it. */
let TMDB_PRESERVE = false;
if (!TMDB.PROXY && !TMDB.TMDB_API_KEY && !TMDB.TMDB_READ_TOKEN) {
  try {
    const prev = fs.readFileSync(path.join(OUT, 'assets', 'tmdb-config.js'), 'utf8');
    const m = prev.match(/window\.M3EKRTA_CONFIG\s*=\s*(\{[\s\S]*?\});/);
    if (m) {
      const p = JSON.parse(m[1]);
      if (p.PROXY || p.TMDB_API_KEY || p.TMDB_READ_TOKEN) {
        TMDB.PROXY = p.PROXY || ''; TMDB.TMDB_API_KEY = p.TMDB_API_KEY || ''; TMDB.TMDB_READ_TOKEN = p.TMDB_READ_TOKEN || ''; TMDB.LANG = p.LANG || 'en-US';
        TMDB_PRESERVE = true;
        console.log('ℹ no TMDB env provided — preserving existing assets/tmdb-config.js');
      }
    }
  } catch (e) { /* no previous config */ }
}
if (process.env.TMDB_REQUIRED === '1' && !TMDB.PROXY && !TMDB.TMDB_API_KEY && !TMDB.TMDB_READ_TOKEN) {
  console.error('✖ TMDB_REQUIRED=1 but no TMDB_PROXY_URL / TMDB_API_KEY / TMDB_READ_TOKEN was provided');
  process.exit(1);
}

/* ---------- data (unchanged IPTV channel set) ---------- */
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

/* ---------- shared CSS lives in assets/site.css (single source of truth) ---------- */

/* cache-busting: append ?v=<build id> to every local asset reference so a new
   deploy is picked up immediately (GitHub Pages caches assets for 10 minutes) */
const BUILD_ID = String(Date.now());
const asset = p => `${p}?v=${BUILD_ID}`;

/* ---------- shared head + header (every page) ---------- */
const LOGO_SVG = `<svg width="38" height="38" viewBox="0 0 40 40" aria-hidden="true"><rect width="40" height="40" rx="9" fill="#e50914"/><path d="M8 29V11l6 9 6-9v18M24 11h9M24 20h7M24 29h9" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const head = ({ title, desc, canonical, page, scripts = [], extraHead = '' }) => `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#050505">
<link rel="icon" href="favicon.svg">
<link rel="canonical" href="${esc(canonical)}">
<link rel="preconnect" href="https://image.tmdb.org" crossorigin>
<link rel="preconnect" href="https://api.themoviedb.org" crossorigin>
<link rel="stylesheet" href="${asset('assets/site.css')}">
<script src="https://cdnjs.cloudflare.com/ajax/libs/hls.js/1.5.13/hls.min.js" defer></script>
<script src="${asset('assets/tmdb-config.js')}" defer></script>
<script src="${asset('assets/tmdb.js')}" defer></script>
<script src="${asset('assets/ui.js')}" defer></script>
<script src="${asset('assets/archive.js')}" defer></script>
${scripts.map(s => `<script src="${asset(s)}" defer></script>`).join('\n')}
${extraHead}
</head>
<body data-page="${esc(page)}">`;

const header = (searchPlaceholder = 'ابحث عن فيلم أو مسلسل...') => `<header class="site">
  <a class="logo" href="index.html" aria-label="M3EKRTA TV">
    ${LOGO_SVG}
    <span>M3EKRTA <b>TV</b></span>
  </a>
  <div class="search">
    <span class="ico" aria-hidden="true">🔍</span>
    <input id="gsearch" type="search" placeholder="${esc(searchPlaceholder)}" autocomplete="off" aria-label="بحث">
    <div class="sug" id="gsug"></div>
  </div>
  <nav class="nav" aria-label="التنقل الرئيسي"></nav>
</header>`;

const footer = () => `<footer>
  <div style="max-width:900px;margin:0 auto 10px;line-height:1.9">
    © <span data-yr></span> <b>M3EKRTA TV</b> — قنوات مباشرة، أفلام، مسلسلات وأنمي.
    بيانات الأفلام والمسلسلات مقدمة من <a href="https://www.themoviedb.org/" target="_blank" rel="noopener">TMDB</a> — هذا الموقع غير تابع لـ TMDB.
    لا نستضيف أي بث؛ روابط القنوات ومصادرك الخاصة.
  </div>
  <div style="display:flex;gap:14px;justify-content:center;flex-wrap:wrap">
    <a href="index.html">الرئيسية</a><a href="live.html">البث المباشر</a><a href="movies.html">أفلام</a>
    <a href="series.html">مسلسلات</a><a href="anime.html">أنمي</a><a href="trending.html">الرائج</a>
    <a href="search.html">بحث</a><a href="channels.json">API</a><a href="sitemap.xml">sitemap</a>
  </div>
</footer>`;

/* ---------- channel cards (IPTV) ---------- */
function channelCards() {
  return CHANNELS.map(c => `
    <a class="ch" href="${c.player}" data-id="${c.id}" data-group="${c.group}" data-q="${c.quality}" data-name="${esc(c.name.toLowerCase())}">
      <span class="q">${c.quality}</span>
      <div class="lg">${logoImg(c)}</div>
      <div class="nm">${esc(c.name)}</div>
      <div class="meta">${c.country} · ${c.streams.length} مصدر</div>
    </a>`).join('\n');
}

/* ---------- homepage (IPTV content preserved + streaming sections) ---------- */
function homepage() {
  return `${head({
    title: 'M3EKRTA TV — بث مباشر، أفلام، مسلسلات وأنمي',
    desc: 'M3EKRTA TV: كل قنوات beIN Sports بث مباشر + أحدث الأفلام والمسلسلات والأنمي — تصفح، ابحث وشاهد.',
    canonical: `${SITE}/`, page: 'home', scripts: ['assets/home.js']
  })}
${header('ابحث عن فيلم أو مسلسل أو أنمي...')}
<main>
  <!-- ===== streaming hero + rails (TMDB, real data) ===== -->
  <div id="hero" aria-label="محتوى مميز"></div>

  <section class="msec" id="trending">
    <div class="sec-head"><h2>🔥 الرائج الآن</h2><a class="more" href="trending.html">عرض الكل ↗</a></div>
    <div class="rail"><button class="rail-nav prev" type="button" aria-label="السابق">‹</button><div class="rail-track" data-track></div><button class="rail-nav next" type="button" aria-label="التالي">›</button></div>
  </section>

  <section class="msec" id="recent_movies">
    <div class="sec-head"><h2>🆕 أفلام مضافة حديثًا</h2><a class="more" href="movies.html">عرض الكل ↗</a></div>
    <div class="rail"><button class="rail-nav prev" type="button" aria-label="السابق">‹</button><div class="rail-track" data-track></div><button class="rail-nav next" type="button" aria-label="التالي">›</button></div>
  </section>

  <section class="msec" id="recent_tv">
    <div class="sec-head"><h2>📺 مسلسلات تُعرض الآن</h2><a class="more" href="series.html">عرض الكل ↗</a></div>
    <div class="rail"><button class="rail-nav prev" type="button" aria-label="السابق">‹</button><div class="rail-track" data-track></div><button class="rail-nav next" type="button" aria-label="التالي">›</button></div>
  </section>

  <section class="msec" id="popular_movies">
    <div class="sec-head"><h2>🎬 أفلام شائعة</h2><a class="more" href="movies.html">عرض الكل ↗</a></div>
    <div class="rail"><button class="rail-nav prev" type="button" aria-label="السابق">‹</button><div class="rail-track" data-track></div><button class="rail-nav next" type="button" aria-label="التالي">›</button></div>
  </section>

  <section class="msec" id="popular_tv">
    <div class="sec-head"><h2>🍿 مسلسلات شائعة</h2><a class="more" href="series.html">عرض الكل ↗</a></div>
    <div class="rail"><button class="rail-nav prev" type="button" aria-label="السابق">‹</button><div class="rail-track" data-track></div><button class="rail-nav next" type="button" aria-label="التالي">›</button></div>
  </section>

  <section class="msec" id="top_movies">
    <div class="sec-head"><h2>🏆 الأفلام الأعلى تقييمًا</h2><a class="more" href="movies.html">عرض الكل ↗</a></div>
    <div class="rail"><button class="rail-nav prev" type="button" aria-label="السابق">‹</button><div class="rail-track" data-track></div><button class="rail-nav next" type="button" aria-label="التالي">›</button></div>
  </section>

  <section class="msec" id="top_tv">
    <div class="sec-head"><h2>⭐ المسلسلات الأعلى تقييمًا</h2><a class="more" href="series.html">عرض الكل ↗</a></div>
    <div class="rail"><button class="rail-nav prev" type="button" aria-label="السابق">‹</button><div class="rail-track" data-track></div><button class="rail-nav next" type="button" aria-label="التالي">›</button></div>
  </section>

  <section class="msec" id="anime">
    <div class="sec-head"><h2>🌏 أنمي</h2><a class="more" href="anime.html">عرض الكل ↗</a></div>
    <div class="rail"><button class="rail-nav prev" type="button" aria-label="السابق">‹</button><div class="rail-track" data-track></div><button class="rail-nav next" type="button" aria-label="التالي">›</button></div>
  </section>

  <!-- ===== categories / genre browsing ===== -->
  <section class="msec">
    <div class="sec-head"><h2>📂 تصفح الأقسام</h2></div>
    <div class="cat-grid" id="catGrid"></div>
  </section>
  <section class="msec">
    <div class="sec-head"><h2>🎭 التصنيفات</h2></div>
    <div class="cat-grid" id="genreGrid"></div>
  </section>

  <!-- ===== ORIGINAL IPTV SECTION (preserved) ===== -->
  <div id="live" style="padding-top:6px">
    <div class="hero">
      <div class="big"><img loading="lazy" src="logos/bein_sport_hd.svg" alt="beIN Sports" data-fb="https://icon.horse/icon/beinsports.com" data-l="S" onerror="if(!this.dataset.tried){this.dataset.tried=1;this.src=this.dataset.fb}else{this.outerHTML='<span class=&apos;ph&apos;>'+this.dataset.l+'</span>'}"></div>
      <div style="flex:1;min-width:220px">
        <h1>كل قنوات <span style="color:var(--red)">beIN Sports</span></h1>
        <p class="sub">${CHANNELS.length} قناة — رياضة، أفلام، مسلسلات — بث مباشر وجودات حتى 4K HDR.</p>
        <div class="row">
          <a class="btn" href="player.html?ch=bein_sport_hd">▶ ابدأ المشاهدة</a>
          <a class="btn ghost" href="live.html">صفحة البث المباشر</a>
        </div>
      </div>
    </div>
    <h2 style="margin-top:10px">📡 البث المباشر — قنوات beIN</h2>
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
    <div class="grid" id="grid">${channelCards()}</div>
    <p class="note" id="info"></p>
    <p class="note">البحث في القنوات موجود في صفحة <a href="live.html" style="color:var(--red2)">البث المباشر</a> مع المفضلة. البحث في الأعلى يبحث في الأفلام والمسلسلات.</p>
  </div>
</main>
${footer()}
<script>
/* ===== ORIGINAL IPTV FILTER (preserved) ===== */
var YEAR=new Date().getFullYear();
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
</script>
</body>
</html>`;
}

/* ---------- LIVE TV page (same IPTV grid + channel search + favorites) ---------- */
function livePage() {
  return `${head({
    title: 'البث المباشر — قنوات beIN | M3EKRTA TV',
    desc: 'شاهد كل قنوات beIN Sports بث مباشر — رياضة، أفلام، مسلسلات — بجودات حتى 4K HDR على M3EKRTA TV',
    canonical: `${SITE}/live.html`, page: 'live', scripts: ['assets/live.js']
  })}
${header('ابحث عن قناة...')}
<main>
  <div class="hero">
    <div class="big"><img loading="lazy" src="logos/bein_sport_hd.svg" alt="beIN Sports" data-fb="https://icon.horse/icon/beinsports.com" data-l="S" onerror="if(!this.dataset.tried){this.dataset.tried=1;this.src=this.dataset.fb}else{this.outerHTML='<span class=&apos;ph&apos;>'+this.dataset.l+'</span>'}"></div>
    <div style="flex:1;min-width:220px">
      <h1>البث المباشر — <span style="color:var(--red)">beIN Sports</span></h1>
      <p class="sub">${CHANNELS.length} قناة — رياضة، أفلام، مسلسلات — بث مباشر وجودات حتى 4K HDR.</p>
      <div class="row">
        <a class="btn" href="player.html?ch=bein_sport_hd">▶ ابدأ المشاهدة</a>
        <a class="btn ghost" href="player.html">🎛️ مصدر M3U الخاص بي</a>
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
  <div class="grid" id="grid">${channelCards()}</div>
  <p class="note" id="info"></p>
  <p class="note">💡 البحث العلوي في هذه الصفحة يبحث في القنوات مباشرة. لإضافة قنوات من قائمة M3U خاصة بك اذهب إلى <a href="player.html" style="color:var(--red2)">المشغّل ⚙️ المصدر</a>.</p>
</main>
${footer()}
</body>
</html>`;
}

/* ---------- static shell for the catalog pages ---------- */
function catalogPage({ file, page, title, desc, extra = '', tabs = true }) {
  return `${head({
    title: `${title} | M3EKRTA TV`,
    desc, canonical: `${SITE}/${file}`, page, scripts: ['assets/catalog.js']
  })}
${header()}
<main>
  <div class="crumb"><a href="index.html">الرئيسية</a> / ${esc(title)}</div>
  <div id="hero"></div>
  <h1 id="pgttl">${esc(title)}</h1>
  <p class="sub" id="pgsub"></p>
  ${tabs ? '<div class="tabs" id="tabs"></div>' : ''}
  <div class="filters" id="filters"></div>
  ${extra}
  <div class="media-grid" id="grid"></div>
</main>
${footer()}
</body>
</html>`;
}

/* ---------- title details page ---------- */
function titlePage() {
  return `${head({
    title: 'تفاصيل العنوان | M3EKRTA TV',
    desc: 'تفاصيل الفيلم أو المسلسل: القصة، الطاقم، التقييم، الإعلانات والحلقات — M3EKRTA TV',
    canonical: `${SITE}/title.html`, page: 'title', scripts: ['assets/title.js']
  })}
${header()}
<main>
  <div id="detail"><div class="state"><div class="spin"></div><div>جاري التحميل...</div></div></div>
</main>
${footer()}
</body>
</html>`;
}

/* ---------- the original single-page IPTV player (player.html) — PRESERVED ---------- */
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
  src = src.replace('<meta name="viewport" content="width=device-width, initial-scale=1">', '<meta name="viewport" content="width=device-width, initial-scale=1">\n<link rel="icon" href="favicon.svg">\n<link rel="stylesheet" href="' + asset('assets/site.css') + '">\n<link rel="stylesheet" href="' + asset('assets/player.css') + '">\n<script src="' + asset('assets/tmdb-config.js') + '" defer></script>\n<script src="' + asset('assets/tmdb.js') + '" defer></script>\n<script src="' + asset('assets/ui.js') + '" defer></script>\n<script src="' + asset('assets/archive.js') + '" defer></script>\n<script src="' + asset('assets/player.js') + '" defer></script>');
  // compact the original inline <style> so scrolling past it isn't needed
  src = src.replace(/<style>\n([\s\S]*?)\n<\/style>/, function (m, css) { return '<style>\n' + css.split('\n').map(function (l) { return l.trim(); }).filter(Boolean).join('\n') + '\n</style>'; });
  /* use self-hosted SVG logos in the single-page player too */
  src = src.replace(/const LOGOS=\{[\s\S]*?\};/, 'const LOGOS=' + JSON.stringify(Object.fromEntries(CHANNELS.map(c => [c.id, 'logos/' + c.slug + '.svg']))) + ';');
  src = src.replace(/<\/script>\s*<\/body>/, inject + '\n</body>');
  return src;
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
<link rel="stylesheet" href="${rel}${asset('assets/site.css')}">
<script src="https://cdnjs.cloudflare.com/ajax/libs/hls.js/1.5.13/hls.min.js" defer></script>
<style>
/* channel page keeps its own minimal player styles (relative to the original inline player) */
.screen{position:relative;background:#000;border-radius:14px;overflow:hidden;aspect-ratio:16/9;border:1px solid var(--bd)}
.screen video{width:100%;height:100%;background:#000;display:block}
.overlay{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;background:rgba(0,0,0,.72);text-align:center;padding:20px;font-size:15px}
.overlay.hide{display:none}
.ctrl{position:absolute;bottom:0;inset-inline:0;display:flex;align-items:center;gap:10px;padding:10px 14px;background:linear-gradient(transparent,rgba(0,0,0,.9))}
.ctrl button,.ctrl select{background:rgba(255,255,255,.12);border:0;color:#fff;border-radius:8px;padding:7px 12px;cursor:pointer;font-size:14px;font-family:inherit}
.ctrl button:hover{background:var(--red)}.ctrl select{background:#222}
.ctrl input[type=range]{accent-color:var(--red);width:90px}
.ctrl .sp{flex:1}
.hero{display:flex;gap:18px;flex-wrap:wrap;align-items:center;background:linear-gradient(135deg,#1a0002,#0d0d0d);border:1px solid var(--bd);border-radius:16px;padding:22px;margin-bottom:20px}
.hero .big{width:90px;height:90px;border-radius:14px;background:#000;display:flex;align-items:center;justify-content:center;padding:8px;border:1px solid var(--bd)}
.hero .big img{max-width:100%;max-height:100%;object-fit:contain}
.hero .big .ph{width:64px;height:64px;font-size:26px}
.hero h1{margin:0}
.badges{display:flex;gap:8px;flex-wrap:wrap;margin:8px 0}
.badge{background:var(--card);border:1px solid var(--bd);border-radius:20px;padding:3px 10px;font-size:12px;color:var(--mut)}
.badge.red{border-color:var(--red);color:var(--red2);font-weight:700}
.row{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin:10px 0}
</style>
</head>
<body data-page="channel">
<header class="site">
  <a class="logo" href="${rel}index.html">
    <svg width="38" height="38" viewBox="0 0 40 40" aria-hidden="true"><rect width="40" height="40" rx="9" fill="#e50914"/><path d="M8 29V11l6 9 6-9v18M24 11h9M24 20h7M24 29h9" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>
    <span>M3EKRTA <b>TV</b></span>
  </a>
  <nav class="nav">
    <a href="${rel}live.html">LIVE TV</a>
    <a href="${rel}movies.html">MOVIES</a>
    <a href="${rel}series.html">SERIES</a>
    <a href="${rel}trending.html">TRENDING</a>
    <a href="${rel}search.html">SEARCH</a>
  </nav>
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
        <a class="btn" href="${rel}${c.player}">▶ تشغيل القناة</a>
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
<footer>© <span data-yr></span> <b>M3EKRTA TV</b> — لا نستضيف أي بث.</footer>
<script>
var CH=${JSON.stringify({ name: c.name, quality: c.quality, country: c.country, streams: c.streams })};
document.querySelectorAll('[data-yr]').forEach(function(e){e.textContent=new Date().getFullYear()});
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
document.getElementById('fs').onclick=function(){var s=document.querySelector('.screen');document.fullscreenElement?document.exitFullscreen():(s.requestFullscreen||s.webkitRequestFullscreen||v.webkitEnterFullscreen).call(s.requestFullscreen?s:v)};
</script>
</body>
</html>`;
}

/* ---------- build ---------- */
fs.mkdirSync(path.join(OUT, 'channels'), { recursive: true });
fs.mkdirSync(path.join(OUT, 'logos'), { recursive: true });
fs.mkdirSync(path.join(OUT, 'assets'), { recursive: true });

/* self-hosted logo badge per channel */
CHANNELS.forEach(c => {
  c.logo = `logos/${c.slug}.svg`;
  write(`logos/${c.slug}.svg`, logoSvg(c));
});

/* TMDB runtime config — generated from env, never committed with secrets */
if (!TMDB_PRESERVE) {
  write('assets/tmdb-config.js',
    `/* generated by build.mjs from env — do not edit by hand */\n` +
    `window.M3EKRTA_CONFIG=${JSON.stringify(TMDB)};\n`);
}

write('index.html', homepage());
write('live.html', livePage());
write('movies.html', catalogPage({ file: 'movies.html', page: 'movies', title: 'الأفلام', desc: 'تصفح أحدث الأفلام والأفلام الكلاسيكية: التصنيف، السنة، التقييم، القصة والطاقم — M3EKRTA TV' }));
write('series.html', catalogPage({ file: 'series.html', page: 'series', title: 'المسلسلات', desc: 'تصفح أحدث المسلسلات والكلاسيكيات: المواسم والحلقات والتقييمات — M3EKRTA TV' }));
write('anime.html', catalogPage({ file: 'anime.html', page: 'anime', title: 'الأنمي', desc: 'أنمي ياباني: مسلسلات وأفلام أنمي مع التقييمات — M3EKRTA TV' }));
write('trending.html', catalogPage({ file: 'trending.html', page: 'trending', title: 'الرائج الآن', desc: 'الأكثر رواجًا هذا الأسبوع من الأفلام والمسلسلات — M3EKRTA TV' }));
write('search.html', catalogPage({ file: 'search.html', page: 'search', title: 'البحث', desc: 'ابحث عن الأفلام والمسلسلات والأنمي بالعنوان مع فلاتر النوع والسنة والتقييم — M3EKRTA TV', tabs: true }));
write('title.html', titlePage());
CHANNELS.forEach(c => write(`channels/${c.slug}.html`, channelPage(c)));
write('player.html', playerPage());

write('channels.json', JSON.stringify({
  site: SITE,
  updated: new Date().toISOString(),
  count: CHANNELS.length,
  channels: CHANNELS.map(c => ({ id: c.id, name: c.name, quality: c.quality, group: c.group, country: c.country, logo: c.logo, page: `${SITE}/${c.page}`, player: `${SITE}/${c.player}`, streams: c.streams }))
}, null, 2));

const STATIC_PAGES = ['', 'live.html', 'movies.html', 'series.html', 'anime.html', 'trending.html', 'search.html', 'player.html'];
write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${STATIC_PAGES.map(p => `  <url><loc>${SITE}/${p}</loc><priority>${p === '' ? '1.0' : '0.8'}</priority></url>`).join('\n')}
${CHANNELS.map(c => `  <url><loc>${SITE}/${c.page}</loc><priority>0.6</priority></url>`).join('\n')}
</urlset>
`);
write('robots.txt', `User-agent: *\nAllow: /\nSitemap: ${SITE}/sitemap.xml\n`);
write('favicon.svg', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" rx="9" fill="#e50914"/><path d="M8 29V11l6 9 6-9v18M24 11h9M24 20h7M24 29h9" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`);

/* streams.json — optional authorized self-hosted streams (owner-provided; keep if present) */
if (!fs.existsSync(path.join(OUT, 'streams.json'))) {
  write('streams.json', JSON.stringify({
    _comment: 'Authorized streams only (HLS .m3u8 / MP4 / WebM URLs you are legally allowed to distribute). Keys are TMDB ids; "anime" uses the same shape as "tv". A value may be a URL, an array of URLs (failover order), or {sources:[{url,label,quality,subtitles:[{url,label,lang}]}]}. Never put trailer/YouTube URLs here — trailers are not playback sources. Example: {"movie":{"550":"https://cdn.example/authorized/master.m3u8"},"tv":{"1399":{"1":{"1":"https://cdn.example/authorized/s01e01.m3u8"}}},"anime":{"1399":{"1":{"1":"https://cdn.example/authorized/ep01.mp4"}}}}',
    movie: {},
    tv: {},
    anime: {}
  }, null, 2));
}

console.log(`✔ built ${CHANNELS.length} channels + streaming pages → ${OUT}`);
console.log('  index.html, live.html, movies.html, series.html, anime.html, trending.html, search.html, title.html, player.html');
console.log('  TMDB mode: ' + (TMDB.PROXY ? 'worker proxy → ' + TMDB.PROXY : (TMDB.TMDB_READ_TOKEN || TMDB.TMDB_API_KEY ? 'direct TMDB (key from env)' : 'NOT CONFIGURED (set TMDB_API_KEY / TMDB_READ_TOKEN / TMDB_PROXY_URL)')));
