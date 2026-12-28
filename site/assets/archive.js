/* ============================================================
   M3EKRTA TV — authorized full movies / series / anime sources
   ------------------------------------------------------------
   Internet Archive (archive.org) is a public library that hosts
   authorized / public-domain full films, classic TV episodes and
   anime. Its search + metadata APIs are open (CORS *), so the
   browser can talk to it directly — no key needed.

   Flow:
     1. TMDB gives the catalog (poster, overview, cast, rating).
     2. When a title is opened, we look for it on Internet Archive:
          - by title/year → advancedsearch "mediatype:movies AND title:(...)"
     3. The best matching IA item's files become the playable
        sources (single MP4 for movies; one file per episode for TV).
     4. Only CURATED / public-domain collections are accepted.

   IMPORTANT: this module NEVER returns trailers, clips or YouTube
   URLs. Every returned source is a full-length video file that is
   matched to the requested title and (for series) to the requested
   season + episode number.
   ============================================================ */
(function () {
  'use strict';

  var SEARCH = 'https://archive.org/advancedsearch.php';
  var META = 'https://archive.org/metadata/';
  var DOWNLOAD = 'https://archive.org/download/';
  /* Curated, moderated archive.org collections (public-domain / licensed material).
     User uploads (`opensource_movies`) are NOT trusted: uploaders can (and do)
     put pirated films there and tag them with a CC/public-domain license URL.
     Only items filed in these curated collections are accepted. */
  var LEGAL_COLLECTIONS = ['feature_films', 'classic_tv', 'classic_cartoons', 'animationandcartoons', 'SciFi_Horror', 'moviesandfilms', 'silent_films', 'short_films', 'Prelinger', 'animes', 'animation', 'anime', 'tvseries', 'television'];
  var LEGAL_COLL_QUERY = '(collection:(' + LEGAL_COLLECTIONS.join(' OR ') + '))';
  function isLegalItem(md) {
    md = md || {};
    var cols = md.collection;
    if (typeof cols === 'string') cols = [cols];
    cols = cols || [];
    return cols.some(function (c) { return LEGAL_COLLECTIONS.indexOf(c) >= 0; });
  }
  var TTL = 12 * 3600 * 1000;
  var PREFIX = 'm3ia:';
  var mem = {};
  var queue = [], active = 0, MAXQ = 3;

  function safe(fn, fb) { try { return fn(); } catch (e) { return fb; } }
  /* English stop words are ignored when comparing titles */
  var STOP = { the: 1, a: 1, an: 1, of: 1, and: 1, in: 1, on: 1, to: 1, for: 1, with: 1, at: 1, by: 1, from: 1, is: 1, it: 1, its: 1, part: 1, full: 1, movie: 1, film: 1, complete: 1, series: 1, season: 1, seasons: 1, episode: 1, episodes: 1, english: 1, dub: 1, dubbed: 1, sub: 1, subbed: 1, subs: 1, restored: 1, remastered: 1, classic: 1, original: 1, edition: 1, collection: 1, ii: 1, iii: 1, iv: 1 };
  function lsGet(k) { return safe(function () { return JSON.parse(localStorage.getItem(k) || 'null'); }, null); }
  function lsSet(k, v) { safe(function () { localStorage.setItem(k, JSON.stringify(v)); }); }

  function pump() {
    while (active < MAXQ && queue.length) {
      var job = queue.shift(); active++;
      job.fn().then(job.ok, job.err).then(function () { active--; pump(); });
    }
  }
  function limit(fn) { return new Promise(function (res, rej) { queue.push({ fn: fn, ok: res, err: rej }); pump(); }); }

  function getJSON(url) {
    var key = PREFIX + url;
    if (mem[key] && Date.now() - mem[key].t < TTL) return Promise.resolve(mem[key].d);
    var c = lsGet(key);
    if (c && Date.now() - c.t < TTL) { mem[key] = c; return Promise.resolve(c.d); }
    return limit(function () {
      var ctrl = new AbortController();
      var timer = setTimeout(function () { try { ctrl.abort(); } catch (e) { } }, 20000);
      return fetch(url, { signal: ctrl.signal }).then(function (r) {
        clearTimeout(timer);
        if (!r.ok) throw new Error('archive.org ' + r.status);
        return r.json();
      }, function (e) { clearTimeout(timer); throw e; });
    }).then(function (d) {
      var v = { t: Date.now(), d: d };
      mem[key] = v;
      safe(function () { if (JSON.stringify(d).length < 300000) localStorage.setItem(key, JSON.stringify(v)); });
      return d;
    });
  }

  /* ---------- low-level API ---------- */
  function search(q, opts) {
    opts = opts || {};
    var p = new URLSearchParams();
    p.set('q', q);
    ['identifier', 'title', 'year', 'description', 'downloads', 'licenseurl', 'creator', 'collection', 'subject'].forEach(function (f) { p.append('fl[]', f); });
    p.set('rows', String(opts.rows || 8));
    p.set('page', String(opts.page || 1));
    p.set('output', 'json');
    p.set('sort[]', (opts.sort || 'downloads desc'));
    return getJSON(SEARCH + '?' + p.toString()).then(function (d) {
      return (d && d.response && d.response.docs) || [];
    });
  }
  function metadata(id) {
    return getJSON(META + encodeURIComponent(id));
  }

  /* ---------- helpers ---------- */
  function cleanTitle(s) {
    s = String(s || '');
    s = s.replace(/\(\s*(19|20)\d{2}\s*\)/g, ' ');
    s = s.replace(/\b(19|20)\d{2}\b/g, ' ');
    s = s.replace(/\b(1080p|720p|480p|hd|4k|bluray|blu-ray|dvdrip|webrip|x264|h264|hevc)\b/gi, ' ');
    s = s.replace(/\b(complete|full|series|season|episodes?|english|dub|subs?|subbed|dubbed|restored|remastered)\b/gi, ' ');
    s = s.replace(/[^\p{L}\p{N}\s]/gu, ' ');
    return s.replace(/\s+/g, ' ').trim().toLowerCase();
  }
  function tokens(s) { return cleanTitle(s).split(' ').filter(function (t) { return t.length > 1 && !STOP[t]; }); }
  /* words that may legitimately accompany a title on archive.org without
     changing WHICH title it is (seasons, episode counts, quality, "complete").
     Lets "The Twilight Zone - Complete Season 3 (restored)" match
     "The Twilight Zone", while "The Giant of Metropolis" does NOT match
     "Metropolis". */
  var QUALIFIER = {};
  ('complete full season seasons episode episodes ep eps part volume vol restored remastered ' +
   'colorized colourised color hd hq dvd rip x264 x265 h264 h265 1080p 720p 480p 360p bluray ' +
   'webrip web dl tv series movie film anime classic english dubbed subbed subs subtitles ' +
   'audio eng dub sub version uncut original new old quality avi mp4 mkv vhs and').split(' ')
    .forEach(function (w) { QUALIFIER[w] = 1; });
  function similarity(a, b) {
    var ta = tokens(a), tb = tokens(b);
    if (!ta.length || !tb.length) return 0;
    var setA = {}, setB = {};
    ta.forEach(function (t) { setA[t] = 1; }); tb.forEach(function (t) { setB[t] = 1; });
    var hit = 0;
    Object.keys(setA).forEach(function (t) { if (setB[t]) hit++; });
    var jaccard = hit / Math.max(Object.keys(setA).length, Object.keys(setB).length);
    /* How many tokens of `cand` are NOT explained by the requested title:
       shared tokens + harmless qualifiers + years/numbers are all fine;
       anything else (another film's word) is a "foreign" token. */
    function foreignCount(candSet, reqSet) {
      var foreign = 0;
      Object.keys(candSet).forEach(function (t) {
        if (reqSet[t] || QUALIFIER[t]) return;
        if (/^(19|20)\d{2}$/.test(t) || /^\d{1,4}$/.test(t)) return;
        foreign++;
      });
      return foreign;
    }
    var A = Object.keys(setA), B = Object.keys(setB);
    var candSet = A.length >= B.length ? setA : setB;
    var reqSet = A.length >= B.length ? setB : setA;
    var reqLen = Object.keys(reqSet).length;
    // containment only counts when every requested token is present and the
    // candidate has no foreign (non-qualifier) tokens.
    var allReqHit = 0;
    Object.keys(reqSet).forEach(function (t) { if (candSet[t]) allReqHit++; });
    var containment = (allReqHit === reqLen) ? (foreignCount(candSet, reqSet) === 0 ? 1 : reqLen / (reqLen + foreignCount(candSet, reqSet))) : allReqHit / (reqLen + foreignCount(candSet, reqSet));
    return Math.max(jaccard, containment * 0.85);
  }

  /* ---- file filters: NEVER accept a trailer / clip / sample / youtube link ---- */
  function isTrailerLike(f) {
    var n = String(f.name || f.title || '').toLowerCase();
    return /\b(trailer|teaser|promo|clip|sample|preview|interview|making[- ]?of|featurette|behind[- ]?the[- ]?scenes|extract|excerpt|highlights)\b/.test(n);
  }
  function isVideoFile(f) {
    var n = String(f.name || '').toLowerCase();
    if (!/\.(mp4|m4v|webm|ogv|mov|mkv|avi|mpeg|mpg|ts)$/.test(n)) return false;
    if (/\.(mp3|wav|flac|ogg|m4a|srt|vtt|jpg|png|gif|json|txt|xml)$/.test(n)) return false;
    if (isTrailerLike(f)) return false;
    return true;
  }
  /* parse a length field like "93.41" (seconds) or "1:32:10" (h:mm:ss) */
  function parseLength(v) {
    if (v == null) return 0;
    if (typeof v === 'number') return v;
    var s = String(v).trim();
    if (!s) return 0;
    if (s.indexOf(':') >= 0) {
      var p = s.split(':').map(Number).reverse();
      var t = 0, mul = 1;
      p.forEach(function (x) { t += (x || 0) * mul; mul *= 60; });
      return t;
    }
    var n = parseFloat(s);
    return isNaN(n) ? 0 : n;
  }
  function fileLength(f) { return parseLength(f.length || f.runtime || 0); }

  /* Episode number from a filename vs. from the file's inner title.
     We deliberately read the FILENAME first because archive.org derivative
     files share their parent's `title` metadata field. */
  function episodeNumber(f) {
    var n = String(f.name || '').replace(/\.[a-z0-9]+$/i, '');
    var m;
    // S01E02 / s1 e2 / S01.E02
    if ((m = n.match(/\bS(\d{1,2})\s*[.\-_ ]?\s*E(\d{1,3})\b/i))) return parseInt(m[2], 10);
    // 1x02 / 01x02
    if ((m = n.match(/\b(\d{1,2})\s*x\s*(\d{1,3})\b/i))) return parseInt(m[2], 10);
    // "Episode 3" / "Ep 3" / "E03" / "Part 3" / "Chapter 3"
    if ((m = n.match(/\b(?:episode|ep\.?|part|chapter|e)\s*[.\-_ ]?\s*(\d{1,3})\b/i))) return parseInt(m[1], 10);
    // "Series Name - 018 - Episode Title" / "Series - 18.mp4" / "Incident - 12"
    if ((m = n.match(/\s[-–]\s*(\d{1,3})\s*[-–:.]\s+/))) return parseInt(m[1], 10);
    if ((m = n.match(/^\s*(\d{1,3})\s*[-._ ]\s+/))) return parseInt(m[1], 10);
    // trailing bare number: "Series - Episode Name 07" / "title 007"
    if ((m = n.match(/\s[-–]\s*(\d{1,3})\s*$/))) return parseInt(m[1], 10);
    if ((m = n.match(/\b(\d{1,3})\s*$/))) { /* too loose on its own → ignored */ }
    // "prefix - 12 - ..." (freeform)
    if ((m = n.match(/^\s*(?:[A-Za-z0-9']+ ){1,6}[-_ ](\d{1,2})\s*[-._ ]/))) return parseInt(m[1], 10);
    if ((m = n.match(/^((?:19|20)\d{2}[-_ ]\d{2}[-_ ]\d{2})\s*[-._ ]?\s*(\d{1,2})$/))) return parseInt(m[2], 10);
    return null;
  }
  function seasonNumber(f) {
    var n = String(f.name || '').replace(/\.[a-z0-9]+$/i, '');
    var m;
    if ((m = n.match(/\bS(\d{1,2})\s*[.\-_ ]?\s*E\d{1,3}\b/i))) return parseInt(m[1], 10);
    if ((m = n.match(/\bSeason\s*(\d{1,2})\b/i))) return parseInt(m[1], 10);
    if ((m = n.match(/\b(\d{1,2})\s*x\s*\d{1,3}\b/i))) return parseInt(m[1], 10);
    if ((m = n.match(/\bS(\d{1,2})\b/i))) return parseInt(m[1], 10);
    return null;
  }
  function epTitle(f, n) {
    var t = String(f.name || '').replace(/\.[a-z0-9]+$/i, '');
    t = t.split('/').pop();
    t = t.replace(/[._]+/g, ' ');
    t = t.replace(/^.*?\b\d{1,2}\s*x\s*\d{1,3}\b\s*[-–:]?\s*/i, '');
    t = t.replace(/^.*?\bS\d{1,2}\s*E\d{1,3}\b\s*[-–:]?\s*/i, '');
    t = t.replace(/^.*?\b(?:episode|ep|part|chapter)\s*\.?\s*\d{1,3}\b\s*[-–:]?\s*/i, '');
    t = t.replace(/^.*?\b\d{1,2}\b\s*[-–:]\s*/, '');
    t = t.replace(/\(\s*\d{3,4}p[^)]*\)/ig, ' ').replace(/\b\d{3,4}p\b.*$/i, ' ');
    t = t.replace(/\b(bluray|blu-ray|webrip|web-dl|x264|x265|h264|h265|hevc|aac|dvdrip|hdtv|remux|512kb|ia)\b.*$/i, ' ');
    t = t.replace(/\b(colorized|colourised|colour|restored|remastered|hd|full|episode|complete|uncut|original|version)\b/gi, ' ');
    t = t.replace(/\(\s*\)/g, ' ');
    t = t.replace(/\s+/g, ' ').replace(/^[\s\-–—:_]+|[\s\-–—:_]+$/g, '').trim();
    if (!t || t.length < 2 || /^(ia|video|file|movie|main|mpeg4|ogg video|h\.?264|colorized|restored|hd)$/i.test(t)) return 'الحلقة ' + n;
    return t.charAt(0).toUpperCase() + t.slice(1);
  }
  function fileUrl(itemId, f) {
    // encode each path segment exactly once (spaces → %20, not %2520)
    return DOWNLOAD + encodeURIComponent(itemId) + '/' + String(f.name).split('/').map(encodeURIComponent).join('/');
  }
  function thumb(itemId) {
    return 'https://archive.org/services/img/' + encodeURIComponent(itemId);
  }
  function parseYear(d) {
    if (d.year) return String(d.year);
    if (d.date) return String(d.date).slice(0, 4);
    return '';
  }
  function plainDescription(d) {
    var s = String(d.description || '');
    s = s.replace(/<[^>]*>/g, ' ').replace(/&[a-z]+;/gi, ' ').replace(/\s+/g, ' ').trim();
    return s;
  }

  /* format preference order for browser playback */
  function formatRank(name) {
    var n = String(name || '').toLowerCase();
    if (/\.mp4$/.test(n)) return 5;
    if (/\.m4v$/.test(n)) return 4;
    if (/\.webm$/.test(n)) return 3;
    if (/\.ogv$/.test(n)) return 2;
    if (/\.mov$/.test(n)) return 2;
    if (/\.mkv$/.test(n)) return 1;
    if (/\.mpg$|\.mpeg$/.test(n)) return 1;
    return 0;
  }
  /* browsers start playing a stream far faster when the file is not multi-GB.
     Used only as a tie-break AFTER format + height so we still pick the best
     encode, but among equal-height encodes the lighter one goes first. */
  function streamFriendly(f) {
    var sz = f.size || 0;
    if (!sz) return 3;
    if (sz <= 900 * 1024 * 1024) return 3;      // <= 900 MB
    if (sz <= 2 * 1024 * 1024 * 1024) return 2; // <= 2 GB
    return 1;
  }
  /* order the encodes of one episode: best format, then best height, then lighter */
  function sortEpisodeSources(files) {
    return files.slice().sort(function (a, b) {
      var pa = formatRank(a.name), pb = formatRank(b.name);
      if (pb !== pa) return pb - pa;
      if ((b.height || 0) !== (a.height || 0)) return (b.height || 0) - (a.height || 0);
      var fa = streamFriendly(a), fb = streamFriendly(b);
      if (fb !== fa) return fb - fa;
      return (b.length || 0) - (a.length || 0);
    });
  }
  /* pick the best playable, longest, non-trailer video file of an item.
     Returns the primary file + every other usable encode as a fallback. */
  function collectVideoFiles(files, item) {
    var isMovieLike = item && item.isSeries !== true;
    var list = (files || []).filter(isVideoFile).map(function (f) {
      return {
        name: f.name, url: '', title: f.title || '',
        length: fileLength(f), height: f.height ? +f.height : 0,
        size: f.size ? +f.size : 0, format: f.format || '',
        season: seasonNumber(f), number: episodeNumber(f)
      };
    }).filter(function (v) { return !v.size || v.size > 5 * 1024 * 1024; });
    // sort: mp4 first, highest resolution, longest
    list.sort(function (a, b) {
      var pa = formatRank(a.name), pb = formatRank(b.name);
      if (pb !== pa) return pb - pa;
      if ((b.height || 0) !== (a.height || 0)) return (b.height || 0) - (a.height || 0);
      return (b.length || 0) - (a.length || 0);
    });
    return list;
  }

  /* ---------- pick the best IA item for a TMDB title ---------- */
  function findItem(tmdb) {
    var title = tmdb.title || tmdb.name || '';
    if (!title) return Promise.resolve(null);
    var year = (tmdb.release_date || tmdb.first_air_date || '').slice(0, 4);
    var qTitle = title.replace(/["'()]/g, ' ').trim();
    var base = 'mediatype:movies AND title:("' + qTitle + '")';
    var legal = ' AND (' + LEGAL_COLL_QUERY + ')';
    var queries = [base + legal];
    if (tmdb.type === 'tv') {
      queries = [
        base + ' AND (title:(complete) OR title:(series) OR title:(seasons) OR title:(season))' + legal,
        base + ' AND collection:(classic_tv)' + legal,
        base + legal
      ];
    }
    var seen = {}, all = [];
    function collect(list) { (list || []).forEach(function (d) { if (d && d.identifier && !seen[d.identifier]) { seen[d.identifier] = 1; all.push(d); } }); }
    return Promise.all(queries.map(function (q) { return search(q, { rows: 40, sort: 'downloads desc' }).catch(function () { return []; }); }))
      .then(function (lists) {
        lists.forEach(collect);
        if (!all.length) return null;
        var scored = all.map(function (d) {
          var sim = similarity(d.title, title);
          var y = parseYear(d);
          var score = sim * 10 + Math.min(10, Math.log10(1 + (d.downloads || 0)));
          if (year && y) {
            var diff = Math.abs(+y - +year);
            if (diff <= 1) score += 6;
            else if (diff <= 3) score += 3;
            else if (diff > 8) score -= 5;
          }
          var yt = String(d.title || '').match(/\b(19\d{2}|20[0-2]\d)\b/);
          if (year && yt) {
            var d2 = Math.abs(+yt[1] - +year);
            if (d2 <= 1) score += 4; else if (d2 > 8) score -= 4;
          }
          if (tmdb.type === 'tv' && /complete|series|seasons?\s*1\s*-\s*\d|all\s+episodes/i.test(String(d.title || ''))) score += 4;
          return { d: d, score: score, sim: sim };
        }).filter(function (x) { return x.sim >= 0.6; });
        if (!scored.length) return null;
        scored.sort(function (a, b) { return b.score - a.score; });
        if (tmdb.type !== 'tv') {
          // movie: prefer the first match whose main video is a real feature (>= 30 min), else best score
          var topM = scored.slice(0, 12);
          return Promise.all(topM.map(function (c) {
            return metadata(c.d.identifier).then(function (m) {
              var files = collectVideoFiles((m && m.files) || []);
              var maxLen = 0;
              files.forEach(function (f) { if (f.length > maxLen) maxLen = f.length; });
              var mdt = (m && m.metadata) || {};
              var myear = parseYear(mdt);
              return { d: c.d, len: maxLen, score: c.score, myear: myear, mtitle: mdt.title || '' };
            }).catch(function () { return { d: c.d, len: 0, score: c.score, myear: '', mtitle: '' }; });
          })).then(function (res) {
            var full = res.filter(function (r) { return r.len >= 30 * 60; });
            if (!full.length) return null;
            if (year) {
              // drop items whose full metadata year clearly differs from the requested year
              var matchYear = full.filter(function (r) {
                var yy = r.myear || '';
                if (!yy) { var yt = String(r.mtitle || '').match(/\b(19\d{2}|20[0-2]\d)\b/); yy = yt ? yt[1] : ''; }
                return !yy || Math.abs(+yy - +year) <= 2;
              });
              if (matchYear.length) full = matchYear;
              else return null;  // no year-compatible full copy → don't serve a different film
            }
            full.sort(function (a, b) { return b.score - a.score; });
            return full[0].d;
          });
        }
        // For TV, pick the candidate with the MOST episodes (check the top candidates' metadata)
        var top = scored.slice(0, 24);
        return Promise.all(top.map(function (c) {
          return metadata(c.d.identifier).then(function (m) {
            var files = collectVideoFiles((m && m.files) || []);
            var nums = {};
            var maxLen = 0;
            files.forEach(function (f) {
              if (f.number != null) nums[f.number] = 1;
              if (f.length > maxLen) maxLen = f.length;
            });
            var mdt = (m && m.metadata) || {};
            var metaYear = parseYear(mdt) || '';
            return { d: c.d, n: files.length, distinct: Object.keys(nums).length, len: maxLen, score: c.score,
              mdTitle: mdt.title || '', mdYear: metaYear, mdDesc: plainDescription(mdt) };
          }).catch(function () { return { d: c.d, n: 0, distinct: 0, len: 0, score: c.score, mdTitle: '', mdYear: '' }; });
        })).then(function (res) {
          // accept either a multi-episode compilation OR a single full-length feature
          var multi = res.filter(function (r) { return r.distinct >= 2 || (r.n >= 1 && r.len >= 40 * 60); });
          if (!multi.length) return null;
          if (year) {
            var yearOf = function (r) {
              var y = r.mdYear || parseYear(r.d);
              if (y) return y;
              // check the full metadata title first, then fall back to the description
              // (archive search docs truncate titles; "1961, TV series" lives in desc)
              var yt = String(r.mdTitle || '').match(/\((19\d{2}|20[0-2]\d)[,)]/) || String(r.mdTitle || '').match(/\b(19\d{2}|20[0-2]\d)\b/);
              if (yt) return yt[1];
              var dt = String(r.mdDesc || '').match(/\((19\d{2}|20[0-2]\d)[,)]/) || String(r.mdDesc || '').match(/\b(19\d{2}|20[0-2]\d)\b/);
              return dt ? dt[1] : '';
            };
            var fresh = multi.filter(function (r) {
              var yy = yearOf(r);
              return !yy || Math.abs(+yy - +year) <= 2;
            });
            // keep only year-matching items, unless that would leave nothing
            if (fresh.length) multi = fresh;
            else {
              // nothing matches the requested year → return no full copy rather than
              // silently serving a different (e.g. remake) series' episodes
              var sameYearAmongAll = multi.some(function (r) { return yearOf(r) === String(year); });
              if (!sameYearAmongAll && multi.some(function (r) {
                var yy = yearOf(r);
                return yy && Math.abs(+yy - +year) > 2;
              })) return null;
            }
          }
          multi.sort(function (a, b) {
            if (b.distinct !== a.distinct) return b.distinct - a.distinct;
            return b.score - a.score;
          });
          return multi[0].d;
        });
      });
  }

  /* ---------- turn an IA item into { episodes } (movie = 1 episode) ----------
     Every episode holds a list of `sources` (fallback encodes) so the player
     can switch file automatically when one encode fails. */
  function inspectItem(itemId, opts) {
    opts = opts || {};
    return metadata(itemId).then(function (m) {
      if (!m || !m.files) return null;
      var md = m.metadata || {};
      if (!isLegalItem(md)) return null;

      var raw = m.files.filter(function (f) {
        var n = String(f.name || '').toLowerCase();
        if (!/\.(mp4|m4v|webm|ogv|mov|mkv|avi|mpeg|mpg|ts)$/.test(n)) return false;
        if (isTrailerLike(f)) return false;
        return true;
      }).map(function (f) {
        return {
          name: f.name, title: f.title || '', url: fileUrl(itemId, f),
          length: parseLength(f.length || f.runtime || 0), height: f.height ? +f.height : 0,
          size: f.size ? +f.size : 0, format: f.format || '',
          source: f.source || 'original'
        };
      }).filter(function (v) { return !v.size || v.size > 5 * 1024 * 1024; });

      /* subtitle sidecars (.vtt / .srt) -> exposed for the player's subtitle dropdown */
      var subtitleFiles = m.files.filter(function (f) {
        return /\.(vtt|srt)$/i.test(String(f.name || ''));
      }).slice(0, 8).map(function (f) {
        return {
          name: f.name, url: fileUrl(itemId, f),
          label: (String(f.title || f.name || '').replace(/\.[a-z0-9]+$/i, '').replace(/[._]+/g, ' ').trim()) || 'ترجمة',
          lang: (String(f.name || '').match(/\.([a-z]{2,3})\.(vtt|srt)$/i) || [])[1] || 'und'
        };
      });

      // de-dupe identical paths
      var seenName = {};
      raw = raw.filter(function (v) { if (seenName[v.name]) return false; seenName[v.name] = 1; return true; });

      // resolve season/episode numbers from the filename (not the shared title),
      // then group the encodes that belong to the same episode.
      var byKey = {}, hasSeasonInfo = false;
      raw.forEach(function (v) {
        var n = episodeNumber(v);
        var sn = seasonNumber(v);
        v.number = n;
        v.season = sn;
        if (sn != null) hasSeasonInfo = true;
      });

      /* group: key = season*1000 + episode ; keep every encode sorted best-first */
      var groups = {};
      raw.forEach(function (v) {
        var k;
        if (v.number != null) k = (v.season || 1) * 1000 + v.number;
        else k = 0; // unnumbered (movie / single-file compilation)
        if (!groups[k]) groups[k] = { season: v.season || 1, number: v.number, files: [] };
        groups[k].files.push(v);
      });
      Object.keys(groups).forEach(function (k) {
        groups[k].files = sortEpisodeSources(groups[k].files);
      });

      var keys = Object.keys(groups).map(Number);
      var numberedKeys = keys.filter(function (k) { return k > 0; }).sort(function (a, b) { return a - b; });
      var unnumbered = groups[0] || null;

      var isSeries = numberedKeys.length >= 2;
      var eps = [];
      if (isSeries) {
        numberedKeys.forEach(function (k) {
          var g = groups[k];
          var files = g.files;
          // skip micro-clips inside compilation items (each real episode is > 5 min)
          if (files[0] && files[0].length && files[0].length < 240) return;
          var best = files[0];
          eps.push({
            number: g.number, season: g.season, title: epTitle(best, g.number),
            url: best.url, length: best.length, height: best.height, size: best.size, name: best.name,
            sources: files.slice(0, 4).map(function (f, i) {
              return { url: f.url, quality: f.height ? f.height + 'p' : (i === 0 ? 'HD' : 'SD'), type: typeOfUrl(f.url), label: 'Internet Archive', name: f.name, length: f.length };
            })
          });
        });
        if (eps.length < 2) isSeries = false;
      }
      if (!isSeries) {
        // movie, or a series item that is actually a single long file
        var pool = [];
        if (unnumbered) pool = unnumbered.files.slice();
        numberedKeys.forEach(function (k) { pool = pool.concat(groups[k].files); });
        pool.sort(function (a, b) {
          var pa = formatRank(a.name), pb = formatRank(b.name);
          if (pb !== pa) return pb - pa;
          var fa = streamFriendly(a), fb = streamFriendly(b);
          if (fb !== fa) return fb - fa;
          return (b.length || 0) - (a.length || 0);
        });
        if (!pool.length) return null;
        var mv = pool[0];
        // a movie needs to be a real feature-length file (>= 20 min). Otherwise no full copy.
        if (mv.length && mv.length < 20 * 60) return null;
        /* HARD RULE: when a SERIES is requested but the item is a single
           unnumbered mega-file, that file is a compilation — not "episode N".
           Refuse it (the player will show the clean unavailable state for the
           requested episode) instead of serving the wrong content. */
        if (opts.isSeriesRequest) {
          var singleFiles = keys.filter(function (k) { return k > 0; }).length;
          if (!isSeries && singleFiles === 0) return null;
        }
        eps = [{
          number: 1, season: 0, title: md.title || itemId, url: mv.url,
          length: mv.length, height: mv.height, size: mv.size, name: mv.name,
          sources: pool.slice(0, 4).map(function (f, i) {
            return { url: f.url, quality: f.height ? f.height + 'p' : (i === 0 ? 'HD' : 'SD'), type: typeOfUrl(f.url), label: 'Internet Archive', name: f.name, length: f.length };
          })
        }];
      }

      var seasonList = [];
      if (hasSeasonInfo || (isSeries && eps.length)) {
        var bySeason = {};
        eps.forEach(function (e) { (bySeason[e.season || 1] || (bySeason[e.season || 1] = [])).push(e.number); });
        seasonList = Object.keys(bySeason).map(Number).sort(function (a, b) { return a - b; }).map(function (sn) {
          return { season: sn, count: bySeason[sn].length, episodes: bySeason[sn].sort(function (a, b) { return a - b; }) };
        });
      }
      return {
        itemId: itemId,
        title: md.title || itemId,
        description: plainDescription(md),
        year: parseYear(md),
        creator: md.creator || '',
        license: md.licenseurl || '',
        thumb: thumb(itemId),
        totalLength: eps.reduce(function (s, e) { return s + (e.length || 0); }, 0),
        isSeries: isSeries,
        hasSeasonInfo: !!hasSeasonInfo,
        seasons: seasonList,
        episodes: eps,
        subtitleFiles: subtitleFiles
      };
    }).catch(function () { return null; });
  }

  function typeOfUrl(u) {
    var s = String(u || '').split('?')[0].toLowerCase();
    if (/\.m3u8$/.test(s) || /\.mpd$/.test(s)) return 'hls';
    return 'mp4';
  }

  /**
   * resolve(tmdb) → { itemId, title, description, episodes:[{number,title,url,sources,length}], ... } | null
   * Returns null when no authorized full-length copy exists. NEVER returns a trailer.
   */
  function resolve(tmdb) {
    return findItem(tmdb).then(function (best) {
      if (!best) return null;
      var isSeriesRequest = tmdb.type === 'tv';
      return inspectItem(best.identifier, { isSeriesRequest: isSeriesRequest }).then(function (item) {
        if (!item || !item.episodes.length) return null;
        item.matchTitle = best.title;
        return item;
      });
    }).catch(function () { return null; });
  }

  /* ---------- browse IA directly (fallback when TMDB has no IA match) ---------- */
  function browse(query, opts) {
    return search(query, opts || { rows: 24 }).then(function (docs) {
      return docs.map(function (d) {
        return { identifier: d.identifier, title: d.title || d.identifier, year: parseYear(d), downloads: d.downloads || 0, thumb: thumb(d.identifier), description: plainDescription(d) };
      });
    });
  }

  window.ARCHIVE = {
    resolve: resolve, browse: browse, inspectItem: inspectItem, findItem: findItem,
    search: search, metadata: metadata, thumb: thumb, fileUrl: fileUrl,
    cleanTitle: cleanTitle, similarity: similarity, episodeNumber: episodeNumber, seasonNumber: seasonNumber,
    isLegalItem: isLegalItem, LEGAL_COLLECTIONS: LEGAL_COLLECTIONS,
    plainDescription: plainDescription, isTrailerLike: isTrailerLike, formatRank: formatRank, sortEpisodeSources: sortEpisodeSources
  };
})();