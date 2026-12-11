/* mille-X Stage · edit layer (P10.6.3). Loaded by stage.js in ?mode=edit, inside the editor's canvas iframe.
   The live page runs the talk's scripts; every edit is applied twice: to the live DOM (by id) and to a pristine copy
   of index.html (src), which is what gets saved. Talks to the editor (parent window) with postMessage. */
(() => {
  'use strict'
  const M = window.__mx
  if (!M) return
  const doc = document
  const $ = (s, r = doc) => r.querySelector(s)
  const $$ = (s, r = doc) => [...r.querySelectorAll(s)]
  const world = M.world
  const vp = M.vp
  const toParent = (m) => window.parent.postMessage({ mx: 'stage', ...m }, '*')
  let src = null // the pristine document
  const sel = new Set()
  let interact = false
  let ghosts = true
  let showPath = true
  let editing = null
  let record = false

  // ------------------------------------------------------------------------------------------------ CSS for the edit layer
  const st = doc.createElement('style')
  st.textContent = `
.mx-edit #world *{transition:none!important}
.mx-edit.mx-ghosts #world .mx-off{opacity:.16!important;translate:none!important;scale:none!important;filter:none!important;clip-path:none!important;pointer-events:auto!important;outline:1px dashed rgba(127,160,255,.6);outline-offset:-1px}
.mx-edit.mx-ghosts #world .mx-off[data-fx~=stagger]>*{opacity:1!important;translate:none!important}
.mx-edit.mx-ghosts #world .mx-off[data-fx~=draw] *{stroke-dashoffset:0!important}
.mx-edit #mx-viewport{background:var(--mx-desk,#0a0b0d);background-image:radial-gradient(rgba(255,255,255,.07) 1px,transparent 1px);background-size:24px 24px}
.mx-edit .frame{box-shadow:0 0 0 1px rgba(255,255,255,.08),0 20px 60px rgba(0,0,0,.45)}
#mx-ui{position:fixed;inset:0;pointer-events:none;z-index:100;font:600 11px system-ui,sans-serif}
#mx-ui .box{position:absolute;outline:1.5px solid #4C8DFF;box-sizing:border-box}
#mx-ui .box.multi{outline-style:dashed}
#mx-ui .hov{position:absolute;outline:1px solid rgba(76,141,255,.55)}
#mx-ui .h{position:absolute;width:9px;height:9px;background:#fff;border:1.5px solid #4C8DFF;border-radius:2px;transform:translate(-50%,-50%);pointer-events:auto}
#mx-ui .tag{position:absolute;transform:translateY(-100%);padding:2px 6px;margin-top:-4px;border-radius:4px;background:#4C8DFF;color:#fff;white-space:nowrap}
#mx-ui .tag i{font-style:normal;opacity:.75;margin-left:6px}
#mx-ui .flab{position:absolute;transform:translateY(-100%);padding:3px 2px;color:rgba(255,255,255,.55);white-space:nowrap;pointer-events:auto;cursor:move;font:600 12px system-ui}
#mx-ui .flab:hover{color:#fff}
#mx-ui .flab.on{color:#4C8DFF}
#mx-ui .guide{position:absolute;background:#ff3d7f}
#mx-ui .marq{position:absolute;border:1px solid #4C8DFF;background:rgba(76,141,255,.1)}
#mx-ui .mode{position:absolute;left:10px;bottom:10px;padding:4px 9px;border-radius:6px;background:rgba(20,22,26,.85);color:#bbb;font:12px system-ui}
.mx-edit [contenteditable=true]{outline:2px solid #4C8DFF!important;cursor:text}
.mx-edit.mx-panning,.mx-edit.mx-panning *{cursor:grab!important}
.mx-edit .mx-pathsvg .cam{fill:none}
.mx-edit .mx-pathsvg .cam.cur{fill:none;stroke-width:3px}
`
  doc.head.appendChild(st)
  const root = doc.documentElement
  root.classList.add('mx-ghosts')
  const ui = doc.createElement('div')
  ui.id = 'mx-ui'
  doc.body.appendChild(ui)

  // ------------------------------------------------------------------------------------------------ source document
  const serialize = () => '<!doctype html>\n' + src.documentElement.outerHTML.replace(/\n?<\/body><\/html>$/, '\n</body>\n</html>') + '\n'
  const both = (id) => [doc.getElementById(id), src.getElementById(id)]
  let saveT = 0
  const changed = (why) => {
    clearTimeout(saveT)
    saveT = setTimeout(() => {
      toParent({ type: 'changed', html: serialize(), why })
      model()
    }, 0)
  }
  const uid = (p) => {
    let id
    do id = p + Math.random().toString(36).slice(2, 6)
    while (doc.getElementById(id) || (src && src.getElementById(id)))
    return id
  }

  // ------------------------------------------------------------------------------------------------ geometry
  const scale = () => M.viewSize()[0] / M.cam.w
  const toWorld = (sx, sy) => {
    const r = vp.getBoundingClientRect()
    const [vw, vh] = M.viewSize()
    const s = scale()
    const c = M.cam
    const dx = (sx - r.left - vw / 2) / s
    const dy = (sy - r.top - vh / 2) / s
    const a = (c.r * Math.PI) / 180
    return [c.x + dx * Math.cos(a) - dy * Math.sin(a), c.y + dx * Math.sin(a) + dy * Math.cos(a)]
  }
  const viewRect = () => {
    const [vw, vh] = M.viewSize()
    const c = M.cam
    const h = (c.w * vh) / vw
    return [Math.round(c.x - c.w / 2), Math.round(c.y - h / 2), Math.round(c.w), Math.round(h)]
  }
  const isUi = (el) => el.closest && el.closest('.mx-ui,#mx-ui,.mx-pathsvg')
  /** What a click on `t` selects: the nearest .el/.frame with an id, or an id'd child of a frame or of the world. */
  const pickable = (t) => {
    let e = t
    while (e && e !== world && e !== doc.body) {
      if (e.id && !isUi(e) && (e.classList.contains('el') || e.classList.contains('frame') || e.parentElement === world || (e.parentElement && e.parentElement.classList.contains('frame')))) return e
      e = e.parentElement
    }
    return null
  }
  const box = (el) => el.getBoundingClientRect()
  const pos = (el) => [parseFloat(el.style.left) || el.offsetLeft, parseFloat(el.style.top) || el.offsetTop, el.offsetWidth, el.offsetHeight]

  // ------------------------------------------------------------------------------------------------ overlay
  let hover = null
  let guides = []
  let marq = null
  const draw = () => {
    let h = ''
    for (const f of $$('.frame', world)) {
      const r = box(f)
      if (r.width < 30) continue
      h += `<div class="flab${sel.has(f) ? ' on' : ''}" data-id="${f.id}" style="left:${r.left}px;top:${r.top}px">${esc(f.dataset.label || f.id)}</div>`
    }
    if (hover && !sel.has(hover)) {
      const r = box(hover)
      h += `<div class="hov" style="left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px"></div>`
    }
    for (const el of sel) {
      if (!el.isConnected) continue
      const r = box(el)
      h += `<div class="box${sel.size > 1 ? ' multi' : ''}" style="left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px"></div>`
      if (sel.size === 1 && editing !== el) {
        const life = el.dataset.in || el.dataset.out ? `<i>${el.dataset.in ?? '…'} → ${el.dataset.out ?? '…'}</i>` : ''
        h += `<div class="tag" style="left:${r.left}px;top:${r.top}px">${esc(el.id)}${life}</div>`
        for (const [k, x, y] of [['nw', 0, 0], ['n', 0.5, 0], ['ne', 1, 0], ['e', 1, 0.5], ['se', 1, 1], ['s', 0.5, 1], ['sw', 0, 1], ['w', 0, 0.5]])
          h += `<div class="h" data-h="${k}" style="left:${r.left + r.width * x}px;top:${r.top + r.height * y}px;cursor:${{ nw: 'nwse', se: 'nwse', ne: 'nesw', sw: 'nesw', n: 'ns', s: 'ns', e: 'ew', w: 'ew' }[k]}-resize"></div>`
      }
    }
    for (const g of guides) h += g.v ? `<div class="guide" style="left:${g.at}px;top:${g.a}px;width:1px;height:${g.b - g.a}px"></div>` : `<div class="guide" style="top:${g.at}px;left:${g.a}px;height:1px;width:${g.b - g.a}px"></div>`
    if (marq) h += `<div class="marq" style="left:${Math.min(marq[0], marq[2])}px;top:${Math.min(marq[1], marq[3])}px;width:${Math.abs(marq[2] - marq[0])}px;height:${Math.abs(marq[3] - marq[1])}px"></div>`
    if (interact) h += `<div class="mode">Interact: clicks go to the talk · I to edit again</div>`
    ui.innerHTML = h
  }
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
  const redrawPath = () => {
    const svg = M.drawPath()
    svg.style.display = showPath ? '' : 'none'
  }

  // ------------------------------------------------------------------------------------------------ model for the editor's panels
  const label = (el) => el.dataset.label || el.getAttribute('aria-label') || (el.innerText || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 48) || el.id
  const model = () => {
    const frames = $$('.frame', world).map((f) => ({ id: f.id, label: f.dataset.label || f.id, rect: M.rectOf(f) }))
    const els = $$('[id]', world)
      .filter((e) => !isUi(e) && e.id && (e.classList.contains('el') || e.dataset.in || e.dataset.out || e.parentElement === world || (e.parentElement && e.parentElement.classList.contains('frame'))) && !e.classList.contains('frame'))
      .map((e) => {
        const f = e.closest('.frame')
        return { id: e.id, label: label(e), tag: e.tagName.toLowerCase(), frame: f ? f.id : null, in: e.dataset.in ?? null, out: e.dataset.out ?? null, fx: e.dataset.fx ?? '', morph: e.dataset.morph ?? '', lod: e.dataset.lod ?? '', go: e.dataset.go ?? '', rect: M.rectOf(e), cls: [...e.classList].filter((c) => !c.startsWith('mx-')).join(' '), style: (src.getElementById(e.id) || e).getAttribute('style') || '', text: e.childElementCount === 0 }
      })
    const theme = {}
    const t = src.getElementById('mx-theme')
    if (t) {
      const m = /:root\s*\{([^}]*)\}/.exec(t.textContent)
      if (m) for (const part of m[1].split(';')) {
        const i = part.indexOf(':')
        if (i > 0 && part.trim().startsWith('--')) theme[part.slice(0, i).trim()] = part.slice(i + 1).trim()
      }
    }
    const selected = [...sel].filter((e) => e.isConnected).map((e) => e.id)
    let problems = []
    try {
      problems = M.lint ? M.lint() : []
    } catch (e) {
      problems = [{ level: 'error', msg: 'doctor failed: ' + e }]
    }
    toParent({ type: 'model', path: M.P, frames, els, sel: selected, beat: M.cur, view: viewRect(), theme, title: src.title, interact, ghosts, showPath, problems })
  }

  // ------------------------------------------------------------------------------------------------ camera: pan / zoom (Figma conventions)
  const saveCam = () => {
    try {
      sessionStorage.setItem('mx-edit-cam:' + location.pathname, JSON.stringify(M.cam))
    } catch {
      /* private */
    }
  }
  const zoomAt = (sx, sy, k) => {
    const [wx, wy] = toWorld(sx, sy)
    const c = M.cam
    const nw = Math.max(40, Math.min(400000, c.w / k))
    const f = nw / c.w
    M.applyCam({ x: wx + (c.x - wx) * f, y: wy + (c.y - wy) * f, w: nw, r: c.r })
    afterCam()
  }
  const panBy = (dx, dy) => {
    const s = scale()
    const c = M.cam
    const a = (c.r * Math.PI) / 180
    const wx = dx / s
    const wy = dy / s
    M.applyCam({ ...c, x: c.x - (wx * Math.cos(a) - wy * Math.sin(a)), y: c.y - (wx * Math.sin(a) + wy * Math.cos(a)) })
    afterCam()
  }
  let camT = 0
  const afterCam = () => {
    draw()
    clearTimeout(camT)
    camT = setTimeout(() => {
      saveCam()
      toParent({ type: 'view', view: viewRect(), zoom: scale() })
    }, 120)
  }
  addEventListener(
    'wheel',
    (e) => {
      if (interact && !e.ctrlKey) return
      e.preventDefault()
      if (e.ctrlKey || e.metaKey) zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0022)))
      else panBy(-e.deltaX, -e.deltaY)
    },
    { passive: false }
  )

  // ------------------------------------------------------------------------------------------------ pointer: select, move, resize, marquee
  let space = false
  let drag = null
  const snapLines = (moving) => {
    // candidate lines (screen px) from siblings and the parent frame
    const xs = []
    const ys = []
    const parents = new Set([...moving].map((e) => e.parentElement))
    for (const p of parents) {
      if (p && p !== world) {
        const r = box(p)
        xs.push(r.left, r.left + r.width / 2, r.right)
        ys.push(r.top, r.top + r.height / 2, r.bottom)
      }
      for (const c of p ? p.children : []) {
        if (moving.has(c) || isUi(c) || !c.id || c.classList.contains('mx-off')) continue
        const r = box(c)
        if (!r.width) continue
        xs.push(r.left, r.left + r.width / 2, r.right)
        ys.push(r.top, r.top + r.height / 2, r.bottom)
      }
    }
    return { xs, ys }
  }
  const snap = (r, lines) => {
    // r: screen rect {left, top, width, height}; returns [dx, dy] in screen px and guides
    let bx = null
    let by = null
    for (const x of [r.left, r.left + r.width / 2, r.left + r.width])
      for (const l of lines.xs) if (Math.abs(l - x) < 6 && (bx == null || Math.abs(l - x) < Math.abs(bx.d))) bx = { d: l - x, at: l }
    for (const y of [r.top, r.top + r.height / 2, r.top + r.height])
      for (const l of lines.ys) if (Math.abs(l - y) < 6 && (by == null || Math.abs(l - y) < Math.abs(by.d))) by = { d: l - y, at: l }
    guides = []
    if (bx) guides.push({ v: true, at: bx.at, a: 0, b: innerHeight })
    if (by) guides.push({ v: false, at: by.at, a: 0, b: innerWidth })
    return [bx ? bx.d : 0, by ? by.d : 0]
  }
  const select = (els, add) => {
    if (!add) sel.clear()
    for (const e of els) {
      if (add && sel.has(e)) sel.delete(e)
      else sel.add(e)
    }
    draw()
    model()
  }
  addEventListener(
    'pointerdown',
    (e) => {
      if (editing && editing.contains(e.target)) return
      if (editing) stopEditing()
      if (e.button === 1 || space) {
        drag = { kind: 'pan', x: e.clientX, y: e.clientY }
        root.classList.add('mx-panning')
        e.preventDefault()
        return
      }
      if (interact || e.button !== 0) return
      const h = e.target.closest && e.target.closest('#mx-ui .h')
      if (h) {
        const el = [...sel][0]
        drag = { kind: 'resize', h: h.dataset.h, el, x: e.clientX, y: e.clientY, start: pos(el), ratio: e.shiftKey }
        e.preventDefault()
        return
      }
      const lab = e.target.closest && e.target.closest('#mx-ui .flab')
      const cam = e.target.closest && e.target.closest('.mx-pathsvg .cam')
      let el = lab ? doc.getElementById(lab.dataset.id) : pickable(e.target)
      if (cam && !el) {
        toParent({ type: 'beatClick', n: cam.dataset.n })
        e.preventDefault()
        return
      }
      if (el && el.classList.contains('frame') && !lab && !sel.has(el)) el = null // empty frame area: marquee
      if (!el) {
        if (!e.shiftKey) sel.clear()
        drag = { kind: 'marq', x: e.clientX, y: e.clientY, add: e.shiftKey }
        marq = [e.clientX, e.clientY, e.clientX, e.clientY]
        draw()
        e.preventDefault()
        return
      }
      if (e.shiftKey) select([el], true)
      else if (!sel.has(el)) select([el])
      if (e.altKey) {
        // Alt-drag duplicates (Figma)
        const copies = duplicate([...sel], 0)
        select(copies)
      }
      const moving = new Set(sel)
      drag = { kind: 'move', x: e.clientX, y: e.clientY, els: [...moving].map((m) => ({ el: m, start: pos(m) })), lines: snapLines(moving), moved: false, union: unionBox(moving) }
      e.preventDefault()
    },
    true
  )
  const unionBox = (set) => {
    let l = Infinity
    let t = Infinity
    let r = -Infinity
    let b = -Infinity
    for (const e of set) {
      const q = box(e)
      l = Math.min(l, q.left)
      t = Math.min(t, q.top)
      r = Math.max(r, q.right)
      b = Math.max(b, q.bottom)
    }
    return { left: l, top: t, width: r - l, height: b - t }
  }
  addEventListener('pointermove', (e) => {
    if (!drag) {
      if (interact) return
      const h = pickable(e.target)
      if (h !== hover) {
        hover = h
        draw()
      }
      return
    }
    const s = scale()
    if (drag.kind === 'pan') {
      panBy(e.clientX - drag.x, e.clientY - drag.y)
      drag.x = e.clientX
      drag.y = e.clientY
    } else if (drag.kind === 'marq') {
      marq[2] = e.clientX
      marq[3] = e.clientY
      draw()
    } else if (drag.kind === 'move') {
      let dx = e.clientX - drag.x
      let dy = e.clientY - drag.y
      if (!drag.moved && Math.hypot(dx, dy) < 3) return
      drag.moved = true
      if (e.shiftKey) Math.abs(dx) > Math.abs(dy) ? (dy = 0) : (dx = 0)
      const u = drag.union
      const [sx, sy] = e.ctrlKey ? [0, 0] : snap({ left: u.left + dx, top: u.top + dy, width: u.width, height: u.height }, drag.lines)
      if (e.ctrlKey) guides = []
      for (const m of drag.els) {
        m.el.style.left = Math.round(m.start[0] + (dx + sx) / s) + 'px'
        m.el.style.top = Math.round(m.start[1] + (dy + sy) / s) + 'px'
      }
      draw()
    } else if (drag.kind === 'resize') {
      const [x, y, w, h] = drag.start
      const dx = (e.clientX - drag.x) / s
      const dy = (e.clientY - drag.y) / s
      let nx = x
      let ny = y
      let nw = w
      let nh = h
      if (drag.h.includes('e')) nw = w + dx
      if (drag.h.includes('s')) nh = h + dy
      if (drag.h.includes('w')) {
        nw = w - dx
        nx = x + dx
      }
      if (drag.h.includes('n')) {
        nh = h - dy
        ny = y + dy
      }
      if (e.shiftKey && drag.h.length === 2) {
        const k = Math.max(nw / w, nh / h)
        nw = w * k
        nh = h * k
        if (drag.h.includes('w')) nx = x + w - nw
        if (drag.h.includes('n')) ny = y + h - nh
      }
      const el = drag.el
      el.style.left = Math.round(nx) + 'px'
      el.style.top = Math.round(ny) + 'px'
      el.style.width = Math.max(8, Math.round(nw)) + 'px'
      el.style.height = Math.max(8, Math.round(nh)) + 'px'
      draw()
    }
  })
  addEventListener('pointerup', () => {
    if (!drag) return
    const d = drag
    drag = null
    guides = []
    root.classList.remove('mx-panning')
    if (d.kind === 'marq') {
      const r = { l: Math.min(marq[0], marq[2]), t: Math.min(marq[1], marq[3]), r: Math.max(marq[0], marq[2]), b: Math.max(marq[1], marq[3]) }
      marq = null
      if (r.r - r.l > 4 || r.b - r.t > 4) {
        const hit = $$('[id]', world).filter((el) => {
          if (isUi(el) || el.classList.contains('frame') || pickable(el) !== el) return false
          const q = box(el)
          return q.left < r.r && q.right > r.l && q.top < r.b && q.bottom > r.t && q.width > 0
        })
        select(hit, d.add)
      } else {
        // a click on an empty frame area selects the frame (second click), else nothing
        draw()
        model()
      }
      return
    }
    if (d.kind === 'move' && d.moved) {
      if (record && M.cur != null) for (const m of d.els) keyframe(m.el.id, { left: m.el.style.left, top: m.el.style.top })
      else {
        for (const m of d.els) setStyle(m.el.id, { left: m.el.style.left, top: m.el.style.top }, true)
        changed('move')
      }
    } else if (d.kind === 'resize') {
      const el = d.el
      const props = { left: el.style.left, top: el.style.top, width: el.style.width, height: el.style.height }
      if (record && M.cur != null) keyframe(el.id, props)
      else {
        setStyle(el.id, props, true)
        changed('resize')
      }
    }
    draw()
  })
  addEventListener('dblclick', (e) => {
    if (interact) return
    const lab = e.target.closest && e.target.closest('#mx-ui .flab')
    if (lab) return toParent({ type: 'fitFrame', id: lab.dataset.id })
    const el = pickable(e.target)
    if (!el) return
    if (el.classList.contains('frame')) {
      flyTo(el.id)
      return
    }
    // edit text in place: the innermost text-bearing element inside the picked one
    startEditing(el)
  })
  const startEditing = (el) => {
    if (el.querySelector('svg,canvas,iframe,video,script')) return toParent({ type: 'toast', text: 'This element is live (SVG/canvas/code): edit it in the source or ask Claude' })
    editing = el
    el.contentEditable = 'true'
    el.focus()
    const r = doc.createRange()
    r.selectNodeContents(el)
    const s = getSelection()
    s.removeAllRanges()
    s.addRange(r)
    draw()
    toParent({ type: 'editing', on: true })
  }
  const stopEditing = () => {
    const el = editing
    if (!el) return
    editing = null
    el.removeAttribute('contenteditable')
    const [, s] = both(el.id)
    if (s && s.innerHTML !== el.innerHTML) {
      s.innerHTML = el.innerHTML
      changed('text')
    }
    draw()
    toParent({ type: 'editing', on: false })
  }

  // ------------------------------------------------------------------------------------------------ edits (live + src)
  /** Record mode: the change belongs to the current beat (held from it on), not to the base layout. */
  const keyframe = (id, props) => toParent({ type: 'keyframe', n: M.cur, id, props })
  function setStyle(id, props, quiet) {
    const [l, s] = both(id)
    for (const [k, v] of Object.entries(props)) {
      for (const e of [l, s]) {
        if (!e) continue
        if (v == null || v === '') e.style.removeProperty(k)
        else e.style.setProperty(k, v)
      }
    }
    if (l && s && M.rebase) M.rebase(l, s)
    if (!quiet) changed('style')
  }
  const setAttr = (id, name, value) => {
    for (const e of both(id)) {
      if (!e) continue
      if (value == null || value === '') e.removeAttribute(name)
      else e.setAttribute(name, value)
    }
    if (name === 'class' && M.rebase) {
      const [l, s] = both(id)
      if (l && s) M.rebase(l, s)
    }
    if (name === 'data-in' || name === 'data-out' || name === 'class') {
      if (M.cur != null) M.applyState(M.cur, true)
    }
    changed('attr')
  }
  const setPath = (p) => {
    const json = JSON.stringify(p, null, 1)
      .replace(/\n\s+(?=[\]}"0-9-])/g, (m) => (m.includes('"n"') ? m : m))
    for (const d of [doc, src]) {
      let s = d.getElementById('mx-path')
      if (!s) {
        s = d.createElement('script')
        s.type = 'application/json'
        s.id = 'mx-path'
        d.body.appendChild(s)
      }
      s.textContent = '\n' + prettyPath(p) + '\n'
    }
    void json
    M.setPath(p)
    redrawPath()
    changed('path')
  }
  /** One beat per line: readable diffs, easy for Claude to edit. */
  const prettyPath = (p) => {
    const { beats = [], cuts = {}, ...rest } = p
    const head = Object.entries(rest).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`)
    const bs = beats.map((b) => '    ' + JSON.stringify(b))
    const cs = Object.entries(cuts).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)}`)
    return `{\n${head.map((h) => h + ',\n').join('')}  "beats": [\n${bs.join(',\n')}\n  ],\n  "cuts": {\n${cs.join(',\n')}\n  }\n}`
  }
  const containerAt = (wx, wy) => {
    const fs = $$('.frame', world).reverse()
    for (const f of fs) {
      const [x, y, w, h] = M.rectOf(f)
      if (wx >= x && wx <= x + w && wy >= y && wy <= y + h) return f
    }
    return null
  }
  /** Add HTML (one element) at world point [wx, wy] (centre), inside the frame there if any. */
  const addHtml = (html, wx, wy, opts = {}) => {
    const tpl = doc.createElement('template')
    tpl.innerHTML = html.trim()
    const el = tpl.content.firstElementChild
    if (!el) return null
    if (!el.id) el.id = uid(opts.prefix || 'e-')
    if (!el.classList.contains('frame') && !el.classList.contains('el')) el.classList.add('el')
    const parent = opts.parent ? doc.getElementById(opts.parent) : el.classList.contains('frame') ? null : containerAt(wx, wy)
    const w = parseFloat(el.style.width) || opts.w || 600
    const h = parseFloat(el.style.height) || opts.h || 160
    const [px, py] = parent ? M.rectOf(parent) : [0, 0]
    if (!el.style.left) el.style.left = Math.round(wx - px - w / 2) + 'px'
    if (!el.style.top) el.style.top = Math.round(wy - py - h / 2) + 'px'
    if (!el.style.width) el.style.width = Math.round(w) + 'px'
    if (!el.style.height && opts.h) el.style.height = Math.round(h) + 'px'
    const live = el.cloneNode(true)
    ;(parent || world).appendChild(live)
    const sp = parent ? src.getElementById(parent.id) : src.getElementById('world')
    sp.appendChild(src.importNode(el, true))
    sp.appendChild(src.createTextNode('\n'))
    if (M.cur != null) M.applyState(M.cur, true)
    changed('add')
    return live
  }
  function duplicate(els, off = 40) {
    const out = []
    for (const el of els) {
      const s = src.getElementById(el.id)
      if (!s) continue
      const c = s.cloneNode(true)
      const map = {}
      for (const n of [c, ...c.querySelectorAll('[id]')]) {
        const nid = uid(n.id.replace(/-[0-9a-z]{4}$/, '') + '-')
        map[n.id] = nid
        n.id = nid
      }
      if (off) {
        c.style.left = (parseFloat(c.style.left) || 0) + off + 'px'
        c.style.top = (parseFloat(c.style.top) || 0) + off + 'px'
      }
      s.after(c)
      const live = doc.importNode(c, true)
      el.after(live)
      out.push(live)
    }
    if (M.cur != null) M.applyState(M.cur, true)
    changed('duplicate')
    return out
  }
  const remove = (ids) => {
    for (const id of ids) for (const e of both(id)) if (e) e.remove()
    sel.clear()
    // beats that pointed at a removed element fall back to their frame
    changed('remove')
    draw()
  }
  const zorder = (id, dir) => {
    for (const e of both(id)) {
      if (!e) continue
      const p = e.parentElement
      if (dir === 'front') p.appendChild(e)
      else p.insertBefore(e, p.firstElementChild)
    }
    changed('order')
  }
  const themeVar = (name, value) => {
    for (const d of [doc, src]) {
      const t = d.getElementById('mx-theme')
      if (!t) continue
      const re = new RegExp('(' + name.replace(/[-]/g, '\\-') + '\\s*:)([^;}]*)')
      if (re.test(t.textContent)) t.textContent = t.textContent.replace(re, `$1${value}`)
      else t.textContent = t.textContent.replace(/:root\s*\{/, `:root{${name}:${value};`)
    }
    changed('theme')
  }
  const flyTo = (view, pad) => {
    const c = M.camFor(view, pad)
    M.fly(c, 'glide', 650).then(() => afterCam())
  }

  // ------------------------------------------------------------------------------------------------ keys
  addEventListener('keydown', (e) => {
    if (editing) {
      if (e.key === 'Escape') {
        e.preventDefault()
        stopEditing()
      }
      return
    }
    if (e.target.closest && e.target.closest('input,textarea,select,[data-keys]') && interact) return
    const k = e.key
    if (k === ' ' && !space) {
      space = true
      root.classList.add('mx-panning')
      e.preventDefault()
      return
    }
    const mod = e.ctrlKey || e.metaKey
    const ids = [...sel].map((x) => x.id)
    if (!mod && (k === 'Delete' || k === 'Backspace') && ids.length) remove(ids)
    else if (mod && k.toLowerCase() === 'd' && ids.length) select(duplicate([...sel]))
    else if (!mod && k.startsWith('Arrow') && ids.length) {
      const d = e.shiftKey ? 10 : 1
      for (const el of sel) {
        const [x, y] = pos(el)
        el.style.left = x + (k === 'ArrowLeft' ? -d : k === 'ArrowRight' ? d : 0) + 'px'
        el.style.top = y + (k === 'ArrowUp' ? -d : k === 'ArrowDown' ? d : 0) + 'px'
        if (record && M.cur != null) keyframe(el.id, { left: el.style.left, top: el.style.top })
        else setStyle(el.id, { left: el.style.left, top: el.style.top }, true)
      }
      if (!record) changed('nudge')
      draw()
    } else if (!mod && k === 'Escape') {
      sel.clear()
      draw()
      model()
    } else if (!mod && k === 'Enter' && ids.length === 1) startEditing(sel.values().next().value)
    else if (!mod && (k === 'i' || k === 'I')) {
      interact = !interact
      draw()
      model()
    } else if (!mod && (k === 'g' || k === 'G')) {
      ghosts = !ghosts
      root.classList.toggle('mx-ghosts', ghosts)
      model()
    } else if (!mod && (k === 'p' || k === 'P')) {
      showPath = !showPath
      redrawPath()
      model()
    } else if (!mod && (k === '1' && e.shiftKey || k === '!')) flyTo('all', 0.05)
    else if (!mod && (k === '2' && e.shiftKey || k === '@') && ids.length) flyTo(ids[0])
    else if (!mod && k === '0') zoomAt(innerWidth / 2, innerHeight / 2, M.cam.w / (M.viewSize()[0]))
    else if (!mod && (k === '+' || k === '=')) zoomAt(innerWidth / 2, innerHeight / 2, 1.25)
    else if (!mod && (k === '-' || k === '_')) zoomAt(innerWidth / 2, innerHeight / 2, 0.8)
    else if (mod && k.toLowerCase() === 'a') select($$('[id]', world).filter((el) => pickable(el) === el && !el.classList.contains('frame') && (!sel.size || el.parentElement === [...sel][0].parentElement)))
    else {
      // everything else goes to the editor (undo, palette, beat keys…)
      toParent({ type: 'key', key: k, code: e.code, ctrl: mod, shift: e.shiftKey, alt: e.altKey })
      if (mod || ['Tab', 'F5', 'PageDown', 'PageUp'].includes(k)) e.preventDefault()
      return
    }
    e.preventDefault()
  })
  addEventListener('keyup', (e) => {
    if (e.key === ' ') {
      space = false
      root.classList.remove('mx-panning')
    }
  })
  // paste: text → a text box at the centre of the view; images go to the editor (it saves them into assets)
  addEventListener('paste', (e) => {
    if (editing || interact) return
    const items = [...(e.clipboardData ? e.clipboardData.items : [])]
    const img = items.find((i) => i.type.startsWith('image/'))
    const c = M.cam
    if (img) {
      const f = img.getAsFile()
      f.arrayBuffer().then((b) => toParent({ type: 'image', bytes: new Uint8Array(b), ext: img.type.split('/')[1], at: [c.x, c.y] }))
    } else {
      const t = e.clipboardData.getData('text/plain')
      if (t) {
        const el = addHtml(`<div class="el text" style="font-size:44px">${esc(t).replace(/\n/g, '<br>')}</div>`, c.x, c.y, { w: 900 })
        if (el) select([el])
      }
    }
    e.preventDefault()
  })
  // A press on an image moves it; the browser's own image (or link) drag would start too, and its drop came back in as
  // a copy. Selected text in an element being edited still drags.
  addEventListener('dragstart', (e) => {
    const el = e.target instanceof Element ? e.target : e.target && e.target.parentElement
    if (!(el && el.closest('[contenteditable="true"]'))) e.preventDefault()
  })
  addEventListener('dragover', (e) => {
    e.preventDefault()
  })
  addEventListener('drop', (e) => {
    e.preventDefault()
    const at = toWorld(e.clientX, e.clientY)
    const uri = e.dataTransfer.getData('text/uri-list') || ''
    const shelf = e.dataTransfer.getData('application/x-millex-clip') || ''
    const files = [...e.dataTransfer.files]
    if (files.length) {
      for (const f of files) f.arrayBuffer().then((b) => toParent({ type: 'image', bytes: new Uint8Array(b), ext: (f.name.split('.').pop() || 'png').toLowerCase(), name: f.name, at }))
    } else if (uri) toParent({ type: 'uri', uri: uri.split(/\r?\n/)[0], at })
    else if (shelf) toParent({ type: 'clip', data: shelf, at })
    else {
      const t = e.dataTransfer.getData('text/plain')
      if (t) select([addHtml(`<div class="el text" style="font-size:44px">${esc(t)}</div>`, at[0], at[1], { w: 900 })])
    }
  })

  // ------------------------------------------------------------------------------------------------ ops from the editor
  addEventListener('message', (e) => {
    const m = e.data
    if (!m || m.mx !== 'op') return
    switch (m.op) {
      case 'goto':
        stopEditing()
        M.go(String(m.n), { instant: !!m.instant })
        if (m.keepCam) M.applyCam(M.cam)
        setTimeout(() => {
          redrawPath()
          afterCam()
          model()
        }, m.instant ? 0 : 1000)
        redrawPath()
        break
      case 'scrub':
        M.scrub(m.pos)
        draw()
        break
      case 'select':
        select(m.ids.map((id) => doc.getElementById(id)).filter(Boolean))
        if (m.fly && m.ids[0]) flyTo(m.ids[0])
        break
      case 'fly':
        flyTo(m.view, m.pad)
        break
      case 'path':
        setPath(m.path)
        if (M.cur != null && M.beatOf(M.cur)) M.applyState(M.cur, true)
        break
      case 'attr':
        setAttr(m.id, m.name, m.value)
        draw()
        break
      case 'style':
        if (m.record && M.cur != null) {
          const el = doc.getElementById(m.id)
          if (el) for (const [k, v] of Object.entries(m.props)) v == null || v === '' ? el.style.removeProperty(k) : el.style.setProperty(k, v)
          keyframe(m.id, m.props)
        } else setStyle(m.id, m.props)
        draw()
        break
      case 'html': {
        const [l, s] = both(m.id)
        if (l) l.innerHTML = m.html
        if (s) s.innerHTML = m.html
        changed('html')
        break
      }
      case 'add': {
        const c = M.cam
        const at = m.at || [c.x, c.y]
        const el = addHtml(m.html, at[0], at[1], m)
        if (el) select([el])
        if (el && m.edit) startEditing(el)
        break
      }
      case 'frame': {
        // a new frame to the right of the selected/last frame, the size of the talk's screen
        const fs = $$('.frame', world)
        const ref = [...sel].find((e) => e.classList.contains('frame')) || fs[fs.length - 1]
        const [x, y, w, h] = ref ? M.rectOf(ref) : [0, 0, 1920, 1080]
        const id = uid('f-')
        const html = `<section class="frame" id="${id}" data-label="${esc(m.label || 'New frame')}" style="left:${x + w + 240}px;top:${y}px;width:${m.w || 1920}px;height:${m.h || 1080}px"></section>`
        const el = addHtml(html, 0, 0, {})
        if (el) {
          select([el])
          flyTo(el.id)
          toParent({ type: 'frameAdded', id: el.id })
        }
        break
      }
      case 'remove':
        remove(m.ids)
        break
      case 'dup':
        select(duplicate(m.ids.map((id) => doc.getElementById(id)).filter(Boolean)))
        break
      case 'order':
        zorder(m.id, m.dir)
        break
      case 'theme':
        themeVar(m.name, m.value)
        break
      case 'title':
        src.title = m.title
        doc.title = m.title
        changed('title')
        break
      case 'toggle':
        if (m.what === 'interact') interact = m.on ?? !interact
        if (m.what === 'ghosts') root.classList.toggle('mx-ghosts', (ghosts = m.on ?? !ghosts))
        if (m.what === 'record') record = !!m.on
        if (m.what === 'path') {
          showPath = m.on ?? !showPath
          redrawPath()
        }
        draw()
        model()
        break
      case 'zoom':
        if (m.fit) flyTo('all', 0.05)
        else zoomAt(innerWidth / 2, innerHeight / 2, m.k)
        break
      case 'edit':
        if (m.id) startEditing(doc.getElementById(m.id))
        break
      case 'model':
        model()
        break
    }
  })

  // ------------------------------------------------------------------------------------------------ start
  addEventListener('resize', () => {
    M.applyCam(M.cam)
    draw()
  })
  const sized = () =>
    new Promise((ok) => {
      const t0 = performance.now()
      const check = () => (vp.clientWidth > 20 && vp.clientHeight > 20) || performance.now() - t0 > 3000 ? ok() : requestAnimationFrame(check)
      check()
    })
  let lastSize = ''
  new ResizeObserver(() => {
    const k = vp.clientWidth + 'x' + vp.clientHeight
    if (k === lastSize) return
    lastSize = k
    M.applyCam(M.cam)
    draw()
    afterCam()
  }).observe(vp)
  Promise.all([fetch(location.pathname, { cache: 'no-store' }).then((r) => r.text()), sized()])
    .then(([html]) => {
      src = new DOMParser().parseFromString(html, 'text/html')
      M.baseOf = (el) => (el.id ? src.getElementById(el.id) : null)
      const q = new URLSearchParams(location.search)
      const n = q.get('beat') || (M.order[0] ?? null)
      if (n != null && M.beatOf(n)) M.go(String(M.beatOf(n).n), { instant: true })
      let cam = null
      try {
        cam = JSON.parse(sessionStorage.getItem('mx-edit-cam:' + location.pathname) || 'null')
      } catch {
        /* none */
      }
      if (cam && cam.w) M.applyCam(cam)
      else if (n == null) M.applyCam(M.camFor('all', 0.05))
      redrawPath()
      draw()
      model()
      toParent({ type: 'ready', view: viewRect() })
      toParent({ type: 'view', view: viewRect(), zoom: scale() })
    })
})()
