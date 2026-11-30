/*
 * Reads the palette cookie shared with the DSS apps (`dss-palette`) and exposes
 * it as <html data-palette>. Keycloak is dark only: no mode handling here.
 * Loaded from <head> (see theme.properties `scripts`) so it runs before first paint.
 */
(function () {
  try {
    var root = document.documentElement;
    var match = /(?:^|;\s*)dss-palette=([^;]*)/.exec(document.cookie || '');
    var value = match ? match[1] : '';
    try {
      value = decodeURIComponent(value);
    } catch (e) {
      value = '';
    }
    root.setAttribute('data-palette', value === 'indigo' ? 'indigo' : 'pizarra');
    root.style.colorScheme = 'dark';
  } catch (e) {
    /* Keep the default (Pizarra) palette defined in dss-login.css. */
  }
})();
