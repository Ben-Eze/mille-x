// P10 · the presenter script every deck carries (inline, <script id="mx-runtime">), so index.html works anywhere:
// scales 1920×1080 slides to the window, one at a time; ← → / Space / PgUp PgDn / Home End; F full screen; O overview;
// number + Enter to jump; B / W black or white screen; #n (or #slide-n) in the URL; click to advance; links to
// #slide-n go there. Builds (P10.5.12): objects with data-build="1", "2"… appear one by one on → before the next
// slide. Live images (data-live) refresh when their file changes (when served by mille-X; in an exported file they're
// frozen). Print: one slide per page, everything shown.
// ?mode=audience (P10.9): mille-X's audience window. The presenter view drives it through window.mxDeck.apply();
// keys come from mille-X, and clicks are told to it as console lines "mx:{…}" (a link: {go}, else {click}).
// mille-X serves every deck with the newest copy of this script (decks.ts), so older decks get new features.
export const DECK_RUNTIME = `(function () {
  var slides = [].slice.call(document.querySelectorAll('section.slide'));
  if (!slides.length) return;
  var AUD = /[?&]mode=audience\\b/.test(location.search);
  var W = 1920, H = 1080, i = 0, step = 0, overview = false, jump = '';
  // P10.5.11: hidden slides are skipped (and not numbered); the footer shows data-n
  var num = 0;
  slides.forEach(function (s) { if (s.hasAttribute('data-hidden')) s.removeAttribute('data-n'); else s.setAttribute('data-n', ++num); });
  function shownFrom(j, d) { while (j >= 0 && j < slides.length && slides[j].hasAttribute('data-hidden')) j += d; return j >= 0 && j < slides.length ? j : -1; }
  var css = document.createElement('style');
  css.textContent = 'html,body{margin:0;height:100%;background:#111;overflow:hidden}' +
    'section.slide aside.notes{display:none}' +
    'body.mx-present section.slide{position:absolute;left:50%;top:50%;transform-origin:0 0;box-shadow:0 0 40px rgba(0,0,0,.5);display:none}' +
    'body.mx-present section.slide.mx-on{display:block}' +
    'body.mx-overview section.slide[data-hidden]{opacity:.35}' +
    'body.mx-overview{overflow:auto}body.mx-overview section.slide{display:block;position:relative;left:auto;top:auto;margin:20px;cursor:pointer;float:left;transform-origin:0 0}' +
    'section.slide [data-build]{transition:opacity .35s}section.slide .mx-later{opacity:0!important}' +
    '.mx-count{position:fixed;right:16px;bottom:12px;font:13px system-ui;color:#888;opacity:.0;transition:opacity .4s;z-index:9}' +
    'body:hover .mx-count{opacity:.8}' +
    '.mx-veil{position:fixed;inset:0;z-index:60;display:none}.mx-veil.black{display:block;background:#000}.mx-veil.white{display:block;background:#fff}' +
    '.mx-laser{position:fixed;width:18px;height:18px;margin:-9px 0 0 -9px;border-radius:50%;background:radial-gradient(circle,#fff 0 18%,#ff2a2a 30%,rgba(255,30,30,.35) 60%,transparent 70%);box-shadow:0 0 22px 6px rgba(255,40,40,.55);z-index:58;pointer-events:none;display:none}' +
    'svg.mx-ink{position:absolute;left:0;top:0;width:1920px;height:1080px;pointer-events:none;z-index:999;overflow:visible}' +
    'body.mx-audience,body.mx-audience *{cursor:none}body.mx-audience.mx-moved,body.mx-audience.mx-moved *{cursor:default}body.mx-audience.mx-moved a,body.mx-audience.mx-moved [data-go]{cursor:pointer}' +
    '@media print{html,body{background:none;overflow:visible;height:auto}section.slide{display:block!important;position:relative!important;left:0!important;top:0!important;transform:none!important;box-shadow:none!important;page-break-after:always}section.slide .mx-later{opacity:1!important}section.slide[data-hidden]{display:none!important}.mx-count,.mx-veil,.mx-laser{display:none!important}@page{size:1920px 1080px;margin:0}}';
  document.head.appendChild(css);
  document.body.classList.add('mx-present');
  if (AUD) document.body.classList.add('mx-audience');
  var count = document.createElement('div');
  count.className = 'mx-count';
  if (!AUD) document.body.appendChild(count);
  var veil = document.createElement('div');
  veil.className = 'mx-veil';
  document.body.appendChild(veil);
  var laser = document.createElement('div');
  laser.className = 'mx-laser';
  document.body.appendChild(laser);
  var NS = 'http://www.w3.org/2000/svg';
  var ink = document.createElementNS(NS, 'svg');
  ink.setAttribute('class', 'mx-ink');
  ink.setAttribute('viewBox', '0 0 1920 1080');
  function k() { return Math.min(window.innerWidth / W, window.innerHeight / H); }
  function fit() {
    if (overview) {
      var s = Math.min(0.24, (window.innerWidth - 80) / 4 / W);
      slides.forEach(function (el) { el.style.transform = 'scale(' + s + ')'; el.style.marginRight = (W * s - W + 20) + 'px'; el.style.marginBottom = (H * s - H + 20) + 'px'; });
      return;
    }
    var z = k();
    slides.forEach(function (el) { el.style.marginRight = ''; el.style.marginBottom = ''; el.style.transform = 'scale(' + z + ') translate(-50%,-50%)'; });
  }
  function buildsOf(s) {
    var m = 0;
    [].forEach.call(s.querySelectorAll('[data-build]'), function (el) { var n = parseInt(el.getAttribute('data-build'), 10) || 0; if (n > m) m = n; });
    return m;
  }
  function showBuilds() {
    slides.forEach(function (s, j) {
      [].forEach.call(s.querySelectorAll('[data-build]'), function (el) {
        el.classList.toggle('mx-later', !overview && j === i && (parseInt(el.getAttribute('data-build'), 10) || 0) > step);
      });
    });
  }
  function go(n, st) {
    i = Math.max(0, Math.min(slides.length - 1, n));
    step = st == null ? 0 : Math.max(0, Math.min(buildsOf(slides[i]), st));
    slides.forEach(function (el, j) { el.classList.toggle('mx-on', j === i); });
    showBuilds();
    count.textContent = (i + 1) + ' / ' + slides.length;
    if (!AUD && history.replaceState) history.replaceState(null, '', '#' + (i + 1));
  }
  function next() { if (step < buildsOf(slides[i])) { step++; showBuilds(); } else { var j = shownFrom(i + 1, 1); if (j >= 0) go(j, 0); } }
  function prev() { if (step > 0) { step--; showBuilds(); } else { var j = shownFrom(i - 1, -1); if (j >= 0) go(j, buildsOf(slides[j])); } }
  function setOverview(on) {
    overview = on;
    document.body.classList.toggle('mx-overview', on);
    document.body.classList.toggle('mx-present', !on);
    fit();
    showBuilds();
  }
  function setVeil(c) { veil.className = 'mx-veil' + (c ? ' ' + c : ''); }
  function slideNo(href) { var m = /^#(?:slide-)?(\\d+)$/.exec(href || ''); return m ? parseInt(m[1], 10) : 0; }
  function tell(o) { try { console.info('mx:' + JSON.stringify(o)); } catch (e) {} }
  // what mille-X's presenter view says to show (P10.9): slide, build step, black/white, laser, ink
  window.mxDeck = {
    apply: function (st) {
      if (st.i != null && (st.i !== i || st.step !== step)) go(st.i, st.step);
      setVeil(st.veil || '');
      if (st.laser) {
        var z = k(), x0 = (window.innerWidth - W * z) / 2, y0 = (window.innerHeight - H * z) / 2;
        laser.style.display = 'block';
        laser.style.left = (x0 + st.laser[0] * z) + 'px';
        laser.style.top = (y0 + st.laser[1] * z) + 'px';
      } else laser.style.display = 'none';
      if (st.ink != null) {
        if (ink.parentNode !== slides[i]) slides[i].appendChild(ink);
        if (ink.__was !== st.ink) { ink.innerHTML = st.ink; ink.__was = st.ink; }
      }
    },
    count: function () { return slides.map(function (s) { return buildsOf(s); }); },
    at: function () { return { i: i, step: step }; }
  };
  window.addEventListener('resize', fit);
  if (!AUD) window.addEventListener('keydown', function (e) {
    var key = e.key;
    if (/^[0-9]$/.test(key)) { jump += key; return; }
    if (key === 'Enter' && jump) { go(parseInt(jump, 10) - 1); jump = ''; return; }
    jump = '';
    if (key === 'ArrowRight' || key === 'PageDown' || key === ' ') next();
    else if (key === 'ArrowLeft' || key === 'PageUp' || key === 'Backspace') prev();
    else if (key === 'Home') go(Math.max(0, shownFrom(0, 1)));
    else if (key === 'End') go(Math.max(0, shownFrom(slides.length - 1, -1)));
    else if (key === 'b' || key === 'B' || key === '.') setVeil(veil.className.indexOf('black') > 0 ? '' : 'black');
    else if (key === 'w' || key === 'W') setVeil(veil.className.indexOf('white') > 0 ? '' : 'white');
    else if (key === 'f' || key === 'F') { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen(); }
    else if (key === 'o' || key === 'O' || key === 'Escape') setOverview(key === 'Escape' ? false : !overview);
    else return;
    e.preventDefault();
  });
  // in the audience window keys belong to the presenter view (mille-X usually catches them before the page does)
  if (AUD) window.addEventListener('keydown', function (e) {
    if (e.key === 'F12') return;
    e.preventDefault();
    tell({ key: e.key, shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey, alt: e.altKey });
  });
  var idle = null;
  if (AUD) window.addEventListener('mousemove', function () {
    document.body.classList.add('mx-moved');
    clearTimeout(idle);
    idle = setTimeout(function () { document.body.classList.remove('mx-moved'); }, 1500);
  });
  document.addEventListener('click', function (e) {
    var t = e.target;
    var link = t.closest && t.closest('[data-go],a[href]');
    if (link) {
      var href = link.getAttribute('data-go') || link.getAttribute('href') || '';
      var n = slideNo(href);
      e.preventDefault();
      if (AUD) return tell(n ? { slide: n } : { go: href });
      if (n) return go(n - 1);
      if (/^(https?:|mailto:)/.test(href)) window.open(href, '_blank');
      return;
    }
    if (t.closest && t.closest('button,input,textarea,video,[data-no-advance]')) return;
    if (AUD) return tell({ click: e.clientX < window.innerWidth / 4 ? 'prev' : 'next' });
    if (overview) { var s = t.closest && t.closest('section.slide'); if (s) { setOverview(false); go(slides.indexOf(s)); } return; }
    if (e.clientX < window.innerWidth / 4) prev(); else next();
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
  go(location.hash ? Math.max(0, (slideNo(location.hash) || 1) - 1) : Math.max(0, shownFrom(0, 1)));
})();`

/** The deck's runtime replaced by this version of it (served and exported decks always get the newest). */
export function withRuntime(html: string): string {
  const re = /<script id="mx-runtime">[\s\S]*?<\/script>/
  return re.test(html) ? html.replace(re, () => `<script id="mx-runtime">\n${DECK_RUNTIME}\n</script>`) : html
}

/** P10.5.12 · how many build steps a slide has: its highest data-build. */
export function buildSteps(slideHtml: string): number {
  let m = 0
  for (const x of slideHtml.matchAll(/\bdata-build="(\d+)"/g)) m = Math.max(m, Number(x[1]))
  return m
}

/** P10.9 · where → or ← goes from (slide i, step), given each slide's build steps; null at either end. Hidden
 *  slides (P10.5.11) are skipped. */
export function stepFrom(steps: number[], i: number, step: number, dir: 1 | -1, hidden: boolean[] = []): { i: number; step: number } | null {
  const skip = (j: number): number => {
    while (j >= 0 && j < steps.length && hidden[j]) j += dir
    return j
  }
  if (dir > 0) {
    if (step < (steps[i] ?? 0)) return { i, step: step + 1 }
    const j = skip(i + 1)
    return j < steps.length ? { i: j, step: 0 } : null
  }
  if (step > 0) return { i, step: step - 1 }
  const j = skip(i - 1)
  return j >= 0 ? { i: j, step: steps[j] ?? 0 } : null
}

/** P10.9.2 · The deck's index.html with each slide's ink drawn on it (an svg inside the slide's section). */
export function withInk(html: string, ink: Record<string, string>): string {
  let out = html
  for (const [id, paths] of Object.entries(ink)) {
    if (!paths.trim()) continue
    const open = new RegExp(`<section\\b[^>]*\\bdata-id="${id.replace(/[^\w-]/g, '')}"[^>]*>`).exec(out)
    if (!open) continue
    const end = out.indexOf('</section>', open.index + open[0].length)
    if (end < 0) continue
    out = `${out.slice(0, end)}<svg class="mx-ink" viewBox="0 0 1920 1080" style="position:absolute;left:0;top:0;width:1920px;height:1080px;pointer-events:none;z-index:999;overflow:visible">${paths}</svg>\n${out.slice(end)}`
  }
  return out
}

