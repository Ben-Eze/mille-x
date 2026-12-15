// D1.3 · Fine Pencil (an experiment, off by default). iPad Safari hands over the Pencil's position in whole CSS
// pixels (one point, ~0.18 mm), coarser than the Pencil itself. With this on, while the Reader is open, the page is
// laid out at half scale (one CSS pixel = half a point) and the app drawn at double size inside it, so the same
// whole-pixel rounding is twice as fine.
//
// Only the Reader (enterFine / leaveFine, from its mount): the other screens stay as they are. The app is doubled
// with CSS zoom, not a transform: zoom lays it out at double size, so text, canvases and scrolling areas are drawn at
// full resolution (a scaled transform made Safari draw them at half resolution and magnify them: blurry, laggy and
// heavy on memory). Under zoom, element sizes, rects and scroll offsets already come in the app's own units; what
// doesn't is the viewport's: pointer and touch positions, the window's size and hit-testing by point. A shim keeps
// those in the usual units while it's on (and a probe adds rects too, should an engine report them zoomed).
//
// Safari also zooms a line width set on an outer <svg> (stroke-width="1.8", as the icons have it) twice: the <svg> is
// the zoomed box, so the width is zoomed there, and the shapes inside inherit it and are drawn zoomed again. Every
// icon came out twice as thick. A plain number in the <svg>'s style is zoomed once, so while it's on each outer
// <svg>'s stroke-width is mirrored there (only where a probe finds the double width).

import { reportError } from './state'

const KEY = 'millex.finePen'
/** layout pixels per app pixel while it's on */
const K = 2

export function fineOn(): boolean {
  try {
    return localStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}

/** Turn it on or off (the Reader applies it as it opens, so it reloads to start clean). */
export function setFine(on: boolean): void {
  try {
    localStorage.setItem(KEY, on ? '1' : '0')
  } catch {
    return
  }
  location.reload()
}

type Undo = () => void
let undo: Undo[] = []
let active = false
let metaBefore: string | null = null

/** Divide a getter's value by K (on whichever prototype holds it); returns how to put it back. */
function scaleGetter(proto: object | undefined, name: string): void {
  if (!proto) return
  const d = Object.getOwnPropertyDescriptor(proto, name)
  if (!d?.get) return
  const get = d.get
  Object.defineProperty(proto, name, { ...d, get(this: unknown) { return (get.call(this) as number) / K } })
  undo.push(() => Object.defineProperty(proto, name, d))
}

function patch<T extends object, N extends keyof T>(obj: T, name: N, value: T[N]): void {
  const before = obj[name]
  obj[name] = value
  undo.push(() => void (obj[name] = before))
}

const scaleRect = (r: DOMRect): DOMRect => new DOMRect(r.x / K, r.y / K, r.width / K, r.height / K)

/** Does this engine report rects inside a zoomed element in its own units (WebKit and Chromium do), or zoomed? */
function rectsZoomed(): boolean {
  const p = document.createElement('div')
  p.style.cssText = `position:fixed;left:0;top:0;width:100px;height:10px;zoom:${K};visibility:hidden;pointer-events:none`
  document.body.appendChild(p)
  const w = p.getBoundingClientRect().width
  p.remove()
  return w > 150
}

/** Does this engine draw an outer <svg>'s stroke-width zoomed twice (WebKit)? Asks the drawn line itself. */
function strokesZoomedTwice(): boolean {
  const p = document.createElement('div')
  p.style.cssText = `position:fixed;left:0;top:0;zoom:${K};visibility:hidden;pointer-events:none`
  p.innerHTML = '<svg width="20" height="10" viewBox="0 0 20 10" fill="none" stroke="#000" stroke-width="2"><path d="M0 5H20"/></svg>'
  document.body.appendChild(p)
  const svg = p.firstElementChild as SVGSVGElement
  const pt = svg.createSVGPoint()
  pt.x = 10
  pt.y = 6.6 // outside a 2-wide line, inside a 4-wide one
  const twice = (svg.firstElementChild as SVGPathElement).isPointInStroke(pt)
  p.remove()
  return twice
}

/** While it's on: each outer <svg>'s stroke-width attribute also as a plain number in its style (which wins, and is
 *  zoomed once). A width the app set in the style itself is left alone; shapes inside an <svg> aren't affected. */
function mirrorStrokes(root: HTMLElement): void {
  const ours = new WeakMap<Element, string>()
  const mine = new Set<SVGSVGElement>()
  const fix = (el: Element): void => {
    if (!(el instanceof SVGSVGElement) || el.ownerSVGElement) return
    const v = el.getAttribute('stroke-width')
    const st = el.style
    if (st.strokeWidth && ours.get(el) !== st.strokeWidth) return
    if (v === null || !/^\s*[\d.]+(px)?\s*$/.test(v)) {
      if (ours.has(el)) st.removeProperty('stroke-width')
      ours.delete(el)
      return
    }
    st.strokeWidth = String(parseFloat(v))
    ours.set(el, st.strokeWidth)
    mine.add(el)
  }
  const scan = (n: Node): void => {
    if (!(n instanceof Element)) return
    fix(n)
    for (const e of n.querySelectorAll('svg[stroke-width]')) fix(e)
  }
  scan(root)
  const mo = new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'attributes') fix(m.target as Element)
      else m.addedNodes.forEach(scan)
    }
  })
  mo.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['stroke-width'] })
  undo.push(() => {
    mo.disconnect()
    for (const el of mine) if (ours.get(el) === el.style.strokeWidth) el.style.removeProperty('stroke-width')
    mine.clear()
  })
}

function setViewport(content: string): void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]')
  if (meta) meta.content = content
}

/** Text against the layout, in the app's units (the same in both modes unless the engine resizes text itself): for the
 *  laptop's log, to find out why text read smaller on the iPad with it on. */
function textMeasure(): string {
  const root = document.getElementById('root')
  if (!root) return '?'
  const p = document.createElement('div')
  p.style.cssText = 'position:absolute;left:0;top:0;visibility:hidden;pointer-events:none;font:400 100px Inter,sans-serif;white-space:nowrap'
  p.textContent = 'MMMMMMMMMM'
  root.appendChild(p)
  const w = p.getBoundingClientRect().width
  const fs = getComputedStyle(p).fontSize
  p.remove()
  const ui = document.querySelector('.cmp')
  return `text ${w.toFixed(1)} (font ${fs}, app font ${ui ? getComputedStyle(ui).fontSize : '?'}), scale ${(window.visualViewport?.scale ?? 1).toFixed(3)}, layout ${document.documentElement.clientWidth}`
}

/** The Reader opens with Fine Pencil on: half-scale page, the app zoomed ×2, the viewport's units shimmed. */
export function enterFine(): void {
  if (active || !fineOn()) return
  active = true
  const normal = textMeasure()
  setTimeout(() => active && reportError('fine-text', `normal: ${normal} · fine: ${textMeasure()}`), 1500)
  const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]')
  metaBefore = meta?.content ?? null
  setViewport(`width=device-width, initial-scale=${1 / K}, minimum-scale=${1 / K}, maximum-scale=${1 / K}, user-scalable=no, viewport-fit=cover`)
  document.documentElement.classList.add('fine')
  document.documentElement.style.setProperty('--fine-k', String(K))
  for (const n of ['clientX', 'clientY', 'pageX', 'pageY', 'x', 'y']) scaleGetter(MouseEvent.prototype, n)
  if (typeof Touch !== 'undefined') for (const n of ['clientX', 'clientY', 'pageX', 'pageY']) scaleGetter(Touch.prototype, n)
  // The window's size in the app's units, from the scale actually in effect: Safari applies the new viewport a moment
  // later, and a size worked out as "half the layout's" read as a phone-sized window meanwhile, so the app switched
  // to its phone layout, closing the Reader, which turned this off, and round again
  const winProto = Object.getOwnPropertyDescriptor(window, 'innerWidth') ? window : Object.getPrototypeOf(window)
  for (const n of ['innerWidth', 'innerHeight']) {
    const d = Object.getOwnPropertyDescriptor(winProto, n)
    if (!d?.get) continue
    const get = d.get
    Object.defineProperty(winProto, n, { ...d, get(this: unknown) { return Math.round((get.call(this) as number) * (window.visualViewport?.scale ?? 1 / K)) } })
    undo.push(() => Object.defineProperty(winProto, n, d))
  }
  const efp = document.elementFromPoint.bind(document)
  patch(document, 'elementFromPoint', (x: number, y: number) => efp(x * K, y * K))
  const esfp = document.elementsFromPoint.bind(document)
  patch(document, 'elementsFromPoint', (x: number, y: number) => esfp(x * K, y * K))
  if (rectsZoomed()) {
    for (const P of [Element.prototype, Range.prototype] as { getBoundingClientRect(): DOMRect; getClientRects(): DOMRectList }[]) {
      const gb = P.getBoundingClientRect
      patch(P, 'getBoundingClientRect', function (this: unknown) { return scaleRect(gb.call(this)) })
      const gc = P.getClientRects
      patch(P, 'getClientRects', function (this: unknown) {
        const list = [...gc.call(this)].map(scaleRect)
        return Object.assign(list, { item: (i: number) => list[i] ?? null }) as unknown as DOMRectList
      })
    }
  }
  const root = document.getElementById('root')
  if (root && strokesZoomedTwice()) mirrorStrokes(root)
}

/** The Reader closes: everything as it was (the other screens never see Fine Pencil). */
export function leaveFine(): void {
  if (!active) return
  active = false
  for (const u of undo.reverse()) u()
  undo = []
  document.documentElement.classList.remove('fine')
  // min = max = 1 makes Safari really go back to full scale; then the page's own settings
  setViewport('width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=1, viewport-fit=cover')
  const before = metaBefore
  setTimeout(() => !active && before && setViewport(before), 400)
}

/** A black bar down one side (seen on a 13" iPad in landscape, Fine Pencil on): the page was laid out only as wide as
 *  the screen is in portrait, and stayed so until the app was restarted. After a resize or a turn, if the page shows
 *  narrower than the window, this says so in the laptop's log (with the numbers, to find out when) and gives Safari
 *  the width outright instead of "device-width". Started once, from main. */
export function watchViewport(): void {
  let t = 0
  const check = (): void => {
    const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]')
    const scale = window.visualViewport?.scale ?? 1
    const shown = document.documentElement.clientWidth * scale
    const win = window.outerWidth
    if (!meta || !(win > 0)) return
    const want = active ? 1 / K : 1
    // once given outright, the width follows the window (turned the other way, the old width would be shrunk to fit)
    const given = /width=(\d+)/.exec(meta.content)
    if (given) {
      const w = Math.round(win / want)
      if (Number(given[1]) !== w) meta.content = meta.content.replace(/width=\d+/, `width=${w}`)
      return
    }
    if (shown >= win * 0.9) return // the bar was a quarter of the screen; small gaps are frames
    const before = meta.content
    meta.content = before.replace(/width=[^,]*/, `width=${Math.round(win / want)}`)
    reportError('viewport', `narrower than the window: shown ${Math.round(shown)} of ${win} (layout ${document.documentElement.clientWidth}, scale ${scale.toFixed(3)}, screen ${screen.width}x${screen.height}, ${matchMedia('(orientation: landscape)').matches ? 'landscape' : 'portrait'}, fine ${active}); was "${before}", now "${meta.content}"`)
  }
  const later = (): void => {
    clearTimeout(t)
    t = window.setTimeout(check, 400)
  }
  addEventListener('resize', later)
  addEventListener('orientationchange', later)
  window.visualViewport?.addEventListener('resize', later)
  later()
}

/** Is it in effect now (for the raw ink logs). */
export const fineActive = (): boolean => active
