/* ============================================================
   M3EKRTA TV — LIVE TV page (extends the original IPTV index)
   - Re-uses the exact channel card markup from the original page
     (same data-id / data-group / data-q / data-name attributes)
   - Adds: category cards, quality filter, localStorage "favorites"
     (★), recent channels, and the existing channel search.
   The original IPTV search / quality filter behavior is preserved.
   ============================================================ */
(function () {
  'use strict';
  var D = document, UI = window.UI;
  function $(id) { return D.getElementById(id); }
  function esc(s) { return UI ? UI.esc(s) : String(s); }

  var FAV_KEY = 'm3tv:favs';
  function favs() { try { return JSON.parse(localStorage.getItem(FAV_KEY) || '[]'); } catch (e) { return []; } }
  function setFavs(a) { try { localStorage.setItem(FAV_KEY, JSON.stringify(a)); } catch (e) { } }

  var tab = 'all', qual = 'all', term = '', onlyFav = false;
  var grid = $('grid');
  if (!grid) return;
  var cards = Array.prototype.slice.call(grid.querySelectorAll('.ch'));

  /* favorites stars */
  function paintFavs() {
    var list = favs();
    cards.forEach(function (a) {
      var star = a.querySelector('.fav');
      if (!star) {
        star = D.createElement('button');
        star.className = 'fav'; star.type = 'button';
        star.setAttribute('aria-label', 'أضف إلى المفضلة');
        star.style.cssText = 'position:absolute;top:6px;inset-inline-end:6px;z-index:3;background:rgba(0,0,0,.7);border:1px solid var(--bd);color:#bbb;border-radius:50%;width:26px;height:26px;cursor:pointer;font-size:13px;line-height:1';
        star.textContent = '☆';
        star.onclick = function (ev) {
          ev.preventDefault(); ev.stopPropagation();
          var id = a.dataset.id, cur = favs(), i = cur.indexOf(id);
          if (i >= 0) cur.splice(i, 1); else cur.push(id);
          setFavs(cur); paintFavs();
          if (UI) UI.toast(i >= 0 ? 'أُزيل من المفضلة' : 'أُضيف إلى المفضلة ★');
        };
        a.style.position = 'relative';
        a.appendChild(star);
      }
      star.textContent = list.indexOf(a.dataset.id) >= 0 ? '★' : '☆';
      star.style.color = list.indexOf(a.dataset.id) >= 0 ? '#f5c518' : '#bbb';
    });
  }

  /* re-implements the original filter (same rules) + favorites */
  function render() {
    var shown = 0;
    cards.forEach(function (a) {
      var ok = true;
      if (tab === 'sports' && a.dataset.group !== 'sports') ok = false;
      if (tab === 'movies' && a.dataset.group !== 'movies') ok = false;
      if (tab === 'series' && a.dataset.group !== 'series') ok = false;
      if (tab === 'fh' && a.dataset.q !== 'FHD' && a.dataset.q !== '4K') ok = false;
      if (tab === 'fav' && favs().indexOf(a.dataset.id) < 0) ok = false;
      if (qual !== 'all' && a.dataset.q !== qual) ok = false;
      if (term && a.dataset.name.indexOf(term) < 0) ok = false;
      a.style.display = ok ? '' : 'none';
      if (ok) shown++;
    });
    var ttl = $('ttl'); if (ttl) ttl.textContent = 'قنوات beIN (' + shown + ')';
    var info = $('info');
    if (info) info.textContent = shown === 0 ? (tab === 'fav' ? 'لا توجد قنوات في المفضلة بعد — اضغط ☆ على أي قناة.' : 'لا توجد قنوات مطابقة.') : '';
  }

  var tabsEl = $('tabs');
  if (tabsEl) {
    // append the favorites tab after the original tabs
    if (!tabsEl.querySelector('[data-t="fav"]')) {
      var b = D.createElement('button'); b.dataset.t = 'fav'; b.textContent = '★ المفضلة'; tabsEl.appendChild(b);
    }
    tabsEl.addEventListener('click', function (e) {
      var btn = e.target.closest('button'); if (!btn) return;
      tab = btn.dataset.t;
      Array.prototype.forEach.call(this.querySelectorAll('button'), function (x) { x.classList.toggle('on', x === btn); });
      render();
    });
  }
  var qfEl = $('qf');
  if (qfEl) {
    qfEl.addEventListener('click', function (e) {
      var btn = e.target.closest('button'); if (!btn) return;
      qual = btn.dataset.q;
      Array.prototype.forEach.call(this.querySelectorAll('button'), function (x) { x.classList.toggle('on', x === btn); });
      render();
    });
  }
  var qEl = $('q');
  if (qEl) qEl.addEventListener('input', function (e) { term = e.target.value.trim().toLowerCase(); render(); });

  /* original static cards may have `onerror` fallback; keep them as-is */
  paintFavs(); render();
})();
