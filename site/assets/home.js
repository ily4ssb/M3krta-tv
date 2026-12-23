/* ============================================================
   M3EKRTA TV — streaming home sections (index.html)
   Renders a rotating Hero Banner + rails:
     Trending Now, Recently Added, Popular Movies, Popular Series,
     Top Rated Movies, Top Rated Series, Anime, Categories, Genres
   Everything is fetched from the TMDB API; IPTV channel grid on
   the same page is untouched (separate inline script).
   ============================================================ */
(function () {
  'use strict';
  var T = window.TMDB, UI = window.UI, D = document;
  var seq = 0;

  function normList(data, type) {
    return ((data && data.results) || []).map(function (r) { return T.norm(r, type); })
      .filter(function (x) { return x && x.type !== 'person'; });
  }

  /* ---------- HERO ---------- */
  function renderHero(items) {
    var host = UI.qs('#hero');
    if (!host || !items.length) return;
    var idx = 0, timer = null;
    function paint() {
      var it = items[idx];
      var bg = it.backdrop_path ? T.backdrop(it.backdrop_path, 'w1280') : '';
      host.innerHTML =
        '<div class="hero-banner">' +
        '<div class="bg on" style="background-image:url(\'' + bg + '\')"></div>' +
        '<div class="shade"></div>' +
        '<div class="inner">' +
        '<div class="kicker">' + (it.type === 'tv' ? 'مسلسل مميز' : 'فيلم مميز') + ' • الأكثر رواجًا</div>' +
        '<h1>' + UI.esc(it.title) + '</h1>' +
        '<div class="facts">' +
        (it.rating ? '<span class="rate">★ ' + it.rating.toFixed(1) + '</span>' : '') +
        (it.year ? '<span>' + UI.esc(it.year) + '</span>' : '') +
        '<span class="txt">' + (it.type === 'tv' ? 'مسلسل' : 'فيلم') + '</span>' +
        '</div>' +
        '<p class="desc">' + UI.esc(it.overview || '') + '</p>' +
        '<div class="acts">' +
        '<a class="btn" href="' + T.href(it) + '">▶ المشاهدة والتفاصيل</a>' +
        '<a class="btn ghost" href="player.html?type=' + it.type + '&id=' + it.id + '">▶ تشغيل مباشر</a>' +
        '</div>' +
        '</div>' +
        '<div class="dots">' + items.map(function (_, i) { return '<i class="' + (i === idx ? 'on' : '') + '" data-i="' + i + '" role="button" aria-label="شريحة ' + (i + 1) + '"></i>'; }).join('') + '</div>' +
        '</div>';
      UI.qsa('.dots i', host).forEach(function (dot) {
        dot.onclick = function () { idx = +dot.dataset.i; paint(); restart(); };
      });
      host.classList.remove('fade-in'); void host.offsetWidth; host.classList.add('fade-in');
    }
    function next() { idx = (idx + 1) % items.length; paint(); }
    function restart() { clearInterval(timer); timer = setInterval(next, 9000); }
    paint(); restart();
    // pause rotation when tab hidden (saves requests/CPU)
    D.addEventListener('visibilitychange', function () {
      if (D.hidden) clearInterval(timer); else restart();
    });
  }

  /* ---------- SECTION ---------- */
  function sectionShell(id, title, moreHref) {
    return '<section class="msec" id="' + id + '">' +
      '<div class="sec-head"><h2>' + title + '</h2>' + (moreHref ? '<a class="more" href="' + moreHref + '">عرض الكل ↗</a>' : '') + '</div>' +
      '<div class="rail"><button class="rail-nav prev" type="button" aria-label="السابق">‹</button>' +
      '<div class="rail-track" data-track>' + UI.skeletons(8) + '</div>' +
      '<button class="rail-nav next" type="button" aria-label="التالي">›</button></div></section>';
  }
  function fillTrack(id, items, opts) {
    var sec = UI.qs('#' + id); if (!sec) return;
    var track = UI.qs('[data-track]', sec);
    if (!items || !items.length) track.innerHTML = UI.stateHtml('empty', 'لا توجد عناصر متاحة.');
    else { track.innerHTML = UI.cardHtml(items, opts); UI.observeLazy(track); UI.bindRails(sec); }
  }
  function failTrack(id, err, retry) {
    var sec = UI.qs('#' + id); if (!sec) return;
    var track = UI.qs('[data-track]', sec);
    track.innerHTML = UI.stateHtml('error', err && err.message === 'TMDB_NOT_CONFIGURED' ? 'لم يتم إعداد TMDB.' : 'تعذر تحميل القسم.', true);
    var b = UI.qs('[data-retry]', track); if (b && retry) b.onclick = retry;
  }

  var LOADERS = {
    trending: function () { return T.Q.trending('week'); },
    recent_movies: function () { return T.Q.movies('now_playing'); },
    recent_tv: function () { return T.Q.series('on_the_air'); },
    popular_movies: function () { return T.Q.movies('popular'); },
    popular_tv: function () { return T.Q.series('popular'); },
    top_movies: function () { return T.Q.movies('top_rated'); },
    top_tv: function () { return T.Q.series('top_rated'); },
    anime: function () { return T.Q.anime(1); }
  };

  function loadSection(id) {
    var fn = LOADERS[id]; if (!fn) return;
    fn().then(function (d) { fillTrack(id, normList(d), { rank: id === 'trending' ? null : null }); })
      .catch(function (e) { failTrack(id, e, function () { var sec = UI.qs('#' + id); UI.qs('[data-track]', sec).innerHTML = UI.skeletons(8); loadSection(id); }); });
  }

  /* ---------- why TMDB sections are lazy: load when near viewport ---------- */
  function lazySections() {
    var secs = UI.qsa('.msec');
    if (!('IntersectionObserver' in window)) { secs.forEach(function (s) { loadSection(s.id); }); return; }
    var seen = {};
    var ob = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        var id = e.target.id;
        if (seen[id]) return; seen[id] = 1; ob.unobserve(e.target);
        loadSection(id);
      });
    }, { rootMargin: '250px 0px' });
    secs.forEach(function (s) { ob.observe(s); });
  }

  /* ---------- categories + genres ---------- */
  function renderCategories() {
    var cats = [
      ['أفلام', 'movies.html', 'أحدث وأفضل الأفلام', 'movie'],
      ['مسلسلات', 'series.html', 'مواسم وحلقات', 'tv'],
      ['أنمي', 'anime.html', 'أنمي ياباني', 'anime'],
      ['الرائج', 'trending.html', 'الأكثر رواجًا الآن', 'trend'],
      ['أفلام كلاسيكية', 'movies.html?cat=classic', 'أفلام خالدة قبل 2000', 'movie'],
      ['الأعلى تقييمًا', 'movies.html?cat=top_rated', 'أفضل ما أنتجته السينما', 'movie']
    ];
    var host = UI.qs('#catGrid'); if (!host) return;
    host.innerHTML = cats.map(function (c) {
      return '<a class="cat" href="' + c[1] + '"><span style="position:relative;z-index:1">' + c[0] + '</span><small style="position:relative;z-index:1">' + c[2] + '</small></a>';
    }).join('');
  }
  function renderGenres() {
    var host = UI.qs('#genreGrid'); if (!host) return;
    T.genres('movie').then(function (g) {
      if (!g.length) { host.style.display = 'none'; return; }
      host.innerHTML = g.slice(0, 12).map(function (x) {
        return '<a class="cat" style="background:linear-gradient(135deg,#1a0a0c,#121212)" href="movies.html?genre=' + x.id + '"><span style="position:relative;z-index:1">' + UI.esc(x.name) + '</span><small style="position:relative;z-index:1">أفلام هذا النوع</small></a>';
      }).join('');
    }).catch(function () { host.style.display = 'none'; });
  }

  /* ---------- boot ---------- */
  function boot() {
    renderCategories();
    T.ready().then(function () {
      if (!T.configured()) {
        // Configuration status banner only inside the streaming area
        var host = UI.qs('#hero'); if (host) host.innerHTML = UI.stateHtml('config');
        UI.qsa('.msec [data-track]').forEach(function (t) { t.innerHTML = ''; });
        UI.qsa('.msec').forEach(function (s) { s.style.display = 'none'; });
        return;
      }
      // hero: trending items with artwork
      T.Q.trending('week').then(function (d) {
        var items = normList(d).filter(function (x) { return x.backdrop_path && x.overview; }).slice(0, 5);
        renderHero(items);
      }).catch(function () {
        var host = UI.qs('#hero'); if (host) host.innerHTML = '';
      });
      lazySections();
      renderGenres();
    });
  }
  if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
