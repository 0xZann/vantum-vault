/* Clean section URLs: vantum.fun/threat, /how, /roadmap, /faq, /access (no #). */
(function () {
  var SECTIONS = ['threat', 'how', 'roadmap', 'faq', 'access'];
  var home = document.getElementById('top') !== null; // true on the landing page
  function target(path) {
    var p = (path || '').replace(/\/+$/, '').replace(/^\//, '');
    if (p === '' && home) return document.getElementById('top') || document.body;
    return SECTIONS.indexOf(p) > -1 ? document.getElementById(p) : null;
  }
  function go(el, smooth) {
    var y = 0;
    if (el && el.id !== 'top') y = el.getBoundingClientRect().top + window.scrollY - 8;
    try { if (window.__lenis) { window.__lenis.scrollTo(y, smooth ? { duration: 1.2 } : { immediate: true }); return; } } catch (e) {}
    window.scrollTo({ top: y, behavior: smooth ? 'smooth' : 'auto' });
  }
  document.addEventListener('click', function (e) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var a = e.target.closest && e.target.closest('a[href]'); if (!a || a.target === '_blank') return;
    if (a.hasAttribute('data-wallet')) return;
    var href = a.getAttribute('href'); if (!href || href.charAt(0) !== '/') return;
    var el = target(href); if (!el) return;
    e.preventDefault();
    go(el, true);
    if (home) { try { history.pushState({}, '', href === '/' ? '/' : href); } catch (err) {} }
  });
  window.addEventListener('popstate', function () { var el = target(location.pathname); if (el) go(el, true); });
  // Old links like vantum.fun/#threat become vantum.fun/threat.
  var h = (location.hash || '').slice(1);
  if (home && SECTIONS.indexOf(h) > -1) { try { history.replaceState({}, '', '/' + h); } catch (e) {} }
  // Deep link on load (vantum.fun/faq): jump there once the layout is ready.
  var first = home && location.pathname !== '/' ? target(location.pathname) : null;
  if (first) {
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
    var jump = function () { go(first, false); };
    window.addEventListener('load', function () { jump(); setTimeout(jump, 400); });
    setTimeout(jump, 60);
  }
})();
