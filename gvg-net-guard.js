/*! gvg-net-guard v1 - 7th Universe GVG
 *
 * Add as the FIRST script inside <head> of index.html (above every other script):
 *   <script src="gvg-net-guard.js?v=1"></script>
 *
 * What it does
 *  1. Hides harmless errors that some phone browsers inject
 *     (for example "WebViewJavascriptBridge is not defined"), so players
 *     no longer see the red "Website error" banner for them.
 *  2. When a request to Supabase or the proxy fails at network level
 *     ("Failed to fetch"), it shows one small help bar with the fix.
 *     The bar hides itself as soon as a request succeeds again.
 *
 * What it does NOT do: it never changes a request, a response or an error,
 * so the site's own login and proxy logic keep working exactly as before.
 */
(function () {
  'use strict';
  if (window.__gvgNetGuard) return;
  window.__gvgNetGuard = 1;

  /* ---------- settings (edit here) ---------- */
  var NOISE = /WebViewJavascriptBridge|ResizeObserver loop/i; // errors to hide
  var WATCH = ['.supabase.co', '.workers.dev'];               // hosts to watch
  var SHOW_DELAY = 1500;   // ms to wait before showing the bar (lets a retry succeed)
  var MUTE_MS = 60000;     // after "Dismiss", stay quiet for this long

  /* ---------- 1. hide injected-script noise ---------- */
  function swallow(e) {
    var m = '';
    try {
      m = String(e.message || (e.error && e.error.message) ||
        (e.reason && (e.reason.message || e.reason)) || '');
    } catch (x) {}
    if (NOISE.test(m)) {
      e.stopImmediatePropagation();
      e.preventDefault();
    }
  }
  window.addEventListener('error', swallow, true);
  window.addEventListener('unhandledrejection', swallow, true);

  /* ---------- 2. network help bar ---------- */
  var origFetch = window.fetch;
  var timer = 0;
  var bar = null;
  var muteUntil = 0;

  function watched(input) {
    try {
      var raw = typeof input === 'string' ? input :
        (input && (input.url || input.href)) || '';
      var u = new URL(raw, location.href);
      if (u.origin === location.origin) return false;
      var h = u.hostname;
      for (var i = 0; i < WATCH.length; i++) {
        var s = WATCH[i];
        if (h.length > s.length && h.slice(-s.length) === s) return true;
      }
    } catch (x) {}
    return false;
  }

  function el(tag, css, text) {
    var n = document.createElement(tag);
    if (css) n.style.cssText = css;
    if (text) n.textContent = text;
    return n;
  }

  function hide() {
    clearTimeout(timer);
    if (bar && bar.parentNode) bar.parentNode.removeChild(bar);
    bar = null;
  }

  function show() {
    if (bar || Date.now() < muteUntil) return;
    var offline = navigator.onLine === false;

    bar = el('div',
      'position:fixed;left:10px;right:10px;bottom:12px;' +
      'bottom:calc(12px + env(safe-area-inset-bottom,0px));' +
      'max-width:460px;margin:0 auto;z-index:2147483000;box-sizing:border-box;' +
      'padding:12px 14px;background:#1b0d12;color:#f3e3e3;' +
      'border:1px solid rgba(240,195,106,.35);border-left:4px solid #e0344a;' +
      'border-radius:10px;box-shadow:0 8px 24px rgba(0,0,0,.55);' +
      'font-family:inherit;font-size:14px;line-height:1.4;text-align:left');
    bar.setAttribute('role', 'alert');

    bar.appendChild(el('div', 'font-weight:700;color:#fff;margin-bottom:4px',
      offline ? 'You are offline' : 'Cannot reach the server'));
    bar.appendChild(el('div', 'margin:0',
      offline
        ? 'Check your internet connection, then reload.'
        : 'Turn off Private DNS, VPN or any DNS-blocking app. ' +
          'Then switch between Wi-Fi and mobile data and reload.'));

    var row = el('div', 'display:flex;gap:8px;margin-top:10px');
    var reload = el('button',
      'min-height:40px;padding:0 16px;border:0;border-radius:8px;' +
      'background:#f0c36a;color:#2a1608;font-weight:700;' +
      'font-family:inherit;font-size:14px;cursor:pointer', 'Reload');
    reload.type = 'button';
    reload.onclick = function () { location.reload(); };

    var close = el('button',
      'min-height:40px;padding:0 14px;border-radius:8px;background:transparent;' +
      'color:#f3e3e3;border:1px solid rgba(243,227,227,.35);' +
      'font-family:inherit;font-size:14px;cursor:pointer', 'Dismiss');
    close.type = 'button';
    close.onclick = function () { muteUntil = Date.now() + MUTE_MS; hide(); };

    row.appendChild(reload);
    row.appendChild(close);
    bar.appendChild(row);
    (document.body || document.documentElement).appendChild(bar);
  }

  function onOk() { hide(); }

  function onFail(err) {
    // Real network failures are TypeError in Chrome, Firefox and Safari.
    // AbortError (cancelled requests) is ignored on purpose.
    if (!err || err.name !== 'TypeError') return;
    clearTimeout(timer);
    timer = setTimeout(show, SHOW_DELAY);
  }

  if (typeof origFetch === 'function') {
    window.fetch = function (input) {
      var p = origFetch.apply(window, arguments);
      if (watched(input)) p.then(onOk, onFail); // observe only, never alter p
      return p;
    };
  }
})();
