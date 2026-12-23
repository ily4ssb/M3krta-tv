# M3EKRTA TV — All-in-One Streaming Platform

**Live TV (beIN Sports IPTV) + Movies + TV Series + Anime**, with a dark Netflix-inspired UI, TMDB-powered catalog and a LEGAL, authorized-only video player.

> Status: live on GitHub Pages — https://ily4ssb.github.io/M3krta-tv/

---

## ✨ What's inside

| Section | Page | Data |
|---|---|---|
| **HOME** | `index.html` | Streaming hero, Trending Now, Recently Added, Popular Movies, Popular Series, Top Rated Movies, Top Rated Series, Anime, Categories, Genres + the **original IPTV grid** |
| **LIVE TV** | `live.html` | beIN Sports channels — search, quality filters (FHD / HD / 4K), favourites (localStorage) |
| **MOVIES** | `movies.html` | Tabs: Popular · Now Playing · Upcoming · Top Rated · Classics (pre-2000) — filters: genre, year, rating |
| **SERIES** | `series.html` | Tabs: Popular · On The Air · Airing Today · Top Rated · Classics — filters: genre, year, rating |
| **ANIME** | `anime.html` | Anime series, anime movies, top-rated anime |
| **TRENDING** | `trending.html` | This week · Today · Trending movies · Trending series |
| **SEARCH** | `search.html` | Global search (title) + type / genre / year / rating filters |
| **Details** | `title.html?type=movie\|tv&id=…` | Backdrop, poster, synopsis, cast, ratings, certification, official trailer, seasons + episodes (TV), recommendations |
| **Player** | `player.html` | Original **IPTV player (unchanged)** + `?type=movie\|tv&id=…` movie/series mode with episode navigation, official trailers, fullscreen |

Every page has the navigation bar: **HOME · LIVE TV · MOVIES · SERIES · ANIME · TRENDING · SEARCH** and a global search box with live suggestions.

---

## 🗂 Project structure

```
M3EKRTA-TV/
├── M3EKRTA-TV.html          original single-page IPTV player (source for player.html)
├── serve.sh                 local dev: build + python http.server
├── site/
│   ├── build.mjs            static site generator (the only thing you edit)
│   ├── assets/
│   │   ├── site.css         design system (dark + red, cards, hero, rails, detail)
│   │   ├── tmdb.js          TMDB API layer: caching, queue, images, queries
│   │   ├── ui.js            nav, global search, lazy images, cards, toast
│   │   ├── home.js          homepage hero + rails
│   │   ├── catalog.js       movies / series / anime / trending / search controller
│   │   ├── title.js         details page
│   │   ├── archive.js       Internet Archive (archive.org) full movies / episodes resolver
│   │   ├── player.js        movie/series player: IA full video, episodes, trailer fallback
│   │   ├── live.js          LIVE TV page extras (favourites, filters)
│   │   └── tmdb-config.js   GENERATED from env — never edit, never commit a real key
│   ├── index.html … player.html … channels/ logos/   (generated)
│   └── streams.json         optional authorized self-hosted streams (owner-provided)
├── worker/tmdb-proxy.js     optional backend: Cloudflare Worker that hides the TMDB key
├── .github/workflows/pages.yml  build + deploy to GitHub Pages
└── .env.example
```

`site/` is the deployed folder. Regenerate everything with `node site/build.mjs`.

---

## 🔑 TMDB credentials (no keys in source)

The catalog uses the real TMDB API (`https://api.themoviedb.org/3`). Images come from `image.tmdb.org`.
No titles, posters or ratings are hardcoded.

Two ways to supply the credential — both keep it out of the code:

### Option A — backend proxy (recommended, key never reaches the browser)
1. Deploy `worker/tmdb-proxy.js` to **Cloudflare Workers** (free):
   - `npx wrangler deploy worker/tmdb-proxy.js --name m3krta-tmdb`
   - Worker → Settings → Variables:
     - `TMDB_API_KEY` (secret) — v3 key, or `TMDB_READ_TOKEN` (secret) — v4 token
     - `ALLOWED_ORIGINS` = `https://ily4ssb.github.io,http://localhost:8080`
2. Build/deploy with `TMDB_PROXY_URL=https://m3krta-tmdb.<you>.workers.dev`.
   The browser then calls `<worker>/tmdb/<path>`; the worker adds the key, caches at the edge and sets CORS.

### Option B — direct TMDB access (works out of the box before a worker is set up)
Add the key as a build-time value:
- **GitHub → Settings → Secrets and variables → Actions**
  - secret `TMDB_READ_TOKEN` (v4 Read Access Token) **or** secret `TMDB_API_KEY` (v3 key)
  - optional variable `TMDB_PROXY_URL`, `TMDB_LANG`
- The workflow runs `node site/build.mjs`, which writes `site/assets/tmdb-config.js` for that build only.

Local dev: `TMDB_API_KEY=xxxx node site/build.mjs && ./serve.sh`.
`TMDB_REQUIRED=1 node site/build.mjs` fails the build when nothing is configured.

`tmdb.js` uses the proxy when `PROXY` is set, otherwise direct TMDB with the env-provided key. Requests are
cached in memory + localStorage for 1 h, limited to 4 concurrent calls, and have a 20 s timeout — no duplicate
requests. If nothing is configured the pages show a clear "TMDB not configured" state instead of breaking.

---

## ▶️ Video player & legal full movies / series / anime

- `player.html` keeps the **original IPTV player**: HLS.js, multi-source fallback, quality selector, volume,
  fullscreen, the **⚙️ Custom M3U Source Panel** (`localStorage.m3src`), channel cache (`localStorage.m3tv`),
  channel tabs and quality filters. `live.js` only adds favourites.
- Adding `?type=movie|tv&id=<tmdb id>[&season=&episode=]` switches to the movie/series player (`assets/player.js`),
  which plays **full-length content** from **Internet Archive** (`assets/archive.js`):
  1. TMDB gives the catalog data (poster, overview, cast, rating, seasons).
  2. `archive.js` matches the title on archive.org (title + year, multi-episode items for series) and returns the
     direct MP4 files: a single full movie, or every episode grouped by season (`S01E01` / `1x01` naming).
  3. The player plays it in the HTML5 `<video>` element with a progress bar, ±10 s, volume, quality menu,
     fullscreen, **season selector**, **episode list**, **previous / next episode**, auto-next on episode end.
  4. If a file is broken, the next candidate is tried; if there is no full copy the **official trailer**
     (TMDB `videos`, YouTube embed) plays as a fallback.
  5. Owner-provided authorized streams in `site/streams.json` still take priority
     (movie → HLS/MP4 URL; tv → `{season: {episode: {hls}}}`).

  **Legality:** only items in archive.org's curated collections (`feature_films`, `classic_tv`,
  `classic_cartoons`, `animationandcartoons`, `SciFi_Horror`, `moviesandfilms`, `silent_films`, `short_films`,
  `Prelinger`) are accepted. User uploads (`opensource_movies`) are rejected — they include pirated copies.
  Copyrighted titles therefore show the official trailer instead of a full film. No scraping, no re-hosting.
  The details page (`title.html`) shows a badge when a full copy exists ("مشاهدة الفيلم كاملاً" /
  "مشاهدة الحلقات كاملة — N حلقة").

---

## 🧪 Local development

```bash
node site/build.mjs          # build
./serve.sh 8080              # build + serve http://localhost:8080
```
Open: `/`, `/live.html`, `/movies.html`, `/series.html`, `/anime.html`, `/trending.html`, `/search.html`,
`/title.html?type=movie&id=550`, `/player.html?ch=bein_sport_hd`, `/player.html`.

## 🚀 Deployment

Push to `main` → `.github/workflows/pages.yml` builds with `SITE_URL=https://<owner>.github.io/<repo>`,
injects TMDB config from Actions secrets/variables and deploys `site/` to GitHub Pages.
Set the repo secrets/variables listed above, then re-run the workflow (`Actions → Deploy site to GitHub Pages → Run workflow`).

## 🧭 Notes

- Arabic RTL UI (`dir="rtl"`), Tahoma/Segoe UI — same look as the original site.
- Fully responsive: desktop, tablet, mobile (horizontal scroll rails on phones), reduced-motion support.
- Images are lazy-loaded with `IntersectionObserver`, fade-in and a placeholder fallback.
- Original IPTV data (27 channels, `channels.json`, per-channel pages, logo SVGs) is untouched.
