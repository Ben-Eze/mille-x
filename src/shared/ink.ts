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
      last[2] = Math.max(last[2], q[2])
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

/** How to draw a stroke on a page `w` × `h` px: a filled outline (freehand), or a stroked path (dashed, lines and
 *  arrows), plus an arrowhead. `live`: still being drawn (the end isn't tapered yet). */
export function strokeGeometry(s: Pick<InkStroke, 'points' | 'tool' | 'width' | 'dash' | 'shape'>, w: number, h: number, live = false): { fill?: string; line?: string; head?: string; width: number } {
  const width = strokeWidth(s, w)
  if (s.shape && s.points.length >= 2) {
    const a = s.points[0]
    const b = s.points[s.points.length - 1]
    const [x1, y1, x2, y2] = [a[0] * w, a[1] * h, b[0] * w, b[1] * h]
    if (s.shape === 'line') return { line: `M${x1.toFixed(2)} ${y1.toFixed(2)}L${x2.toFixed(2)} ${y2.toFixed(2)}`, width }
    // Arrow: the shaft stops at the head's base, so the tip stays sharp
    const len = Math.hypot(x2 - x1, y2 - y1) || 1
    const [ux, uy] = [(x2 - x1) / len, (y2 - y1) / len]
    const hl = Math.min(len * 0.45, 4.5 * width + 6)
    const hw = hl * 0.55
    const [bx, by] = [x2 - ux * hl, y2 - uy * hl]
    return {
      line: `M${x1.toFixed(2)} ${y1.toFixed(2)}L${bx.toFixed(2)} ${by.toFixed(2)}`,
      head: `M${x2.toFixed(2)} ${y2.toFixed(2)}L${(bx - uy * hw).toFixed(2)} ${(by + ux * hw).toFixed(2)}L${(bx + uy * hw).toFixed(2)} ${(by - ux * hw).toFixed(2)}Z`,
      width
    }
  }
  const { pts, pressure } = prepare(s.points, w, h)
  if (s.dash) return { line: centrePath(pts), width }
  const hl = s.tool === 'highlighter'
  const outline = getStroke(pts, hl
    ? { size: width, thinning: 0, smoothing: 0.65, streamline: 0.6, simulatePressure: false, start: { cap: false }, end: { cap: false }, last: !live }
    : { size: width, thinning: pressure ? 0.42 : 0.4, smoothing: 0.7, streamline: 0.55, simulatePressure: !pressure, last: !live })
  return { fill: outlinePath(outline), width }
}

/** The filled path for a freehand stroke (kept for callers that only draw outlines). */
export const strokePath = (s: Pick<InkStroke, 'points' | 'tool' | 'width'>, w: number, h: number, live = false): string => strokeGeometry(s, w, h, live).fill ?? ''

/** Fill and opacity for a stroke (the highlighter is see-through). */
export const strokeStyle = (s: Pick<InkStroke, 'tool' | 'colour'>): { fill: string; opacity: number } => ({ fill: s.colour, opacity: s.tool === 'highlighter' ? 0.38 : 1 })
