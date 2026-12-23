/* ============================================================
   M3EKRTA TV — catalog page controller
   Drives: movies.html, series.html, anime.html, trending.html,
           search.html
   Reads page config from <body data-page="movies|series|anime|trending|search">.
   All data comes from the TMDB API (tmdb.js) — no hardcoded titles.
   ============================================================ */
(function () {
  'use strict';
  var T = window.TMDB, UI = window.UI, D = document;
  var cfg = null, state = null;
  var page = '';
  function getPage() { return (D.body.dataset.page || '').toLowerCase(); }

  function readQuery() {
    var q = new URLSearchParams(location.search);
    return {
      q: (q.get('q') || '').trim(),
      genre: q.get('genre') || '',
      year: q.get('year') || '',
      rating: q.get('rating') || '',
      type: q.get('type') || '',
      cat: q.get('cat') || '',
      sort: q.get('sort') || ''
    };
  }
  function writeQuery(patch) {
    var q = new URLSearchParams();
    var s = Object.assign({}, state.q, patch);
    Object.keys(s).forEach(function (k) { if (s[k]) q.set(k, s[k]); });
    var str = q.toString();
    history.replaceState(null, '', location.pathname + (str ? '?' + str : ''));
  }

  /* ---------- page configurations ---------- */
  function buildConfig() {
    var q = readQuery();
    var now = new Date().getFullYear();
    if (page === 'movies') {
      return {
        kind: 'movie',
        title: 'الأفلام',
        sub: 'أحدث الأفلام والأفلام الكلاسيكية — تصنيف حسب النوع والسنة والتقييم',
        tabs: [
          ['popular', 'شائع الآن'], ['now_playing', 'في السينما'], ['upcoming', 'قادم قريبًا'],
          ['top_rated', 'الأعلى تقييمًا'], ['classic', 'كلاسيكيات']
        ],
        type: 'movie',
        genres: true, years: true, ratings: true, search: true,
        hero: true
      };
    }
    if (page === 'series') {
      return {
        kind: 'tv',
        title: 'المسلسلات',
        sub: 'أحدث المسلسلات والكلاسيكيات — مواسم وحلقات وتقييمات',
        tabs: [
          ['popular', 'شائع الآن'], ['on_the_air', 'يُعرض الآن'], ['airing_today', 'يُعرض اليوم'],
          ['top_rated', 'الأعلى تقييمًا'], ['classic', 'كلاسيكيات']
        ],
        type: 'tv',
        genres: true, years: true, ratings: true, search: true,
        hero: true
      };
    }
    if (page === 'anime') {
      return {
        kind: 'tv',
        title: 'الأنمي',
        sub: 'أنمي ياباني — مسلسلات وأفلام أنمي',
        tabs: [['anime_series', 'أنمي مسلسلات'], ['anime_movies', 'أفلام أنمي'], ['anime_top', 'الأعلى تقييمًا']],
        type: 'tv',
        genres: false, years: false, ratings: true, search: true,
        hero: true
      };
    }
    if (page === 'trending') {
      return {
        kind: 'all',
        title: 'الرائج الآن',
        sub: 'الأكثر رواجًا هذا الأسبوع في الأفلام والمسلسلات',
        tabs: [['week', 'هذا الأسبوع'], ['day', 'اليوم'], ['movies', 'أفلام رائجة'], ['tv', 'مسلسلات رائجة']],
        type: 'all',
        genres: false, years: false, ratings: true, search: false,
        hero: true
      };
    }
    if (page === 'search') {
      return {
        kind: 'all',
        title: 'البحث',
        sub: 'ابحث عن الأفلام والمسلسلات والأنمي بالعنوان',
        tabs: [['all', 'الكل'], ['movie', 'أفلام'], ['tv', 'مسلسلات']],
        type: 'all',
        genres: true, years: true, ratings: true, search: true,
        hero: false
      };
    }
    return null;
  }

  /* ---------- TMDB fetch for current state ---------- */
  function fetchList() {
    var s = state, q = s.q, tab = s.tab;
    var pageNum = 1;
    var type = cfg.type;
    var genresByType = tab === 'tv' && cfg.kind === 'all' ? 'tv' : (tab === 'movie' && cfg.kind === 'all' ? 'movie' : cfg.kind);

    if (page === 'search') {
      if (!q.q) return Promise.resolve({ results: [], total_pages: 0 });
      if (q.type === 'movie') return T.Q.searchMovies(q.q, pageNum);
      if (q.type === 'tv') return T.Q.searchSeries(q.q, pageNum);
      return T.Q.search(q.q, pageNum);
    }
    if (page === 'trending') {
      if (tab === 'day' || tab === 'week') return T.Q.trending(tab);
      if (tab === 'movies') return T.Q.trendingMovies('week');
      if (tab === 'tv') return T.Q.trendingTv('week');
      return T.Q.trending('week');
    }
    if (page === 'anime') {
      if (tab === 'anime_movies') return T.Q.animeMovies(pageNum);
      if (tab === 'anime_top') return T.Q.discover('tv', { with_genres: '16', with_original_language: 'ja', sort_by: 'vote_average.desc', 'vote_count.gte': 100, page: pageNum });
      return T.Q.anime(pageNum);
    }
    if (page === 'movies') {
      if (tab === 'classic') {
        return T.Q.discover('movie', { sort_by: 'vote_count.desc', 'vote_average.gte': 7.5, 'primary_release_date.lte': '1999-12-31', page: pageNum });
      }
      return T.Q.movies(tab, pageNum);
    }
    if (page === 'series') {
      if (tab === 'classic') {
        return T.Q.discover('tv', { sort_by: 'vote_count.desc', 'vote_average.gte': 7.5, 'first_air_date.lte': '1999-12-31', page: pageNum });
      }
      return T.Q.series(tab, pageNum);
    }
    return Promise.resolve({ results: [] });
  }

  /* client-side filtering for genre / year / rating */
  function applyFilters(items) {
    var q = state.q;
    var typeForGenre = state.tab === 'movies' ? 'movie' : (state.tab === 'tv' ? 'tv' : null);
    return items.filter(function (it) {
      if (q.genre) {
        var gid = +q.genre;
        var has = (it.genre_ids || []).indexOf(gid) >= 0;
        if (!has && it.genres) has = it.genres.some(function (g) { return g.id === gid; });
        if (!has) return false;
      }
      if (q.year) {
        if (q.year.indexOf('-') > 0) {
          var parts = q.year.split('-'), y = +it.year;
          if (!(y >= +parts[0] && y <= +parts[1])) return false;
        } else if (q.year.endsWith('s')) {
          var decade = +q.year.slice(0, -1); var yi = +it.year;
          if (!(yi >= decade && yi <= decade + 9)) return false;
        } else if (it.year !== q.year) return false;
      }
      if (q.rating) {
        var r = parseFloat(q.rating);
        if (!(it.rating >= r)) return false;
        if (r >= 8 && it.votes < 50) return false;
      }
      return true;
    });
  }

  /* ---------- rendering ---------- */
  function renderTabs() {
    var el = UI.qs('#tabs');
    if (!el) return;
    el.innerHTML = cfg.tabs.map(function (t) {
      return '<button type="button" data-tab="' + t[0] + '"' + (state.tab === t[0] ? ' class="on"' : '') + '>' + t[1] + '</button>';
    }).join('');
  }
  function renderFilters() {
    var el = UI.qs('#filters');
    if (!el) return;
    var q = state.q;
    var parts = [];
    if (cfg.search) {
      if (page === 'search') {
        parts.push('<label style="flex:1;min-width:200px">ابحث<input id="fq" type="search" placeholder="اسم الفيلم أو المسلسل..." value="' + UI.esc(q.q) + '" style="background:#0d0d0d;border:1px solid var(--bd);color:var(--tx);border-radius:8px;padding:8px 12px;font-size:14px;outline:none"></label>');
      }
    }
    if (page === 'search') {
      parts.push('<label>النوع<select id="ftype">' +
        [['', 'الكل'], ['movie', 'أفلام'], ['tv', 'مسلسلات']].map(function (o) {
          return '<option value="' + o[0] + '"' + (q.type === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
        }).join('') + '</select></label>');
    }
    if (cfg.genres) {
      var gType = cfg.kind === 'all' ? 'movie' : cfg.kind;
      parts.push('<label>النوع الفني<select id="fgenre"><option value="">كل الأنواع</option>' +
        (T.GENRES[gType] || []).map(function (g) {
          return '<option value="' + g.id + '"' + (q.genre === String(g.id) ? ' selected' : '') + '>' + UI.esc(g.name) + '</option>';
        }).join('') + '</select></label>');
    }
    if (cfg.years) {
      var years = [];
      for (var y = new Date().getFullYear() + 1; y >= 1950; y--) years.push('<option value="' + y + '"' + (q.year === String(y) ? ' selected' : '') + '>' + y + '</option>');
      parts.push('<label>سنة الإصدار<select id="fyear"><option value="">كل السنوات</option>' +
        '<option value="2020-2026"' + (q.year === '2020-2026' ? ' selected' : '') + '>2020 - الآن</option>' +
        '<option value="2000-2019"' + (q.year === '2000-2019' ? ' selected' : '') + '>2000 - 2019</option>' +
        '<option value="1990s"' + (q.year === '1990s' ? ' selected' : '') + '>الستينات؟ لا — التسعينات</option>' +
        '<option value="1980s"' + (q.year === '1980s' ? ' selected' : '') + '>الثمانينات</option>' +
        '<option value="1970s"' + (q.year === '1970s' ? ' selected' : '') + '>السبعينات</option>' +
        years.join('') + '</select></label>');
    }
    if (cfg.ratings) {
      parts.push('<label>التقييم<select id="frating">' +
        [['', 'أي تقييم'], ['9', '9+'], ['8', '8+'], ['7', '7+'], ['6', '6+']].map(function (o) {
          return '<option value="' + o[0] + '"' + (q.rating === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
        }).join('') + '</select></label>');
    }
    parts.push('<span class="sp"></span><span class="cnt" id="cnt"></span>');
    parts.push('<button type="button" class="clr" id="clr">مسح الفلاتر ✕</button>');
    el.innerHTML = parts.join('');

    var fq = UI.qs('#fq', el);
    if (fq) {
      var onQ = UI.debounce(function () { state.q.q = fq.value.trim(); state.page = 1; writeQuery({ q: state.q.q }); load(); }, 380);
      fq.addEventListener('input', onQ);
    }
    var ftype = UI.qs('#ftype', el);
    if (ftype) ftype.onchange = function () { state.q.type = ftype.value; writeQuery({ type: ftype.value }); load(); };
    var fgenre = UI.qs('#fgenre', el);
    if (fgenre) fgenre.onchange = function () { state.q.genre = fgenre.value; writeQuery({ genre: fgenre.value }); load(); };
    var fyear = UI.qs('#fyear', el);
    if (fyear) fyear.onchange = function () { state.q.year = fyear.value; writeQuery({ year: fyear.value }); load(); };
    var frating = UI.qs('#frating', el);
    if (frating) frating.onchange = function () { state.q.rating = frating.value; writeQuery({ rating: frating.value }); load(); };
    var clr = UI.qs('#clr', el);
    if (clr) clr.onclick = function () {
      state.q.genre = ''; state.q.year = ''; state.q.rating = ''; state.q.type = ''; state.q.sort = '';
      if (page === 'search') state.q.q = '';
      writeQuery(state.q); renderFilters(); load();
    };
  }

  var seq = 0;
  function load() {
    var grid = UI.qs('#grid');
    if (!T.configured()) { UI.showConfigError(grid); var cnt = UI.qs('#cnt'); if (cnt) cnt.textContent = ''; return; }
    var my = ++seq;
    grid.innerHTML = UI.skeletons(12);
    if (state.tab !== 'all' && cfg.tabs.length) renderTabs();
    fetchList().then(function (data) {
      if (my !== seq) return;
      var items = (data.results || []).map(function (r) { return T.norm(r); }).filter(function (x) { return x && x.type !== 'person'; });
      var filtered = applyFilters(items);
      state.total = data.total_results || items.length;
      var cnt = UI.qs('#cnt'); if (cnt) cnt.textContent = filtered.length + ' نتيجة' + (data.total_pages > 1 ? ' (صفحة 1 من ' + Math.min(data.total_pages, 500) + ')' : '');
      if (!filtered.length) {
        grid.innerHTML = '';
        grid.insertAdjacentHTML('beforeend', UI.stateHtml('empty', page === 'search' && !state.q.q ? 'اكتب اسم فيلم أو مسلسل للبحث.' : 'لا توجد نتائج مطابقة للفلاتر الحالية. جرّب تعديل الفلاتر.'));
        return;
      }
      grid.innerHTML = UI.cardHtml(filtered);
      UI.observeLazy(grid);
      UI.bindRails(grid);
      grid.classList.remove('fade-in'); void grid.offsetWidth; grid.classList.add('fade-in');
    }).catch(function (err) {
      if (my !== seq) return;
      grid.innerHTML = UI.stateHtml('error', err && err.message === 'TMDB_NOT_CONFIGURED' ? 'لم يتم إعداد TMDB.' : 'تعذر الاتصال بـ TMDB. تحقق من اتصالك وحاول مجددًا.');
      var btn = UI.qs('[data-retry]', grid);
      if (btn) btn.onclick = load;
    });
  }

  /* ---------- hero banner (first item of the category) ---------- */
  function loadHero() {
    var host = UI.qs('#hero');
    if (!host || !cfg.hero) return;
    if (!T.configured()) { host.innerHTML = ''; return; }
    T.Q.trending('week').then(function (d) {
      var items = (d.results || []).map(function (r) { return T.norm(r); }).filter(function (x) { return x && x.type !== 'person' && x.backdrop_path; }).slice(0, 5);
      if (!items.length) { host.innerHTML = ''; return; }
      var idx = 0, timer = null;
      function paint() {
        var it = items[idx];
        host.innerHTML = '<div class="hero-banner small">' +
          '<div class="bg' + (it.backdrop_path ? ' on' : '') + '" style="background-image:url(\'' + T.backdrop(it.backdrop_path, 'w1280') + '\')"></div>' +
          '<div class="shade"></div>' +
          '<div class="inner">' +
          '<div class="kicker">' + (it.type === 'tv' ? 'مسلسل رائج' : 'فيلم رائج') + '</div>' +
          '<h1>' + UI.esc(it.title) + '</h1>' +
          '<div class="facts">' + (it.rating ? '<span class="rate">★ ' + it.rating + '</span>' : '') + (it.year ? '<span>' + it.year + '</span>' : '') + '</div>' +
          '<div class="desc">' + UI.esc(it.overview || '') + '</div>' +
          '<div class="acts"><a class="btn" href="' + T.href(it) + '">▶ التفاصيل</a></div>' +
          '<div class="dots">' + items.map(function (_, i) { return '<i class="' + (i === idx ? 'on' : '') + '" data-i="' + i + '"></i>'; }).join('') + '</div>' +
          '</div></div>';
        host.querySelectorAll('.dots i').forEach(function (dot) {
          dot.onclick = function () { idx = +dot.dataset.i; paint(); restart(); };
        });
      }
      function next() { idx = (idx + 1) % items.length; paint(); }
      function restart() { clearInterval(timer); timer = setInterval(next, 9000); }
      paint(); restart();
    }).catch(function () { host.innerHTML = ''; });
  }

  /* ---------- boot ---------- */
  function boot() {
    page = getPage();
    cfg = buildConfig();
    if (!cfg) return;
    var q = readQuery();
    state = { tab: cfg.tabs[0][0], q: q, seq: 0 };
    // tabs come from query where meaningful
    if (page === 'search' && q.type === 'movie') state.tab = 'movie';
    if (page === 'search' && q.type === 'tv') state.tab = 'tv';
    var h = UI.qs('#pgttl'); if (h) h.textContent = cfg.title;
    var s = UI.qs('#pgsub'); if (s) s.textContent = cfg.sub;
    var tabsEl = UI.qs('#tabs');
    if (tabsEl) {
      tabsEl.addEventListener('click', function (e) {
        var b = e.target.closest('button[data-tab]'); if (!b) return;
        state.tab = b.dataset.tab; state.page = 1;
        if (page === 'search') { state.q.type = state.tab === 'all' ? '' : state.tab; writeQuery({ type: state.q.type }); }
        renderTabs(); renderFilters(); load();
        var grid = UI.qs('#grid'); if (grid) grid.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
    renderTabs();
    var start = function () {
      var ready = cfg.genres ? T.genres(cfg.kind === 'all' ? 'movie' : cfg.kind).then(function () {
        if (cfg.kind === 'all') return T.genres('tv');
      }).catch(function () { }) : Promise.resolve();
      ready.then(function () { renderFilters(); load(); loadHero(); });
    };
    // wait for a stale-config reload (if any) before deciding whether TMDB is configured
    T.ready().then(start, start);
  }
  if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
