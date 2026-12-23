/* ============================================================
   M3EKRTA TV — shared UI module
   - navigation bar (HOME / LIVE TV / MOVIES / SERIES / ANIME /
     TRENDING / SEARCH) + global search with live suggestions
   - lazy image loader (IntersectionObserver + fade-in + fallback)
   - media cards, rails, skeletons, empty/error states
   - toast + small helpers
   Depends on tmdb.js (window.TMDB). Has no other dependencies.
   ============================================================ */
(function () {
  'use strict';
  var T = window.TMDB, D = document, W = window;
  var SAFE = function (fn, fb) { try { return fn(); } catch (e) { return fb; } };

  /* ---------- esc ---------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  function qs(sel, root) { return (root || D).querySelector(sel); }
  function qsa(sel, root) { return Array.prototype.slice.call((root || D).querySelectorAll(sel)); }

  /* ---------- toast ---------- */
  var toastEl, toastTimer;
  function toast(msg, ms) {
    if (!toastEl) {
      toastEl = D.createElement('div');
      toastEl.className = 'toast';
      toastEl.setAttribute('role', 'status');
      D.body.appendChild(toastEl);
    }
    toastEl.textContent = msg;
    toastEl.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('on'); }, ms || 2600);
  }

  /* ---------- lazy image loader ---------- */
  var io = null;
  function loadImg(el) {
    var src = el.getAttribute('data-src');
    if (!src) return;
    el.removeAttribute('data-src');
    el.onload = function () { el.classList.add('loaded'); };
    el.onerror = function () {
      if (el.dataset.fb && el.src.indexOf(el.dataset.fb) < 0) { el.src = el.dataset.fb; return; }
      el.style.opacity = 0;
      var holder = el.parentElement;
      if (holder && !holder.querySelector('.noimg')) {
        var d = D.createElement('div'); d.className = 'noimg'; d.textContent = 'No image';
        holder.appendChild(d);
      }
    };
    el.src = src;
  }
  function observeLazy(root) {
    var imgs = qsa('img[data-src]', root || D);
    if (!('IntersectionObserver' in W)) { imgs.forEach(loadImg); return; }
    if (!io) {
      io = new IntersectionObserver(function (entries) {
        entries.forEach(function (e) { if (e.isIntersecting) { io.unobserve(e.target); loadImg(e.target); } });
      }, { rootMargin: '300px 0px' });
    }
    imgs.forEach(function (i) { io.observe(i); });
  }

  /* ---------- global search (header) ---------- */
  var searchTimer = null, sugTimer = null, sugData = [];
  function initSearch() {
    var input = qs('#gsearch');
    if (!input) return;
    var box = qs('#gsug', input.parentElement);
    var seq = 0;

    function renderSug(items, term) {
      if (!box) return;
      if (!items.length) {
        box.innerHTML = '<div class="m" style="padding:12px;color:var(--mut);font-size:13px">لا توجد نتائج مطابقة لـ «' + esc(term) + '»</div>';
        box.classList.add('on'); return;
      }
      box.innerHTML = items.slice(0, 7).map(function (it) {
        var p = it.poster_path ? T.poster(it.poster_path, 'w92') : '';
        return '<a href="' + T.href(it) + '">' +
          (p ? '<img loading="lazy" src="' + esc(p) + '" alt="" onerror="this.style.visibility=\'hidden\'">' : '<span style="width:38px;height:56px;border-radius:6px;background:#222;flex:none"></span>') +
          '<span><div class="t">' + esc(it.title) + '</div><div class="m">' + (it.type === 'tv' ? 'مسلسل' : 'فيلم') + (it.year ? ' • ' + it.year : '') + (it.rating ? ' • ★ ' + it.rating : '') + '</div></span></a>';
      }).join('') +
        '<a class="all" href="search.html?q=' + encodeURIComponent(term) + '">عرض كل النتائج ↗</a>';
      box.classList.add('on');
    }
    function hideSug() { if (box) box.classList.remove('on'); }

    input.addEventListener('input', function () {
      var term = input.value.trim();
      clearTimeout(searchTimer);
      if (term.length < 2) { hideSug(); return; }
      searchTimer = setTimeout(function () {
        var my = ++seq;
        T.ready().then(function () {
          if (my !== seq || !T.configured()) return;
          T.Q.search(term).then(function (d) {
            if (my !== seq) return;
            sugData = (d.results || []).map(function (r) { return T.norm(r); }).filter(Boolean);
            renderSug(sugData, term);
          }).catch(function () { hideSug(); });
        });
      }, 320);
    });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        var term = input.value.trim();
        if (term) { hideSug(); location.href = 'search.html?q=' + encodeURIComponent(term); }
      } else if (e.key === 'Escape') { hideSug(); input.blur(); }
    });
    D.addEventListener('click', function (e) { if (!e.target.closest('.search')) hideSug(); });
    input.addEventListener('focus', function () { if (sugData.length && input.value.trim().length >= 2) box.classList.add('on'); });
  }

  /* ---------- navigation ---------- */
  var NAV = [
    ['HOME', 'index.html', 'home'],
    ['LIVE TV', 'live.html', 'live'],
    ['MOVIES', 'movies.html', 'movies'],
    ['SERIES', 'series.html', 'series'],
    ['ANIME', 'anime.html', 'anime'],
    ['TRENDING', 'trending.html', 'trending'],
    ['SEARCH', 'search.html', 'search']
  ];
  function initNav() {
    var header = qs('header.site');
    if (!header) return;
    var page = (D.body.dataset.page || 'home').toLowerCase();
    var nav = qs('.nav', header);
    if (nav) {
      nav.innerHTML = NAV.map(function (n) {
        return '<a href="' + n[1] + '"' + (n[2] === page ? ' class="act" aria-current="page"' : '') + '>' + n[0] + '</a>';
      }).join('');
    }
    // scroll shadow / solid bg
    var onScroll = function () { header.classList.toggle('solid', W.scrollY > 30); };
    W.addEventListener('scroll', onScroll, { passive: true }); onScroll();
    // year in footer
    qsa('[data-yr]').forEach(function (e) { e.textContent = new Date().getFullYear(); });
  }

  /* ---------- media cards ---------- */
  /**
   * card(item) -> HTML string. item = TMDB.norm(...)
   * opts: { rank:number, badge:'NEW'|'HOT'|null, compact:false }
   */
  function card(item, opts) {
    if (!item) return '';
    opts = opts || {};
    var p = item.poster_path ? T.poster(item.poster_path, 'w342') : '';
    var rating = item.rating ? item.rating.toFixed(1) : '';
    var kind = item.type === 'tv' ? 'مسلسل' : item.type === 'person' ? 'شخص' : 'فيلم';
    var badgeHtml = '';
    if (opts.rank) badgeHtml = '<span class="badge">#' + opts.rank + '</span>';
    else if (opts.badge) badgeHtml = '<span class="badge' + (opts.badge === 'NEW' ? ' new' : '') + '">' + esc(opts.badge) + '</span>';
    else if (item.date && item.date.slice(0, 4) >= String(new Date().getFullYear() - 1)) badgeHtml = '';
    var isAnime = item.isAnime;
    return '<a class="mc" href="' + T.href(item) + '" title="' + esc(item.title) + '">' +
      '<div class="poster">' +
      '<img alt="' + esc(item.title) + '" loading="lazy" ' + (p ? 'data-src="' + esc(p) + '"' : '') + ' data-fb="' + T.PLACEHOLDER + '">' +
      (rating ? '<span class="rating">★ ' + rating + '</span>' : '') +
      badgeHtml +
      '<div class="ovl"><span class="play">▶ المشاهدة</span></div>' +
      '</div>' +
      '<div class="body"><div class="ttl">' + esc(item.title) + '</div>' +
      '<div class="meta"><span>' + kind + '</span>' + (item.year ? '<span class="dot">' + esc(item.year) + '</span>' : '') + (isAnime ? '<span class="dot">Anime</span>' : '') + '</div>' +
      '</div></a>';
  }
  function cardHtml(list, opts) {
    return (list || []).map(function (it) { return card(it, opts); }).join('');
  }
  function skeletons(n) {
    var s = '';
    for (var i = 0; i < n; i++) s += '<div class="mc skeleton"><div class="poster"></div><div class="body"><div class="ttl"></div><div class="meta"></div></div></div>';
    return s;
  }
  function stateHtml(kind, msg, retryFn) {
    if (kind === 'loading') return '<div class="state"><div class="spin"></div><div>' + (msg || 'جاري التحميل...') + '</div></div>';
    if (kind === 'error') return '<div class="state err"><div class="big">⚠️</div><div>' + (msg || 'تعذر تحميل البيانات.') + '</div>' + (retryFn ? '<button class="btn sm" data-retry>' + 'إعادة المحاولة' + '</button>' : '') + '</div>';
    if (kind === 'config') return '<div class="state"><div class="big">🔑</div><div>لم يتم إعداد مفتاح TMDB بعد. أضف <code>TMDB_API_KEY</code> أو <code>TMDB_PROXY_URL</code> في إعدادات النشر ثم أعد البناء.</div></div>';
    return '<div class="state"><div class="big">🎬</div><div>' + (msg || 'لا توجد نتائج.') + '</div></div>';
  }

  /* ---------- rails ---------- */
  function rail(section, itemsHtml, opts) {
    opts = opts || {};
    return '<div class="rail">' +
      '<button class="rail-nav prev" aria-label="السابق" type="button">‹</button>' +
      '<div class="rail-track">' + itemsHtml + '</div>' +
      '<button class="rail-nav next" aria-label="التالي" type="button">›</button>' +
      '</div>';
  }
  function bindRails(root) {
    qsa('.rail', root).forEach(function (r) {
      if (r.dataset.bound) return; r.dataset.bound = '1';
      var track = qs('.rail-track', r);
      var prev = qs('.rail-nav.prev', r), next = qs('.rail-nav.next', r);
      // RTL pages: scrollLeft is negative in LTR terms in most browsers; use scrollBy with sign
      var dir = D.documentElement.dir === 'rtl' ? -1 : 1;
      if (prev) prev.onclick = function () { track.scrollBy({ left: -dir * Math.max(320, track.clientWidth * 0.8), behavior: 'smooth' }); };
      if (next) next.onclick = function () { track.scrollBy({ left: dir * Math.max(320, track.clientWidth * 0.8), behavior: 'smooth' }); };
    });
  }

  /* ---------- helpers ---------- */
  function fmtDate(d) {
    if (!d) return '';
    try {
      var dt = new Date(d + 'T00:00:00');
      return dt.toLocaleDateString('ar-EG', { year: 'numeric', month: 'long', day: 'numeric' });
    } catch (e) { return d; }
  }
  function runtime(min) {
    if (!min) return '';
    var h = Math.floor(min / 60), m = min % 60;
    return (h ? h + ' س ' : '') + (m ? m + ' د' : '') || min + ' د';
  }
  function guessType(item) { return item.type === 'tv' ? 'tv' : 'movie'; }
  function showConfigError(container) {
    container.innerHTML = stateHtml('config');
  }
  function debounce(fn, ms) {
    var t; return function () { var a = arguments, c = this; clearTimeout(t); t = setTimeout(function () { fn.apply(c, a); }, ms || 250); };
  }
  function goBack(fb) {
    if (history.length > 1) history.back();
    else location.href = fb || 'index.html';
  }
  function safeUrl(u) { return /^https?:\/\//i.test(u || '') ? u : ''; }
  function youtube(id) { return id ? 'https://www.youtube.com/embed/' + encodeURIComponent(id) + '?rel=0&modestbranding=1' : ''; }

  /* ---------- boot ---------- */
  function boot() {
    initNav(); initSearch(); observeLazy(); bindRails();
  }
  if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', boot);
  else boot();

  window.UI = {
    esc: esc, qs: qs, qsa: qsa, toast: toast, observeLazy: observeLazy,
    card: card, cardHtml: cardHtml, skeletons: skeletons, stateHtml: stateHtml,
    rail: rail, bindRails: bindRails, fmtDate: fmtDate, runtime: runtime,
    debounce: debounce, goBack: goBack, safeUrl: safeUrl, youtube: youtube
  };
})();
