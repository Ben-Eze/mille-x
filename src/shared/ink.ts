// D1.3 / P4 · How an ink stroke looks, the same in the laptop's Reader and on the iPad. perfect-freehand (MIT, the
// stroke model tldraw uses) turns the Pencil's points (and pressure, when there is some) into a smooth outline: the
// line follows the hand without the corners and wobble of joining raw points.
//
// The Pencil reports 240 points a second and, for ordinary writing, pressures of only 0.01–0.15 (Safari's scale):
// taken as they come, lines come out thin and their edges wobble with every flicker. So points less than a pixel
// apart are dropped, and pressure is rescaled to the range normal writing actually uses.
import { getStroke } from 'perfect-freehand'
import type { InkPoint, InkStroke } from './types'

/** Stroke widths are for an 800 px wide page and scale with the page. */
export const INK_BASE_WIDTH = 800
const PEN = 2.8
const MARKER = 16

/** Pencil pressure as perfect-freehand should see it: light writing (≈0.05) is a normal line, a firm press thicker. */
export const pressureCurve = (p: number): number => Math.min(1, 0.42 + 0.58 * Math.min(1, p / 0.3))

type Pt = [number, number, number]

/** Points in page pixels: near-duplicates (under `min` px apart) dropped, pressure rescaled (0.5 when there was none). */
export function prepare(points: InkPoint[], w: number, h: number, min = 1): { pts: Pt[]; pressure: boolean } {
  const pressure = points.some((p) => p[2] !== undefined && p[2] > 0)
  const out: Pt[] = []
  for (const p of points) {
    const q: Pt = [p[0] * w, p[1] * h, pressure ? pressureCurve(p[2] ?? 0) : 0.5]
    const last = out[out.length - 1]
    if (last && Math.hypot(q[0] - last[0], q[1] - last[1]) < min) {
      // merged into the kept point: its pressure averaged (a peak would bump the width)
      last[2] = (last[2] + q[2]) / 2
      continue
    }
    out.push(q)
  }
  // Keep the true last point, so the line ends where the pen lifted
  const end = points[points.length - 1]
  if (end && out.length > 1) {
    const l = out[out.length - 1]
    l[0] = end[0] * w
    l[1] = end[1] * h
  }
  return { pts: out, pressure }
}

/** A closed outline as an SVG path: quadratic curves through the outline's midpoints. */
function outlinePath(pts: number[][]): string {
  if (pts.length < 2) return ''
  let d = `M${pts[0][0].toFixed(2)} ${pts[0][1].toFixed(2)}Q`
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i]
    const [x1, y1] = pts[(i + 1) % pts.length]
    d += `${x0.toFixed(2)} ${y0.toFixed(2)} ${((x0 + x1) / 2).toFixed(2)} ${((y0 + y1) / 2).toFixed(2)} `
  }
  return `${d}Z`
}

/** An open centre line through the points (quadratic curves through the midpoints), for dashed strokes. */
function centrePath(pts: Pt[]): string {
  if (!pts.length) return ''
  if (pts.length < 3) return `M${pts[0][0].toFixed(2)} ${pts[0][1].toFixed(2)}${pts.slice(1).map((p) => `L${p[0].toFixed(2)} ${p[1].toFixed(2)}`).join('')}`
  let d = `M${pts[0][0].toFixed(2)} ${pts[0][1].toFixed(2)}`
  for (let i = 1; i < pts.length - 1; i++) d += `Q${pts[i][0].toFixed(2)} ${pts[i][1].toFixed(2)} ${((pts[i][0] + pts[i + 1][0]) / 2).toFixed(2)} ${((pts[i][1] + pts[i + 1][1]) / 2).toFixed(2)}`
  const l = pts[pts.length - 1]
  return `${d}L${l[0].toFixed(2)} ${l[1].toFixed(2)}`
}

/** The stroke's width in page pixels. */
export const strokeWidth = (s: Pick<InkStroke, 'tool' | 'width'>, w: number): number => (s.tool === 'highlighter' ? MARKER : PEN) * (s.width ?? 1) * (w / INK_BASE_WIDTH)

/** An arrowhead at (x2, y2) pointing away from (x1, y1); returns the head and where the shaft should stop. */
function head(x1: number, y1: number, x2: number, y2: number, width: number): { d: string; base: [number, number] } {
  const len = Math.hypot(x2 - x1, y2 - y1) || 1
  const [ux, uy] = [(x2 - x1) / len, (y2 - y1) / len]
  const hl = 4.5 * width + 6
  const hw = hl * 0.55
  const [bx, by] = [x2 - ux * hl, y2 - uy * hl]
  return { d: `M${x2.toFixed(2)} ${y2.toFixed(2)}L${(bx - uy * hw).toFixed(2)} ${(by + ux * hw).toFixed(2)}L${(bx + uy * hw).toFixed(2)} ${(by - ux * hw).toFixed(2)}Z`, base: [bx, by] }
}

/** The direction a freehand stroke leaves its end: from the point about `back` px before it. */
function tail(pts: Pt[], fromEnd: boolean, back: number): [number, number] {
  const seq = fromEnd ? [...pts].reverse() : pts
  const [x, y] = seq[0]
  for (const p of seq) if (Math.hypot(p[0] - x, p[1] - y) >= back) return [p[0], p[1]]
  return [seq[seq.length - 1][0], seq[seq.length - 1][1]]
}

/** How to draw a stroke on a page `w` × `h` px: a filled outline (freehand), or a stroked path (straight, dotted),
 *  plus arrowheads (at the end, or both ends). `live`: still being drawn (the end isn't tapered yet). */
export function strokeGeometry(s: Pick<InkStroke, 'points' | 'tool' | 'width' | 'dash' | 'shape' | 'arrow'>, w: number, h: number, live = false): { fill?: string; line?: string; head?: string; width: number } {
  const width = strokeWidth(s, w)
  const arrow = s.arrow ?? (s.shape === 'arrow' ? 'end' : undefined)
  const heads: string[] = []
  if (s.shape && s.points.length >= 2) {
    const a = s.points[0]
    const b = s.points[s.points.length - 1]
    let [x1, y1, x2, y2] = [a[0] * w, a[1] * h, b[0] * w, b[1] * h]
    // The shaft stops at each head's base, so the tips stay sharp
    if (arrow) {
      const e = head(x1, y1, x2, y2, width)
      heads.push(e.d)
      if (arrow === 'both') {
        const st = head(x2, y2, x1, y1, width)
        heads.push(st.d)
        ;[x1, y1] = st.base
      }
      ;[x2, y2] = e.base
    }
    return { line: `M${x1.toFixed(2)} ${y1.toFixed(2)}L${x2.toFixed(2)} ${y2.toFixed(2)}`, head: heads.join('') || undefined, width }
  }
  // Slow strokes bring many points a fraction of a pixel apart, whose jitter shows: keep points about ¾ of the line's
  // width apart (1.2–3 px), so a slow line is as smooth as a fast one
  const { pts, pressure } = prepare(s.points, w, h, Math.min(3, Math.max(1.2, width * 0.75)))
  if (arrow && pts.length > 1 && !live) {
    const back = 4.5 * width + 6
    const end = pts[pts.length - 1]
    const from = tail(pts, true, back)
    heads.push(head(from[0], from[1], end[0], end[1], width).d)
    if (arrow === 'both') {
      const st = tail(pts, false, back)
      heads.push(head(st[0], st[1], pts[0][0], pts[0][1], width).d)
    }
  }
  if (s.dash) return { line: centrePath(pts), head: heads.join('') || undefined, width }
  const hl = s.tool === 'highlighter'
  const outline = getStroke(pts, hl
    ? { size: width, thinning: 0, smoothing: 0.65, streamline: 0.6, simulatePressure: false, start: { cap: false }, end: { cap: false }, last: !live }
    : { size: width, thinning: pressure ? 0.42 : 0.4, smoothing: 0.7, streamline: 0.55, simulatePressure: !pressure, last: !live })
  return { fill: outlinePath(outline), head: heads.join('') || undefined, width }
}

/** The filled path for a freehand stroke (kept for callers that only draw outlines). */
export const strokePath = (s: Pick<InkStroke, 'points' | 'tool' | 'width'>, w: number, h: number, live = false): string => strokeGeometry(s, w, h, live).fill ?? ''

/** Fill and opacity for a stroke (the highlighter is see-through). */
export const strokeStyle = (s: Pick<InkStroke, 'tool' | 'colour'>): { fill: string; opacity: number } => ({ fill: s.colour, opacity: s.tool === 'highlighter' ? 0.38 : 1 })
