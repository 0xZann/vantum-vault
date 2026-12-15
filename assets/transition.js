/* Smooth page changes between /home, /token and /vault.
   Browsers with cross-document View Transitions use the CSS in each page;
   others get a short fade out/in. The page intro plays once per visit. */
(function () {
  var d = document.documentElement;
  try { if (sessionStorage.getItem('vantum-seen')) d.classList.add('kskip'); sessionStorage.setItem('vantum-seen', '1'); } catch (e) {}
  var vt = 'CSSViewTransitionRule' in window, reduce = false;
  try { reduce = matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}
  if (!vt && !reduce) d.classList.add('kenter');
  var PAGES = ['/home', '/token', '/vault', '/'];
  document.addEventListener('click', function (e) {
    if (vt || reduce || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var a = e.target.closest && e.target.closest('a[href]'); if (!a || a.target === '_blank' || a.hasAttribute('data-wallet')) return;
    var href = a.getAttribute('href'); if (PAGES.indexOf(href) < 0 || href === location.pathname) return;
    e.preventDefault(); d.classList.add('kleave'); setTimeout(function () { location.href = href; }, 200);
  });
  window.addEventListener('pageshow', function (e) { if (e.persisted) d.classList.remove('kleave'); });
})();
