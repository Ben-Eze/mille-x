// P4.2 · highlight geometry and groups.
// A text selection gives one rectangle per text run (often per word or letter). mergeRects turns them into one
// continuous block per line, split only at a wide gap (e.g. the gutter between two columns), so a highlight reads as
// a band rather than a row of chips. Groups ("Important", "??", your own) are labels stored on each highlight.

export type Rect = [number, number, number, number] // x, y, w, h as fractions of the page

/** A gap wider than this (fraction of page width) inside a line starts a new block: column gutters, not word spaces. */
const GAP = 0.025

export function mergeRects(rects: Rect[]): Rect[] {
  const sorted = rects.filter((r) => r[2] > 0 && r[3] > 0).sort((a, b) => a[1] + a[3] / 2 - (b[1] + b[3] / 2) || a[0] - b[0])
  // Lines: a rect belongs to a line when its vertical centre falls inside the line's band.
  const lines: { top: number; bot: number; rs: Rect[] }[] = []
  for (const r of sorted) {
    const cy = r[1] + r[3] / 2
    const line = lines.find((l) => cy >= l.top && cy <= l.bot)
    if (line) {
      line.rs.push(r)
      line.top = Math.min(line.top, r[1])
      line.bot = Math.max(line.bot, r[1] + r[3])
    } else lines.push({ top: r[1], bot: r[1] + r[3], rs: [r] })
  }
  const out: Rect[] = []
  for (const l of lines) {
    const rs = l.rs.sort((a, b) => a[0] - b[0])
    let seg: Rect | null = null
    for (const r of rs) {
      if (seg && r[0] - (seg[0] + seg[2]) < GAP) {
        const right = Math.max(seg[0] + seg[2], r[0] + r[2])
        seg = [seg[0], seg[1], right - seg[0], seg[3]]
      } else {
        if (seg) out.push(seg)
        seg = [r[0], l.top, r[2], l.bot - l.top]
      }
    }
    if (seg) out.push(seg)
  }
  return out
}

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
