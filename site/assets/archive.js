/* ============================================================
   M3EKRTA TV — full movies / series / anime via Internet Archive
   ------------------------------------------------------------
   Internet Archive (archive.org) is a public library that hosts
   authorized / public-domain full films, classic TV episodes and
   anime. Its search + metadata APIs are open (CORS *), so the
   browser can talk to it directly — no key needed.

   Flow:
     1. TMDB gives the catalog (poster, overview, cast, rating).
     2. When a title is opened, we look for it on Internet Archive:
          - by TMDB id    →  "" external ids"" not available for IA, so
          - by title/year →  advancedsearch "mediatype:movies AND title:(...)"
     3. The best matching IA item's files become the playable
        sources (single MP4 for movies; one file per episode for TV).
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
  var LEGAL_COLLECTIONS = ['feature_films', 'classic_tv', 'classic_cartoons', 'animationandcartoons', 'SciFi_Horror', 'moviesandfilms', 'silent_films', 'short_films', 'Prelinger'];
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
  /* English + Arabic stop words are ignored when comparing titles */
  var STOP = { the:1, a:1, an:1, of:1, and:1, in:1, on:1, to:1, for:1, with:1, at:1, by:1, from:1, is:1, it:1, its:1, part:1, full:1, movie:1, film:1, complete:1, series:1, season:1, seasons:1, episode:1, episodes:1, english:1, dub:1, dubbed:1, sub:1, subbed:1, subs:1, restored:1, remastered:1, classic:1, original:1, edition:1, collection:1, in:1, ii:1, iii:1, iv:1 };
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
    if (opts.rows === 1) p.set('rows', '1');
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
    // drop year suffixes, resolution tags, archive noise
    s = s.replace(/\(\s*(19|20)\d{2}\s*\)/g, ' ');
    s = s.replace(/\b(19|20)\d{2}\b/g, ' ');
    s = s.replace(/\b(1080p|720p|480p|hd|4k|bluray|blu-ray|dvdrip|webrip|x264|h264|hevc)\b/gi, ' ');
    s = s.replace(/\b(complete|full|series|season|episodes?|english|dub|subs?|subbed|dubbed|restored|remastered)\b/gi, ' ');
    s = s.replace(/[^\p{L}\p{N}\s]/gu, ' ');
    return s.replace(/\s+/g, ' ').trim().toLowerCase();
  }
  function tokens(s) { return cleanTitle(s).split(' ').filter(function (t) { return t.length > 1 && !STOP[t]; }); }
  function similarity(a, b) {
    var ta = tokens(a), tb = tokens(b);
    if (!ta.length || !tb.length) return 0;
    var setA = {}, setB = {};
    ta.forEach(function (t) { setA[t] = 1; }); tb.forEach(function (t) { setB[t] = 1; });
    var hit = 0;
    Object.keys(setA).forEach(function (t) { if (setB[t]) hit++; });
    return hit / Math.max(Object.keys(setA).length, Object.keys(setB).length);
  }
  function isVideoFile(f) {
    var n = String(f.name || '').toLowerCase();
    return /\.(mp4|m4v|webm|ogv|mov)$/.test(n) && !/\.(mp3|wav|flac|ogg|m4a)$/.test(n);
  }
  /* "Star Trek - 1x01 - The Cage.mp4" / "Twilight Zone (1959) - S01e02 - X.mp4" / "Episode 3 - Foo.mp4"
     → number (1-based) ; returns null if the name is not an episode name */
  function episodeNumber(f) {
    var n = String(f.name || f.title || '').replace(/\.[a-z0-9]+$/i, '');
    var m;
    if ((m = n.match(/\bS(\d{1,2})\s*[.\-_ ]?\s*E(\d{1,3})\b/i))) return parseInt(m[2], 10);
    if ((m = n.match(/\b(\d{1,2})x(\d{1,3})\b/i))) return parseInt(m[2], 10);
    if ((m = n.match(/\b(?:episode|ep|part|chapter|e)\s*[.\-_ ]?\s*(\d{1,3})\b/i))) return parseInt(m[1], 10);
    if ((m = n.match(/^(\d{1,3})\s*[-._ ]\s+/))) return parseInt(m[1], 10);
    if ((m = n.match(/^\s*(?:[A-Za-z ]+)?[-_ ](\d{1,2})\s*[-._ ]/))) return parseInt(m[1], 10);
    return null;
  }
  function epTitle(f, n) {
    var t = String(f.title && String(f.title).length > 2 ? f.title : f.name || '').replace(/\.[a-z0-9]+$/i, '');
    t = t.split('/').pop();
    t = t.replace(/[._]+/g, ' ');
    // strip "prefix - 1x01 - " / "prefix - S01e01 - "
    t = t.replace(/^.*?\b\d{1,2}\s*x\s*\d{1,3}\b\s*[-–:]?\s*/i, '');
    t = t.replace(/^.*?\bS\d{1,2}\s*E\d{1,3}\b\s*[-–:]?\s*/i, '');
    t = t.replace(/^.*?\b(?:episode|ep|part|chapter)\s*\.?\s*\d{1,3}\b\s*[-–:]?\s*/i, '');
    t = t.replace(/^.*?\b\d{1,2}\b\s*[-–:]\s*/, '');
    // drop quality tags at the end
    t = t.replace(/\(\s*\d{3,4}p[^)]*\)/ig, ' ').replace(/\b\d{3,4}p\b.*$/i, ' ');
    t = t.replace(/\b(bluray|blu-ray|webrip|web-dl|x264|x265|h264|h265|hevc|aac|dvdrip|hdtv|remux)\b.*$/i, ' ');
    t = t.replace(/\s+/g, ' ').replace(/^[\s\-–—:]+|[\s\-–—:]+$/g, '').trim();
    t = t.replace(/\s+ia$/i, '').trim(); // archive.org derivative suffix
    if (!t || t.length < 2 || /^(ia|video|file|movie|main)$/i.test(t)) return 'الحلقة ' + n;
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
            if (diff <= 1) score += 6;          // exact release year / next
            else if (diff <= 3) score += 3;
            else if (diff > 8) score -= 5;      // likely a remake / another series
          }
          // a year mentioned inside the IA title (e.g. "Twilight Zone 1985 S01") counts too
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
          // movie: prefer the first match whose main video is a real feature (>= 20 min), else best score
          var topM = scored.slice(0, 12);
          return Promise.all(topM.map(function (c) {
            return metadata(c.d.identifier).then(function (m) {
              var files = ((m && m.files) || []).filter(isVideoFile).filter(function (f) { return !f.size || +f.size > 5 * 1024 * 1024; });
              var maxLen = 0;
              files.forEach(function (f) { var l = parseFloat(f.length || f.runtime || 0); if (l > maxLen) maxLen = l; });
              return { d: c.d, len: maxLen, score: c.score };
            }).catch(function () { return { d: c.d, len: 0, score: c.score }; });
          })).then(function (res) {
            var full = res.filter(function (r) { return r.len >= 10 * 60; });
            if (!full.length) return null; // only clips / broken items → trailer fallback
            full.sort(function (a, b) { return b.score - a.score; });
            return full[0].d;
          });
        }
        // For TV, pick the candidate with the MOST episodes (check the top candidates' metadata)
        var top = scored.slice(0, 24);
        return Promise.all(top.map(function (c) {
          return metadata(c.d.identifier).then(function (m) {
            var files = ((m && m.files) || []).filter(isVideoFile).filter(function (f) { return !f.size || +f.size > 5 * 1024 * 1024; });
            var nums = {};
            files.forEach(function (f) { var n = episodeNumber(f); if (n != null) nums[n] = 1; });
            return { d: c.d, n: files.length, distinct: Object.keys(nums).length, score: c.score };
          }).catch(function () { return { d: c.d, n: 0, distinct: 0, score: c.score }; });
        })).then(function (res) {
          var multi = res.filter(function (r) { return r.distinct >= 3; });
          if (!multi.length) return null; // no real multi-episode copy → let the player fall back to the trailer
          // year guard: if the candidate title names another year, drop it when a year-matching candidate exists
          if (year) {
            var fresh = multi.filter(function (r) {
              var y = parseYear(r.d); var yt = String(r.d.title || '').match(/\b(19\d{2}|20[0-2]\d)\b/);
              var yy = y || (yt && yt[1]);
              return !yy || Math.abs(+yy - +year) <= 2;
            });
            if (fresh.length) multi = fresh;
          }
          // prefer the most distinct episodes; tie-break by score
          multi.sort(function (a, b) {
            if (b.distinct !== a.distinct) return b.distinct - a.distinct;
            return b.score - a.score;
          });
          return multi[0].d;
        });
      });
  }

  /* ---------- turn an IA item into { episodes } (movie = 1 episode) ---------- */
  function inspectItem(itemId) {
    return metadata(itemId).then(function (m) {
      if (!m || !m.files) return null;
      var md = m.metadata || {};
      if (!isLegalItem(md)) return null;
      var seenName = {};
      var vids = m.files.filter(isVideoFile).map(function (f) {
        return {
          name: f.name, title: f.title || '', url: fileUrl(itemId, f),
          length: f.length ? parseFloat(f.length) : 0, height: f.height ? +f.height : 0,
          size: f.size ? +f.size : 0, format: f.format || '', source: f.source || 'original'
        };
      }).filter(function (v) {
        if (seenName[v.name]) return false; seenName[v.name] = 1; return true;
      });
      // drop tiny files (thumbnails/nfo-as-mp4, < 5 MB)
      vids = vids.filter(function (v) { return !v.size || v.size > 5 * 1024 * 1024; });
      // prefer one encode per episode: mp4/webm over ogv, higher resolution first
      vids.sort(function (a, b) {
        var pa = /\.mp4$|\.m4v$/i.test(a.name) ? 2 : /\.webm$/i.test(a.name) ? 1 : 0;
        var pb = /\.mp4$|\.m4v$/i.test(b.name) ? 2 : /\.webm$/i.test(b.name) ? 1 : 0;
        if (pb !== pa) return pb - pa;
        return (b.height || 0) - (a.height || 0);
      });

      // group files by (season, episode number)
      var byKey = {}, hasSeasonInfo = false;
      vids.forEach(function (v) {
        var n = episodeNumber(v);
        if (n == null) return;
        var nm = String(v.name || '');
        var sm = nm.match(/\bS(\d{1,2})\s*[.\-_ ]?\s*E\d{1,3}\b/i) || nm.match(/\b(\d{1,2})x\d{1,3}\b/i);
        if (sm) hasSeasonInfo = true;
        var sn = sm ? parseInt(sm[1], 10) : 1;
        var k = sn * 1000 + n;
        if (!byKey[k]) byKey[k] = { v: v, season: sn, number: n };
        // if the existing one is a lower quality, replace it
        else if ((v.height || 0) > (byKey[k].v.height || 0)) byKey[k].v = v;
      });
      var keys = Object.keys(byKey).map(Number).sort(function (a, b) { return a - b; });
      var seasons = {};
      keys.forEach(function (k) { var e = byKey[k]; (seasons[e.season] = seasons[e.season] || []).push(e.number); });

      var isSeries = keys.length >= 2;
      var eps;
      if (isSeries) {
        eps = keys.map(function (k) {
          var e = byKey[k], v = e.v;
          return { number: e.number, season: e.season, title: epTitle(v, e.number), url: v.url, length: v.length, height: v.height, size: v.size, name: v.name };
        });
      } else {
        // movie (or single episode): pick the longest video
        vids.sort(function (a, b) { return (b.length || 0) - (a.length || 0); });
        if (!vids.length) return null;
        var mv = vids[0];
        eps = [{ number: 1, title: md.title || itemId, url: mv.url, length: mv.length, height: mv.height, size: mv.size, name: mv.name, season: 0 }];
      }
      // season list (only meaningful when the item has season info)
      var seasonList = [];
      if (hasSeasonInfo) {
        seasonList = Object.keys(seasons).map(Number).sort(function (a, b) { return a - b; }).map(function (sn) {
          return { season: sn, count: seasons[sn].length, episodes: seasons[sn] };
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
        hasSeasonInfo: hasSeasonInfo,
        seasons: seasonList,
        episodes: eps
      };
    }).catch(function () { return null; });
  }
  /**
   * resolve(tmdb) → { itemId, title, description, episodes:[{number,title,url,length}], ... } | null
   */
  function resolve(tmdb) {
    return findItem(tmdb).then(function (best) {
      if (!best) return null;
      return inspectItem(best.identifier).then(function (item) {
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
    cleanTitle: cleanTitle, similarity: similarity, episodeNumber: episodeNumber,
    isLegalItem: isLegalItem, LEGAL_COLLECTIONS: LEGAL_COLLECTIONS,
    plainDescription: plainDescription
  };
})();
