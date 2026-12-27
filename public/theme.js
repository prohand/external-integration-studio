// -----------------------------------------------------------------------------
// Light or dark theme, set on <html data-theme> before the first paint. A plain
// script (not a module): it runs before the page is drawn, so nothing flashes.
// The choice of this browser (« Affichage », menu button) wins over the system.
// -----------------------------------------------------------------------------

(() => {
  const system = window.matchMedia('(prefers-color-scheme: dark)');
  const COLORS = { light: '#f5f7fb', dark: '#0d1120' }; // bar of the browser on phones
  const apply = () => {
    let choice = null;
    try {
      choice = localStorage.getItem('eic:theme');
    } catch {
      /* private window: the one of the system */
    }
    const theme = Object.hasOwn(COLORS, choice ?? '') ? choice : system.matches ? 'dark' : 'light';
    document.documentElement.dataset.theme = theme;
    for (const meta of document.querySelectorAll('meta[name="theme-color"]')) meta.content = COLORS[theme];
  };
  apply();
  system.addEventListener('change', apply);
  window.addEventListener('storage', apply); // changed in another tab
  window.addEventListener('eic:theme', apply); // changed on this page (appearance.js)
})();
