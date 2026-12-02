// P10 · the presenter script every deck carries (inline, <script id="mx-runtime">), so index.html works anywhere:
// scales 1920×1080 slides to the window, one at a time; ← → / Space / PgUp PgDn / Home End; F full screen; O overview;
// G + number + Enter to jump; #n in the URL; click to advance. Live images (data-live) refresh when their file changes
// (when served by mille-X; in an exported file they're frozen). Print: one slide per page.
export const DECK_RUNTIME = `(function () {
  var slides = [].slice.call(document.querySelectorAll('section.slide'));
  if (!slides.length) return;
  var W = 1920, H = 1080, i = 0, overview = false, jump = '';
  var css = document.createElement('style');
  css.textContent = 'html,body{margin:0;height:100%;background:#111;overflow:hidden}' +
    'body.mx-present section.slide{position:absolute;left:50%;top:50%;transform-origin:0 0;box-shadow:0 0 40px rgba(0,0,0,.5);display:none}' +
    'body.mx-present section.slide.mx-on{display:block}' +
    'body.mx-overview{overflow:auto}body.mx-overview section.slide{display:block;position:relative;left:auto;top:auto;margin:20px;cursor:pointer;float:left;transform-origin:0 0}' +
    '.mx-count{position:fixed;right:16px;bottom:12px;font:13px system-ui;color:#888;opacity:.0;transition:opacity .4s;z-index:9}' +
    'body:hover .mx-count{opacity:.8}' +
    '@media print{html,body{background:none;overflow:visible;height:auto}section.slide{display:block!important;position:relative!important;left:0!important;top:0!important;transform:none!important;box-shadow:none!important;page-break-after:always}.mx-count{display:none}@page{size:1920px 1080px;margin:0}}';
  document.head.appendChild(css);
  document.body.classList.add('mx-present');
  var count = document.createElement('div');
  count.className = 'mx-count';
  document.body.appendChild(count);
  function fit() {
    if (overview) {
      var s = Math.min(0.24, (window.innerWidth - 80) / 4 / W);
      slides.forEach(function (el) { el.style.transform = 'scale(' + s + ')'; el.style.marginRight = (W * s - W + 20) + 'px'; el.style.marginBottom = (H * s - H + 20) + 'px'; });
      return;
    }
    var k = Math.min(window.innerWidth / W, window.innerHeight / H);
    slides.forEach(function (el) { el.style.marginRight = ''; el.style.marginBottom = ''; el.style.transform = 'scale(' + k + ') translate(-50%,-50%)'; });
  }
  function go(n) {
    i = Math.max(0, Math.min(slides.length - 1, n));
    slides.forEach(function (el, j) { el.classList.toggle('mx-on', j === i); });
    count.textContent = (i + 1) + ' / ' + slides.length;
    if (history.replaceState) history.replaceState(null, '', '#' + (i + 1));
  }
  function setOverview(on) {
    overview = on;
    document.body.classList.toggle('mx-overview', on);
    document.body.classList.toggle('mx-present', !on);
    fit();
  }
  window.addEventListener('resize', fit);
  window.addEventListener('keydown', function (e) {
    var k = e.key;
    if (/^[0-9]$/.test(k)) { jump += k; return; }
    if (k === 'Enter' && jump) { go(parseInt(jump, 10) - 1); jump = ''; return; }
    jump = '';
    if (k === 'ArrowRight' || k === 'PageDown' || k === ' ') go(i + 1);
    else if (k === 'ArrowLeft' || k === 'PageUp' || k === 'Backspace') go(i - 1);
    else if (k === 'Home') go(0);
    else if (k === 'End') go(slides.length - 1);
    else if (k === 'f' || k === 'F') { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen(); }
    else if (k === 'o' || k === 'O' || k === 'Escape') setOverview(k === 'Escape' ? false : !overview);
    else return;
    e.preventDefault();
  });
  document.addEventListener('click', function (e) {
    if (e.target.closest && e.target.closest('a,button,input,textarea,video,[data-no-advance]')) return;
    if (overview) { var s = e.target.closest && e.target.closest('section.slide'); if (s) { setOverview(false); go(slides.indexOf(s)); } return; }
    go(e.clientX < window.innerWidth / 4 ? i - 1 : i + 1);
  });
  // Live figures: when served by mille-X, re-check linked files and swap in new versions.
  var live = [].slice.call(document.querySelectorAll('img[data-live]'));
  var seen = {};
  if (live.length && location.protocol.indexOf('http') === 0) setInterval(function () {
    live.forEach(function (img) {
      var base = img.getAttribute('src').split('?')[0];
      fetch(base, { method: 'HEAD', cache: 'no-store' }).then(function (r) {
        var m = r.headers.get('last-modified');
        if (seen[base] && m && m !== seen[base]) img.src = base + '?t=' + Date.now();
        seen[base] = m;
      }).catch(function () {});
    });
  }, 2500);
  fit();
  go(Math.max(0, (parseInt((location.hash || '').slice(1), 10) || 1) - 1));
})();`
