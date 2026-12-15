/* The landing page lives at vantum.fun/home. Old links like /#faq land on /home and still scroll to their section. */
(function () {
  var home = document.getElementById('top') !== null;
  if (!home) return;
  var h = (location.hash || '').slice(1), sec = h && /^[a-z-]+$/.test(h) ? document.getElementById(h) : null;
  if (location.pathname !== '/home' || location.hash) { try { history.replaceState({}, '', '/home'); } catch (e) {} }
  function go(el, smooth) {
    var y = el && el.id !== 'top' ? el.getBoundingClientRect().top + window.scrollY - 8 : 0;
    try { if (window.__lenis) { window.__lenis.scrollTo(y, smooth ? { duration: 1.2 } : { immediate: true }); return; } } catch (e) {}
    window.scrollTo({ top: y, behavior: smooth ? 'smooth' : 'auto' });
  }
  // On /home, the logo and "Home" links scroll back to the top instead of reloading.
  document.addEventListener('click', function (e) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var a = e.target.closest && e.target.closest('a[href="/home"]'); if (!a || a.hasAttribute('data-wallet')) return;
    e.preventDefault(); go(null, true);
  });
  if (sec) {
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
    var jump = function () { go(sec, false); };
    window.addEventListener('load', function () { jump(); setTimeout(jump, 400); });
    setTimeout(jump, 60);
  }
})();
