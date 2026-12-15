// D1.3 / P4 · How an ink stroke looks, the same in the laptop's Reader and on the iPad. perfect-freehand (MIT, the
// stroke model tldraw and Excalidraw use) turns the points (and pressure, when there is some) into a smooth outline.
//
// Strokes drawn since the Pencil's samples are cleaned as they come (v: 2, shared/penInput.ts) are drawn nearly as
// they are: their points are already smooth, so perfect-freehand's streamline (which makes the line trail behind
// the pen) is kept light, the end is exactly where the pen is, and pressure moves the width only a little (a ball
// pen, as notes apps draw by default). Older strokes keep the heavier smoothing they were drawn with.
//
// Dashed strokes are a stroked centre line with a fixed dash and gap from its start: the last dash may be cut short,
// but the dashes already drawn never shift while the line is being drawn (a graph's edges, drawn whole, fit theirs
// to the length instead). Arrowheads are open: two short strokes from the tip, the line's own width, their
// length set per stroke (hold the arrow button on the iPad).
import { getStroke } from 'perfect-freehand'
import type { InkPoint, InkStroke } from './types'

/** Stroke widths are for an 800 px wide page and scale with the page. */
export const INK_BASE_WIDTH = 800
const PEN = 2.8
const MARKER = 16

/** How cleaned strokes (v: 2) are drawn: perfect-freehand's thinning (how much pressure changes the width),
 *  streamline (how much the outline trails its points) and smoothing (kept as they were when tuned on the iPad). */
const INK_LOOK = { thinning: 0.3, streamline: 0.28, smoothing: 0.38 } as const
/** Arrowheads' arms as a share of the first ones' length (max(9, 3.4 × width + 6)): a stroke's own `head`, or this. */
export const ARROW_HEAD = 0.4

/** Pencil pressure as perfect-freehand should see it: light writing (≈0.05) is a normal line, a firm press thicker. */
export const pressureCurve = (p: number): number => Math.min(1, 0.42 + 0.58 * Math.min(1, p / 0.3))

type Pt = [number, number, number]

/** Points in page pixels: near-duplicates (under `min` px apart) merged, pressure rescaled (0.5 when there was none). */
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

const f = (n: number): string => (Math.round(n * 100) / 100).toString()

/** A closed outline as an SVG path: quadratic curves through the outline's midpoints. */
function outlinePath(pts: number[][]): string {
  if (pts.length < 2) return ''
  let d = `M${f(pts[0][0])} ${f(pts[0][1])}Q`
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i]
    const [x1, y1] = pts[(i + 1) % pts.length]
    d += `${f(x0)} ${f(y0)} ${f((x0 + x1) / 2)} ${f((y0 + y1) / 2)} `
  }
  return `${d}Z`
}

/** An open centre line through the points (quadratic curves through the midpoints) and its length. */
export function centreLine(pts: [number, number, ...number[]][]): { d: string; length: number } {
  if (!pts.length) return { d: '', length: 0 }
  if (pts.length < 3) {
    const length = pts.length === 2 ? Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]) : 0
    return { d: `M${f(pts[0][0])} ${f(pts[0][1])}${pts.slice(1).map((p) => `L${f(p[0])} ${f(p[1])}`).join('')}`, length }
  }
  let d = `M${f(pts[0][0])} ${f(pts[0][1])}`
  let length = 0
  let [cx, cy] = [pts[0][0], pts[0][1]]
  // a quadratic's length, by sampling (to fit the dashes)
  const quad = (x0: number, y0: number, qx: number, qy: number, x1: number, y1: number): number => {
    let len = 0
    let [px, py] = [x0, y0]
    for (let k = 1; k <= 6; k++) {
      const t = k / 6
      const [x, y] = [(1 - t) * (1 - t) * x0 + 2 * (1 - t) * t * qx + t * t * x1, (1 - t) * (1 - t) * y0 + 2 * (1 - t) * t * qy + t * t * y1]
      len += Math.hypot(x - px, y - py)
      ;[px, py] = [x, y]
    }
    return len
  }
  for (let i = 1; i < pts.length - 1; i++) {
    const [mx, my] = [(pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2]
    d += `Q${f(pts[i][0])} ${f(pts[i][1])} ${f(mx)} ${f(my)}`
    length += quad(cx, cy, pts[i][0], pts[i][1], mx, my)
    ;[cx, cy] = [mx, my]
  }
  const l = pts[pts.length - 1]
  length += Math.hypot(l[0] - cx, l[1] - cy)
  return { d: `${d}L${f(l[0])} ${f(l[1])}`, length }
}

/** Dashes for a round-capped line of this width: each dash about 3½ widths long, gaps about 2½ (as they look, caps
 *  included). `fit` (a line drawn whole): stretched a little so the line starts and ends on a whole dash, undefined
 *  when it's too short for more than one (drawn solid). Unfitted, the pattern runs from the start and only the last
 *  dash changes as the line grows. */
export function dashArray(length: number, width: number, fit = true): string | undefined {
  const dash = Math.max(3.4 * width, width + 5) - width // the round caps add half a width at each end
  const gap = Math.max(2.4 * width, 4) + width
  if (!fit) return `${f(dash)} ${f(gap)}`
  const n = Math.round((length + gap) / (dash + gap))
  if (n < 2) return undefined
  const k = length / (n * dash + (n - 1) * gap)
  return `${f(dash * k)} ${f(gap * k)}`
}

/** The stroke's width in page pixels. */
export const strokeWidth = (s: Pick<InkStroke, 'tool' | 'width'>, w: number): number => (s.tool === 'highlighter' ? MARKER : PEN) * (s.width ?? 1) * (w / INK_BASE_WIDTH)

/** An open arrowhead's arm length for a line this wide; `scale` 1 is the first heads' length. Never shorter than
 *  1.6 widths, so it still reads as a head. */
export const arrowArm = (width: number, scale = 1): number => Math.max(1.6 * width, scale * Math.max(9, 3.4 * width + 6))

/** An open arrowhead at (x2, y2), pointing away from (x1, y1): two strokes back from the tip. */
export function arrowHead(x1: number, y1: number, x2: number, y2: number, width: number, scale = 1): string {
  const len = Math.hypot(x2 - x1, y2 - y1) || 1
  const [ux, uy] = [(x2 - x1) / len, (y2 - y1) / len]
  const arm = arrowArm(width, scale)
  const c = Math.cos(0.5)
  const s = Math.sin(0.5)
  // the direction back along the line, turned either way by ~29°
  const [bx, by] = [-ux, -uy]
  const a = [x2 + arm * (bx * c - by * s), y2 + arm * (bx * s + by * c)]
  const b = [x2 + arm * (bx * c + by * s), y2 + arm * (-bx * s + by * c)]
  return `M${f(a[0])} ${f(a[1])}L${f(x2)} ${f(y2)}L${f(b[0])} ${f(b[1])}`
}

/** The direction a freehand stroke leaves its end: from the point about `back` px before it. */
function tail(pts: Pt[], fromEnd: boolean, back: number): [number, number] {
  const seq = fromEnd ? [...pts].reverse() : pts
  const [x, y] = seq[0]
  for (const p of seq) if (Math.hypot(p[0] - x, p[1] - y) >= back) return [p[0], p[1]]
  return [seq[seq.length - 1][0], seq[seq.length - 1][1]]
}

export interface StrokeGeometry {
  /** a filled outline (freehand, solid) */
  fill?: string
  /** a stroked centre line (straight lines, dashed strokes) */
  line?: string
  /** its dashes (stroke-dasharray), when dashed */
  dash?: string
  /** open arrowheads, stroked like the line */
  head?: string
  /** the line's width in page pixels */
  width: number
}

/** How to draw a stroke on a page `w` × `h` px. `live`: still being drawn (no arrowheads yet; an older stroke's end
 *  isn't settled). */
export function strokeGeometry(s: Pick<InkStroke, 'points' | 'tool' | 'width' | 'dash' | 'shape' | 'arrow' | 'v' | 'head'>, w: number, h: number, live = false): StrokeGeometry {
  const width = strokeWidth(s, w)
  const hs = s.head ?? ARROW_HEAD
  const arrow = s.arrow ?? (s.shape === 'arrow' ? 'end' : undefined)
  const heads: string[] = []
  const hl = s.tool === 'highlighter'
  if (s.shape && s.points.length >= 2) {
    const a = s.points[0]
    const b = s.points[s.points.length - 1]
    const [x1, y1, x2, y2] = [a[0] * w, a[1] * h, b[0] * w, b[1] * h]
    if (arrow) {
      heads.push(arrowHead(x1, y1, x2, y2, width, hs))
      if (arrow === 'both') heads.push(arrowHead(x2, y2, x1, y1, width, hs))
    }
    return { line: `M${f(x1)} ${f(y1)}L${f(x2)} ${f(y2)}`, dash: s.dash ? dashArray(Math.hypot(x2 - x1, y2 - y1), width, false) : undefined, head: heads.join('') || undefined, width }
  }
  const v2 = s.v === 2
  // Older strokes: slow strokes brought many points a fraction of a pixel apart, whose jitter shows, so points are
  // kept about ¾ of the line's width apart (1.2–3 px). Cleaned strokes keep their detail (small writing, zoomed in).
  const { pts, pressure } = prepare(s.points, w, h, v2 ? 0.35 * (w / INK_BASE_WIDTH) : Math.min(3, Math.max(1.2, width * 0.75)))
  if (arrow && pts.length > 1 && !live && !hl) {
    const back = Math.max(9, 3.4 * width + 6)
    const end = pts[pts.length - 1]
    const from = tail(pts, true, back)
    heads.push(arrowHead(from[0], from[1], end[0], end[1], width, hs))
    if (arrow === 'both') {
      const st = tail(pts, false, back)
      heads.push(arrowHead(st[0], st[1], pts[0][0], pts[0][1], width, hs))
    }
  }
  // dashes need a line: a dot (one point) is drawn whole
  if (s.dash && !hl && pts.length > 1) {
    const c = centreLine(pts)
    return { line: c.d, dash: dashArray(c.length, width, false), head: heads.join('') || undefined, width }
  }
  const outline = freehand(
    trimEnds(pts, width),
    hl
      ? { size: width, thinning: 0, smoothing: 0.65, streamline: v2 ? 0.35 : 0.6, simulatePressure: false, start: { cap: false }, end: { cap: false }, last: v2 || !live }
      : v2
        ? { size: width, thinning: pressure ? INK_LOOK.thinning : 0, smoothing: INK_LOOK.smoothing, streamline: INK_LOOK.streamline, simulatePressure: false, last: true }
        : { size: width, thinning: pressure ? 0.42 : 0.4, smoothing: 0.7, streamline: 0.55, simulatePressure: !pressure, last: !live }
  )
  return { fill: outlinePath(outline), head: heads.join('') || undefined, width }
}

/** perfect-freehand leaves out the last 3 units of a line (to hide jitter at the tip) and bridges them straight to
 *  the end; in page units (800 wide) that's 4-7 screen px, so on a curve (small writing, or the look-ahead) the end
 *  was a pinched straight bridge with the round cap on it like a dot, while drawing and after. Worked out in a space
 *  FINE times larger, those 3 units are a fraction of a unit; everything else it does scales with the size. */
const FINE = 8
function freehand(pts: Pt[], o: NonNullable<Parameters<typeof getStroke>[1]> & { size: number }): number[][] {
  return getStroke(pts.map((p) => [p[0] * FINE, p[1] * FINE, p[2]]), { ...o, size: o.size * FINE }).map((q) => [q[0] / FINE, q[1] / FINE])
}

/** A last (or first) step that turns back on the line and is shorter than its width, dropped: perfect-freehand puts a
 *  round cap wherever the line reverses, which at an end shows as a dot (a wobble as the pen lands or lifts). */
export function trimEnds(pts: Pt[], width: number): Pt[] {
  const back = (a: Pt, b: Pt, c: Pt): boolean => {
    const [ux, uy, vx, vy] = [b[0] - a[0], b[1] - a[1], c[0] - b[0], c[1] - b[1]]
    return ux * vx + uy * vy < 0 && Math.hypot(vx, vy) < width
  }
  let out = pts
  while (out.length > 3 && back(out[out.length - 3], out[out.length - 2], out[out.length - 1])) out = out.slice(0, -1)
  while (out.length > 3 && back(out[2], out[1], out[0])) out = out.slice(1)
  return out
}

/** The filled path for a freehand stroke (kept for callers that only draw outlines). */
export const strokePath = (s: Pick<InkStroke, 'points' | 'tool' | 'width'>, w: number, h: number, live = false): string => strokeGeometry(s, w, h, live).fill ?? ''

/** Fill and opacity for a stroke (the highlighter is see-through). */
export const strokeStyle = (s: Pick<InkStroke, 'tool' | 'colour'>): { fill: string; opacity: number } => ({ fill: s.colour, opacity: s.tool === 'highlighter' ? 0.38 : 1 })
