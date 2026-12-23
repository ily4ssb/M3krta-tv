/**
 * M3EKRTA TV — TMDB proxy (optional backend, Cloudflare Workers)
 * ------------------------------------------------------------------
 * Keeps the TMDB credential on the server: the browser only ever
 * talks to this worker, which injects the API key and enforces CORS
 * for your own origins.
 *
 * Deploy:
 *   - Cloudflare dashboard → Workers → Create → paste this file
 *     (or `npx wrangler deploy worker/tmdb-proxy.js --name m3krta-tmdb`)
 *   - Settings → Variables (encrypt):  TMDB_API_KEY  = your v3 key
 *                                      TMDB_READ_TOKEN = your v4 token (optional, preferred)
 *   - Settings → Variables:            ALLOWED_ORIGINS = https://ily4ssb.github.io,http://localhost:8080
 *   - Build the site with:             TMDB_PROXY_URL=https://<worker>.workers.dev node site/build.mjs
 *
 * Routes:  GET /tmdb/<path>?<query>   →  https://api.themoviedb.org/3/<path>?<query>
 *          GET /health                →  { ok: true }
 */

const UPSTREAM = 'https://api.themoviedb.org/3';
const CACHE_TTL = 3600; // seconds — public catalog data is stable

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin') || '';
    const allowed = (env.ALLOWED_ORIGINS || 'https://ily4ssb.github.io,http://localhost:8080')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    // Allow exact origins plus any *.github.io preview of the project
    const isAllowed = allowed.includes(origin) || /^https:\/\/[a-z0-9-]+\.github\.io$/i.test(origin) || origin === '';
    const cors = {
      'Access-Control-Allow-Origin': isAllowed && origin ? origin : allowed[0] || '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Vary': 'Origin',
    };

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'GET') return json({ ok: false, error: 'method not allowed' }, 405, cors);

    if (url.pathname === '/health') return json({ ok: true, service: 'm3krta-tmdb' }, 200, cors);
    if (!url.pathname.startsWith('/tmdb/')) return json({ ok: false, error: 'use /tmdb/<tmdb path>' }, 404, cors);

    const path = url.pathname.slice('/tmdb'.length); // starts with /
    if (!/^\/[a-zA-Z0-9_\-/]+$/.test(path)) return json({ ok: false, error: 'invalid path' }, 400, cors);

    const key = env.TMDB_API_KEY || '';
    const token = env.TMDB_READ_TOKEN || '';
    if (!key && !token) return json({ ok: false, error: 'TMDB key not configured on server' }, 500, cors);

    const target = new URL(UPSTREAM + path);
    for (const [k, v] of url.searchParams) target.searchParams.set(k, v);
    if (!target.searchParams.has('language')) target.searchParams.set('language', 'en-US');
    if (key && !token) target.searchParams.set('api_key', key);

    const headers = { Accept: 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;

    // Edge cache (per URL)
    const cache = caches.default;
    const cacheKey = new Request(target.toString(), { method: 'GET' });
    let res = await cache.match(cacheKey);
    if (!res) {
      res = await fetch(target.toString(), { headers });
      if (res.ok) {
        const cloned = new Response(res.clone().body, res);
        cloned.headers.set('Cache-Control', `public, max-age=${CACHE_TTL}`);
        // caches.default.put — best effort (never fail the request on cache errors)
        try { await cache.put(cacheKey, cloned.clone()); } catch (e) {}
      }
    }

    const out = new Response(res.body, {
      status: res.status,
      statusText: res.statusText,
      headers: {
        ...cors,
        'Content-Type': res.headers.get('Content-Type') || 'application/json',
        'Cache-Control': res.ok ? `public, max-age=${CACHE_TTL}` : 'no-store',
      },
    });
    return out;
  },
};

function json(obj, status, cors) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  });
}
