// P4.2 · highlight geometry and groups.
// A text selection gives one rectangle per text run (often per word or letter). mergeRects turns them into one
// continuous block per line, split only at a wide gap (e.g. the gutter between two columns), so a highlight reads as
// a band rather than a row of chips. Groups ("Important", "??", your own) are labels stored on each highlight.

export type Rect = [number, number, number, number] // x, y, w, h as fractions of the page

/** A gap wider than this (fraction of page width) inside a line starts a new block: column gutters, not word spaces. */
const GAP = 0.025

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : 0
}

/** The height of ordinary text in the selection: the median rect height, weighted by width, so a few narrow
 *  subscripts, accents or tall brackets don't pull it away from the words around them. */
function textHeight(rs: Rect[]): number {
  const byH = [...rs].sort((a, b) => a[3] - b[3])
  const half = rs.reduce((s, r) => s + r[2], 0) / 2
  let acc = 0
  for (const r of byH) if ((acc += r[2]) >= half) return r[3]
  return byH[byH.length - 1][3]
}

/** Selection rects → smooth bands: one block per line (split only at a column gutter), every block the height of
 *  the text and centred on its line. Equations select as many odd pieces (sub/superscripts sit lower/higher, big
 *  brackets and operators are taller); they are folded into the line they belong to instead of making bumps.
 *  A line made only of tall maths (a display equation) keeps its own height. Idempotent: merging its own output
 *  gives the same blocks, so it can run on save and again on display. */
export function mergeRects(rects: Rect[]): Rect[] {
  const rs = rects.filter((r) => r[2] > 0 && r[3] > 0)
  if (!rs.length) return []
  const H = textHeight(rs)
  const cy = (r: Rect): number => r[1] + r[3] / 2
  const isText = (r: Rect): boolean => r[3] >= 0.7 * H && r[3] <= 1.6 * H

  // 1. Lines from ordinary text: a rect joins the line whose centre is within half a line height.
  const lines: { cs: number[]; rs: Rect[]; text: boolean }[] = []
  const centre = (l: { cs: number[] }): number => median(l.cs)
  for (const r of rs.filter(isText).sort((a, b) => cy(a) - cy(b))) {
    const line = lines.find((l) => Math.abs(centre(l) - cy(r)) < 0.5 * H)
    if (line) {
      line.rs.push(r)
      line.cs.push(cy(r))
    } else lines.push({ cs: [cy(r)], rs: [r], text: true })
  }
  // 2. Everything else (sub/superscripts, accents, big operators) goes to the nearest line if it overlaps it
  //    vertically; otherwise it starts a line of its own (e.g. a display equation).
  for (const r of rs.filter((x) => !isText(x)).sort((a, b) => cy(a) - cy(b))) {
    let best: (typeof lines)[number] | null = null
    for (const l of lines) {
      const c = centre(l)
      const overlaps = r[1] < c + 0.75 * H && r[1] + r[3] > c - 0.75 * H
      if (overlaps && (!best || Math.abs(c - cy(r)) < Math.abs(centre(best) - cy(r)))) best = l
    }
    if (best) best.rs.push(r)
    else lines.push({ cs: [cy(r)], rs: [r], text: false })
  }

  // 3. One block per line (per column), uniform height for text lines.
  const out: Rect[] = []
  for (const l of lines) {
    const [top, h] = l.text ? [centre(l) - H / 2, H] : [Math.min(...l.rs.map((r) => r[1])), Math.max(...l.rs.map((r) => r[1] + r[3])) - Math.min(...l.rs.map((r) => r[1]))]
    let seg: [number, number] | null = null // x from, x to
    for (const r of l.rs.sort((a, b) => a[0] - b[0])) {
      if (seg && r[0] - seg[1] < GAP) seg[1] = Math.max(seg[1], r[0] + r[2])
      else {
        if (seg) out.push([seg[0], top, seg[1] - seg[0], h])
        seg = [r[0], r[0] + r[2]]
      }
    }
    if (seg) out.push([seg[0], top, seg[1] - seg[0], h])
  }
  return out.sort((a, b) => a[1] - b[1] || a[0] - b[0])
}

/** Blocks are drawn slightly taller than the text so consecutive lines read as one smooth highlight. */
export const padBlock = ([x, y, w, h]: Rect): Rect => [x - 0.003, y - h * 0.14, w + 0.006, h * 1.28]

/** Groups offered for every highlight, before any you make yourself. */
export const DEFAULT_GROUPS = ['Important', '??']

const KEY = 'millex.hlGroups'

/** Group names to offer: the defaults, ones you've made before (this machine), and any used in this paper. */
export function knownGroups(used: string[]): string[] {
  let saved: string[] = []
  try {
    saved = JSON.parse(localStorage.getItem(KEY) ?? '[]') as string[]
  } catch {
    /* no storage: defaults only */
  }
  return [...new Set([...DEFAULT_GROUPS, ...saved, ...used])]
}

export function rememberGroup(name: string): void {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '[]') as string[]
    if (!saved.includes(name)) localStorage.setItem(KEY, JSON.stringify([...saved, name]))
  } catch {
    /* fine: the group is still stored on the highlight itself */
  }
}

/** A stable tint for a group name, for its chip. */
export function groupColour(name: string): string {
  if (name === 'Important') return '#F2A541'
  if (name === '??') return '#B59CFF'
  let h = 0
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 360
  return `hsl(${h} 70% 68%)`
}
