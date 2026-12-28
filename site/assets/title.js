/* ============================================================
   M3EKRTA TV — title details controller (title.html?type=movie|tv&id=...)
   Shows: backdrop, poster, synopsis, cast, ratings, trailer,
          seasons + episodes (TV), recommendations.
   All data comes from the TMDB API.
   ============================================================ */
(function () {
  'use strict';
  var T = window.TMDB, UI = window.UI, D = document;
  var type = 'movie', id = '', data = null, seasonData = {}, currentSeason = 1;
  var anime = false;

  function param(k) { return new URLSearchParams(location.search).get(k) || ''; }

  function isAnime(d) {
    if (type !== 'tv') return false;
    var g = (d.genre_ids || []).concat((d.genres || []).map(function (x) { return x.id; }));
    return g.indexOf(16) >= 0 && (d.original_language === 'ja' || (d.origin_country && d.origin_country.indexOf('JP') >= 0));
  }
  function trailerKey(d) {
    var vids = (d && d.videos && d.videos.results) || [];
    var pick = vids.filter(function (v) { return v.site === 'YouTube' && (v.type === 'Trailer' || v.type === 'Teaser'); })[0]
      || vids.filter(function (v) { return v.site === 'YouTube'; })[0];
    return pick ? pick.key : '';
  }
  function certOf(d) {
    if (type === 'movie') {
      var r = (d.release_dates && d.release_dates.results) || [];
      for (var i = 0; i < r.length; i++) {
        if (r[i].iso_3166_1 === 'US' && r[i].release_dates && r[i].release_dates.length) return r[i].release_dates[0].certification || '';
      }
      return '';
    }
    var c = (d.content_ratings && d.content_ratings.results) || [];
    for (var j = 0; j < c.length; j++) if (c[j].iso_3166_1 === 'US') return c[j].rating || '';
    return '';
  }
  function statusOf(d) {
    if (type === 'tv') return d.status || '';
    return d.status || '';
  }
  function releaseInfo(d) {
    if (type === 'tv') {
      var a = d.first_air_date || '', b = d.last_air_date || '';
      if (!a) return '';
      return a + (b && b !== a ? ' → ' + b : '');
    }
    return d.release_date || '';
  }
  // wrap dates / ids in LTR spans so bidi doesn't reverse them on the RTL page
  function ltr(s) { return '<span dir="ltr" style="display:inline-block">' + UI.esc(s) + '</span>'; }
  function runtimeInfo(d) {
    if (type === 'tv') {
      var s = d.number_of_seasons || 0, e = d.number_of_episodes || 0;
      return (s ? s + ' موسم' : '') + (e ? ' • ' + e + ' حلقة' : '');
    }
    return UI.runtime(d.runtime);
  }
  function genresHtml(d) {
    return (d.genres || []).map(function (g) {
      return '<a href="' + (type === 'tv' ? 'series.html' : 'movies.html') + '?genre=' + g.id + '"><span>' + UI.esc(g.name) + '</span></a>';
    }).join('');
  }

  /* ---------- main render ---------- */
  function render(d) {
    data = d;
    var title = type === 'tv' ? (d.name || '') : (d.title || '');
    document.title = title + ' — M3EKRTA TV';
    var hero = UI.qs('#detail');
    var bg = d.backdrop_path ? T.backdrop(d.backdrop_path, 'w1280') : '';
    var poster = d.poster_path ? T.poster(d.poster_path, 'w500') : '';
    var rating = d.vote_average ? d.vote_average.toFixed(1) : '—';
    var trailer = trailerKey(d);
    var cert = certOf(d);
    var isTv = type === 'tv';
    var isAnimeTitle = isAnime(d);
    var watchHref = 'player.html?type=' + type + '&id=' + d.id + (isTv && d.seasons && d.seasons.length ? '&season=1&episode=1' : '') + (isAnimeTitle ? '&anime=1' : '');

    hero.innerHTML =
      '<div class="detail-backdrop">' +
      (bg ? '<div class="bg" style="background-image:url(\'' + bg + '\')"></div>' : '') +
      '<div class="shade"></div>' +
      '<div class="inner">' +
      '<div class="poster">' + (poster ? '<img src="' + poster + '" alt="' + UI.esc(title) + '" onerror="this.style.display=\'none\'">' : '<div class="noimg">No image</div>') + '</div>' +
      '<div class="info">' +
      '<div class="crumb"><a href="index.html">الرئيسية</a> / <a href="' + (isAnimeTitle ? 'anime.html' : isTv ? 'series.html' : 'movies.html') + '">' + (isAnimeTitle ? 'الأنمي' : isTv ? 'المسلسلات' : 'الأفلام') + '</a> / ' + UI.esc(title) + '</div>' +
      '<h1>' + UI.esc(title) + '</h1>' +
      '<div class="facts">' +
      '<span class="rate">★ ' + rating + '</span><span>' + (d.vote_count ? Number(d.vote_count).toLocaleString('en-US') + ' تقييم' : '') + '</span>' +
      (releaseInfo(d) ? '<span>' + ltr(releaseInfo(d).split(' → ')[0]) + '</span>' : '') +
      (runtimeInfo(d) ? '<span>• ' + runtimeInfo(d) + '</span>' : '') +
      (cert ? '<span class="txt">' + UI.esc(cert) + '</span>' : '') +
      (statusOf(d) ? '<span class="txt">' + UI.esc(statusOf(d)) + '</span>' : '') +
      '</div>' +
      '<div class="genres">' + genresHtml(d) + '</div>' +
      '<div class="acts">' +
      '<a class="btn" id="watchBtn" href="' + watchHref + '">▶ ' + (isTv ? 'مشاهدة الحلقات كاملة' : 'مشاهدة الفيلم كاملاً') + '</a>' +
      (trailer ? '<a class="btn ghost" href="#trailer">🎬 الإعلان الرسمي</a>' : '') +
      '<button class="btn ghost" type="button" id="shareBtn">🔗 مشاركة</button>' +
      '</div>' +
      '<div id="watchHint" style="font-size:12px;color:var(--mut);margin-top:8px"></div>' +
      '</div>' +
      '</div>' +
      '</div>' +
      '<div class="detail-grid">' +
      '<div>' +
      '<h2 style="margin-top:0">القصة</h2>' +
      '<p class="overview">' + (d.overview ? UI.esc(d.overview) : 'لا يوجد وصف متاح لهذا العنوان حاليًا.') + '</p>' +
      (trailer ? '<h2 id="trailer">الإعلان الرسمي <small style="color:var(--mut);font-weight:400;font-size:12px">(فيديو ترويجي — لا يُستعمل كمصدر تشغيل رئيسي)</small></h2><div class="trailer"><iframe loading="lazy" src="' + UI.youtube(trailer) + '" title="Trailer" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe></div>' : '') +
      (isTv ? '<div id="tvSection"><h2>المواسم والحلقات</h2><div id="seasons" class="seasons"></div><div id="eps" class="eps"></div></div>' : '') +
      '<div id="recWrap"><h2>مقترحات مشابهة</h2><div id="rec" class="rail"><div class="rail-track"></div></div></div>' +
      '</div>' +
      '<div class="side">' +
      '<div class="block" style="margin-bottom:14px"><h3>💬 التقييم</h3>' +
      '<div style="display:flex;align-items:center;gap:12px"><div style="font-size:30px;font-weight:900;color:var(--gold)">★ ' + rating + '</div>' +
      '<div style="flex:1"><div style="height:8px;background:#222;border-radius:4px;overflow:hidden" dir="ltr"><div style="height:100%;width:' + Math.min(100, (d.vote_average || 0) * 10) + '%;background:linear-gradient(90deg,var(--red),var(--gold))"></div></div>' +
      '<div style="font-size:11px;color:var(--mut);margin-top:4px">' + (d.vote_count ? Number(d.vote_count).toLocaleString('en-US') + ' تقييم' : 'لا توجد تقييمات') + '</div></div></div></div>' +
      '<div class="block" style="margin-bottom:14px"><h3>📋 معلومات</h3><dl class="facts-list">' +
      (d.original_title || d.original_name ? '<dt>العنوان الأصلي</dt><dd>' + UI.esc(d.original_title || d.original_name) + '</dd>' : '') +
      (d.original_language ? '<dt>اللغة</dt><dd>' + UI.esc(d.original_language.toUpperCase()) + '</dd>' : '') +
      (releaseInfo(d) ? '<dt>الإصدار</dt><dd>' + ltr(releaseInfo(d)) + '</dd>' : '') +
      (isTv && d.number_of_seasons ? '<dt>المواسم</dt><dd>' + d.number_of_seasons + '</dd>' : '') +
      (isTv && d.number_of_episodes ? '<dt>الحلقات</dt><dd>' + d.number_of_episodes + '</dd>' : '') +
      (isTv && d.episode_run_time && d.episode_run_time.length ? '<dt>مدة الحلقة</dt><dd>' + UI.runtime(d.episode_run_time[0]) + '</dd>' : '') +
      (!isTv && d.runtime ? '<dt>المدة</dt><dd>' + UI.runtime(d.runtime) + '</dd>' : '') +
      (d.production_companies && d.production_companies.length ? '<dt>الإنتاج</dt><dd>' + UI.esc(d.production_companies.slice(0, 2).map(function (x) { return x.name; }).join(', ')) + '</dd>' : '') +
      (d.homepage ? '<dt>الموقع</dt><dd><a href="' + UI.esc(UI.safeUrl(d.homepage) || '#') + '" target="_blank" rel="noopener" style="color:var(--red2)">زيارة ↗</a></dd>' : '') +
      '</dl></div>' +
      '<div class="block"><h3>🤝 طاقم التمثيل</h3>' + castHtml(d) + '</div>' +
      '</div>' +
      '</div>';

    var shareBtn = UI.qs('#shareBtn');
    if (shareBtn) shareBtn.onclick = function () {
      var url = location.href;
      if (navigator.share) navigator.share({ title: title, url: url }).catch(function () { });
      else if (navigator.clipboard) navigator.clipboard.writeText(url).then(function () { UI.toast('تم نسخ الرابط ✓'); });
      else UI.toast(url);
    };

    renderRec(d);
    if (isTv) renderSeasons(d);
    updateAvailability(d);
  }

  /* check whether a full (authorized) Internet Archive copy exists → update the CTA */
  function updateAvailability(d) {
    var btn = UI.qs('#watchBtn'); if (!btn || !window.ARCHIVE) return;
    var badge = D.createElement('span');
    badge.id = 'fullBadge';
    badge.style.cssText = 'font-size:11px;font-weight:700;color:var(--ok);margin-inline-start:6px';
    btn.appendChild(badge);
    window.ARCHIVE.resolve({ type: type, title: d.title || d.name, name: d.name, release_date: d.release_date, first_air_date: d.first_air_date }).then(function (ia) {
      if (!ia) {
        badge.textContent = '';
        var chip = UI.qs('#watchHint');
        if (chip) chip.textContent = 'لا توجد نسخة كاملة مصرّح بها لهذا العنوان حاليًا — المشغّل سيعرض رسالة «غير متاح» بدل تشغيل الإعلان.';
        return;
      }
      if (ia.isSeries) {
        btn.firstChild.textContent = '▶ مشاهدة الحلقات كاملة';
        badge.textContent = '• ' + ia.episodes.length + ' حلقة' + (ia.hasSeasonInfo ? ' / ' + ia.seasons.length + ' موسم' : '');
      } else {
        btn.firstChild.textContent = '▶ مشاهدة الفيلم كاملاً';
        var mins = Math.round((ia.episodes[0].length || 0) / 60);
        badge.textContent = mins ? '• ' + mins + ' دقيقة' : '';
      }
      var chip2 = UI.qs('#watchHint');
      if (chip2) chip2.textContent = 'النسخة الكاملة من Internet Archive (ملكية عامة / مصرّح بها).';
    }).catch(function () { });
  }

  function castHtml(d) {
    var cast = ((d.credits && d.credits.cast) || []).slice(0, 14);
    if (!cast.length) return '<div style="color:var(--mut);font-size:13px">لا توجد بيانات طاقم متاحة.</div>';
    return '<div class="cast-list">' + cast.map(function (p) {
      var img = p.profile_path ? T.profile(p.profile_path, 'w185') : '';
      return '<div class="p">' + (img ? '<img loading="lazy" src="' + img + '" alt="' + UI.esc(p.name) + '" onerror="this.style.visibility=\'hidden\'">' : '<div style="width:92px;height:120px;border-radius:10px;background:#222;display:flex;align-items:center;justify-content:center;font-size:28px;color:#555">👤</div>') +
        '<div class="n">' + UI.esc(p.name) + '</div><div class="c">' + UI.esc(p.character || '') + '</div></div>';
    }).join('') + '</div>';
  }

  function renderRec(d) {
    var recs = ((d.recommendations && d.recommendations.results) || []).concat((d.similar && d.similar.results) || []);
    var seen = {}, list = [];
    recs.forEach(function (r) {
      var it = T.norm(r, type);
      if (!it || seen[it.id]) return; seen[it.id] = 1; list.push(it);
    });
    list = list.slice(0, 18);
    var wrap = UI.qs('#recWrap'), rail = UI.qs('#rec');
    if (!wrap || !rail) return;
    if (!list.length) { wrap.style.display = 'none'; return; }
    rail.outerHTML = UI.rail('rec', UI.cardHtml(list));
    UI.observeLazy(wrap.parentElement); UI.bindRails(wrap.parentElement);
  }

  /* ---------- TV seasons & episodes ---------- */
  function renderSeasons(d) {
    var seasons = (d.seasons || []).filter(function (s) { return s.season_number > 0; });
    if (!seasons.length) seasons = (d.seasons || []);
    if (!seasons.length) { UI.qs('#tvSection').innerHTML = '<h2>المواسم والحلقات</h2><div class="state">لا توجد مواسم متاحة.</div>'; return; }
    var box = UI.qs('#seasons');
    var initial = +param('season') || (seasons[0].season_number);
    currentSeason = seasons.some(function (s) { return s.season_number === initial; }) ? initial : seasons[0].season_number;
    function paintTabs() {
      box.innerHTML = seasons.map(function (s) {
        return '<button type="button" class="pill' + (s.season_number === currentSeason ? ' on' : '') + '" data-s="' + s.season_number + '">الموسم ' + s.season_number + (s.episode_count ? ' <small style="opacity:.6">(' + s.episode_count + ')</small>' : '') + '</button>';
      }).join('');
    }
    paintTabs();
    box.onclick = function (e) {
      var b = e.target.closest('button[data-s]'); if (!b) return;
      currentSeason = +b.dataset.s; paintTabs(); loadSeason();
    };
    loadSeason();

    function loadSeason() {
      var epsEl = UI.qs('#eps');
      if (seasonData[currentSeason]) { paintEps(seasonData[currentSeason]); return; }
      epsEl.innerHTML = UI.stateHtml('loading', 'جاري تحميل الحلقات...');
      T.Q.season(d.id, currentSeason).then(function (sd) {
        seasonData[currentSeason] = sd;
        paintEps(sd);
      }).catch(function () {
        epsEl.innerHTML = UI.stateHtml('error', 'تعذر تحميل حلقات هذا الموسم.');
        var b = UI.qs('[data-retry]', epsEl); if (b) b.onclick = loadSeason;
      });
    }
    function paintEps(sd) {
      var eps = (sd && sd.episodes) || [];
      var epsEl = UI.qs('#eps');
      if (!eps.length) { epsEl.innerHTML = UI.stateHtml('empty', 'لا توجد حلقات في هذا الموسم.'); return; }
      epsEl.innerHTML = eps.map(function (ep) {
        var still = ep.still_path ? T.still(ep.still_path, 'w300') : '';
        var href = 'player.html?type=tv&id=' + d.id + '&season=' + currentSeason + '&episode=' + ep.episode_number + (anime ? '&anime=1' : '');
        return '<a class="ep" href="' + href + '">' +
          '<span class="num">' + ep.episode_number + '</span>' +
          (still ? '<span class="thumb"><img loading="lazy" src="' + still + '" alt="" onerror="this.parentElement.style.display=\'none\'"></span>' : '') +
          '<span class="eb"><span class="t">' + UI.esc(ep.name || ('الحلقة ' + ep.episode_number)) + '</span>' +
          '<span class="m">' + (ep.air_date ? ltr(ep.air_date) : '') + (ep.runtime ? ' • ' + UI.runtime(ep.runtime) : '') + (ep.vote_average ? ' • ★ ' + ep.vote_average.toFixed(1) : '') + '</span>' +
          (ep.overview ? '<span class="o">' + UI.esc(ep.overview) + '</span>' : '') + '</span>' +
          '<span class="go">▶ مشاهدة</span></a>';
      }).join('');
    }
  }

  /* ---------- boot ---------- */
  function boot() {
    type = param('type') === 'tv' ? 'tv' : 'movie';
    id = param('id');
    anime = type === 'tv' && (param('anime') === '1' || param('kind') === 'anime');
    var root = UI.qs('#detail');
    if (!id) { root.innerHTML = UI.stateHtml('error', 'لم يتم تحديد عنوان.'); return; }
    T.ready().then(function () {
      if (!T.configured()) { UI.showConfigError(root); return; }
      root.innerHTML = '<div class="state"><div class="spin"></div><div>جاري تحميل التفاصيل...</div></div>';
      T.Q.title(type, id).then(function (d) {
        if (!d || d.success === false) throw new Error('not found');
        anime = anime || isAnime(d);
        render(d);
      }).catch(function () {
        root.innerHTML = UI.stateHtml('error', 'تعذر تحميل تفاصيل هذا العنوان.') +
          '<div style="text-align:center;margin-top:14px"><a class="btn ghost sm" href="index.html">العودة للرئيسية</a></div>';
      });
    });
  }
  if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
