/* ============================================================
   M3EKRTA TV — authorized movie & TV-series player
   Active only when the URL has `type=movie|tv&id=<tmdb id>`.
   When those params are missing, player.html's original IPTV
   code (channels, M3U source panel, HLS, localStorage) runs
   untouched.

   Playback sources are LEGAL / AUTHORIZED only:
     1) TMDB `videos` — official trailers / teasers / clips
        served from YouTube's own player (no third-party stream
        scraping, no unauthorized re-hosting).
     2) An optional, self-hosted HLS stream listed in
        /streams.json that the site owner has the rights to
        distribute (see README). Nothing is hardcoded.
   ============================================================ */
(function () {
  'use strict';
  var q = new URLSearchParams(location.search);
  var type = q.get('type'), id = q.get('id');
  if (!type || !id || (type !== 'movie' && type !== 'tv')) return; // let IPTV code run

  var T = window.TMDB, UI = window.UI, D = document;
  var state = {
    data: null, season: +q.get('season') || 1, episode: +q.get('episode') || 0,
    seasons: {}, ownStreams: null, hls: null, yt: null, epList: []
  };

  function param(k, v) {
    var p = new URLSearchParams(location.search);
    if (v == null) p.delete(k); else p.set(k, v);
    history.replaceState(null, '', location.pathname + '?' + p.toString());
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
      '<div class="crumb"><a href="index.html">الرئيسية</a> / <a href="' + (type === 'tv' ? 'series.html' : 'movies.html') + '">' + (type === 'tv' ? 'المسلسلات' : 'الأفلام') + '</a> / <span id="pcrumb">...</span></div>' +
      '<div class="mp-screen" id="screen">' +
      '<video id="v" playsinline preload="metadata"></video>' +
      '<div id="ytHost" style="position:absolute;inset:0;display:none;background:#000;z-index:1"></div>' +
      '<div id="ov" class="overlay"><div class="spin"></div><div>جاري التحميل...</div></div>' +
      '<div class="mp-ctrl" id="ctrl">' +
      '<button id="pp" aria-label="play">▶</button>' +
      '<button id="mu" aria-label="mute">🔊</button>' +
      '<input id="vol" type="range" min="0" max="1" step="0.05" value="1" aria-label="volume">' +
      '<span class="time" id="time">0:00 / 0:00</span>' +
      '<span class="sp"></span>' +
      '<button id="back10" type="button" title="رجوع 10 ثوانٍ">↺ 10</button>' +
      '<select id="ql" title="الجودة" style="display:none"><option value="-1">تلقائي</option></select>' +
      '<button id="fs" aria-label="fullscreen">⛶</button>' +
      '</div>' +
      '<div class="mp-bar" id="bar"><i id="fill"></i></div>' +
      '<button id="fsFloat" class="mp-fsfloat" type="button" aria-label="fullscreen" title="ملء الشاشة">⛶</button>' +
      '</div>' +
      '<div id="pinfo"></div>' +
      '<div id="epnav"></div>' +
      '<div id="pmore"></div>' +
      '</div>';
  }
  function setYtMode(on) {
    var s = UI.qs('#screen'); if (s) s.classList.toggle('yt', !!on);
  }

  function showOverlay(html, spin) {
    var o = UI.qs('#ov'); o.classList.remove('hide');
    o.innerHTML = (spin ? '<div class="spin"></div>' : '') + html;
  }
  function hideOverlay() { UI.qs('#ov').classList.add('hide'); }

  /* ---------- native HLS <video> playback (for authorized streams) ---------- */
  function stopAll() {
    var v = UI.qs('#v');
    if (state.hls) { try { state.hls.destroy(); } catch (e) { } state.hls = null; }
    var yh = UI.qs('#ytHost'); if (yh) { yh.style.display = 'none'; yh.innerHTML = ''; }
    try { v.pause(); } catch (e) { }
    v.removeAttribute('src'); v.load();
    UI.qs('#ql').style.display = 'none';
  }
  function playHls(url, label) {
    var v = UI.qs('#v'), ql = UI.qs('#ql');
    stopAll();
    ql.innerHTML = '<option value="-1">تلقائي</option>'; ql.style.display = '';
    showOverlay('<div>جاري تحميل البث...</div>', true);
    function fail(msg) {
      showOverlay('<div>⚠️ ' + UI.esc(msg || 'تعذر تشغيل البث.') + '</div><div style="display:flex;gap:8px;justify-content:center;margin-top:6px"><button class="btn sm" id="tryTrailer">🎬 شاهد الإعلان الرسمي</button></div>');
      var b = UI.qs('#tryTrailer'); if (b) b.onclick = playTrailer;
    }
    if (window.Hls && Hls.isSupported()) {
      state.hls = new Hls({ maxBufferLength: 30 });
      state.hls.loadSource(url); state.hls.attachMedia(v);
      state.hls.on(Hls.Events.MANIFEST_PARSED, function (_, d) {
        (d.levels || []).forEach(function (l, k) { ql.insertAdjacentHTML('beforeend', '<option value="' + k + '">' + (l.height ? l.height + 'p' : 'مستوى ' + (k + 1)) + '</option>'); });
        safePlay(v);
      });
      state.hls.on(Hls.Events.ERROR, function (_, d) { if (d.fatal) fail('تعذر تشغيل المصدر (' + (d.details || '') + ').'); });
    } else if (v.canPlayType('application/vnd.apple.mpegurl')) {
      v.src = url; v.onerror = function () { fail('تعذر تشغيل المصدر.'); }; safePlay(v);
    } else fail('المتصفح لا يدعم HLS.');
  }
  function playMp4(url) {
    var v = UI.qs('#v'); stopAll(); showOverlay('<div>جاري تحميل الفيديو...</div>', true);
    v.src = url; v.onerror = function () { showOverlay('<div>⚠️ تعذر تشغيل الفيديو.</div>'); };
    safePlay(v);
  }
  function safePlay(v) {
    var p = v.play();
    if (p && p.catch) p.catch(function () { v.muted = true; var m = UI.qs('#mu'); if (m) m.textContent = '🔇'; v.play().catch(function () { }); });
  }

  /* ---------- official trailer via YouTube embed (no API key needed for embed) ---------- */
  function playTrailer() {
    var vids = (state.data && state.data.videos && state.data.videos.results) || [];
    var pref = vids.filter(function (v) { return v.site === 'YouTube' && (v.type === 'Trailer' || v.type === 'Teaser'); }).concat(vids.filter(function (v) { return v.site === 'YouTube'; }));
    var key = pref.length ? pref[0].key : '';
    if (!key) { showOverlay('<div>⚠️ لا يوجد إعلان رسمي متاح لهذا العنوان.</div>'); return; }
    stopAll();
    var yh = UI.qs('#ytHost');
    yh.style.display = 'block';
    setYtMode(true);
    yh.innerHTML = '<iframe style="width:100%;height:100%;border:0" src="https://www.youtube.com/embed/' + encodeURIComponent(key) + '?autoplay=1&rel=0&modestbranding=1&playsinline=1" title="Official Trailer" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen></iframe>';
    hideOverlay();
    var box = UI.qs('#pinfo'); if (box) box.dataset.mode = 'trailer';
    var chip = UI.qs('#modeChip'); if (chip) chip.textContent = '🎬 الإعلان الرسمي';
  }

  /* ---------- authorized self-hosted streams: /streams.json ----------
     Format (all fields optional, match by tmdb id):
     { "movie": { "12345": "https://cdn.example/authorized/master.m3u8" },
       "tv":    { "6789": { "1": { "1": { "hls": "https://..." } } } } }
     Only add streams you are legally allowed to distribute.        */
  function loadOwnStreams() {
    if (state.ownStreams) return Promise.resolve(state.ownStreams);
    return fetch('streams.json', { cache: 'force-cache' }).then(function (r) { if (!r.ok) throw 0; return r.json(); })
      .then(function (j) { state.ownStreams = j; return j; }).catch(function () { state.ownStreams = {}; return state.ownStreams; });
  }
  function ownUrlFor(season, episode) {
    var j = state.ownStreams || {};
    var t = j[type];
    if (!t) return '';
    var entry = t[String(id)];
    if (!entry) return '';
    if (typeof entry === 'string') return entry;
    if (type === 'tv') {
      var s = entry[String(season)] || entry[season];
      if (!s) return '';
      if (typeof s === 'string') return s;
      var e = s[String(episode)] || s[episode];
      if (!e) return '';
      return typeof e === 'string' ? e : (e.hls || e.mp4 || '');
    }
    return entry.hls || entry.mp4 || '';
  }

  /* ---------- title header ---------- */
  function renderInfo() {
    var d = state.data, title = type === 'tv' ? d.name : d.title;
    var poster = d.poster_path ? T.poster(d.poster_path, 'w342') : '';
    UI.qs('#pcrumb').textContent = title;
    document.title = 'مشاهدة ' + title + ' — M3EKRTA TV';
    var date = type === 'tv' ? d.first_air_date : d.release_date;
    var rating = d.vote_average ? d.vote_average.toFixed(1) : '—';
    var own = ownUrlFor(state.season, state.episode);
    UI.qs('#pinfo').innerHTML =
      '<div class="now" style="margin:14px 0;flex-wrap:wrap">' +
      (poster ? '<img src="' + poster + '" alt="" style="width:64px;height:96px;object-fit:cover;border-radius:8px;padding:0">' : '') +
      '<div style="flex:1;min-width:200px"><div style="font-weight:900;font-size:19px">' + UI.esc(title) + '</div>' +
      '<small>' + (type === 'tv' ? 'مسلسل' : 'فيلم') + (date ? ' • ' + date.slice(0, 4) : '') + ' • ★ ' + rating + '</small>' +
      '<div style="font-size:12px;color:var(--mut);margin-top:4px" id="nowPlaying">—</div></div>' +
      '<a class="btn ghost sm" href="' + T.href({ type: type, id: id }) + '">التفاصيل الكاملة</a>' +
      '</div>' +
      '<div class="mp-epstone" id="sourceStone"><span class="dot"></span><span>المصدر: ' + (own ? '<b>بث مصرّح به (HLS)</b> من streams.json' : '<b>الإعلان الرسمي</b> — TMDB / YouTube (بث غير مصرّح به غير متاح)') + '</span></div>';
  }
  function setNow(txt) { var n = UI.qs('#nowPlaying'); if (n) n.textContent = txt; }

  /* ---------- TV: season + episode selector + prev/next ---------- */
  function renderEpisodes() {
    if (type !== 'tv') return;
    var d = state.data;
    var seasons = (d.seasons || []).filter(function (s) { return s.season_number > 0; });
    if (!seasons.length) seasons = d.seasons || [];
    if (!seasons.length) { UI.qs('#epnav').innerHTML = ''; return; }
    if (!seasons.some(function (s) { return s.season_number === state.season; })) state.season = seasons[0].season_number;
    var host = UI.qs('#epnav');
    host.innerHTML = '<h2>الحلقات</h2>' +
      '<div class="seasons" id="pseasons">' + seasons.map(function (s) {
        return '<button type="button" class="pill' + (s.season_number === state.season ? ' on' : '') + '" data-s="' + s.season_number + '">الموسم ' + s.season_number + '</button>';
      }).join('') + '</div>' +
      '<div class="eps" id="peps"><div class="state"><div class="spin"></div>جاري تحميل الحلقات...</div></div>';
    UI.qs('#pseasons').onclick = function (e) {
      var b = e.target.closest('button[data-s]'); if (!b) return;
      state.season = +b.dataset.s; state.episode = 0; param('season', state.season); param('episode', null);
      renderEpisodes(); loadSeason(true);
    };
    loadSeason();
  }
  function loadSeason(autoplay) {
    var key = state.season;
    var go = function (sd) { paintEps(sd, autoplay); };
    if (state.seasons[key]) return go(state.seasons[key]);
    T.Q.season(id, key).then(function (sd) { state.seasons[key] = sd; go(sd); }).catch(function () {
      UI.qs('#peps').innerHTML = UI.stateHtml('error', 'تعذر تحميل حلقات هذا الموسم.');
    });
  }
  function paintEps(sd, autoplay) {
    var eps = (sd && sd.episodes) || [];
    state.epList = eps;
    var host = UI.qs('#peps');
    if (!host) return;
    if (!eps.length) { host.innerHTML = UI.stateHtml('empty', 'لا توجد حلقات.'); return; }
    if (!state.episode) state.episode = eps[0].episode_number;
    host.innerHTML = eps.map(function (ep) {
      var still = ep.still_path ? T.still(ep.still_path, 'w300') : '';
      var on = ep.episode_number === state.episode;
      return '<div class="ep" data-ep="' + ep.episode_number + '" style="cursor:pointer' + (on ? ';border-color:var(--red);background:#1a0a0a' : '') + '">' +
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
    if (autoplay || (state.episode && +q.get('episode') === state.episode)) playCurrent();
  }
  function epNavButtons() {
    var eps = state.epList || [];
    if (type !== 'tv' || !eps.length) return '';
    var i = eps.findIndex(function (e) { return e.episode_number === state.episode; });
    var prev = i > 0 ? eps[i - 1].episode_number : 0, next = i >= 0 && i < eps.length - 1 ? eps[i + 1].episode_number : 0;
    return '<div class="row" style="justify-content:center">' +
      '<button class="btn ghost sm" type="button" id="epPrev"' + (prev ? '' : ' disabled') + '>⏮ الحلقة السابقة</button>' +
      '<button class="btn ghost sm" type="button" id="epNext"' + (next ? '' : ' disabled') + '>الحلقة التالية ⏭</button>' +
      '</div>';
  }
  function renderNavButtons() {
    var host = UI.qs('#epnav');
    var old = UI.qs('#epnavBtns', host); if (old) old.remove();
    if (type !== 'tv') return;
    var div = D.createElement('div'); div.id = 'epnavBtns';
    div.innerHTML = epNavButtons(); host.appendChild(div);
    var p = UI.qs('#epPrev'), n = UI.qs('#epNext');
    var eps = state.epList || [];
    var i = eps.findIndex(function (e) { return e.episode_number === state.episode; });
    if (p) p.onclick = function () { if (i > 0) { state.episode = eps[i - 1].episode_number; param('episode', state.episode); loadSeason(); playCurrent(); paintActive(); } };
    if (n) n.onclick = function () { if (i >= 0 && i < eps.length - 1) { state.episode = eps[i + 1].episode_number; param('episode', state.episode); loadSeason(); playCurrent(); paintActive(); } };
  }
  function paintActive() {
    var sd = state.seasons[state.season]; if (!sd) return;
    UI.qsa('#peps .ep').forEach(function (row) {
      var on = +row.dataset.ep === state.episode;
      row.style.borderColor = on ? 'var(--red)' : '';
      row.style.background = on ? '#1a0a0a' : '';
      var go = row.querySelector('.go'); if (go) go.textContent = on ? '▶ يُشغّل الآن' : '▶ تشغيل';
    });
    renderNavButtons();
  }

  /* ---------- play current selection ---------- */
  function playCurrent() {
    var d = state.data;
    var title = type === 'tv' ? d.name : d.title;
    var ep = null;
    if (type === 'tv') {
      var sd = state.seasons[state.season];
      if (sd && sd.episodes) ep = sd.episodes.filter(function (e) { return e.episode_number === state.episode; })[0] || null;
    }
    setNow(type === 'tv'
      ? 'الموسم ' + state.season + ' • الحلقة ' + state.episode + (ep && ep.name ? ' — ' + ep.name : '') + ' — ' + title
      : title);
    var own = ownUrlFor(state.season, state.episode);
    if (own) {
      if (/\.m3u8(\?|$)/i.test(own)) playHls(own, title); else playMp4(own);
      return;
    }
    // no authorized stream → official trailer (always legal) via TMDB videos
    playTrailer();
  }

  /* ---------- extra: trailer list + similar titles ---------- */
  function renderMore() {
    var d = state.data;
    var vids = ((d.videos && d.videos.results) || []).filter(function (v) { return v.site === 'YouTube'; });
    var html = '';
    if (vids.length) {
      html += '<h2>الفيديوهات الرسمية</h2><div class="rail"><div class="rail-track">' +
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
  function playTrailerKey(key) {
    stopAll();
    var yh = UI.qs('#ytHost'); yh.style.display = 'block';
    setYtMode(true);
    yh.innerHTML = '<iframe style="width:100%;height:100%;border:0" src="https://www.youtube.com/embed/' + encodeURIComponent(key) + '?autoplay=1&rel=0&modestbranding=1&playsinline=1" title="Official Video" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen></iframe>';
    hideOverlay();
    UI.qs('#screen').scrollIntoView({ behavior: 'smooth', block: 'center' });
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
    var fill = UI.qs('#fill'), time = UI.qs('#time'), bar = UI.qs('#bar');
    v.onplaying = function () { hideOverlay(); UI.qs('#pp').textContent = '⏸'; };
    v.onwaiting = function () { showOverlay('', true); };
    v.onpause = function () { UI.qs('#pp').textContent = '▶'; };
    v.onended = function () { nextEpisodeOnEnd(); };
    v.onerror = function () { /* handled in play functions */ };
    v.onwebkitendfullscreen = function () { v.play().catch(function () {}); };
    v.ontimeupdate = function () {
      var d = v.duration || 0;
      if (fill) fill.style.width = d ? (v.currentTime / d * 100) + '%' : '0';
      if (time) time.textContent = fmtTime(v.currentTime) + ' / ' + fmtTime(d);
    };
    v.onloadedmetadata = function () { if (time) time.textContent = fmtTime(v.currentTime) + ' / ' + fmtTime(v.duration); };
    if (bar) bar.onclick = function (e) {
      if (!v.duration) return;
      var r = bar.getBoundingClientRect();
      var inRtl = D.documentElement.dir === 'rtl';
      var x = inRtl ? (r.right - e.clientX) : (e.clientX - r.left);
      v.currentTime = Math.max(0, Math.min(1, x / r.width)) * v.duration;
    };
    UI.qs('#pp').onclick = function () {
      if (UI.qs('#ytHost').style.display === 'block') { hideOverlay(); return; }
      return v.paused ? v.play().catch(function () {}) : v.pause();
    };
    UI.qs('#mu').onclick = function () { v.muted = !v.muted; this.textContent = v.muted ? '🔇' : '🔊'; };
    UI.qs('#vol').oninput = function (e) { v.volume = +e.target.value; v.muted = false; };
    var b10 = UI.qs('#back10'); if (b10) b10.onclick = function () { v.currentTime = Math.max(0, v.currentTime - 10); };
    UI.qs('#ql').onchange = function (e) { if (state.hls) state.hls.currentLevel = +e.target.value; };
    UI.qs('#fs').onclick = function () {
      var s = UI.qs('#screen');
      if (D.fullscreenElement || D.webkitFullscreenElement) {
        (D.exitFullscreen || D.webkitExitFullscreen || function () {}).call(D); return;
      }
      if (s.requestFullscreen) s.requestFullscreen().catch(function () {});
      else if (s.webkitRequestFullscreen) s.webkitRequestFullscreen();
      else if (v.webkitEnterFullscreen) v.webkitEnterFullscreen();
    };
    var fsf = UI.qs('#fsFloat'); if (fsf) fsf.onclick = function () { UI.qs('#fs').click(); };
    // double-click on the video = fullscreen (standard player behaviour)
    UI.qs('#screen').ondblclick = function (e) { if (e.target.tagName !== 'IFRAME') UI.qs('#fs').click(); };
  }
  function nextEpisodeOnEnd() {
    if (type !== 'tv') return;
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
        if (type === 'tv') { renderEpisodes(); }
        else playCurrent();
      }).catch(function () {
        UI.qs('#mp').innerHTML = UI.stateHtml('error', 'تعذر تحميل هذا العنوان.') +
          '<div style="text-align:center;margin-top:12px"><a class="btn ghost sm" href="index.html">الرئيسية</a></div>';
      });
    });
  }
  if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
