// D1.3 / P4 · How an ink stroke looks, the same in the laptop's Reader and on the iPad. perfect-freehand (MIT, the
// stroke model tldraw uses) turns the Pencil's points (and pressure, when there is some) into a smooth outline: the
// line follows the hand without the corners and wobble of joining raw points.
import { getStroke } from 'perfect-freehand'
import type { InkStroke } from './types'

/** Stroke widths are for an 800 px wide page and scale with the page. */
export const INK_BASE_WIDTH = 800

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

/** The filled path for a stroke on a page drawn `w` × `h` px. `live`: still being drawn (the end isn't tapered yet). */
export function strokePath(s: Pick<InkStroke, 'points' | 'tool'>, w: number, h: number, live = false): string {
  const k = w / INK_BASE_WIDTH
  const pressure = s.points.some((p) => p[2] !== undefined && p[2] > 0)
  const pts = s.points.map((p) => [p[0] * w, p[1] * h, pressure ? p[2] ?? 0.5 : 0.5])
  const hl = s.tool === 'highlighter'
  const outline = getStroke(pts, hl
    ? { size: 16 * k, thinning: 0, smoothing: 0.6, streamline: 0.55, simulatePressure: false, start: { cap: false }, end: { cap: false }, last: !live }
    : { size: 2.8 * k, thinning: pressure ? 0.55 : 0.45, smoothing: 0.62, streamline: 0.45, simulatePressure: !pressure, last: !live })
  return outlinePath(outline)
}

/** Fill and opacity for a stroke (the highlighter is see-through). */
export const strokeStyle = (s: Pick<InkStroke, 'tool' | 'colour'>): { fill: string; opacity: number } => ({ fill: s.colour, opacity: s.tool === 'highlighter' ? 0.38 : 1 })
