// D1.3 · Fine Pencil (an experiment, off by default). iPad Safari hands over the Pencil's position in whole CSS
// pixels (one point, ~0.18 mm), coarser than the Pencil itself. With this on, the page is laid out at half scale (one
// CSS pixel = half a point) and the app drawn at double size inside it, so the same whole-pixel rounding is twice as
// fine. A shim keeps everything the app measures (pointer and touch positions, element rects, the window's size,
// hit-testing) in the usual units, so nothing else changes; only the rounding gets finer. Whether Safari really
// rounds in CSS pixels (and not in points) is what this tests: the raw ink logs show it (half-pixel steps, `fine`).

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

/** Turn it on or off (the page reloads: it's set up before anything is drawn). */
export function setFine(on: boolean): void {
  try {
    localStorage.setItem(KEY, on ? '1' : '0')
  } catch {
    return
  }
  location.reload()
}

/** Divide a getter's value by K (on whichever prototype holds it). */
function scaleGetter(proto: object | undefined, name: string, by: number): void {
  if (!proto) return
  const d = Object.getOwnPropertyDescriptor(proto, name)
  if (!d?.get) return
  const get = d.get
  Object.defineProperty(proto, name, { ...d, get(this: unknown) { return (get.call(this) as number) / by } })
}

const scaleRect = (r: DOMRect): DOMRect => new DOMRect(r.x / K, r.y / K, r.width / K, r.height / K)

/** Runs as this module loads (it's imported first, before anything measures the page). */
function installFine(): void {
  if (!fineOn()) return
  const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]')
  if (meta) meta.content = `width=device-width, initial-scale=${1 / K}, minimum-scale=${1 / K}, maximum-scale=${1 / K}, user-scalable=no, viewport-fit=cover`
  document.documentElement.classList.add('fine')
  document.documentElement.style.setProperty('--fine-k', String(K))
  for (const n of ['clientX', 'clientY', 'pageX', 'pageY', 'x', 'y']) scaleGetter(MouseEvent.prototype, n, K)
  if (typeof Touch !== 'undefined') for (const n of ['clientX', 'clientY', 'pageX', 'pageY']) scaleGetter(Touch.prototype, n, K)
  const winProto = Object.getOwnPropertyDescriptor(window, 'innerWidth') ? window : Object.getPrototypeOf(window)
  for (const n of ['innerWidth', 'innerHeight']) scaleGetter(winProto, n, K)
  for (const P of [Element.prototype, Range.prototype] as { getBoundingClientRect(): DOMRect; getClientRects(): DOMRectList }[]) {
    const gb = P.getBoundingClientRect
    P.getBoundingClientRect = function (this: unknown) { return scaleRect(gb.call(this)) }
    const gc = P.getClientRects
    P.getClientRects = function (this: unknown) {
      const list = [...gc.call(this)].map(scaleRect)
      return Object.assign(list, { item: (i: number) => list[i] ?? null }) as unknown as DOMRectList
    }
  }
  const efp = document.elementFromPoint.bind(document)
  document.elementFromPoint = (x: number, y: number) => efp(x * K, y * K)
  const esfp = document.elementsFromPoint.bind(document)
  document.elementsFromPoint = (x: number, y: number) => esfp(x * K, y * K)
}

installFine()
