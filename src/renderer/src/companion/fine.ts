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

function setViewport(content: string): void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]')
  if (meta) meta.content = content
}

/** The Reader opens with Fine Pencil on: half-scale page, the app zoomed ×2, the viewport's units shimmed. */
export function enterFine(): void {
  if (active || !fineOn()) return
  active = true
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

/** Is it in effect now (for the raw ink logs). */
export const fineActive = (): boolean => active
