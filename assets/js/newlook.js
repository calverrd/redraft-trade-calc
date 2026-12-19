/* newlook.js: puts class "nl" on <html> on every page (newlook.css only ever matches under html.nl). Runs in <head>
   before first paint.
   (Dec 10, patch 107) The Classic look is retired: the New look is the only look. A device that had picked Classic
   (localStorage dtc_look === 'classic') is moved to 'new' here, and the storage event carries that to any other open
   tab or embedded page. dtcLook keeps its shape so callers don't break; set() can no longer pick Classic. The Classic
   markup and code paths are still in the pages, unused, until the January cleanup removes them. */
(function () {
  var FONT = 'https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600;700&display=swap';
  try { if (localStorage.getItem('rtc_look') === 'classic') localStorage.setItem('rtc_look', 'new'); } catch (e) {}
  function isNew() { return true; }
  function font() {
    if (document.getElementById('nl-font')) return;
    var l = document.createElement('link'); l.id = 'nl-font'; l.rel = 'stylesheet'; l.href = FONT;
    (document.head || document.documentElement).appendChild(l);
  }
  function apply() {
    document.documentElement.classList.add('nl'); font();
    try { if (window.parent !== window) document.documentElement.classList.add('in-frame'); } catch (e) { /* */ }
  }
  apply();
  window.addEventListener('storage', function (e) { if (e.key === 'rtc_look') apply(); });
  window.dtcLook = { isNew: isNew, set: function () { apply(); } };

  /* (Dec 12) Glass: an opt-in style on top of the look above. On (localStorage dtc_glass = '1') = html.glass plus
     glass.css linked; off = neither, so the page is exactly the plain look. Every page loads this file, and the
     storage event carries a change made in the hub to the embedded pages and other open tabs.
     (Dec 13) Added, all only while Glass is on:
     - ?glass=1 / ?glass=0 in a page's address turns it on or off for this visit only (sessionStorage, which the
       embedded pages share), without changing the saved choice; the Glass button clears the visit override.
     - Clear <-> Tinted: --glass-tint (0 to 1, default 0.45 = the Dec 12 look), saved as dtc_glass_tint.
     - viewport-fit=cover on the viewport tag, so iPhones give Glass the safe-area insets; taken off with Glass.
     - html.glass-edge once the page is scrolled past 8px: the header is clear at the top and frosted below. */
  var GKEY = 'rtc_glass', SKEY = 'rtc_glass_visit', TKEY = 'rtc_glass_tint', TINT0 = 0.45;
  try {
    var q = new URLSearchParams(location.search).get('glass');
    if (q === '1' || q === '0') sessionStorage.setItem(SKEY, q);
  } catch (e) { /* storage blocked: the saved choice alone decides */ }
  function glassOn() {
    try {
      var v = sessionStorage.getItem(SKEY);
      if (v === '1' || v === '0') return v === '1';
      return true;   // (redraft-trade-calc, Dec 19) always on here (owner: the dynasty glass look everywhere); ?glass=0 = off for the visit
    } catch (e) { return true; }
  }
  function tint() {
    try { var t = parseFloat(localStorage.getItem(TKEY)); return isFinite(t) ? Math.min(1, Math.max(0, t)) : TINT0; } catch (e) { return TINT0; }
  }
  function vfit(on) {
    var m = document.querySelector('meta[name="viewport"]');
    if (!m) return;
    var c = m.getAttribute('content') || '', has = /viewport-fit\s*=\s*cover/.test(c);
    if (on && !has) m.setAttribute('content', c + ', viewport-fit=cover');
    if (!on && has) m.setAttribute('content', c.replace(/,?\s*viewport-fit\s*=\s*cover/, ''));
  }
  function edge() {
    var h = document.documentElement, on = h.classList.contains('glass') && (window.scrollY || 0) > 8;
    if (on !== h.classList.contains('glass-edge')) h.classList.toggle('glass-edge', on);
  }
  function glass(on) {
    var h = document.documentElement, l = document.getElementById('glass-css');
    if (on) h.classList.add('glass'); else h.classList.remove('glass');
    if (on) h.style.setProperty('--glass-tint', String(tint()));
    else if (h.style.getPropertyValue('--glass-tint')) { h.style.removeProperty('--glass-tint'); if (!h.getAttribute('style')) h.removeAttribute('style'); }
    if (on && !l) {
      l = document.createElement('link'); l.id = 'glass-css'; l.rel = 'stylesheet'; l.href = './assets/css/glass.css?v=0b1ff73f';
      (document.head || h).appendChild(l);
    }
    if (!on && l && l.parentNode) l.parentNode.removeChild(l);
    vfit(on);
    edge();
  }
  glass(glassOn());
  window.addEventListener('scroll', edge, { passive: true });
  window.addEventListener('storage', function (e) {
    if (e.key === GKEY) glass(glassOn());
    if (e.key === TKEY && glassOn()) document.documentElement.style.setProperty('--glass-tint', String(tint()));
  });
  window.dtcGlass = {
    on: glassOn,
    set: function (v) {
      try { localStorage.setItem(GKEY, v ? '1' : '0'); sessionStorage.removeItem(SKEY); } catch (e) { /* */ }
      glass(!!v);
    },
    tint: tint,
    setTint: function (t) {
      t = Math.min(1, Math.max(0, Number(t)));
      if (!isFinite(t)) return;
      try { localStorage.setItem(TKEY, String(t)); } catch (e) { /* */ }
      if (glassOn()) document.documentElement.style.setProperty('--glass-tint', String(t));
    }
  };
})();
