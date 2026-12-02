/* mille-X Stage player (P10.6). Managed by mille-X: this copy is replaced when the talk is opened, so don't edit it.
   The talk itself is index.html (see STAGE.md). Modes (?mode=): present (default) · read · presenter · mirror · thumb · edit */
(() => {
  'use strict'
  const VERSION = 7
  if (window.mx && window.mx.version) return
  const Q = new URLSearchParams(location.search)
  const MODE = Q.get('mode') || 'present'
  const doc = document
  const $ = (s, r = doc) => r.querySelector(s)
  const $$ = (s, r = doc) => [...r.querySelectorAll(s)]
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
  const lerp = (a, b, t) => a + (b - a) * t
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)
  const easeOut = (t) => 1 - Math.pow(1 - t, 3)
  const num = (v) => (v == null || v === '' ? null : parseFloat(v))
  const world = $('#world')
  if (!world) return console.warn('Stage: no #world in this page')

  // ------------------------------------------------------------------------------------------------ base CSS
  const css = doc.createElement('style')
  css.id = 'mx-player-css'
  css.textContent = `
:root{--mx-ease:cubic-bezier(.2,.7,.1,1);--mx-t:.75s}
html,body{margin:0;height:100%;overflow:hidden;background:var(--bg,#0d0f12);color:var(--ink,#eee)}
#mx-viewport{position:fixed;inset:0;overflow:hidden;background:var(--bg,#0d0f12)}
#world{position:absolute;left:0;top:0;transform-origin:0 0;width:1px;height:1px}
#world .frame{position:absolute;box-sizing:border-box}
#world .el{position:absolute;box-sizing:border-box}
#world [id]{transition:opacity var(--mx-t) var(--mx-ease),translate var(--mx-t) var(--mx-ease),scale var(--mx-t) var(--mx-ease),rotate var(--mx-t) var(--mx-ease),filter var(--mx-t) var(--mx-ease),clip-path 1s var(--mx-ease),left .9s var(--mx-ease),top .9s var(--mx-ease),width .9s var(--mx-ease),height .9s var(--mx-ease),transform .9s var(--mx-ease),color .6s,background-color .6s,border-color .6s,box-shadow .6s}
.mx-instant #world *,.mx-instant #world{transition:none!important}
#world .mx-off{opacity:0;pointer-events:none}
#world .mx-off[data-fx~=rise]{translate:0 70px}
#world .mx-off[data-fx~=drop]{translate:0 -70px}
#world .mx-off[data-fx~=left]{translate:-120px 0}
#world .mx-off[data-fx~=right]{translate:120px 0}
#world .mx-off[data-fx~=scale]{scale:.82}
#world .mx-off[data-fx~=pop]{scale:1.25}
#world .mx-off[data-fx~=blur]{filter:blur(18px)}
#world [data-fx~=wipe]{clip-path:inset(0 0 0 0)}
#world .mx-off[data-fx~=wipe]{clip-path:inset(0 100% 0 0);opacity:1}
#world [data-fx~=reveal]{clip-path:inset(0 0 0 0)}
#world .mx-off[data-fx~=reveal]{clip-path:inset(100% 0 0 0);opacity:1}
#world [data-fx~=draw] :is(path,line,polyline,polygon,circle,rect,ellipse){stroke-dasharray:1;stroke-dashoffset:0;transition:stroke-dashoffset var(--mx-draw,1.8s) var(--mx-ease)}
#world .mx-off[data-fx~=draw]{opacity:1}
#world .mx-off[data-fx~=draw] :is(path,line,polyline,polygon,circle,rect,ellipse){stroke-dashoffset:1}
#world [data-fx~=stagger]>*{transition:opacity .6s var(--mx-ease),translate .7s var(--mx-ease),scale .7s var(--mx-ease),filter .6s;transition-delay:calc(var(--i,0)*var(--mx-stagger,110ms))}
#world .mx-off[data-fx~=stagger]{opacity:1;pointer-events:auto}
#world .mx-off[data-fx~=stagger]>*{opacity:0;translate:0 40px}
#world [data-fx~=focus]{transition:opacity .6s,filter .6s}
.mx-dim #world [data-dim]:not(.mx-lit){opacity:.18;filter:saturate(.3)}
#world [data-lod]{transition:opacity .45s}
#world .mx-lod-off{opacity:0!important;pointer-events:none}
.mx-edit #world .mx-lod-off{opacity:.25!important}
#world [data-go]{cursor:pointer}
.mx-morph-ghost{position:absolute;z-index:500;pointer-events:none;margin:0;transform-origin:0 0}
.mx-whip #world{filter:blur(5px)}
.mx-hud{position:fixed;right:18px;bottom:14px;font:500 12px/1 system-ui,sans-serif;color:var(--ink,#ddd);opacity:0;transition:opacity .5s;z-index:50;display:flex;gap:10px;align-items:center;letter-spacing:.04em;pointer-events:none}
.mx-hud b{font-weight:700}
.mx-show-hud .mx-hud{opacity:.55}
.mx-bar{position:fixed;left:0;bottom:0;height:3px;background:var(--accent,#ff5a36);width:0;transition:width .8s var(--mx-ease),opacity .5s;z-index:50;opacity:0}
.mx-show-hud .mx-bar{opacity:.8}
.mx-veil{position:fixed;inset:0;z-index:60;pointer-events:none;opacity:0;transition:opacity .35s}
.mx-veil.on{opacity:1;pointer-events:auto}
.mx-ink{position:fixed;inset:0;z-index:55;pointer-events:none}
.mx-inking .mx-ink{pointer-events:auto;cursor:crosshair}
.mx-laser{position:fixed;width:18px;height:18px;margin:-9px 0 0 -9px;border-radius:50%;background:radial-gradient(circle,#fff 0 18%,#ff2a2a 30%,rgba(255,30,30,.35) 60%,transparent 70%);box-shadow:0 0 22px 6px rgba(255,40,40,.55);z-index:58;pointer-events:none;display:none}
.mx-lasering .mx-laser{display:block}.mx-lasering,.mx-lasering *{cursor:none!important}
.mx-hidecursor,.mx-hidecursor *{cursor:none!important}
.mx-pal{position:fixed;left:50%;top:14%;translate:-50% 0;width:min(640px,92vw);background:rgba(18,20,24,.96);border:1px solid rgba(255,255,255,.14);border-radius:14px;box-shadow:0 30px 80px rgba(0,0,0,.6);z-index:70;font:14px system-ui,sans-serif;color:#eee;overflow:hidden;backdrop-filter:blur(12px)}
.mx-pal input{width:100%;box-sizing:border-box;background:transparent;border:0;border-bottom:1px solid rgba(255,255,255,.1);color:#fff;font:18px system-ui,sans-serif;padding:14px 18px;outline:none}
.mx-pal .row{display:flex;gap:12px;padding:8px 18px;cursor:pointer;align-items:baseline}
.mx-pal .row.on{background:rgba(255,255,255,.09)}
.mx-pal .row b{min-width:52px;font-variant-numeric:tabular-nums;color:var(--accent,#ff8a65)}
.mx-pal .row i{opacity:.45;font-style:normal;margin-left:auto;font-size:12px}
.mx-pal .list{max-height:50vh;overflow:auto;padding:6px 0}
.mx-help{position:fixed;inset:0;display:grid;place-items:center;z-index:72;background:rgba(0,0,0,.55);font:14px/1.7 system-ui,sans-serif;color:#eee}
.mx-help>div{background:#15171b;border:1px solid rgba(255,255,255,.12);border-radius:14px;padding:22px 30px;columns:2;column-gap:40px}
.mx-help kbd{display:inline-block;min-width:22px;text-align:center;border:1px solid rgba(255,255,255,.25);border-radius:5px;padding:0 6px;margin-right:8px;font:12px ui-monospace,monospace}
.mx-pathsvg{position:absolute;left:0;top:0;overflow:visible;pointer-events:none;z-index:999}
.mx-pathsvg .cam{fill:rgba(255,255,255,.02);stroke:var(--accent,#ff5a36);stroke-width:var(--mx-px,2px);vector-effect:non-scaling-stroke;pointer-events:all;cursor:pointer}
.mx-pathsvg .cam.cur{fill:rgba(255,90,54,.08);stroke-width:4px}
.mx-pathsvg .cam.detour{stroke-dasharray:6 6;opacity:.6}
.mx-pathsvg .route{fill:none;stroke:var(--accent,#ff5a36);stroke-width:2px;vector-effect:non-scaling-stroke;stroke-dasharray:2 7;stroke-linecap:round;opacity:.8}
.mx-pathsvg text{fill:var(--accent,#ff5a36);font:700 1px system-ui,sans-serif}
body.mx-read{overflow:auto;height:auto}
.mx-read #mx-viewport{position:fixed;left:auto;right:0;top:0;width:60vw;height:100vh}
.mx-read-text{width:40vw;box-sizing:border-box;padding:18vh 4vw 40vh 5vw;font:19px/1.65 Georgia,'Iowan Old Style',serif;color:var(--ink,#ddd)}
.mx-read-text h1{font:700 44px/1.1 var(--display,system-ui),sans-serif;margin:0 0 12px}
.mx-read-text h2{font:700 13px/1 system-ui,sans-serif;letter-spacing:.16em;text-transform:uppercase;color:var(--accent,#ff5a36);margin:64px 0 10px}
.mx-read-text section{min-height:62vh;padding:2vh 0;opacity:.35;transition:opacity .5s}
.mx-read-text section.on{opacity:1}
.mx-read-text .n{font:600 11px system-ui;opacity:.4;letter-spacing:.1em}
.mx-read-text .end{margin-top:20vh;font:13px system-ui;opacity:.5}
@media (max-width:800px){.mx-read #mx-viewport{width:100vw;height:42vh}.mx-read-text{width:100%;padding:46vh 20px 40vh}}
@media print{.mx-hud,.mx-bar{display:none}}
`
  doc.head.appendChild(css)

  // ------------------------------------------------------------------------------------------------ the path
  const parsePath = (text) => {
    let p = {}
    try {
      p = JSON.parse(text || '{}')
    } catch (e) {
      console.error('Stage: #mx-path is not valid JSON', e)
    }
    p.beats = (p.beats || []).map((b) => ({ ...b, n: String(b.n) })).sort((a, b) => +a.n - +b.n)
    p.cuts = p.cuts || {}
    return p
  }
  let P = parsePath($('#mx-path') && $('#mx-path').textContent)
  const cutNames = () => ['Full', ...Object.keys(P.cuts).filter((k) => k !== 'Full')]
  let cutName = Q.get('cut') || P.cut || 'Full'
  const cutList = (name) => {
    const c = P.cuts[name]
    if (!c || c === '*') return P.beats.map((b) => b.n)
    const all = P.beats.map((b) => b.n)
    return c.map(String).map((n) => all.find((m) => +m === +n)).filter(Boolean)
  }
  let order = cutList(cutName)
  const beatOf = (n) => P.beats.find((b) => +b.n === +n)
  const words = (s) => (s ? String(s).trim().split(/\s+/).filter(Boolean).length : 0)
  const planned = (b) => (b.dur != null ? +b.dur : Math.max(b.say ? 4 : 2.5, words(b.say) * 0.4))

  // ------------------------------------------------------------------------------------------------ viewport + camera
  let vp = $('#mx-viewport')
  if (!vp) {
    vp = doc.createElement('div')
    vp.id = 'mx-viewport'
    world.parentNode.insertBefore(vp, world)
    vp.appendChild(world)
  }
  for (const f of $$('[data-rot]', world)) f.style.rotate = f.dataset.rot + 'deg'

  const viewSize = () => {
    const w = vp.clientWidth || innerWidth
    const h = vp.clientHeight || innerHeight
    return w > 0 && h > 0 ? [w, h] : [1920, 1080]
  }
  /** An element's box in world coordinates (ignores CSS transforms, like a layout box). */
  const rectOf = (el) => {
    let x = 0
    let y = 0
    let e = el
    while (e && e !== world) {
      x += e.offsetLeft
      y += e.offsetTop
      e = e.offsetParent
    }
    return [x, y, el.offsetWidth, el.offsetHeight]
  }
  const bounds = () => {
    let x0 = Infinity
    let y0 = Infinity
    let x1 = -Infinity
    let y1 = -Infinity
    for (const el of world.children) {
      if (el.classList.contains('mx-ui') || el.dataset.world === 'skip') continue
      const [x, y, w, h] = rectOf(el)
      if (!w && !h) continue
      x0 = Math.min(x0, x)
      y0 = Math.min(y0, y)
      x1 = Math.max(x1, x + w)
      y1 = Math.max(y1, y + h)
    }
    if (x0 === Infinity) return [0, 0, 1920, 1080]
    return [x0, y0, x1 - x0, y1 - y0]
  }
  const resolveView = (v) => {
    if (Array.isArray(v)) return { rect: v.map(Number), rot: 0, el: null }
    if (v === 'all' || v == null) return { rect: bounds(), rot: 0, el: null, all: true }
    const el = doc.getElementById(v)
    if (!el) return { rect: bounds(), rot: 0, el: null }
    return { rect: rectOf(el), rot: num(el.dataset.rot) || 0, el }
  }
  let cam = { x: 960, y: 540, w: 1920, r: 0 }
  const camFor = (view, pad, rot) => {
    const v = resolveView(view)
    const [x, y, w, h] = v.rect
    const [vw, vh] = viewSize()
    const A = vw / vh
    const p = pad != null ? +pad : v.el && v.el.classList.contains('frame') ? 0 : v.all ? 0.04 : 0.06
    const W = Math.max(w, h * A) * (1 + 2 * p)
    return { x: x + w / 2, y: y + h / 2, w: Math.max(W, 1), r: rot != null ? +rot : v.rot }
  }
  const applyCam = (c) => {
    if (!c || !isFinite(c.x) || !isFinite(c.y) || !isFinite(c.w) || c.w <= 0) return
    cam = { ...c, r: isFinite(c.r) ? c.r : 0 }
    const [vw, vh] = viewSize()
    const s = vw / c.w
    world.style.transform = `translate(${vw / 2}px,${vh / 2}px) rotate(${-c.r}deg) scale(${s}) translate(${-c.x}px,${-c.y}px)`
    world.style.setProperty('--mx-px', 2 / s + 'px')
    lod(s)
    emit('camera', cam)
  }
  // Semantic zoom: data-lod="0.6" shows an element only when the camera scale is at least 0.6 (detail appears as you
  // zoom in); data-lod="-0.2" shows it only below 0.2 (labels for the big picture).
  let lodEls = null
  const lod = (s) => {
    if (!lodEls) lodEls = $$('[data-lod]', world)
    for (const el of lodEls) {
      const v = parseFloat(el.dataset.lod)
      if (!isFinite(v)) continue
      el.classList.toggle('mx-lod-off', v >= 0 ? s < v : s > -v)
    }
  }
  /** van Wijk & Nuij, "Smooth and efficient zooming and panning" (2003): zoom out, travel, zoom in. */
  const zoomPath = (a, b) => {
    const rho = Math.SQRT2
    const rho2 = 2
    const rho4 = 4
    const [ux0, uy0, w0] = a
    const [ux1, uy1, w1] = b
    const dx = ux1 - ux0
    const dy = uy1 - uy0
    const d2 = dx * dx + dy * dy
    let f
    let S
    if (d2 < 1e-9) {
      S = Math.log(w1 / w0) / rho
      f = (t) => [ux0 + t * dx, uy0 + t * dy, w0 * Math.exp(rho * t * S)]
    } else {
      const d1 = Math.sqrt(d2)
      const b0 = (w1 * w1 - w0 * w0 + rho4 * d2) / (2 * w0 * rho2 * d1)
      const b1 = (w1 * w1 - w0 * w0 - rho4 * d2) / (2 * w1 * rho2 * d1)
      const r0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0)
      const r1 = Math.log(Math.sqrt(b1 * b1 + 1) - b1)
      S = (r1 - r0) / rho
      f = (t) => {
        const s = t * S
        const c0 = Math.cosh(r0)
        const u = (w0 / (rho2 * d1)) * (c0 * Math.tanh(rho * s + r0) - Math.sinh(r0))
        return [ux0 + u * dx, uy0 + u * dy, (w0 * c0) / Math.cosh(rho * s + r0)]
      }
    }
    f.duration = Math.abs(S) * 1000 * 0.9
    return f
  }
  const glidePath = (a, b) => (t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), Math.exp(lerp(Math.log(a[2]), Math.log(b[2]), t))]
  let anim = 0
  const root = doc.documentElement
  const camEq = (a, b) => Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.w - b.w) < 0.5 && Math.abs(a.r - b.r) < 0.01
  const fly = (to, kind, ms) =>
    new Promise((done) => {
      cancelAnimationFrame(anim)
      root.classList.remove('mx-whip')
      if (kind === 'cut' || camEq(cam, to) || MODE === 'thumb') {
        applyCam(to)
        return done()
      }
      if (kind === 'dip') {
        veil.style.background = 'var(--bg,#000)'
        veil.classList.add('on')
        return setTimeout(() => {
          applyCam(to)
          veil.classList.remove('on')
          done()
        }, ms ? ms / 2 : 380)
      }
      const from = { ...cam }
      let path
      let dur
      if (kind === 'fly') {
        path = zoomPath([from.x, from.y, from.w], [to.x, to.y, to.w])
        dur = ms || clamp(path.duration, 700, 2600)
      } else {
        path = glidePath([from.x, from.y, from.w], [to.x, to.y, to.w])
        dur = ms || (kind === 'whip' ? 420 : 950)
      }
      if (kind === 'whip') root.classList.add('mx-whip')
      const t0 = performance.now()
      const step = (now) => {
        const t = clamp((now - t0) / dur, 0, 1)
        const k = kind === 'whip' ? easeOut(t) : ease(t)
        const p = path(k)
        applyCam({ x: p[0], y: p[1], w: p[2], r: lerp(from.r, to.r, k) })
        if (t < 1) anim = requestAnimationFrame(step)
        else {
          root.classList.remove('mx-whip')
          applyCam(to)
          done()
        }
      }
      anim = requestAnimationFrame(step)
    })

  // ------------------------------------------------------------------------------------------------ state at a beat
  const managed = new Map() // el → { baseCls:Set, baseCss:Map, add:Set, rem:Set, css:Map }
  let baseOf = null // the editor's pristine copy of an element (edit mode), else the live element
  const reg = (el) => {
    if (!managed.has(el)) {
      const b = (baseOf && baseOf(el)) || el
      const baseCss = new Map()
      for (let i = 0; i < b.style.length; i++) baseCss.set(b.style[i], b.style.getPropertyValue(b.style[i]))
      managed.set(el, { baseCls: new Set([...b.classList].filter((c) => !c.startsWith('mx-'))), baseCss, add: new Set(), rem: new Set(), css: new Map() })
    }
    return managed.get(el)
  }
  const lifed = () => $$('[data-in],[data-out]', world)
  const seqTo = (n) => (order.some((m) => +m === +n) ? order.slice(0, order.findIndex((m) => +m === +n) + 1) : P.beats.filter((b) => +b.n <= +n).map((b) => b.n))
  const parseCss = (s) => {
    const m = new Map()
    for (const part of String(s).split(';')) {
      const i = part.indexOf(':')
      if (i > 0) m.set(part.slice(0, i).trim(), part.slice(i + 1).trim())
    }
    return m
  }
  const stateAt = (n) => {
    const cls = new Map()
    const st = new Map()
    let dim = false
    for (const m of seqTo(n)) {
      const b = beatOf(m)
      if (!b) continue
      if (b.dim != null) dim = !!b.dim
      for (const [id, spec] of Object.entries(b.set || {})) {
        const c = cls.get(id) || { add: new Set(), rem: new Set() }
        for (const tok of String(spec).split(/\s+/).filter(Boolean)) {
          const name = tok.replace(/^[+-]/, '')
          if (tok[0] === '-') {
            c.add.delete(name)
            c.rem.add(name)
          } else {
            c.rem.delete(name)
            c.add.add(name)
          }
        }
        cls.set(id, c)
      }
      for (const [id, spec] of Object.entries(b.css || {})) {
        const c = st.get(id) || new Map()
        for (const [k, v] of parseCss(spec)) c.set(k, v)
        st.set(id, c)
      }
    }
    return { cls, st, dim }
  }
  const visibleAt = (el, n) => {
    const a = num(el.dataset.in)
    const b = num(el.dataset.out)
    return (a == null || +n >= a) && (b == null || +n < b)
  }
  const typed = new WeakMap()
  const typeIn = (el) => {
    const nodes = []
    const walk = (e) => {
      for (const c of e.childNodes) {
        if (c.nodeType === 3 && c.textContent.trim()) nodes.push(c)
        else if (c.nodeType === 1) walk(c)
      }
    }
    walk(el)
    if (!typed.has(el)) typed.set(el, nodes.map((t) => t.textContent))
    const full = typed.get(el)
    nodes.forEach((t) => (t.textContent = ''))
    const cps = +(el.dataset.speed || 38)
    let i = 0
    let j = 0
    clearInterval(el._mxType)
    el._mxType = setInterval(() => {
      if (i >= nodes.length) return clearInterval(el._mxType)
      j++
      nodes[i].textContent = full[i].slice(0, j)
      if (j >= full[i].length) {
        i++
        j = 0
      }
    }, 1000 / cps)
  }
  const countUp = (el) => {
    const target = el.dataset.count != null ? el.dataset.count : el.textContent
    if (el.dataset.count == null) el.dataset.count = target
    const m = /(-?[\d,.]+)/.exec(target)
    if (!m) return
    const end = parseFloat(m[1].replace(/,/g, ''))
    const dec = (m[1].split('.')[1] || '').length
    const t0 = performance.now()
    const dur = +(el.dataset.ms || 1400)
    const fmt = (v) => target.replace(m[1], v.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec }))
    const step = (now) => {
      const t = clamp((now - t0) / dur, 0, 1)
      el.textContent = fmt(end * easeOut(t))
      if (t < 1) requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
  }
  const enter = (el) => {
    const fx = el.dataset.fx || ''
    if (/\btype\b/.test(fx) && MODE !== 'edit' && MODE !== 'thumb') typeIn(el)
    if (/\bcount\b/.test(fx) && MODE !== 'edit' && MODE !== 'thumb') countUp(el)
    for (const v of $$('video[data-play]', el).concat(el.matches('video[data-play]') ? [el] : [])) v.play().catch(() => {})
    el.dispatchEvent(new CustomEvent('mx-enter', { bubbles: true }))
    emit('enter', el)
  }
  const leave = (el) => {
    for (const v of $$('video[data-play]', el).concat(el.matches('video[data-play]') ? [el] : [])) v.pause()
    el.dispatchEvent(new CustomEvent('mx-leave', { bubbles: true }))
    emit('leave', el)
  }
  let first = true
  const applyState = (n, instant) => {
    if (instant) root.classList.add('mx-instant')
    const { cls, st, dim } = stateAt(n)
    root.classList.toggle('mx-dim', dim)
    for (const el of lifed()) {
      const on = visibleAt(el, n)
      const was = !el.classList.contains('mx-off')
      el.classList.toggle('mx-off', !on)
      if (on && (!was || first)) enter(el)
      else if (!on && was && !first) leave(el)
    }
    const ids = new Set([...cls.keys(), ...st.keys()])
    for (const [el] of managed) if (el.id) ids.add(el.id)
    for (const id of ids) {
      const el = doc.getElementById(id)
      if (!el || !world.contains(el)) continue
      const m = reg(el)
      const c = cls.get(id) || { add: new Set(), rem: new Set() }
      for (const k of m.add) if (!c.add.has(k) && !m.baseCls.has(k)) el.classList.remove(k)
      for (const k of m.rem) if (!c.rem.has(k) && m.baseCls.has(k)) el.classList.add(k)
      for (const k of c.add) el.classList.add(k)
      for (const k of c.rem) el.classList.remove(k)
      m.add = c.add
      m.rem = c.rem
      const s = st.get(id) || new Map()
      for (const k of m.css.keys()) if (!s.has(k)) m.baseCss.has(k) ? el.style.setProperty(k, m.baseCss.get(k)) : el.style.removeProperty(k)
      for (const [k, v] of s) el.style.setProperty(k, v)
      m.css = s
    }
    first = false
    if (instant) {
      void world.offsetWidth
      requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('mx-instant')))
    }
  }

  // ------------------------------------------------------------------------------------------------ events (mx API)
  const handlers = {}
  function emit(ev, d) {
    for (const f of handlers[ev] || []) {
      try {
        f(d)
      } catch (e) {
        console.error(e)
      }
    }
  }

  // ------------------------------------------------------------------------------------------------ chrome: HUD, veil, ink, laser
  const veil = doc.createElement('div')
  veil.className = 'mx-veil'
  doc.body.appendChild(veil)
  const hud = doc.createElement('div')
  hud.className = 'mx-hud'
  const bar = doc.createElement('div')
  bar.className = 'mx-bar'
  const quiet = MODE === 'thumb' || MODE === 'mirror' || MODE === 'edit' || Q.has('nohud')
  if (!quiet && MODE !== 'read') {
    doc.body.appendChild(hud)
    doc.body.appendChild(bar)
  }
  let hudT = 0
  const pokeHud = () => {
    root.classList.add('mx-show-hud')
    root.classList.remove('mx-hidecursor')
    clearTimeout(hudT)
    hudT = setTimeout(() => {
      root.classList.remove('mx-show-hud')
      if (MODE === 'present') root.classList.add('mx-hidecursor')
    }, 1800)
  }
  const updateHud = () => {
    const i = order.findIndex((m) => +m === +cur)
    const detour = i < 0
    hud.innerHTML = `<span>${detour ? '↪ detour' : cutName === 'Full' ? '' : cutName}</span><b>${cur ?? ''}</b><span>${detour ? '⌫ back' : `${i + 1}/${order.length}`}</span>`
    bar.style.width = detour ? bar.style.width : `${((i + 1) / Math.max(1, order.length)) * 100}%`
  }

  // ink
  const ink = doc.createElement('canvas')
  ink.className = 'mx-ink'
  const laser = doc.createElement('div')
  laser.className = 'mx-laser'
  if (MODE === 'present') {
    doc.body.appendChild(ink)
    doc.body.appendChild(laser)
  }
  const g = ink.getContext('2d')
  const sizeInk = () => {
    ink.width = innerWidth * devicePixelRatio
    ink.height = innerHeight * devicePixelRatio
    ink.style.width = innerWidth + 'px'
    ink.style.height = innerHeight + 'px'
  }
  let drawing = false
  let inkColor = '#ff4d2e'
  ink.addEventListener('pointerdown', (e) => {
    drawing = true
    g.beginPath()
    g.moveTo(e.clientX * devicePixelRatio, e.clientY * devicePixelRatio)
  })
  ink.addEventListener('pointermove', (e) => {
    if (!drawing) return
    g.lineTo(e.clientX * devicePixelRatio, e.clientY * devicePixelRatio)
    g.strokeStyle = inkColor
    g.lineWidth = 5 * devicePixelRatio
    g.lineCap = g.lineJoin = 'round'
    g.shadowColor = inkColor
    g.shadowBlur = 6
    g.stroke()
  })
  addEventListener('pointerup', () => (drawing = false))
  const clearInk = () => g.clearRect(0, 0, ink.width, ink.height)
  addEventListener('pointermove', (e) => {
    laser.style.left = e.clientX + 'px'
    laser.style.top = e.clientY + 'px'
    if (MODE === 'present') pokeHud()
    if (root.classList.contains('mx-lasering') && chan) chan.postMessage({ k: 'laser', x: e.clientX / innerWidth, y: e.clientY / innerHeight })
  })

  // ------------------------------------------------------------------------------------------------ sync between windows
  const chan = 'BroadcastChannel' in window ? new BroadcastChannel('mx-stage:' + location.pathname) : null
  const post = (m) => chan && MODE !== 'thumb' && MODE !== 'edit' && chan.postMessage(m)

  // ------------------------------------------------------------------------------------------------ navigation
  let cur = null
  const stack = []
  let autoT = 0
  let focusEl = null
  const effectiveBeat = (n) => {
    // the camera of a beat without a view is the camera of the last beat before it that has one
    const seq = seqTo(n)
    for (let i = seq.length - 1; i >= 0; i--) {
      const b = beatOf(seq[i])
      if (b && b.view != null) return b
    }
    return null
  }
  const camOfBeat = (n) => {
    const b = effectiveBeat(n)
    if (!b) return camFor(P.beats.length ? 'all' : 'all')
    return camFor(b.view, b.pad, b.rot)
  }
  const go = (n, o = {}) => {
    const b = beatOf(n)
    if (!b) return
    if (overview) {
      overview = false
      const svg = $('.mx-pathsvg', world)
      if (svg) svg.style.display = 'none'
    }
    const prev = cur
    const dir = prev == null ? 1 : Math.sign(+b.n - +prev)
    cur = b.n
    clearTimeout(autoT)
    clearInk()
    applyState(b.n, o.instant)
    const eb = effectiveBeat(b.n)
    const target = camOfBeat(b.n)
    const pb = prev != null ? effectiveBeat(prev) : null
    const sameView = pb && eb && JSON.stringify(pb.view) === JSON.stringify(eb.view)
    let kind = o.instant ? 'cut' : b.t || (sameView ? 'glide' : 'fly')
    if (dir < 0 && !o.instant && kind !== 'cut') kind = b.t === 'dip' ? 'dip' : 'glide'
    const nf = eb && eb.view && typeof eb.view === 'string' ? doc.getElementById(eb.view) : null
    if (nf !== focusEl) {
      if (focusEl) focusEl.dispatchEvent(new CustomEvent('mx-blur', { bubbles: true }))
      if (nf) nf.dispatchEvent(new CustomEvent('mx-focus', { bubbles: true }))
      for (const el of $$('.mx-lit', world)) el.classList.remove('mx-lit')
      if (nf) nf.classList.add('mx-lit')
      focusEl = nf
    }
    const flight = fly(target, kind, o.instant ? 0 : b.ms)
    if (!o.instant && pb && eb && kind !== 'cut' && kind !== 'dip') morph(pb, eb, kind, b.ms)
    void flight
    if (MODE === 'present' || MODE === 'read' || MODE === 'presenter') {
      try {
        history.replaceState(null, '', location.pathname + location.search + '#' + b.n)
      } catch {
        /* file: */
      }
    }
    updateHud()
    if (!o.remote) post({ k: 'go', n: b.n, cut: cutName })
    emit('beat', { n: b.n, prev, dir, beat: b, instant: !!o.instant })
    window.dispatchEvent(new CustomEvent('mx-beat', { detail: { n: b.n, prev, dir, beat: b } }))
    if (b.auto && MODE === 'present') autoT = setTimeout(next, +b.auto * 1000)
  }
  /** Magic move across places: an element in the old view and one in the new view with the same data-morph key — a copy
   *  of the old one flies to the new one's place (in world space, alongside the camera), then the new one takes over. */
  const viewEl = (b) => (b && typeof b.view === 'string' ? doc.getElementById(b.view) : null)
  const morph = (pb, eb, kind, ms) => {
    const a = viewEl(pb)
    const z = viewEl(eb)
    if (!a || !z || a === z) return
    const from = new Map($$('[data-morph]', a).map((e) => [e.dataset.morph, e]))
    const pairs = $$('[data-morph]', z).map((e) => [from.get(e.dataset.morph), e]).filter(([s]) => s)
    if (!pairs.length) return
    const p0 = [cam.x, cam.y, cam.w]
    const p1 = [camFor(eb.view, eb.pad, eb.rot).x, camFor(eb.view, eb.pad, eb.rot).y, camFor(eb.view, eb.pad, eb.rot).w]
    const dur = ms || (kind === 'fly' ? clamp(zoomPath(p0, p1).duration, 700, 2600) : kind === 'whip' ? 420 : 950)
    for (const [s, t] of pairs) {
      const [sx, sy, sw, sh] = rectOf(s)
      const [tx, ty, tw, th] = rectOf(t)
      const ghost = s.cloneNode(true)
      ghost.removeAttribute('id')
      for (const n of ghost.querySelectorAll('[id]')) n.removeAttribute('id')
      ghost.classList.add('mx-morph-ghost')
      ghost.classList.remove('mx-off', 'el')
      Object.assign(ghost.style, { left: sx + 'px', top: sy + 'px', width: sw + 'px', height: sh + 'px', translate: 'none', scale: 'none', opacity: '1' })
      world.appendChild(ghost)
      const kx = tw / Math.max(1, sw)
      const ky = th / Math.max(1, sh)
      t.style.visibility = 'hidden'
      s.style.visibility = 'hidden'
      const an = ghost.animate(
        [
          { transform: 'translate(0px,0px) scale(1,1)' },
          { transform: `translate(${tx - sx}px,${ty - sy}px) scale(${kx},${ky})` }
        ],
        { duration: dur, easing: 'cubic-bezier(.65,0,.35,1)', fill: 'forwards' }
      )
      an.onfinish = an.oncancel = () => {
        ghost.remove()
        t.style.visibility = ''
        s.style.visibility = ''
      }
    }
  }
  const neighbour = (d) => {
    const i = order.findIndex((m) => +m === +cur)
    if (i >= 0) return order[i + d]
    // detour: walk all beats by number
    const all = P.beats.map((b) => b.n)
    const j = all.findIndex((m) => +m === +cur)
    return all[j + d]
  }
  function next() {
    const n = neighbour(1)
    if (n != null) go(n)
  }
  function prev() {
    const n = neighbour(-1)
    if (n != null) go(n)
  }
  const detour = (n) => {
    if (cur != null && +n !== +cur) stack.push(cur)
    go(n)
  }
  const back = () => {
    const n = stack.pop()
    if (n != null) go(n)
  }
  const setCut = (name) => {
    cutName = P.cuts[name] || name === 'Full' ? name : 'Full'
    order = cutList(cutName)
    updateHud()
    emit('cut', cutName)
  }

  // ------------------------------------------------------------------------------------------------ path overlay (overview + editor)
  const SVGNS = 'http://www.w3.org/2000/svg'
  const drawPath = (opts = {}) => {
    let svg = $('.mx-pathsvg', world)
    if (!svg) {
      svg = doc.createElementNS(SVGNS, 'svg')
      svg.setAttribute('class', 'mx-pathsvg mx-ui')
      svg.setAttribute('width', '1')
      svg.setAttribute('height', '1')
      world.appendChild(svg)
    }
    svg.innerHTML = ''
    const pts = []
    const seen = new Set()
    const list = opts.all ? P.beats.map((b) => b.n) : P.beats.map((b) => b.n)
    for (const n of list) {
      const b = beatOf(n)
      if (!b || b.view == null) continue
      const key = JSON.stringify(b.view) + '|' + (b.pad ?? '')
      const v = resolveView(b.view)
      let [x, y, w, h] = v.rect
      const p = b.pad != null ? +b.pad : v.el && v.el.classList.contains('frame') ? 0 : 0.06
      x -= w * p
      y -= h * p
      w *= 1 + 2 * p
      h *= 1 + 2 * p
      const inCut = order.some((m) => +m === +n)
      if (inCut) pts.push([x + w / 2, y + h / 2])
      if (seen.has(key) && !opts.every) continue
      seen.add(key)
      const r = doc.createElementNS(SVGNS, 'rect')
      Object.entries({ x, y, width: w, height: h, rx: Math.min(w, h) * 0.01 }).forEach(([k, val]) => r.setAttribute(k, val))
      r.setAttribute('class', 'cam' + (+n === +cur ? ' cur' : '') + (inCut ? '' : ' detour'))
      r.dataset.n = n
      if (v.rot) r.setAttribute('transform', `rotate(${v.rot} ${x + w / 2} ${y + h / 2})`)
      svg.appendChild(r)
      const t = doc.createElementNS(SVGNS, 'text')
      const fs = Math.max(18, Math.min(w, h) * 0.05)
      t.setAttribute('x', x + fs * 0.4)
      t.setAttribute('y', y + h + fs * 1.15)
      t.setAttribute('style', `font-size:${fs}px`)
      t.textContent = n + (b.label ? ' · ' + b.label : '')
      svg.appendChild(t)
    }
    if (pts.length > 1) {
      const pl = doc.createElementNS(SVGNS, 'polyline')
      pl.setAttribute('points', pts.map((p) => p.join(',')).join(' '))
      pl.setAttribute('class', 'route')
      svg.insertBefore(pl, svg.firstChild)
    }
    return svg
  }
  let overview = false
  const setOverview = (on) => {
    overview = on
    if (on) {
      const svg = drawPath()
      svg.style.display = ''
      fly(camFor('all', 0.05, 0), 'glide', 900)
    } else {
      const svg = $('.mx-pathsvg', world)
      if (svg) svg.style.display = 'none'
      if (cur != null) fly(camOfBeat(cur), 'glide', 800)
    }
  }
  world.addEventListener('click', (e) => {
    const link = MODE !== 'edit' && e.target.closest && e.target.closest('[data-go]')
    if (link && !overview) {
      e.stopPropagation()
      const n = link.dataset.go
      if (n === 'back') back()
      else if (beatOf(n)) detour(beatOf(n).n)
      return
    }
    if (!overview || MODE === 'edit') return
    const r = e.target.closest && e.target.closest('.cam')
    if (r) {
      e.stopPropagation()
      detour(r.dataset.n)
    }
  })

  // ------------------------------------------------------------------------------------------------ jump palette, help
  let pal = null
  const beatTitle = (b) => {
    const v = b.view && typeof b.view === 'string' ? doc.getElementById(b.view) : null
    return b.label || (v && (v.dataset.label || v.getAttribute('aria-label'))) || (b.say ? b.say.slice(0, 70) : '')
  }
  const openPalette = () => {
    if (pal) return
    pal = doc.createElement('div')
    pal.className = 'mx-pal'
    pal.innerHTML = '<input placeholder="Go to… type a number or words from the script"><div class="list"></div>'
    doc.body.appendChild(pal)
    const inp = $('input', pal)
    const list = $('.list', pal)
    let rows = []
    let sel = 0
    const render = () => {
      const q = inp.value.trim().toLowerCase()
      rows = P.beats.filter((b) => !q || b.n.startsWith(q) || (beatTitle(b) + ' ' + (b.say || '')).toLowerCase().includes(q)).slice(0, 60)
      sel = Math.min(sel, Math.max(0, rows.length - 1))
      list.innerHTML = rows
        .map((b, i) => `<div class="row${i === sel ? ' on' : ''}" data-i="${i}"><b>${b.n}</b><span>${esc(beatTitle(b))}</span><i>${order.some((m) => +m === +b.n) ? '' : 'detour'}</i></div>`)
        .join('')
    }
    const close = () => {
      pal.remove()
      pal = null
    }
    inp.addEventListener('input', () => {
      sel = 0
      render()
    })
    inp.addEventListener('keydown', (e) => {
      e.stopPropagation()
      if (e.key === 'Escape') close()
      else if (e.key === 'ArrowDown') (sel = Math.min(rows.length - 1, sel + 1)), render()
      else if (e.key === 'ArrowUp') (sel = Math.max(0, sel - 1)), render()
      else if (e.key === 'Enter' && rows[sel]) {
        const n = rows[sel].n
        close()
        detour(n)
      } else return
      e.preventDefault()
    })
    list.addEventListener('click', (e) => {
      const r = e.target.closest('.row')
      if (r) {
        const n = rows[+r.dataset.i].n
        close()
        detour(n)
      }
    })
    render()
    inp.focus()
  }
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
  let help = null
  const toggleHelp = () => {
    if (help) {
      help.remove()
      help = null
      return
    }
    help = doc.createElement('div')
    help.className = 'mx-help'
    const k = [
      ['→ Space PgDn', 'next beat'], ['← PgUp', 'previous'], ['O', 'overview (click a frame to go)'], ['/ or G', 'go to… (number or words)'],
      ['2.5 Enter', 'jump to beat 2.5'], ['⌫', 'return from a detour'], ['C', 'switch cut'], ['P', 'presenter window'],
      ['D', 'draw (ink) · X clears'], ['L', 'laser pointer'], ['B / .', 'black screen'], ['W', 'white screen'], ['F', 'full screen'], ['R', 'read mode'], ['?', 'this help']
    ]
    help.innerHTML = '<div>' + k.map(([a, b]) => `<div><kbd>${a}</kbd>${b}</div>`).join('') + '</div>'
    help.addEventListener('click', toggleHelp)
    doc.body.appendChild(help)
  }

  // ------------------------------------------------------------------------------------------------ keys
  let typedNum = ''
  const keys = (e) => {
    if (pal || e.target.closest('input,textarea,select,[contenteditable=""],[contenteditable=true],[data-keys]')) return
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const k = e.key
    if (/^[0-9.]$/.test(k)) {
      typedNum += k
      return
    }
    if (k === 'Enter' && typedNum) {
      const n = typedNum
      typedNum = ''
      if (beatOf(n)) detour(beatOf(n).n)
      return e.preventDefault()
    }
    typedNum = ''
    if (help && k !== '?') toggleHelp()
    if (k === 'ArrowRight' || k === 'PageDown' || k === ' ' || k === 'ArrowDown') next()
    else if (k === 'ArrowLeft' || k === 'PageUp' || k === 'ArrowUp') prev()
    else if (k === 'Backspace') back()
    else if (k === 'Home') go(order[0])
    else if (k === 'End') go(order[order.length - 1])
    else if (k === 'o' || k === 'O' || (k === 'Escape' && overview)) setOverview(!overview)
    else if (k === '/' || k === 'g' || k === 'G') openPalette()
    else if (k === '?') toggleHelp()
    else if (k === 'f' || k === 'F') doc.fullscreenElement ? doc.exitFullscreen() : root.requestFullscreen().catch(() => {})
    else if (k === 'b' || k === 'B' || k === '.') {
      veil.style.background = '#000'
      veil.classList.toggle('on')
    } else if (k === 'w' || k === 'W') {
      veil.style.background = '#fff'
      veil.classList.toggle('on')
    } else if (k === 'd' || k === 'D') {
      root.classList.remove('mx-lasering')
      root.classList.toggle('mx-inking')
      sizeInkOnce()
    } else if (k === 'x' || k === 'X') clearInk()
    else if (k === 'l' || k === 'L') {
      root.classList.remove('mx-inking')
      root.classList.toggle('mx-lasering')
      if (!root.classList.contains('mx-lasering')) post({ k: 'laser', off: true })
    } else if (k === 'c' || k === 'C') {
      const names = cutNames()
      setCut(names[(names.indexOf(cutName) + 1) % names.length])
      pokeHud()
    } else if (k === 'p' || k === 'P') openPresenter()
    else if (k === 'r' || k === 'R') location.href = location.pathname + '?mode=read' + (cutName !== 'Full' ? '&cut=' + encodeURIComponent(cutName) : '') + '#' + cur
    else return
    e.preventDefault()
  }
  let inkSized = false
  const sizeInkOnce = () => {
    if (!inkSized) sizeInk()
    inkSized = true
  }
  const openPresenter = () => window.open(location.pathname + '?mode=presenter' + (cutName !== 'Full' ? '&cut=' + encodeURIComponent(cutName) : '') + '#' + cur, 'mx-presenter', 'width=1280,height=800')

  // ------------------------------------------------------------------------------------------------ live images (served by mille-X)
  const watchLive = () => {
    const live = $$('img[data-live]')
    const seen = {}
    if (!live.length || location.protocol.indexOf('http') !== 0) return
    setInterval(() => {
      for (const img of live) {
        const base = img.getAttribute('src').split('?')[0]
        fetch(base, { method: 'HEAD', cache: 'no-store' })
          .then((r) => {
            const m = r.headers.get('last-modified')
            if (seen[base] && m && m !== seen[base]) img.src = base + '?t=' + Date.now()
            seen[base] = m
          })
          .catch(() => {})
      }
    }, 2500)
  }

  // ------------------------------------------------------------------------------------------------ read mode: the talk as a scroll-told article
  const mdLite = (s) =>
    esc(s || '')
      .split(/\n{2,}/)
      .map((p) => '<p>' + p.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/\*([^*]+)\*/g, '<i>$1</i>').replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\n/g, '<br>') + '</p>')
      .join('')
  const startRead = () => {
    doc.body.classList.add('mx-read')
    const col = doc.createElement('article')
    col.className = 'mx-read-text'
    let lastFrame = null
    let h = `<h1>${esc(P.title || doc.title)}</h1>${P.subtitle ? `<p>${esc(P.subtitle)}</p>` : ''}`
    order.forEach((n, i) => {
      const b = beatOf(n)
      const eb = effectiveBeat(n)
      const fr = eb && typeof eb.view === 'string' ? doc.getElementById(eb.view) : null
      const frame = fr && (fr.classList.contains('frame') ? fr : fr.closest('.frame'))
      if (frame && frame !== lastFrame && frame.dataset.label) h += `<h2>${esc(frame.dataset.label)}</h2>`
      lastFrame = frame || lastFrame
      h += `<section data-i="${i}"><div class="n">${b.n}</div>${mdLite(b.say || '')}</section>`
    })
    h += `<div class="end">Made with mille-X Stage · <a href="?mode=present#${order[0]}" style="color:inherit">present this talk ▸</a></div>`
    col.innerHTML = h
    doc.body.insertBefore(col, doc.body.firstChild)
    doc.body.style.overflow = 'auto'
    root.style.overflow = 'auto'
    const secs = $$('section', col)
    let k = -1
    const onScroll = () => {
      const mid = innerHeight * 0.5
      let i = 0
      for (let j = 0; j < secs.length; j++) if (secs[j].getBoundingClientRect().top < mid) i = j
      const r = secs[i].getBoundingClientRect()
      const t = clamp((mid - r.top) / Math.max(1, r.height), 0, 1)
      if (i !== k) {
        k = i
        secs.forEach((s, j) => s.classList.toggle('on', j === i))
        cur = order[i]
        applyState(order[i], false)
        emit('beat', { n: order[i], beat: beatOf(order[i]) })
        window.dispatchEvent(new CustomEvent('mx-beat', { detail: { n: order[i], beat: beatOf(order[i]) } }))
      }
      const a = camOfBeat(order[i])
      const b = order[i + 1] != null ? camOfBeat(order[i + 1]) : a
      const s = clamp((t - 0.55) / 0.45, 0, 1)
      const p = glidePath([a.x, a.y, a.w], [b.x, b.y, b.w])(ease(s))
      cancelAnimationFrame(anim)
      applyCam({ x: p[0], y: p[1], w: p[2], r: lerp(a.r, b.r, s) })
    }
    addEventListener('scroll', onScroll, { passive: true })
    addEventListener('resize', onScroll)
    requestAnimationFrame(onScroll)
  }

  // ------------------------------------------------------------------------------------------------ presenter view
  const startPresenter = () => {
    vp.style.display = 'none'
    doc.title = 'Presenter · ' + doc.title
    const st = doc.createElement('style')
    st.textContent = `
body.mx-pres{background:#0c0d10;color:#e8e6e1;font:15px/1.45 system-ui,sans-serif;overflow:hidden}
.mx-p{position:fixed;inset:0;display:grid;grid-template-columns:1.55fr 1fr;grid-template-rows:auto 1fr auto;gap:14px;padding:14px;box-sizing:border-box}
.mx-p header{grid-column:1/3;display:flex;gap:22px;align-items:baseline}
.mx-p .clock{font:600 34px/1 ui-monospace,Consolas,monospace;letter-spacing:.02em}
.mx-p .lab{font-size:11px;letter-spacing:.14em;text-transform:uppercase;opacity:.45;margin-right:6px}
.mx-p .drift.late{color:#ff7a59}.mx-p .drift.early{color:#7bd88f}
.mx-p .cur{position:relative;border-radius:10px;overflow:hidden;background:#000;box-shadow:0 0 0 1px #2a2d33}
.mx-p iframe{border:0;width:100%;height:100%;display:block}
.mx-p .side{display:grid;grid-template-rows:auto 1fr;gap:14px;min-height:0}
.mx-p .next{aspect-ratio:16/9;border-radius:10px;overflow:hidden;background:#000;box-shadow:0 0 0 1px #2a2d33;position:relative}
.mx-p .tag{position:absolute;left:10px;top:8px;z-index:2;font:700 11px system-ui;letter-spacing:.12em;background:rgba(0,0,0,.6);padding:3px 7px;border-radius:5px}
.mx-p .script{overflow:auto;background:#141619;border-radius:10px;padding:18px 22px;font:24px/1.5 Georgia,serif;box-shadow:0 0 0 1px #24272c}
.mx-p .script .now{color:#fff}.mx-p .script .later{opacity:.35;font-size:19px;margin-top:18px}
.mx-p footer{grid-column:1/3;display:flex;gap:3px;align-items:stretch;height:34px}
.mx-p footer button{flex:1;border:0;border-radius:4px;background:#1d2025;color:#bbb;font:600 11px system-ui;cursor:pointer;min-width:0;overflow:hidden}
.mx-p footer button.on{background:var(--accent,#ff5a36);color:#fff}
.mx-p footer button.done{background:#2b3a2f}
.mx-p select,.mx-p .btn{background:#1d2025;color:#ddd;border:1px solid #33363c;border-radius:6px;padding:4px 8px;font:13px system-ui}
`
    doc.head.appendChild(st)
    doc.body.classList.add('mx-pres')
    const wrap = doc.createElement('div')
    wrap.className = 'mx-p'
    const base = location.pathname
    wrap.innerHTML = `<header><div><span class="lab">elapsed</span><span class="clock el">0:00</span></div>
<div><span class="lab">this beat</span><span class="clock bt">0:00</span></div>
<div><span class="lab">vs plan</span><span class="clock drift">±0:00</span></div>
<div style="margin-left:auto;display:flex;gap:8px;align-items:center"><span class="lab">cut</span><select class="cutsel">${cutNames().map((c) => `<option${c === cutName ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select>
<button class="btn reset">Reset clock</button><button class="btn rsave" title="Keep how long each beat took: the editor's timeline shows it against the plan">Save rehearsal</button><button class="btn aud">Audience window</button><span class="clock now" style="font-size:20px;opacity:.6"></span></div></header>
<div class="cur"><span class="tag">NOW · <span class="cn"></span></span><iframe class="ifc" src="${base}?mode=mirror&nohud=1"></iframe></div>
<div class="side"><div class="next"><span class="tag">NEXT · <span class="nn"></span></span><iframe class="ifn" src="${base}?mode=mirror&offset=1&nohud=1"></iframe></div><div class="script"></div></div>
<footer></footer>`
    doc.body.appendChild(wrap)
    const fmt = (s) => {
      const neg = s < 0
      s = Math.abs(Math.round(s))
      return (neg ? '−' : '') + Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')
    }
    let t0 = null
    let tb = performance.now()
    const spent = {}
    const foot = $('footer', wrap)
    const renderFoot = () => {
      const tot = order.reduce((a, n) => a + planned(beatOf(n)), 0)
      foot.innerHTML = order
        .map((n) => {
          const b = beatOf(n)
          return `<button data-n="${n}" title="${esc(beatTitle(b))}" style="flex:${planned(b) / tot}" class="${+n === +cur ? 'on' : spent[n] ? 'done' : ''}">${n}</button>`
        })
        .join('')
    }
    foot.addEventListener('click', (e) => {
      const b = e.target.closest('button')
      if (b) detour(b.dataset.n)
    })
    $('.reset', wrap).onclick = () => {
      t0 = performance.now()
      tb = t0
      for (const k in spent) delete spent[k]
    }
    $('.aud', wrap).onclick = () => window.open(base + '?mode=present#' + cur, 'mx-audience')
    let saved = false
    const saveRehearsal = (beacon) => {
      if (cur != null) spent[cur] = (spent[cur] || 0) + (performance.now() - tb) / 1000
      tb = performance.now()
      const beats = {}
      for (const k in spent) beats[k] = Math.round(spent[k] * 10) / 10
      if (!Object.keys(beats).length || location.protocol.indexOf('http') !== 0) return false
      const body = JSON.stringify({ at: new Date().toISOString(), cut: cutName, beats })
      const url = base.replace(/[^/]*$/, '') + 'rehearsal.json'
      if (beacon && navigator.sendBeacon) navigator.sendBeacon(url, new Blob([body], { type: 'application/json' }))
      else fetch(url, { method: 'POST', body, headers: { 'content-type': 'application/json' } }).catch(() => {})
      saved = true
      return true
    }
    $('.rsave', wrap).onclick = () => {
      const ok = saveRehearsal(false)
      $('.rsave', wrap).textContent = ok ? 'Saved ✓' : 'Nothing to save'
      setTimeout(() => ($('.rsave', wrap).textContent = 'Save rehearsal'), 1600)
    }
    addEventListener('pagehide', () => {
      if (!saved && Object.keys(spent).length > 2) saveRehearsal(true)
    })
    $('.cutsel', wrap).onchange = (e) => {
      setCut(e.target.value)
      post({ k: 'cut', cut: cutName })
      renderFoot()
    }
    on('beat', ({ n, prev }) => {
      if (prev != null) spent[prev] = (spent[prev] || 0) + (performance.now() - tb) / 1000
      if (t0 == null && prev != null) t0 = tb
      tb = performance.now()
      const b = beatOf(n)
      const i = order.findIndex((m) => +m === +n)
      const nx = i >= 0 ? order[i + 1] : null
      $('.cn', wrap).textContent = n
      $('.nn', wrap).textContent = nx ?? 'end'
      const later = order.slice(i + 1, i + 3).map((m) => beatOf(m).say).filter(Boolean)
      $('.script', wrap).innerHTML = `<div class="now">${mdLite(b.say || '—')}</div>${later.map((s) => `<div class="later">${mdLite(s)}</div>`).join('')}`
      $('.script', wrap).scrollTop = 0
      renderFoot()
    })
    setInterval(() => {
      const now = performance.now()
      $('.el', wrap).textContent = fmt(t0 == null ? 0 : (now - t0) / 1000)
      $('.bt', wrap).textContent = fmt((now - tb) / 1000)
      const i = order.findIndex((m) => +m === +cur)
      const plannedSoFar = order.slice(0, Math.max(0, i)).reduce((a, n) => a + planned(beatOf(n)), 0)
      const d = t0 == null ? 0 : (now - t0) / 1000 - plannedSoFar
      const dr = $('.drift', wrap)
      dr.textContent = (d >= 0 ? '+' : '') + fmt(d)
      dr.className = 'clock drift ' + (d > 20 ? 'late' : d < -20 ? 'early' : '')
      $('.now', wrap).textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    }, 250)
  }


  // ------------------------------------------------------------------------------------------------ <mx-chart>: numbers → a chart that builds with the talk
  // <mx-chart type="bar|hbar|line" data='{"labels":[…],"values":[…],"errors":[…],"unit":"","highlight":2,"max":3}'
  //           src="results.csv" beats="3.1 3.2 3.3"></mx-chart>
  // src: JSON (same shape) or CSV (label,value[,error]) next to index.html or /@live/…; beats: bar i appears at beats[i].
  if (!customElements.get('mx-chart')) {
    const SVGN = 'http://www.w3.org/2000/svg'
    const parseCsv = (t) => {
      const rows = t.trim().split(/\r?\n/).map((r) => r.split(',').map((c) => c.trim()))
      if (rows.length && isNaN(parseFloat(rows[0][1]))) rows.shift()
      return { labels: rows.map((r) => r[0]), values: rows.map((r) => parseFloat(r[1])), errors: rows.some((r) => r[2] != null) ? rows.map((r) => parseFloat(r[2]) || 0) : null }
    }
    customElements.define(
      'mx-chart',
      class extends HTMLElement {
        connectedCallback() {
          if (this._ready) return
          this._ready = true
          this.style.display = this.style.display || 'block'
          this._shown = -1
          const load = () => {
            const src = this.getAttribute('src')
            if (src) {
              fetch(src, { cache: 'no-store' })
                .then((r) => r.text())
                .then((t) => {
                  this._d = /\.csv(\?|$)/i.test(src) ? parseCsv(t) : JSON.parse(t)
                  this.render()
                })
                .catch(() => (this.textContent = 'chart: cannot read ' + src))
            } else {
              try {
                this._d = JSON.parse(this.getAttribute('data') || '{}')
              } catch {
                this._d = { labels: [], values: [] }
              }
              this.render()
            }
          }
          load()
          this.addEventListener('mx-enter', () => this.grow())
          window.addEventListener('mx-beat', () => this.step())
          new ResizeObserver(() => this.render()).observe(this)
        }
        render() {
          const d = this._d
          if (!d || !d.values) return
          const W = this.clientWidth || 800
          const H = this.clientHeight || 450
          const type = this.getAttribute('type') || 'bar'
          const css = getComputedStyle(this)
          const accent = css.getPropertyValue('--accent').trim() || '#ff5a36'
          const ink = css.getPropertyValue('--ink').trim() || css.color || '#ddd'
          const muted = css.getPropertyValue('--muted').trim() || '#888'
          const fs = Math.max(14, Math.min(W, H) * 0.055)
          const vals = d.values.map(Number)
          const errs = (d.errors || []).map(Number)
          const max = d.max != null ? +d.max : Math.max(...vals.map((v, i) => v + (errs[i] || 0))) * 1.12 || 1
          const n = vals.length
          const svg = document.createElementNS(SVGN, 'svg')
          svg.setAttribute('viewBox', `0 0 ${W} ${H}`)
          svg.setAttribute('width', W)
          svg.setAttribute('height', H)
          svg.style.overflow = 'visible'
          const el = (tag, at, parent = svg) => {
            const e = document.createElementNS(SVGN, tag)
            for (const k in at) e.setAttribute(k, at[k])
            parent.appendChild(e)
            return e
          }
          const pad = { l: type === 'hbar' ? W * 0.26 : fs * 0.5, r: fs * 2.6, t: fs * 1.8, b: type === 'hbar' ? fs : fs * 2.2 }
          const iw = W - pad.l - pad.r
          const ih = H - pad.t - pad.b
          const fmt = (v) => (d.format === 'pct' ? Math.round(v * 100) + '%' : Math.abs(v) >= 100 ? Math.round(v).toLocaleString() : +v.toFixed(2)) + (d.unit || '')
          this._bars = []
          if (type === 'line') {
            const x = (i) => pad.l + (n === 1 ? iw / 2 : (i / (n - 1)) * iw)
            const y = (v) => pad.t + ih - (v / max) * ih
            el('line', { x1: pad.l, x2: pad.l + iw, y1: pad.t + ih, y2: pad.t + ih, stroke: muted, 'stroke-width': 1.5, opacity: 0.6 })
            const pts = vals.map((v, i) => `${x(i)},${y(v)}`).join(' ')
            const pl = el('polyline', { points: pts, fill: 'none', stroke: accent, 'stroke-width': Math.max(3, fs * 0.18), 'stroke-linejoin': 'round', 'stroke-linecap': 'round', pathLength: 1, 'stroke-dasharray': 1, 'stroke-dashoffset': 1 })
            pl.style.transition = 'stroke-dashoffset 1.6s cubic-bezier(.2,.7,.1,1)'
            this._bars.push({ g: pl, line: true })
            vals.forEach((v, i) => {
              if (d.labels && d.labels[i] != null) el('text', { x: x(i), y: pad.t + ih + fs * 1.4, 'text-anchor': 'middle', 'font-size': fs * 0.8, fill: muted }).textContent = d.labels[i]
            })
          } else {
            const horiz = type === 'hbar'
            const slot = (horiz ? ih : iw) / n
            const bw = slot * 0.62
            vals.forEach((v, i) => {
              const hi = d.highlight === i || (Array.isArray(d.highlight) && d.highlight.includes(i))
              const col = (d.colors && d.colors[i]) || (d.highlight == null ? accent : hi ? accent : muted)
              const g = el('g', {})
              g.style.transition = 'opacity .5s'
              let bar
              if (horiz) {
                const y0 = pad.t + i * slot + (slot - bw) / 2
                const len = (v / max) * iw
                bar = el('rect', { x: pad.l, y: y0, width: len, height: bw, rx: Math.min(6, bw * 0.12), fill: col }, g)
                bar.style.transformOrigin = `${pad.l}px 0`
                if (errs[i]) el('line', { x1: pad.l + ((v - errs[i]) / max) * iw, x2: pad.l + ((v + errs[i]) / max) * iw, y1: y0 + bw / 2, y2: y0 + bw / 2, stroke: ink, 'stroke-width': 2, opacity: 0.7 }, g)
                el('text', { x: pad.l - fs * 0.5, y: y0 + bw / 2 + fs * 0.35, 'text-anchor': 'end', 'font-size': fs * 0.85, fill: hi ? ink : muted }, g).textContent = d.labels ? d.labels[i] : ''
                el('text', { x: pad.l + len + (errs[i] ? (errs[i] / max) * iw : 0) + fs * 0.4, y: y0 + bw / 2 + fs * 0.35, 'font-size': fs * 0.9, 'font-weight': 700, fill: hi ? accent : ink }, g).textContent = fmt(v)
              } else {
                const x0 = pad.l + i * slot + (slot - bw) / 2
                const hgt = (v / max) * ih
                bar = el('rect', { x: x0, y: pad.t + ih - hgt, width: bw, height: hgt, rx: Math.min(8, bw * 0.08), fill: col }, g)
                bar.style.transformOrigin = `0 ${pad.t + ih}px`
                if (errs[i]) {
                  const ya = pad.t + ih - ((v + errs[i]) / max) * ih
                  const yb = pad.t + ih - ((v - errs[i]) / max) * ih
                  el('line', { x1: x0 + bw / 2, x2: x0 + bw / 2, y1: ya, y2: yb, stroke: ink, 'stroke-width': 2.5, opacity: 0.75 }, g)
                  el('line', { x1: x0 + bw * 0.35, x2: x0 + bw * 0.65, y1: ya, y2: ya, stroke: ink, 'stroke-width': 2.5, opacity: 0.75 }, g)
                }
                el('text', { x: x0 + bw / 2, y: pad.t + ih - ((v + (errs[i] || 0)) / max) * ih - fs * 0.5, 'text-anchor': 'middle', 'font-size': fs, 'font-weight': 700, fill: hi ? accent : ink }, g).textContent = fmt(v)
                if (d.labels) el('text', { x: x0 + bw / 2, y: pad.t + ih + fs * 1.3, 'text-anchor': 'middle', 'font-size': fs * 0.75, fill: hi ? ink : muted }, g).textContent = d.labels[i]
              }
              bar.style.transition = 'scale .9s cubic-bezier(.2,.7,.1,1)'
              this._bars.push({ g, bar, horiz })
            })
            el('line', horiz ? { x1: pad.l, x2: pad.l, y1: pad.t - fs * 0.3, y2: pad.t + ih + fs * 0.3, stroke: muted, 'stroke-width': 1.5, opacity: 0.6 } : { x1: pad.l, x2: pad.l + iw, y1: pad.t + ih, y2: pad.t + ih, stroke: muted, 'stroke-width': 1.5, opacity: 0.6 })
          }
          this.replaceChildren(svg)
          this._shown = -1
          this.step(true)
        }
        step(instant) {
          if (!this._bars) return
          const beats = (this.getAttribute('beats') || '').split(/[\s,]+/).filter(Boolean)
          const live = window.mx && mx.mode !== 'edit'
          const k = !beats.length || !live ? this._bars.length : this._bars.length - beats.length + beats.filter((b) => mx.beat != null && +mx.beat >= +b).length
          const hidden = this.classList.contains('mx-off') && live
          this._bars.forEach((b, i) => {
            const on = i < k && !hidden
            if (instant) {
              if (b.bar) b.bar.style.transition = 'none'
              if (b.line) b.g.style.transition = 'none'
            }
            if (b.line) b.g.setAttribute('stroke-dashoffset', on ? 0 : 1)
            else {
              b.g.style.opacity = on ? 1 : 0
              b.bar.style.scale = on ? '1 1' : b.horiz ? '0 1' : '1 0'
            }
            if (instant) {
              void this.clientWidth
              requestAnimationFrame(() => {
                if (b.bar) b.bar.style.transition = 'scale .9s cubic-bezier(.2,.7,.1,1)'
                if (b.line) b.g.style.transition = 'stroke-dashoffset 1.6s cubic-bezier(.2,.7,.1,1)'
              })
            }
          })
        }
        grow() {
          // replay the growth each time it appears
          if (!this._bars || (window.mx && mx.mode === 'thumb')) return
          this._bars.forEach((b) => {
            if (b.line) {
              b.g.style.transition = 'none'
              b.g.setAttribute('stroke-dashoffset', 1)
            } else {
              b.bar.style.transition = 'none'
              b.bar.style.scale = b.horiz ? '0 1' : '1 0'
            }
          })
          void this.clientWidth
          requestAnimationFrame(() => {
            this._bars.forEach((b) => {
              if (b.bar) b.bar.style.transition = 'scale .9s cubic-bezier(.2,.7,.1,1)'
              if (b.line) b.g.style.transition = 'stroke-dashoffset 1.6s cubic-bezier(.2,.7,.1,1)'
            })
            this.step()
          })
        }
      }
    )
  }

  // ------------------------------------------------------------------------------------------------ video (opened by mille-X with ?record=1)
  async function record() {
    root.classList.add('mx-hidecursor')
    let timing = {}
    try {
      const r = await fetch(location.pathname.replace(/[^/]*$/, '') + 'rehearsal.json', { cache: 'no-store' })
      if (r.ok) {
        const runs = (await r.json()).runs || []
        timing = (runs[runs.length - 1] || {}).beats || {}
      }
    } catch {
      /* none */
    }
    const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: false })
    const type = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t))
    const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 8e6 })
    const chunks = []
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data)
    const stopped = new Promise((ok) => (rec.onstop = ok))
    const wait = (ms) => new Promise((ok) => setTimeout(ok, ms))
    go(order[0], { instant: true })
    await wait(600)
    rec.start(1000)
    for (let i = 0; i < order.length; i++) {
      const b = beatOf(order[i])
      if (i > 0) go(b.n)
      const secs = timing[b.n] != null ? +timing[b.n] : planned(b)
      await wait(Math.max(1600, Math.min(60000, secs * 1000)))
    }
    await wait(1200)
    rec.stop()
    stream.getTracks().forEach((t) => t.stop())
    await stopped
    const blob = new Blob(chunks, { type: 'video/webm' })
    await fetch(location.pathname.replace(/[^/]*$/, '') + 'recording.webm?cut=' + encodeURIComponent(cutName), { method: 'POST', body: blob })
  }

  // ------------------------------------------------------------------------------------------------ doctor: problems in the talk
  /** [{level:'error'|'warn'|'info', msg, id?, n?}] — broken references, never-seen elements, unloaded images… */
  const lint = () => {
    const out = []
    const add = (level, msg, o = {}) => out.push({ level, msg, ...o })
    const ids = new Map()
    for (const el of $$('[id]')) ids.set(el.id, (ids.get(el.id) || 0) + 1)
    for (const [id, k] of ids) if (k > 1 && !id.startsWith('mx-')) add('error', `id "${id}" is used ${k} times`, { id })
    const seen = new Map()
    for (const b of P.beats) {
      if (isNaN(+b.n)) add('error', `beat "${b.n}" is not a number`, { n: b.n })
      const k = String(+b.n)
      if (seen.has(k)) add('error', `beats "${seen.get(k)}" and "${b.n}" have the same number`, { n: b.n })
      seen.set(k, b.n)
      if (typeof b.view === 'string' && b.view !== 'all' && !doc.getElementById(b.view)) add('error', `beat ${b.n} looks at "${b.view}", which doesn't exist`, { n: b.n })
      if (Array.isArray(b.view) && (b.view.length !== 4 || b.view.some((v) => !isFinite(+v)))) add('error', `beat ${b.n}: view should be [x, y, w, h]`, { n: b.n })
      for (const id of Object.keys(b.set || {}).concat(Object.keys(b.css || {}))) if (!doc.getElementById(id)) add('error', `beat ${b.n} changes "${id}", which doesn't exist`, { n: b.n })
      if (b.t && !['fly', 'glide', 'cut', 'dip', 'whip'].includes(b.t)) add('warn', `beat ${b.n}: unknown transition "${b.t}"`, { n: b.n })
      if (!b.say) add('info', `beat ${b.n} has no script`, { n: b.n })
    }
    if (P.beats.length && P.beats[0].view == null) add('warn', `the first beat (${P.beats[0].n}) has no view, so the talk starts on everything`, { n: P.beats[0].n })
    for (const [name, list] of Object.entries(P.cuts || {})) {
      if (list === '*') continue
      if (!Array.isArray(list)) add('error', `cut "${name}" should be a list of beat numbers`)
      else for (const n of list) if (!beatOf(n)) add('error', `cut "${name}" includes beat ${n}, which doesn't exist`)
    }
    const last = P.beats.length ? +P.beats[P.beats.length - 1].n : 0
    for (const el of lifed()) {
      const a = num(el.dataset.in)
      const z = num(el.dataset.out)
      if (el.dataset.in != null && el.dataset.in !== '' && !isFinite(a)) add('error', `${el.id || el.tagName}: data-in "${el.dataset.in}" is not a number`, { id: el.id })
      if (a != null && z != null && z <= a) add('warn', `${el.id || el.tagName} leaves (${z}) before it appears (${a})`, { id: el.id })
      if (a != null && a > last) add('warn', `${el.id || el.tagName} appears at ${a}, after the last beat (${last})`, { id: el.id })
      if (a != null && !P.beats.some((b) => +b.n >= a && (z == null || +b.n < z))) add('warn', `${el.id || el.tagName} is never on screen (no beat between ${a} and ${z ?? 'the end'})`, { id: el.id })
    }
    for (const el of $$('[data-go]', world)) {
      const g = el.dataset.go
      if (g !== 'back' && !beatOf(g)) add('error', `link to beat ${g} on ${el.id || el.tagName}: no such beat`, { id: el.id })
    }
    for (const img of $$('img', world)) if (img.complete && img.naturalWidth === 0 && img.getAttribute('src')) add('error', `image didn't load: ${img.getAttribute('src').slice(0, 80)}`, { id: img.id })
    for (const el of $$('[data-fx]', world)) {
      const bad = el.dataset.fx.split(/\s+/).filter((f) => f && !['fade', 'rise', 'drop', 'left', 'right', 'scale', 'pop', 'blur', 'wipe', 'reveal', 'draw', 'type', 'count', 'stagger', 'focus'].includes(f))
      if (bad.length) add('warn', `${el.id || el.tagName}: unknown effect ${bad.join(', ')}`, { id: el.id })
    }
    return out
  }

  // ------------------------------------------------------------------------------------------------ the public API for the talk's own scripts
  function on(ev, f) {
    ;(handlers[ev] = handlers[ev] || []).push(f)
    return () => (handlers[ev] = handlers[ev].filter((x) => x !== f))
  }
  window.mx = {
    version: VERSION,
    mode: MODE,
    get beat() {
      return cur
    },
    get cut() {
      return cutName
    },
    get path() {
      return P
    },
    on,
    go: (n) => go(String(n)),
    next,
    prev,
    /** Is beat `a` at or after the current one (by number)? */
    reached: (a) => cur != null && +cur >= +a
  }
  // internals for the editor (stage-edit.js) and thumbnails
  window.__mx = {
    get P() {
      return P
    },
    setPath(p, keep) {
      P = typeof p === 'string' ? parsePath(p) : parsePath(JSON.stringify(p))
      order = cutList(P.cuts[cutName] || cutName === 'Full' ? cutName : 'Full')
      if (keep !== false && cur != null && beatOf(cur)) applyState(cur, true)
    },
    get cam() {
      return cam
    },
    get cur() {
      return cur
    },
    get order() {
      return order
    },
    world,
    vp,
    set baseOf(f) {
      baseOf = f
    },
    /** The editor changed an element's base style/classes (src = the saved copy): states start from there now. */
    rebase(el, srcEl) {
      const m = managed.get(el)
      if (!m) return
      m.baseCss = new Map()
      for (let i = 0; i < srcEl.style.length; i++) m.baseCss.set(srcEl.style[i], srcEl.style.getPropertyValue(srcEl.style[i]))
      m.baseCls = new Set(srcEl.classList)
    },
    rectOf,
    bounds,
    camFor,
    camOfBeat,
    applyCam,
    applyState,
    fly,
    go,
    setCut,
    drawPath,
    lint,
    effectiveBeat,
    stateAt,
    visibleAt,
    beatOf,
    planned,
    viewSize,
    glidePath,
    ease,
    words,
    /** Continuous position along the cut (2.5 = halfway from the 3rd beat to the 4th): camera only. */
    scrub(pos) {
      const i = clamp(Math.floor(pos), 0, order.length - 1)
      const f = clamp(pos - i, 0, 1)
      if (order[i] !== cur) {
        cur = order[i]
        applyState(cur, false)
        emit('beat', { n: cur, beat: beatOf(cur), scrub: true })
      }
      const a = camOfBeat(order[i])
      const b = order[i + 1] != null ? camOfBeat(order[i + 1]) : a
      const p = glidePath([a.x, a.y, a.w], [b.x, b.y, b.w])(ease(f))
      cancelAnimationFrame(anim)
      applyCam({ x: p[0], y: p[1], w: p[2], r: lerp(a.r, b.r, f) })
    }
  }

  // ------------------------------------------------------------------------------------------------ start
  const startBeat = () => {
    const h = decodeURIComponent((location.hash || '').slice(1))
    const want = Q.get('beat') || h
    if (want && beatOf(want)) return beatOf(want).n
    return order[0] || (P.beats[0] && P.beats[0].n)
  }
  const prepare = () => {
    for (const el of $$('[data-fx~=draw]', world)) for (const s of $$('path,line,polyline,polygon,circle,rect,ellipse', el)) if (!s.hasAttribute('pathLength')) s.setAttribute('pathLength', '1')
    for (const el of $$('[data-fx~=stagger]', world)) [...el.children].forEach((c, i) => c.style.setProperty('--i', i))
  }
  const boot = () => {
    prepare()
    if (MODE === 'read') {
      watchLive()
      return startRead()
    }
    if (MODE === 'edit') {
      root.classList.add('mx-edit')
      const s = doc.createElement('script')
      s.src = '/@stage/stage-edit.js?v=' + Date.now()
      doc.body.appendChild(s)
      watchLive()
      return
    }
    addEventListener('resize', () => {
      if (cur != null) applyCam(overview ? camFor('all', 0.05, 0) : camOfBeat(cur))
      if (inkSized) sizeInk()
    })
    if (MODE === 'present' || MODE === 'presenter') addEventListener('keydown', keys)
    if (MODE === 'present') {
      let x0 = null
      addEventListener('touchstart', (e) => (x0 = e.touches[0].clientX), { passive: true })
      addEventListener('touchend', (e) => {
        if (x0 == null) return
        const dx = e.changedTouches[0].clientX - x0
        if (Math.abs(dx) > 50) dx < 0 ? next() : prev()
        x0 = null
      })
    }
    if (chan && MODE !== 'thumb') {
      const offset = +(Q.get('offset') || 0)
      chan.onmessage = (e) => {
        const m = e.data || {}
        if (m.k === 'go') {
          if (m.cut && m.cut !== cutName) setCut(m.cut)
          let n = m.n
          if (offset) {
            const i = order.findIndex((x) => +x === +m.n)
            n = i >= 0 && order[i + offset] != null ? order[i + offset] : m.n
          }
          go(n, { remote: true, instant: MODE === 'mirror' && offset > 0 })
        } else if (m.k === 'cut') setCut(m.cut)
        else if (m.k === 'hello' && MODE === 'presenter') post({ k: 'go', n: cur, cut: cutName })
        else if (m.k === 'laser' && MODE === 'present' && !root.classList.contains('mx-lasering')) {
          laser.style.display = m.off ? 'none' : 'block'
          laser.style.left = m.x * innerWidth + 'px'
          laser.style.top = m.y * innerHeight + 'px'
        }
      }
    }
    if (MODE === 'presenter') startPresenter()
    watchLive()
    const n = startBeat()
    if (MODE === 'mirror' && Q.get('offset')) {
      const i = order.findIndex((x) => +x === +n)
      go(order[i + +Q.get('offset')] ?? n, { instant: true, remote: true })
    } else if (n != null) go(n, { instant: true, remote: MODE !== 'presenter' })
    if (MODE === 'mirror' || MODE === 'present') post({ k: 'hello' })
    if (MODE === 'present') pokeHud()
    window.mxReady = true
    if (Q.has('record')) record()
  }
  const ready = () => (doc.fonts && doc.fonts.ready ? doc.fonts.ready : Promise.resolve())
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', () => ready().then(boot))
  else ready().then(boot)
})()
