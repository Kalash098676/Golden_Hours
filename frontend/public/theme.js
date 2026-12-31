// Runs before the page is drawn, so a dark page never flashes white. It is a file of its own, because the
// security rules of the site allow no script inside the page. The button is in src/theme.js.
(function () {
  var saved = null;
  try { saved = localStorage.getItem('goldenhour.theme'); } catch (error) { /* then the setting of the device counts */ }
  var dark = saved ? saved === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
})();
