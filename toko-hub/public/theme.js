// Tema terang/gelap. Dimuat di <head> agar tidak berkedip. Pilihan: 'light' | 'dark' | 'auto' (ikut pengaturan perangkat). Bawaan: gelap.
(function () {
  var KEY = 'th_theme', mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  function pref() { try { return localStorage.getItem(KEY) || 'dark'; } catch (e) { return 'dark'; } }
  function resolve(p) { return p === 'auto' ? (mq && mq.matches ? 'dark' : 'light') : p; }
  function apply() {
    var p = pref(), r = resolve(p), el = document.documentElement;
    el.setAttribute('data-theme', r); el.setAttribute('data-pref', p);
    var m = document.querySelector('meta[name=theme-color]'); if (m) m.setAttribute('content', r === 'dark' ? '#0c0c0e' : '#f4f4f5');
  }
  apply();
  if (mq && mq.addEventListener) mq.addEventListener('change', function () { if (pref() === 'auto') apply(); });
  window.__theme = {
    get: pref,
    set: function (p) { try { localStorage.setItem(KEY, p); } catch (e) {} apply(); },
    cycle: function () { var o = ['light', 'dark', 'auto'], n = o[(o.indexOf(pref()) + 1) % 3]; this.set(n); return n; }
  };
})();
