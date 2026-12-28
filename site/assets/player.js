/* ============================================================
   M3EKRTA TV — authorized movie / TV-series / anime player
   Active when the URL has `type=movie|tv&id=<tmdb id>`.
   When those params are missing, player.html's original IPTV code
   (channels, M3U source panel, HLS, localStorage) runs untouched.

   HARD RULES
     * The MAIN player NEVER plays a YouTube trailer. Trailers only
       live in their own clearly-labelled "official trailer" section.
     * If no authorized full-length source exists for the requested
       title / season+episode, the player shows an explicit
       "unavailable" panel (with a manual link to the trailer), it
       never silently swaps in a trailer or a different video.

   Playback sources are LEGAL / AUTHORIZED only, in priority order:
     1) /streams.json — streams the site owner is licensed to
        distribute (movie / tv / anime; HLS(.m3u8), MP4, WebM; can
        list several sources per episode for failover).
     2) Internet Archive (archive.org) — public-domain / curated
        collections: full films, classic TV and anime episodes.
        Matched by title + year, then by exact season + episode.
   Every candidate is validated before playing: .m3u8/.mp4/.webm only,
   no YouTube URLs, no trailer/clip filenames, and a full episode
   must be long enough to be a real episode (not a 30 s clip).
   ============================================================ */
(function () {
  'use strict';
  var q = new URLSearchParams(location.search);
  var type = q.get('type'), id = q.get('id'), anilist = q.get('anilist');
  if (!type || !id || (type !== 'movie' && type !== 'tv')) return; // let IPTV code run
  var anime = type === 'tv' && (q.get('anime') === '1' || q.get('kind') === 'anime' || anilist);

  var T = window.TMDB, UI = window.UI, D = document;
  var state = {
    data: null, season: +q.get('season') || 0, episode: +q.get('episode') || 0,
    seasons: {}, ownStreams: null, hls: null,
    epList: [], ia: null, iaSeason: 0, iaEps: [],
    sources: [], srcIndex: 0, sourceKind: '', srcBox: null,
    subs: [], subIndex: 0, activeSub: null,
    engine: 'none', loadToken: 0, fullAvailable: false, availChecked: false,
    av: null, lastOwn: '', loadTimer: null, episodePlayed: false
  };
  var FULL_MIN = 240;      // seconds — anything shorter is a clip, not an episode
  var MOVIE_MIN = 20 * 60; // seconds — a feature film

  function param(k, v) {
    var p = new URLSearchParams(location.search);
    if (v == null) p.delete(k); else p.set(k, v);
    history.replaceState(null, '', location.pathname + '?' + p.toString());
  }
  function isEmbed(u) {
    return /youtube\.com|youtu\.be|youtube-nocookie|embed|vimeo/i.test(String(u || ''));
  }
  function isHlsUrl(u) { return /\.m3u8(\?|#|$)/i.test(String(u || '')); }
  function isPlayableUrl(u) {
    u = String(u || '');
    if (!/^https?:\/\//i.test(u) && !/^\//.test(u)) return false;
    if (isEmbed(u)) return false;                       // never a YouTube/trailer embed
    return /\.(m3u8|mp4|m4v|webm|ogv|mov|mkv)(\?|#|$)/i.test(u);
  }
  /* seconds a source claims to be (as duration / 0 = unknown) */
  function durOf(src) { return src && src.duration ? +src.duration : 0; }
  function srcLabel(s) { return s && s.label ? s.label : 'مصدر'; }
  function normSource(obj, fallbackLabel) {
    if (!obj) return null;
    if (typeof obj === 'string') obj = { url: obj };
    var url = obj.url || obj.hls || obj.mp4 || obj.src || '';
    if (!isPlayableUrl(url)) return null;
    return {
      url: url,
      label: obj.label || obj.provider || obj.name || fallbackLabel || 'مصدر',
      quality: obj.quality || obj.q || '',
      type: obj.type || (isHlsUrl(url) ? 'hls' : 'mp4'),
      subtitles: Array.isArray(obj.subtitles) ? obj.subtitles.filter(function (x) { return x && x.url && isPlayableUrl(x.url.replace(/\.(vtt|srt)$/i, '.vtt')); }) : [],
      duration: obj.duration || 0
    };
  }
  function openBox(s) { return s && (s.open || s.flatrate || s.free || s.ads) ? s : null; }
  function providerOf(s) {
    if (!s) return '';
    var o = openBox(s);
    if (o && o.name) return (s.type === 'rent' || s.type === 'buy' ? s.type + ' — ' : '') + o.name;
    return s.name || '';
  }

  /* ---------- build the player UI (inside <main>) ---------- */
  function shell() {
    // replace the IPTV header with the site navigation header
    var hdr = UI.qs('header');
    if (hdr) {
      hdr.className = 'site';
      hdr.innerHTML =
      '<a class="logo" href="index.html"><svg width="38" height="38" viewBox="0 0 40 40" aria-hidden="true"><rect width="40" height="40" rx="9" fill="#e50914"/><path d="M8 29V11l6 9 6-9v18M24 11h9M24 20h7M24 29h9" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg><span>M3EKRTA <b>TV</b></span></a>' +
      '<nav class="nav" aria-label="التنقل الرئيسي">' +
      '<a href="index.html">HOME</a><a href="live.html">LIVE TV</a><a href="movies.html">MOVIES</a>' +
      '<a href="series.html">SERIES</a><a href="anime.html">ANIME</a><a href="trending.html">TRENDING</a><a href="search.html">SEARCH</a>' +
      '</nav>';
    }
    var main = UI.qs('main');
    UI.qsa('main > *').forEach(function (n) { if (!n.id || n.id !== 'mp') n.remove(); });
    var wrap = UI.qs('#mp');
    if (!wrap) { wrap = D.createElement('div'); wrap.id = 'mp'; main.appendChild(wrap); }
    wrap.innerHTML =
      '<div class="mp-wrap">' +
      '<div class="crumb"><a href="index.html">الرئيسية</a> / <a href="' + (anime ? 'anime.html' : type === 'tv' ? 'series.html' : 'movies.html') + '">' + (anime ? 'الأنمي' : type === 'tv' ? 'المسلسلات' : 'الأفلام') + '</a> / <span id="pcrumb">...</span></div>' +
      '<div class="mp-screen" id="screen">' +
      '<video id="v" playsinline preload="metadata"></video>' +
      '<div id="ytHost" class="mp-yt" style="display:none"></div>' +
      '<div id="ov" class="overlay"><div class="spin"></div><div>جاري التحميل...</div></div>' +
      '<div class="mp-ctrl" id="ctrl">' +
      '<button id="pp" aria-label="play">▶</button>' +
      '<button id="back10" type="button" title="رجوع 10 ثوانٍ">↺ 10</button>' +
      '<button id="fwd10" type="button" title="تقدّم 10 ثوانٍ">10 ↻</button>' +
      '<button id="mu" aria-label="mute">🔊</button>' +
      '<input id="vol" type="range" min="0" max="1" step="0.05" value="1" aria-label="volume">' +
      '<span class="time" id="time">0:00 / 0:00</span>' +
      '<span class="sp"></span>' +
      '<select id="ql" title="الجودة" style="display:none"><option value="-1">تلقائي</option></select>' +
      '<select id="subSel" title="الترجمة" style="display:none"><option value="-1">الترجمة: لا شيء</option></select>' +
      '<button id="fs" aria-label="fullscreen">⛶</button>' +
      '</div>' +
      '<div class="mp-bar" id="bar"><i id="fill"></i><i id="buf"></i></div>' +
      '<button id="fsFloat" class="mp-fsfloat" type="button" aria-label="fullscreen" title="ملء الشاشة">⛶</button>' +
      '</div>' +
      '<div class="mp-srcbar" id="srcbar">' +
      '<span class="mp-chip" id="modeChip">—</span>' +
      '<span class="mp-chip ghost" id="srcChip">—</span>' +
      '</div>' +
      '<div id="pinfo"></div>' +
      '<div id="unavail"></div>' +
      '<div id="pwatch"></div>' +
      '<div id="epnav"></div>' +
      '<div id="pmore"></div>' +
      '</div>';
  }
  function setYtMode(on) {
    var s = UI.qs('#screen'); if (s) s.classList.toggle('yt', !!on);
  }

  function showOverlay(html, spin) {
    var o = UI.qs('#ov'); if (!o) return;
    o.classList.remove('hide');
    o.innerHTML = (spin ? '<div class="spin"></div>' : '') + html;
  }
  function buffering(msg) { showOverlay('<div>' + UI.esc(msg || 'جاري تحميل الفيديو… قد يستغرق بضع ثوانٍ') + '</div>', true); }
  function hideOverlay() { var o = UI.qs('#ov'); if (o) o.classList.add('hide'); }
  function showBuffering() { var o = UI.qs('#ov'); if (o && o.classList.contains('hide')) buffering(); }

  /* ---------- native / HLS playback ---------- */
  function stopAll() {
    var v = UI.qs('#v');
    clearLoadTimer && clearLoadTimer();
    newToken();                      // invalidate any in-flight attempt callbacks
    if (state.hls) { try { state.hls.destroy(); } catch (e) { } state.hls = null; }
    if (v) {
      // detach handlers BEFORE clearing src so the resulting error/emptied
      // events can never look like a failure of the next source
      v.onerror = null; v.onloadedmetadata = null; v.oncanplay = null; v.onplaying = null;
      try { v.pause(); } catch (e) { }
      v.removeAttribute('src');
      try { v.load(); } catch (e) { }
      var tracks = v.querySelectorAll('track'); for (var i = 0; i < tracks.length; i++) tracks[i].remove();
      var sel = UI.qs('#subSel'); if (sel) { sel.style.display = 'none'; sel.innerHTML = '<option value="-1">الترجمة: لا شيء</option>'; }
      state.subs = []; state.activeSub = null;
    }
    var ql = UI.qs('#ql'); if (ql) { ql.style.display = 'none'; ql.innerHTML = '<option value="-1">تلقائي</option>'; }
    setYtMode(false);
  }

  /* load a subtitle file (VTT or SRT) into a <track> element */
  function addSubtitles(list) {
    var v = UI.qs('#v'), sel = UI.qs('#subSel');
    state.subs = [];
    if (!v || !sel) return;
    if (!list || !list.length) { sel.style.display = 'none'; sel.innerHTML = '<option value="-1">الترجمة: لا شيء</option>'; return; }
    sel.style.display = '';
    sel.innerHTML = '<option value="-1">الترجمة: لا شيء</option>' +
      list.map(function (s, i) { return '<option value="' + i + '">' + UI.esc(s.label || s.lang || s.src || 'ترجمة') + '</option>'; }).join('');
    list.forEach(function (s, i) {
      var url = s.url || s.src || '';
      if (!url) return;
      var tr = D.createElement('track');
      tr.kind = 'subtitles';
      tr.label = s.label || s.lang || 'ترجمة';
      tr.srclang = s.lang || s.srclang || 'und';
      tr.src = url;
      tr.default = false;
      tr.dataset.idx = String(i);
      v.appendChild(tr);
      // SRT files are not supported natively in every browser → fetch + convert to VTT
      if (/\.srt(\?|#|$)/i.test(url)) {
        fetch(url).then(function (r) { return r.ok ? r.text() : ''; }).then(function (txt) {
          if (!txt) return;
          var vtt = 'WEBVTT\n\n' + txt.replace(/\r/g, '')
            .replace(/^\d+\s*$/gm, '')
            .replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2')
            .trim();
          tr.src = URL.createObjectURL(new Blob([vtt], { type: 'text/vtt' }));
        }).catch(function () { });
      }
      state.subs.push({ el: tr, meta: s });
    });
    sel.onchange = function () {
      var idx = +sel.value;
      for (var j = 0; j < v.textTracks.length; j++) v.textTracks[j].mode = 'disabled';
      if (idx >= 0 && state.subs[idx] && state.subs[idx].el.track) state.subs[idx].el.track.mode = 'showing';
      state.activeSub = idx >= 0 ? state.subs[idx] : null;
    };
  }
  /* sidecar subtitles (.vtt / .srt) that ship with the Internet Archive item */
  function sidecarSubs(iaItem) {
    if (!iaItem || !iaItem.subtitleFiles) return [];
    var out = [];
    iaItem.subtitleFiles.forEach(function (f) {
      var u = f.url || (window.ARCHIVE && window.ARCHIVE.fileUrl ? window.ARCHIVE.fileUrl(iaItem.itemId, f) : '');
      if (u) out.push({ url: u, label: f.label || 'ترجمة', lang: f.lang || 'en' });
    });
    return out;
  }

  /* play one .m3u8 source with hls.js (fallback native) */
  function playHlsSource(src, isLast) {
    var v = UI.qs('#v'), ql = UI.qs('#ql');
    stopAll();
    var tok = newToken();
    ql.innerHTML = '<option value="-1">تلقائي</option>'; ql.style.display = '';
    buffering('جاري تحميل البث…');
    state.engine = 'hls';
    clearLoadTimer();
    state.loadTimer = setTimeout(function () {
      if (tok !== state.loadToken || v.readyState >= 1) return;
      fail('timeout');
    }, 30000);
    function parsed(levels) {
      if (tok !== state.loadToken) return;
      clearLoadTimer();
      (levels || []).forEach(function (l, k) {
        if (l.height) ql.insertAdjacentHTML('beforeend', '<option value="' + k + '">' + l.height + 'p</option>');
      });
      addSubtitles(src.subtitles || []);
      hideOverlay();
      safePlay(v);
    }
    function fail(detail) {
      if (tok !== state.loadToken) return;      // stale → ignore
      clearLoadTimer();
      if (!isLast) { nextSource(); return; }
      showUnavailable('تعذر تشغيل المصدر (' + (detail || 'خطأ') + ').');
    }
    if (window.Hls && Hls.isSupported()) {
      state.hls = new Hls({ maxBufferLength: 30, manifestLoadingTimeOut: 15000, fragLoadingTimeOut: 20000 });
      state.hls.loadSource(src.url); state.hls.attachMedia(v);
      state.hls.on(Hls.Events.MANIFEST_PARSED, function (_, d) { parsed((d && d.levels) || []); });
      state.hls.on(Hls.Events.ERROR, function (_, d) {
        if (!d.fatal) return;
        if (d.type === Hls.ErrorTypes.NETWORK_ERROR && d.details !== 'manifestLoadError') { try { state.hls.startLoad(); return; } catch (e) { } }
        fail(d.details || 'network');
      });
    } else if (v.canPlayType('application/vnd.apple.mpegurl')) {
      v.onerror = function () { fail('native'); };
      v.onloadedmetadata = function () { if (tok === state.loadToken) { clearLoadTimer(); hideOverlay(); } };
      v.src = src.url;
      addSubtitles(src.subtitles || []);
      parsed([]);
    } else { fail('HLS غير مدعوم'); }
  }

  /* an attempt token: every new source attempt invalidates callbacks from
     the previous one (a stale `error` event must never abort the new source) */
  function newToken() { state.loadToken++; return state.loadToken; }
  function clearLoadTimer() { if (state.loadTimer) { clearTimeout(state.loadTimer); state.loadTimer = null; } }

  /* play a native-file source (MP4/WebM/MOV) */
  function playFileSource(src, isLast) {
    var v = UI.qs('#v');
    stopAll();                       // destroys previous handler/source first
    var tok = newToken();
    buffering('جاري تحميل الفيديو…');
    state.engine = 'file';
    clearLoadTimer();
    // give the network up to 12 s to produce metadata before failing over
    state.loadTimer = setTimeout(function () {
      if (tok !== state.loadToken || v.readyState >= 1) return;
      // still loading after 45 s → only fail over if the source never responded at all
      if (v.networkState === 2 && v.buffered && v.buffered.length) return;
      failCurrent('timeout');
    }, 45000);
    function failCurrent(why) {
      if (tok !== state.loadToken) return;     // stale callback → ignore
      clearLoadTimer();
      if (!isLast) { nextSource(); return; }
      showUnavailable('تعذر تشغيل الملف (' + (why || 'خطأ') + ').');
    }
    v.onerror = function () { failCurrent('error'); };
    v.onloadedmetadata = function () {
      if (tok !== state.loadToken) return;
      clearLoadTimer();
      // guard: requested a TV episode but got a short clip → try next source
      if (type === 'tv' && v.duration && v.duration < 60) { failCurrent('short'); return; }
      if (UI.qs('#ov').classList.contains('hide') === false) hideOverlay();
    };
    v.oncanplay = function () { if (tok !== state.loadToken) return; clearLoadTimer(); hideOverlay(); };
    v.onplaying = function () { if (tok !== state.loadToken) return; clearLoadTimer(); hideOverlay(); UI.qs('#pp').textContent = '⏸'; };
    v.src = src.url;
    v.load();
    addSubtitles(src.subtitles || []);
    safePlay(v);
  }
  function safePlay(v) {
    var p = v.play();
    if (p && p.catch) p.catch(function () {
      // autoplay blocked → mute once, retry
      v.muted = true; var m = UI.qs('#mu'); if (m) m.textContent = '🔇';
      v.play().catch(function () { });
    });
  }

  /* ---------- multi-source pipeline with automatic failover ---------- */
  function setSourceChips() {
    var mode = UI.qs('#modeChip'), srcChip = UI.qs('#srcChip');
    if (mode) mode.textContent = state.fullAvailable
      ? (state.sourceKind === 'own' ? '📡 مصدر مصرّح به' : '🎞️ نسخة كاملة') : '⚠️ غير متاح';
    if (srcChip) {
      var cur = state.sources[state.srcIndex];
      srcChip.textContent = cur ? (srcLabel(cur) + (cur.quality ? ' • ' + cur.quality : '') + (state.sources.length > 1 ? ' (' + (state.srcIndex + 1) + '/' + state.sources.length + ')' : '')) : '—';
    }
  }
  function nextSource() {
    if (state.srcIndex + 1 < state.sources.length) {
      state.srcIndex++;
      playSourceAt(state.srcIndex);
    } else {
      showUnavailable('لا يوجد مصدر كامل يعمل لهذا المحتوى حاليًا.');
    }
  }
  function playSourceAt(i) {
    var src = state.sources[i]; if (!src) return;
    state.srcIndex = i; setSourceChips();
    var last = i === state.sources.length - 1;
    if (/\.m3u8(\?|#|$)/i.test(src.url)) playHlsSource(src, last);
    else playFileSource(src, last);
  }
  /* validate a candidate source before it is allowed to play */
  function filterSources(list, minDur) {
    var out = [];
    (list || []).forEach(function (s) {
      var n = normSource(s); if (!n) return;
      if (n.duration && minDur && n.duration < minDur) return;   // clips / tiny files rejected
      out.push(n);
    });
    return out;
  }
  function playSources(list, kind, minDur) {
    var valid = filterSources(list, minDur);
    if (!valid.length) { showUnavailable(); return false; }
    // move the chosen primary near the front but keep the entered order for failover
    state.sources = valid; state.srcIndex = 0; state.sourceKind = kind || 'ia';
    state.fullAvailable = true; state.availChecked = true;
    UI.qs('#unavail').innerHTML = '';
    UI.qs('#pwatch').innerHTML = '';
    setSourceChips();
    playSourceAt(0);
    return true;
  }

  /* ---------- explicit "unavailable" panel (NEVER a trailer) ---------- */
  function showUnavailable(msg) {
    state.fullAvailable = false; state.availChecked = true;
    setSourceChips();
    var host = UI.qs('#unavail'); if (!host) return;
    var title = type === 'tv' ? state.data.name : state.data.title;
    var epNote = type === 'tv' && state.episode
      ? (' للموسم ' + state.season + ' الحلقة ' + state.episode) : '';
    stopAll();
    hideOverlay();
    showOverlay('<div style="font-size:44px">🚫</div>' +
      '<div style="font-weight:800;font-size:17px">النسخة الكاملة غير متاحة</div>' +
      '<div style="color:var(--mut);font-size:13px;max-width:520px">' +
      (msg ? UI.esc(msg) : 'لا توجد حاليًا نسخة كاملة مصرّح بها من «' + UI.esc(title) + '»' + UI.esc(epNote) + '.') +
      '<br>نعرض لك هنا فقط مصادر الفيديو الكاملة — الإعلانات الرسمية لا تُستعمل كمصدر تشغيل رئيسي.</div>');
    host.innerHTML = '<div class="mp-unavail" role="status">' +
      '<div class="uicon">🚫</div>' +
      '<div><b>النسخة الكاملة غير متاحة حاليًا</b>' +
      '<div class="unote">' + (msg ? UI.esc(msg) : 'لم نجد نسخة كاملة مصرّح بها من «' + UI.esc(title) + '»' + UI.esc(epNote) + '.') + '</div>' +
      '<div class="unote">المصادر المسموح بها فقط تُشغَّل في المشغّل الرئيسي. يمكنك مشاهدة الإعلان الرسمي من قسم الفيديوهات الرسمية بالأسفل.</div>' +
      '</div></div>';
  }
  /* service availability block (watch it legally on a licensed platform) */
  function showWatchServices(av) {
    var host = UI.qs('#pwatch'); if (!host || !av) return;
    var link = (av.link || av.homepage) ? (av.link || av.homepage) : '';
    var prov = av.providers || [];
    if (!prov.length && !link) { host.innerHTML = ''; return; }
    var html = '';
    if (prov.length) {
      html += '<div class="mp-watch"><b>شاهد «' + UI.esc(av.title || '') + '» قانونيًا على:</b><div class="provs">' +
        prov.map(function (p) {
          var u = p.link || av.link || '';
          return '<a class="prov" ' + (u ? 'href="' + UI.esc(UI.safeUrl(u) || '#') + '" target="_blank" rel="noopener"' : 'style="pointer-events:none"') + '>' +
            (p.name || 'منصة') + (p.note ? ' <small>' + UI.esc(p.note) + '</small>' : '') + '</a>';
        }).join('') + '</div></div>';
    }
    if (link) {
      html += '<div class="mp-watch"><a class="btn sm" href="' + UI.esc(UI.safeUrl(link) || '#') + '" target="_blank" rel="noopener">🔗 المشاهدة الرسمية</a></div>';
    }
    host.innerHTML = html;
  }

  /* ---------- official trailers (clearly separated, secondary only) ---------- */
  function trailerKey() {
    var vids = (state.data && state.data.videos && state.data.videos.results) || [];
    var pref = vids.filter(function (v) { return v.site === 'YouTube' && (v.type === 'Trailer' || v.type === 'Teaser'); })
      .concat(vids.filter(function (v) { return v.site === 'YouTube'; }));
    return pref.length ? pref[0].key : '';
  }
  function playTrailer() {
    var key = trailerKey();
    if (!key) { showOverlay('<div>⚠️ لا يوجد إعلان رسمي متاح لهذا العنوان.</div>'); return; }
    stopAll();
    var yh = UI.qs('#ytHost');
    yh.style.display = 'block';
    setYtMode(true);
    yh.innerHTML = '<iframe style="width:100%;height:100%;border:0" src="https://www.youtube.com/embed/' + encodeURIComponent(key) + '?autoplay=1&rel=0&modestbranding=1&playsinline=1" title="Official Trailer" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen></iframe>';
    hideOverlay();
    var mode = UI.qs('#modeChip'); if (mode) mode.textContent = '🎬 إعلان رسمي (ثانوي)';
    var chip = UI.qs('#srcChip'); if (chip) chip.textContent = 'YouTube — الإعلان الرسمي فقط';
  }
  function playTrailerKey(key) {
    stopAll();
    var yh = UI.qs('#ytHost'); yh.style.display = 'block';
    setYtMode(true);
    yh.innerHTML = '<iframe style="width:100%;height:100%;border:0" src="https://www.youtube.com/embed/' + encodeURIComponent(key) + '?autoplay=1&rel=0&modestbranding=1&playsinline=1" title="Official Video" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen></iframe>';
    hideOverlay();
    var mode = UI.qs('#modeChip'); if (mode) mode.textContent = '🎬 إعلان رسمي (ثانوي)';
    UI.qs('#screen').scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  /* ---------- owner-provided authorized streams: /streams.json ----------
     Accepted shapes (all keys are TMDB ids; `anime` is alias of `tv`):
       { "movie": { "12345": "https://cdn/x.m3u8" },
         "movie": { "12345": ["https://cdn/a.mp4", "https://cdn/b.m3u8"] },
         "movie": { "12345": { "sources": [{ "url": "...", "label": "My CDN", "quality": "1080p", "subtitles": [{ "url": "...vtt", "label": "English" }] }] } },
         "tv":  { "6789": { "1": { "1": "https://...", "2": { "url": "https://..." } } } },
         "anime": { "6789": { "1": { "1": "https://..." } } } }        */
  function loadOwnStreams() {
    if (state.ownStreams) return Promise.resolve(state.ownStreams);
    return fetch('streams.json', { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw 0; return r.json(); })
      .then(function (j) { state.ownStreams = j || {}; return state.ownStreams; })
      .catch(function () { state.ownStreams = {}; return state.ownStreams; });
  }
  function ownSourcesFor(season, episode) {
    var j = state.ownStreams || {};
    var groups = anime && j.anime ? [j.anime, j.tv] : [j[type]];
    var keys = [String(id), String(id) + ':s' + season + 'e' + episode];
    var entry = null;
    for (var g = 0; g < groups.length && !entry; g++) {
      var t = groups[g]; if (!t) continue;
      for (var k = 0; k < keys.length && !entry; k++) if (t[keys[k]]) entry = t[keys[k]];
    }
    if (!entry) return null;
    var pick;
    if (Array.isArray(entry)) pick = entry;                                        // several sources
    else if (typeof entry === 'string') pick = [entry];
    else if (type === 'tv' && (entry[String(season)] || entry[season])) {
      var s = entry[String(season)] || entry[season];
      if (Array.isArray(s)) pick = s;
      else if (typeof s === 'string') pick = [s];
      else {
        var e = s[String(episode)] || s[episode];
        pick = !e ? null : Array.isArray(e) ? e : (typeof e === 'string' ? [e] : (e.sources || [e]));
      }
    } else if (entry.sources) pick = entry.sources;                                // same source for every episode
    else if (entry.url || entry.hls || entry.mp4) pick = [entry];
    else pick = null;
    if (!pick) return null;
    return pick.map(function (x) { return normSource(x, 'مصدر مصرّح به'); }).filter(Boolean);
  }

  /* ---------- title header ---------- */
  function renderInfo() {
    var d = state.data, title = (type === 'tv' ? d.name : d.title) || '';
    var poster = d.poster_path ? T.poster(d.poster_path, 'w342') : '';
    var crumb = UI.qs('#pcrumb'); if (crumb) crumb.textContent = title;
    document.title = 'مشاهدة ' + title + ' — M3EKRTA TV';
    var date = type === 'tv' ? d.first_air_date : d.release_date;
    var rating = d.vote_average ? d.vote_average.toFixed(1) : '—';
    var genres = (d.genres || []).slice(0, 4).map(function (g) { return g.name; }).join(' / ');
    UI.qs('#pinfo').innerHTML =
      '<div class="now" style="margin:14px 0;flex-wrap:wrap">' +
      (poster ? '<img src="' + poster + '" alt="" style="width:64px;height:96px;object-fit:cover;border-radius:8px;padding:0">' : '') +
      '<div style="flex:1;min-width:200px"><div style="font-weight:900;font-size:19px">' + UI.esc(title) + '</div>' +
      '<small>' + (anime ? 'أنمي' : type === 'tv' ? 'مسلسل' : 'فيلم') + (date ? ' • ' + date.slice(0, 4) : '') + ' • ★ ' + rating + (d.runtime ? ' • ' + UI.runtime(d.runtime) : '') + '</small>' +
      (genres ? '<small style="display:block;color:var(--mut)">' + UI.esc(genres) + '</small>' : '') +
      '<div style="font-size:12px;color:var(--mut);margin-top:4px" id="nowPlaying">—</div></div>' +
      '<a class="btn ghost sm" href="' + T.href({ type: type, id: id }) + (anime ? '&anime=1' : '') + '">التفاصيل الكاملة</a>' +
      '</div>' +
      '<div class="mp-epstone" id="sourceStone"><span class="dot"></span><span>جاري البحث عن نسخة كاملة مصرّح بها…</span></div>';
  }
  function setNow(txt) { var n = UI.qs('#nowPlaying'); if (n) n.textContent = txt; }
  function updateStone(text, ok) {
    var st = UI.qs('#sourceStone'); if (!st) return;
    var dot = ok ? '' : ' style="background:#e50914;box-shadow:0 0 8px #e50914"';
    st.innerHTML = '<span class="dot"' + dot + '></span><span>' + text + '</span>';
  }

  /* ---------- seasons + episodes (Internet Archive / own streams, then TMDB list) ---------- */
  function iaSeasons() {
    if (!state.ia) return [];
    if (state.ia.hasSeasonInfo && state.ia.seasons && state.ia.seasons.length) return state.ia.seasons.map(function (s) { return s.season; });
    return [state.iaSeason || 1];
  }
  function iaEpisodesOf(season) {
    if (!state.ia) return [];
    if (state.ia.hasSeasonInfo) return state.ia.episodes.filter(function (e) { return e.season === season; });
    // no season info in the archive item: only season 1 maps to the single list
    if (season && season !== 1) return [];
    return state.ia.episodes;
  }
  function renderEpisodes() {
    var host = UI.qs('#epnav'); if (!host) return;
    if (state.ia && state.ia.isSeries) {
      var seasons = iaSeasons();
      if (!seasons.length) { host.innerHTML = ''; return; }
      // keep the user-requested season visible even if the archive lacks it
      if (state.season && seasons.indexOf(state.season) < 0) {
        host.innerHTML = '<h2>المواسم المتاحة <small style="color:var(--mut);font-size:13px;font-weight:400">(الموسم ' + state.season + ' غير متوفر في الأرشيف)</small></h2>' +
          '<div class="seasons" id="pseasons">' + seasons.map(function (sn) {
            return '<button type="button" class="pill" data-s="' + sn + '">الموسم ' + sn + ' <small style="opacity:.6">(' + iaEpisodesOf(sn).length + ')</small></button>';
          }).join('') + '</div>' +
          '<div class="eps" id="peps"><div class="state">لا توجد حلقات متاحة من الموسم ' + state.season + ' الحلقة ' + state.episode + '.</div></div>' +
          '<div class="mp-epnav" id="epnavBtns"></div>';
        var hostSeasons = UI.qs('#pseasons');
        if (hostSeasons) hostSeasons.onclick = function (e) {
          var b = e.target.closest('button[data-s]'); if (!b) return;
          state.iaSeason = +b.dataset.s; state.season = state.iaSeason;
          state.episode = (iaEpisodesOf(state.iaSeason)[0] || {}).number || 1;
          param('season', state.season); param('episode', state.episode);
          renderEpisodes(); playCurrent();
          UI.qs('#screen').scrollIntoView({ behavior: 'smooth', block: 'center' });
        };
        return;
      }
      var eps = iaEpisodesOf(state.iaSeason);
      host.innerHTML = '<h2>الحلقات <small style="color:var(--mut);font-size:13px;font-weight:400">(' + state.ia.episodes.length + ' حلقة' + (state.ia.hasSeasonInfo ? ' • ' + seasons.length + ' موسم' : '') + ')</small></h2>' +
        (seasons.length > 1 ? '<div class="seasons" id="pseasons">' + seasons.map(function (sn) {
          return '<button type="button" class="pill' + (sn === state.iaSeason ? ' on' : '') + '" data-s="' + sn + '">الموسم ' + sn + ' <small style="opacity:.6">(' + iaEpisodesOf(sn).length + ')</small></button>';
        }).join('') + '</div>' : '') +
        '<div class="eps" id="peps">' + eps.map(function (ep) {
          var on = ep.number === state.episode && state.iaSeason === state.season;
          return '<div class="ep' + (on ? ' on' : '') + '" data-ep="' + ep.number + '">' +
            '<span class="num">' + ep.number + '</span>' +
            '<span class="eb"><span class="t">' + UI.esc(ep.title || ('الحلقة ' + ep.number)) + '</span>' +
            '<span class="m">' + (ep.length ? UI.runtime(Math.round(ep.length / 60)) : '') + (ep.height ? ' • ' + ep.height + 'p' : '') + '</span></span>' +
            '<span class="go">' + (on ? '▶ يُشغّل الآن' : '▶ تشغيل') + '</span></div>';
        }).join('') + '</div>' +
        '<div class="mp-epnav" id="epnavBtns"></div>';
      var ps = UI.qs('#pseasons');
      if (ps) ps.onclick = function (e) {
        var b = e.target.closest('button[data-s]'); if (!b) return;
        state.iaSeason = +b.dataset.s; state.season = state.iaSeason;
        state.episode = (iaEpisodesOf(state.iaSeason)[0] || {}).number || 1;
        param('season', state.season); param('episode', state.episode);
        renderEpisodes(); playCurrent();
        UI.qs('#screen').scrollIntoView({ behavior: 'smooth', block: 'center' });
      };
      UI.qs('#peps').onclick = function (e) {
        var row = e.target.closest('.ep'); if (!row) return;
        state.episode = +row.dataset.ep; state.iaSeason = state.season;
        param('season', state.season); param('episode', state.episode);
        renderEpisodes(); playCurrent();
        UI.qs('#screen').scrollIntoView({ behavior: 'smooth', block: 'center' });
      };
      renderNavButtons();
      return;
    }
    // TMDB-backed season/episode list (also used when the IA copy has no episode info)
    if (type !== 'tv') { host.innerHTML = ''; return; }
    var d = state.data;
    var seasons = (d.seasons || []).filter(function (s) { return s.season_number > 0; });
    if (!seasons.length) seasons = (d.seasons || []);
    if (!seasons.length) { host.innerHTML = ''; return; }
    if (!state.season || !seasons.some(function (s) { return s.season_number === state.season; })) state.season = seasons[0].season_number;
    host.innerHTML = '<h2>الحلقات</h2>' +
      '<div class="seasons" id="pseasons">' + seasons.map(function (s) {
        return '<button type="button" class="pill' + (s.season_number === state.season ? ' on' : '') + '" data-s="' + s.season_number + '">الموسم ' + s.season_number + '</button>';
      }).join('') + '</div>' +
      '<div class="eps" id="peps"><div class="state"><div class="spin"></div>جاري تحميل الحلقات...</div></div>' +
      '<div class="mp-epnav" id="epnavBtns"></div>';
    UI.qs('#pseasons').onclick = function (e) {
      var b = e.target.closest('button[data-s]'); if (!b) return;
      state.season = +b.dataset.s; state.episode = 0;
      param('season', state.season); param('episode', null);
      renderEpisodes(); loadSeason(true);
    };
    loadSeason();
  }
  function loadSeason(autoplay) {
    var key = state.season;
    if (state.seasons[key]) { paintEps(state.seasons[key], autoplay); return; }
    T.Q.season(id, key).then(function (sd) { state.seasons[key] = sd; paintEps(sd, autoplay); })
      .catch(function () { var h = UI.qs('#peps'); if (h) h.innerHTML = UI.stateHtml('error', 'تعذر تحميل حلقات هذا الموسم.'); });
  }
  function paintEps(sd, autoplay) {
    var eps = (sd && sd.episodes) || [];
    state.epList = eps;
    var host = UI.qs('#peps'); if (!host) return;
    if (!eps.length) { host.innerHTML = UI.stateHtml('empty', 'لا توجد حلقات.'); return; }
    if (!state.episode) state.episode = eps[0].episode_number;
    host.innerHTML = eps.map(function (ep) {
      var still = ep.still_path ? T.still(ep.still_path, 'w300') : '';
      var on = ep.episode_number === state.episode;
      return '<div class="ep' + (on ? ' on' : '') + '" data-ep="' + ep.episode_number + '">' +
        '<span class="num">' + ep.episode_number + '</span>' +
        (still ? '<span class="thumb"><img loading="lazy" src="' + still + '" alt=""></span>' : '') +
        '<span class="eb"><span class="t">' + UI.esc(ep.name || ('الحلقة ' + ep.episode_number)) + '</span>' +
        '<span class="m">' + (ep.runtime ? UI.runtime(ep.runtime) : '') + (ep.air_date ? ' • ' + ep.air_date : '') + (ep.vote_average ? ' • ★ ' + ep.vote_average.toFixed(1) : '') + '</span>' +
        (ep.overview ? '<span class="o">' + UI.esc(ep.overview) + '</span>' : '') + '</span>' +
        '<span class="go">' + (on ? '▶ يُشغّل الآن' : '▶ تشغيل') + '</span></div>';
    }).join('');
    host.onclick = function (e) {
      var row = e.target.closest('.ep'); if (!row) return;
      state.episode = +row.dataset.ep; param('episode', state.episode);
      paintEps(sd, false); playCurrent();
      UI.qs('#screen').scrollIntoView({ behavior: 'smooth', block: 'center' });
    };
    renderNavButtons();
    // initial load (no advanced episode chosen yet) or season switch → play
    if (autoplay || !state.episodePlayed) { state.episodePlayed = true; playCurrent(); }
  }
  function currentList() {
    if (state.ia && state.ia.isSeries) return iaEpisodesOf(state.iaSeason);
    return state.epList || [];
  }
  function currentIndex() {
    var list = currentList();
    var key = (state.ia && state.ia.isSeries) ? function (e) { return e.number === state.episode; } : function (e) { return e.episode_number === state.episode; };
    return list.findIndex(key);
  }
  function epNavButtons() {
    var hasPrev = false, hasNext = false;
    if (state.ia && state.ia.isSeries) {
      var list = currentList(); var i = currentIndex();
      hasPrev = i > 0; hasNext = i >= 0 && i < list.length - 1;
      var seasons = iaSeasons(); var si = seasons.indexOf(state.iaSeason);
      if (i === 0 && si > 0) hasPrev = true;
      if (i === list.length - 1 && si >= 0 && si < seasons.length - 1) hasNext = true;
    } else if (type === 'tv' && state.epList.length) {
      var eps = state.epList; var j = currentIndex();
      hasPrev = j > 0; hasNext = j >= 0 && j < eps.length - 1;
    } else return '';
    return '<button class="btn ghost sm" type="button" id="epPrev"' + (hasPrev ? '' : ' disabled') + '>⏮ الحلقة السابقة</button>' +
      '<button class="btn ghost sm" type="button" id="epNext"' + (hasNext ? '' : ' disabled') + '>الحلقة التالية ⏭</button>';
  }
  function renderNavButtons() {
    var host = UI.qs('#epnavBtns'); if (!host) return;
    host.innerHTML = epNavButtons();
    var p = UI.qs('#epPrev'), n = UI.qs('#epNext');
    if (p) p.onclick = function () { step(-1); };
    if (n) n.onclick = function () { step(1); };
  }
  function step(dir) {
    if (state.ia && state.ia.isSeries) {
      var list = currentList(); var i = currentIndex();
      var seasons = iaSeasons(); var si = seasons.indexOf(state.iaSeason);
      var moved = false;
      if (i + dir < 0) {
        if (si > 0) { state.iaSeason = seasons[si - 1]; state.season = state.iaSeason; var l2 = iaEpisodesOf(state.iaSeason); state.episode = l2[l2.length - 1].number; moved = true; }
      } else if (i + dir >= list.length) {
        if (si >= 0 && si < seasons.length - 1) { state.iaSeason = seasons[si + 1]; state.season = state.iaSeason; var l3 = iaEpisodesOf(state.iaSeason); state.episode = l3[0].number; moved = true; }
      } else { state.episode = list[i + dir].number; moved = true; }
      if (!moved) return;
      param('season', state.season); param('episode', state.episode);
      renderEpisodes(); playCurrent();
      return;
    }
    if (type === 'tv') {
      var eps = state.epList || []; var j = currentIndex();
      if (j < 0 || j + dir < 0 || j + dir >= eps.length) return;
      state.episode = eps[j + dir].episode_number; param('episode', state.episode);
      paintActive(); playCurrent();
    }
  }
  function paintActive() {
    UI.qsa('#peps .ep').forEach(function (row) {
      var on = +row.dataset.ep === state.episode;
      row.classList.toggle('on', on);
      var go = row.querySelector('.go'); if (go) go.textContent = on ? '▶ يُشغّل الآن' : '▶ تشغيل';
    });
    renderNavButtons();
  }

  /* ---------- play current selection ---------- */
  function epNote() { return type === 'tv' ? (' • الموسم ' + state.season + ' الحلقة ' + state.episode) : ''; }
  function iaEpisodeForCurrent() {
    if (!state.ia) return null;
    if (state.ia.isSeries) return iaEpisodesOf(state.iaSeason).filter(function (e) { return e.number === state.episode; })[0] || null;
    return state.ia.episodes[0] || null;
  }
  function playCurrent() {
    var d = state.data, title = (type === 'tv' ? d.name : d.title) || '';
    setNow((anime ? 'أنمي' : type === 'tv' ? 'مسلسل' : 'فيلم') + ' — ' + title + epNote());
    UI.qs('#pwatch').innerHTML = '';
    UI.qs('#unavail').innerHTML = '';
    state.fullAvailable = false;

    // 1) owner-provided authorized stream (streams.json) — always wins, multi-source supported
    var own = ownSourcesFor(state.season, state.episode);
    if (own && own.length) {
      state.lastOwn = own[0].url;
      if (playSources(own, 'own', type === 'tv' ? FULL_MIN : MOVIE_MIN)) {
        updateStone('المصدر: <b>مصدر مصرّح به</b> من إعداد الموقع.', true);
        return;
      }
      // all listed own sources were invalid/short → continue to IA below
    }
    // 2) Internet Archive full video (movie / exact season+episode)
    var ep = iaEpisodeForCurrent();
    if (ep && type === 'tv' && state.ia && state.ia.isSeries) {
      // the episode must belong to the REQUESTED season (not just the same number)
      if (ep.season !== state.season) ep = null;
    }
    if (ep) {
      var srcs = [];
      // episode.sources holds every encode of the exact same episode, best first
      (ep.sources || []).forEach(function (s) {
        srcs.push({ url: s.url, label: s.label || 'Internet Archive', quality: s.quality || '', type: s.type || 'mp4', duration: ep.length || 0 });
      });
      if (!srcs.length && ep.url) srcs.push({ url: ep.url, label: 'Internet Archive', quality: ep.height ? ep.height + 'p' : '', duration: ep.length || 0 });
      // extra subtitle sidecars provided by the IA item
      if (window.ARCHIVE && state.ia && state.ia.subtitleFiles) {
        var sc = sidecarSubs(state.ia);
        if (sc.length) srcs.forEach(function (s) { s.subtitles = sc; });
      }
      if (playSources(srcs, 'ia', type === 'tv' ? FULL_MIN : MOVIE_MIN)) {
        updateStone('المصدر: <b>نسخة كاملة</b> من Internet Archive (ملكية عامة / مصرّح بها) — ' +
          '<a href="https://archive.org/details/' + encodeURIComponent(state.ia.itemId) + '" target="_blank" rel="noopener" style="color:var(--red2)">صفحة المصدر ↗</a>', true);
        return;
      }
    }
    // 3) NO source → explicit unavailable state. Never auto-play a trailer.
    var why = '';
    if (type === 'tv' && state.ia && state.ia.isSeries) {
      var avail = iaSeasons();
      why = 'لا توجد نسخة كاملة من الموسم ' + state.season + ' الحلقة ' + state.episode + ' في الأرشيف العام.' +
        (avail.length ? ' المواسم المتاحة: ' + avail.join(' / ') + '.' : '');
    }
    showUnavailable(why);
    showWatchServices(state.av);
  }

  /* ---------- trailers list + availability + similar titles (secondary UI) ---------- */
  function renderMore() {
    var d = state.data;
    var vids = ((d.videos && d.videos.results) || []).filter(function (v) { return v.site === 'YouTube'; });
    var html = '';
    if (vids.length) {
      html += '<h2>الفيديوهات الرسمية <small style="color:var(--mut);font-weight:400;font-size:12px">(إعلانات — لا تُستخدم كمصدر تشغيل رئيسي)</small></h2><div class="rail"><div class="rail-track">' +
        vids.slice(0, 10).map(function (v) {
          return '<div class="mc" style="cursor:pointer" data-yt="' + UI.esc(v.key) + '"><div class="poster" style="aspect-ratio:16/9"><img loading="lazy" src="https://i.ytimg.com/vi/' + encodeURIComponent(v.key) + '/mqdefault.jpg" alt="" style="width:100%;height:100%;object-fit:cover"><div class="ovl"><span class="play">▶ تشغيل</span></div></div>' +
            '<div class="body"><div class="ttl">' + UI.esc(v.name || v.type || 'فيديو') + '</div><div class="meta">' + UI.esc(v.type || '') + '</div></div></div>';
        }).join('') + '</div></div>';
      html += '<p class="note">الفيديوهات الرسمية من إعلانات وملفات ترويجية مملوكة للاستوديوهات (يوتيوب). لا نستضيف أي بث غير مصرّح به.</p>';
    }
    var recs = ((d.recommendations && d.recommendations.results) || []).slice(0, 16);
    if (recs.length) {
      html += '<div class="sec-head"><h2>مقترحات مشابهة</h2></div>' +
        UI.rail('rec', UI.cardHtml(recs.map(function (r) { return T.norm(r, type); }).filter(Boolean)));
    }
    var host = UI.qs('#pmore'); host.innerHTML = html;
    UI.observeLazy(host); UI.bindRails(host);
    host.addEventListener('click', function (e) {
      var mc = e.target.closest('[data-yt]'); if (!mc) return;
      playTrailerKey(mc.dataset.yt);
    });
  }

  /* ---------- "where to watch" (licensed platforms) ---------- */
  function loadAvailability() {
    if (state.avChecked) return;
    state.avChecked = true;
    var region = 'US';
    T.Q.availability(type, id, region).then(function (r) {
      var av = r && (type === 'tv' ? r.tv : r.movie) || r || {};
      var provs = [];
      ['flatrate', 'free', 'ads', 'rent', 'buy'].forEach(function (k) {
        (av[k] || []).forEach(function (p) {
          if (!p || !p.name) return;
          // TMDB watch page (official deep link) when available
          var link = p.watch_link || (type === 'tv' ? '' : 'https://www.themoviedb.org/movie/' + id + '/watch?locale=' + region);
          var note = k === 'flatrate' ? 'اشتراك' : k === 'free' ? 'مجاني' : k === 'ads' ? 'بإعلانات' : k === 'rent' ? 'كراء' : 'شراء';
          provs.push({ name: p.name, note: note, link: p.url || '' });
        });
      });
      state.av = { title: state.data.title || state.data.name, providers: provs, link: av.link || '' };
      if (!state.fullAvailable) showWatchServices(state.av);
    }).catch(function () { });
  }

  /* ---------- controls ---------- */
  function fmtTime(s) {
    s = Math.max(0, Math.floor(s || 0));
    var m = Math.floor(s / 60), sec = s % 60, h = Math.floor(m / 60);
    m = m % 60;
    return (h ? h + ':' + (m < 10 ? '0' : '') : m + ':') + (sec < 10 ? '0' : '') + sec;
  }
  function bindControls() {
    var v = UI.qs('#v');
    var fill = UI.qs('#fill'), buf = UI.qs('#buf'), time = UI.qs('#time'), bar = UI.qs('#bar');
    v.onplaying = function () { hideOverlay(); UI.qs('#pp').textContent = '⏸'; };
    v.onwaiting = function () { if (v.currentTime > 0) showBuffering(); };
    v.onstalled = function () { if (v.currentTime > 0) showBuffering(); };
    v.oncanplay = function () { hideOverlay(); };
    v.onpause = function () { UI.qs('#pp').textContent = '▶'; };
    v.onended = function () { nextEpisodeOnEnd(); };
    v.onwebkitendfullscreen = function () { v.play().catch(function () { }); };
    v.ontimeupdate = function () {
      var d = v.duration || 0;
      if (fill) fill.style.width = d ? (v.currentTime / d * 100) + '%' : '0';
      if (time) time.textContent = fmtTime(v.currentTime) + ' / ' + (d ? fmtTime(d) : '--:--');
    };
    v.onprogress = function () {
      if (!buf || !v.duration) return;
      try { if (v.buffered.length) buf.style.width = (v.buffered.end(v.buffered.length - 1) / v.duration * 100) + '%'; } catch (e) { }
    };
    v.onloadedmetadata = function () { if (time) time.textContent = fmtTime(v.currentTime) + ' / ' + fmtTime(v.duration); };
    v.onerror = function () { /* handled per-source */ };
    if (bar) bar.onclick = function (e) {
      if (!v.duration) return;
      var r = bar.getBoundingClientRect();
      var inRtl = D.documentElement.dir === 'rtl';
      var x = inRtl ? (r.right - e.clientX) : (e.clientX - r.left);
      v.currentTime = Math.max(0, Math.min(1, x / r.width)) * v.duration;
    };
    UI.qs('#pp').onclick = function () {
      if (UI.qs('#ytHost').style.display === 'block') { hideOverlay(); return; }
      return v.paused ? v.play().catch(function () { }) : v.pause();
    };
    UI.qs('#mu').onclick = function () { v.muted = !v.muted; this.textContent = v.muted ? '🔇' : '🔊'; };
    UI.qs('#vol').oninput = function (e) { v.volume = +e.target.value; v.muted = false; var m = UI.qs('#mu'); if (m) m.textContent = '🔊'; };
    var b10 = UI.qs('#back10'); if (b10) b10.onclick = function () { v.currentTime = Math.max(0, v.currentTime - 10); };
    var f10 = UI.qs('#fwd10'); if (f10) f10.onclick = function () { v.currentTime = Math.min(v.duration || 1e9, v.currentTime + 10); };
    UI.qs('#ql').onchange = function (e) { if (state.hls) state.hls.currentLevel = +e.target.value; };
    UI.qs('#subSel').onchange = function (e) {
      var idx = +e.target.value;
      for (var j = 0; j < v.textTracks.length; j++) v.textTracks[j].mode = 'disabled';
      if (idx >= 0 && state.subs[idx] && state.subs[idx].el.track) state.subs[idx].el.track.mode = 'showing';
    };
    UI.qs('#fs').onclick = function () {
      var s = UI.qs('#screen');
      if (D.fullscreenElement || D.webkitFullscreenElement) {
        (D.exitFullscreen || D.webkitExitFullscreen || function () { }).call(D); return;
      }
      if (s.requestFullscreen) s.requestFullscreen().catch(function () { });
      else if (s.webkitRequestFullscreen) s.webkitRequestFullscreen();
      else if (v.webkitEnterFullscreen) v.webkitEnterFullscreen();
    };
    var fsf = UI.qs('#fsFloat'); if (fsf) fsf.onclick = function () { UI.qs('#fs').click(); };
    // double-click on the video = fullscreen (standard player behaviour)
    UI.qs('#screen').ondblclick = function (e) { if (e.target.tagName !== 'IFRAME') UI.qs('#fs').click(); };
    // keyboard shortcuts on the player (when not typing)
    D.addEventListener('keydown', function (e) {
      var t = e.target; if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (e.key === ' ' || e.code === 'Space') { if (document.activeElement === UI.qs('#pp')) return; e.preventDefault(); UI.qs('#pp').click(); }
      else if (e.key === 'ArrowRight') { v.currentTime = Math.min(v.duration || 1e9, v.currentTime + 10); }
      else if (e.key === 'ArrowLeft') { v.currentTime = Math.max(0, v.currentTime - 10); }
      else if (e.key === 'f' || e.key === 'F') { UI.qs('#fs').click(); }
    });
  }
  function nextEpisodeOnEnd() {
    if (type !== 'tv') return;
    if (state.ia && state.ia.isSeries) { step(1); return; }
    var eps = state.epList || [];
    var i = eps.findIndex(function (e) { return e.episode_number === state.episode; });
    if (i >= 0 && i < eps.length - 1) {
      state.episode = eps[i + 1].episode_number; param('episode', state.episode);
      paintActive(); playCurrent();
    }
  }

  function boot() {
    shell(); bindControls();
    T.ready().then(function () {
      if (!T.configured()) { UI.showConfigError(UI.qs('#mp')); return; }
      loadOwnStreams();
      showOverlay('<div class="spin"></div><div>جاري تحميل بيانات العنوان...</div>');
      T.Q.title(type, id).then(function (d) {
        if (!d || d.success === false) throw new Error('not found');
        state.data = d;
        renderInfo();
        renderMore();
        loadAvailability();
        // look up a full authorized copy (own stream first, then Internet Archive)
        var lookup = window.ARCHIVE
          ? window.ARCHIVE.resolve({ type: type, title: d.title || d.name, name: d.name, release_date: d.release_date, first_air_date: d.first_air_date })
          : Promise.resolve(null);
        return Promise.all([lookup, loadOwnStreams()]).then(function (res) {
          var ia = res[0];
          state.ia = ia;
          if (ia) {
            var wantSeason = +q.get('season') || 0;
            var wantEp = +q.get('episode') || 0;
            if (ia.isSeries) {
              var iaSeasonsList = (ia.hasSeasonInfo && ia.seasons.length) ? ia.seasons.map(function (x) { return x.season; }) : [1];
              /* HONOR THE REQUEST: if the URL names a season, keep it even when the
                 archive copy has no such season — playCurrent() then shows the
                 honest "unavailable" state instead of silently playing a different
                 season's episode. Only auto-pick when no season was requested. */
              if (wantSeason) state.season = wantSeason;
              else state.season = iaSeasonsList[0];
              state.iaSeason = iaSeasonsList.indexOf(state.season) >= 0 ? state.season : state.season;
              var listForSeason = iaEpisodesOf(state.iaSeason);
              if (wantEp) state.episode = wantEp;
              else state.episode = (listForSeason[0] || {}).number || 1;
            } else {
              state.season = 0; state.episode = 1;
            }
          }
          if (type === 'tv') {
            // For series with an IA episode match, episodes + numbers are known
            // right now. Without one, the TMDB season list loads asynchronously
            // and paintEps() picks the first episode and starts playback.
            if (state.ia && state.ia.isSeries) { renderEpisodes(); playCurrent(); }
            else if (state.ia && !state.ia.isSeries && state.ia.episodes.length) { renderEpisodes(); playCurrent(); }
            else { state.episode = state.episode || 0; renderEpisodes(); }
          } else {
            UI.qs('#epnav').innerHTML = '';
            playCurrent();
          }
        });
      }).catch(function () {
        UI.qs('#mp').innerHTML = UI.stateHtml('error', 'تعذر تحميل هذا العنوان.') +
          '<div style="text-align:center;margin-top:12px"><a class="btn ghost sm" href="index.html">الرئيسية</a></div>';
      });
    });
  }
  if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', boot);
  else boot();
})();