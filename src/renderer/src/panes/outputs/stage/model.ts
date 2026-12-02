// P10.6 · Stage model shared by the editor panels: the path (beats, cuts) as the iframe reports it, and helpers for
// fractional beat numbers, timing and cuts.

export type View = string | [number, number, number, number]
export interface Beat {
  n: string
  view?: View
  pad?: number
  rot?: number
  t?: 'fly' | 'glide' | 'cut' | 'dip' | 'whip'
  ms?: number
  set?: Record<string, string>
  css?: Record<string, string>
  dim?: boolean
  say?: string
  label?: string
  dur?: number
  auto?: number
}
export interface Path {
  title?: string
  subtitle?: string
  target?: number
  cut?: string
  beats: Beat[]
  cuts: Record<string, string[] | '*'>
  [k: string]: unknown
}
export interface StageEl {
  id: string
  label: string
  tag: string
  frame: string | null
  in: string | null
  out: string | null
  fx: string
  morph?: string
  lod?: string
  go?: string
  rect: [number, number, number, number]
  cls: string
  style: string
  text: boolean
}
export interface StageFrame {
  id: string
  label: string
  rect: [number, number, number, number]
}
export interface StageModel {
  path: Path
  frames: StageFrame[]
  els: StageEl[]
  sel: string[]
  beat: string | null
  view: [number, number, number, number]
  theme: Record<string, string>
  title: string
  interact: boolean
  ghosts: boolean
  showPath: boolean
  problems?: { level: 'error' | 'warn' | 'info'; msg: string; id?: string; n?: string }[]
}

export const words = (s?: string): number => (s ? s.trim().split(/\s+/).filter(Boolean).length : 0)
/** Planned seconds for a beat: its dur, or its script at 150 words a minute. */
export const planned = (b: Beat): number => (b.dur != null ? +b.dur : Math.max(b.say ? 4 : 2.5, words(b.say) * 0.4))
export const fmtTime = (s: number): string => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`

export const cutNames = (p: Path): string[] => ['Full', ...Object.keys(p.cuts ?? {}).filter((k) => k !== 'Full')]
export function cutOrder(p: Path, cut: string): string[] {
  const all = p.beats.map((b) => b.n)
  const c = p.cuts?.[cut]
  if (!c || c === '*' || cut === 'Full') return all
  return c.map(String).map((n) => all.find((m) => +m === +n)).filter((x): x is string => !!x)
}
export const beatOf = (p: Path, n: string | null): Beat | undefined => (n == null ? undefined : p.beats.find((b) => +b.n === +n))
export const sortBeats = (bs: Beat[]): Beat[] => [...bs].sort((a, b) => +a.n - +b.n)

/** The shortest decimal strictly between a and b (b = null: the next whole number after a). 2,3 → 2.5; 2,2.5 → 2.2 */
export function between(a: string | null, b: string | null): string {
  const lo = a == null ? 0 : +a
  if (b == null) return String(Math.floor(lo) + 1)
  const hi = +b
  for (let d = 0; d <= 6; d++) {
    const k = 10 ** d
    const cands: number[] = []
    for (let v = Math.floor(lo * k) + 1; v / k < hi && cands.length < 20; v++) cands.push(v / k)
    if (cands.length) {
      const mid = (lo + hi) / 2
      cands.sort((x, y) => Math.round((Math.abs(x - mid) - Math.abs(y - mid)) * 1e9) || x - y)
      return String(+cands[0].toFixed(d))
    }
  }
  return String((lo + hi) / 2)
}
/** The next free whole number after `a` that comes before `b` (a new scene), else a decimal between. */
export function nextScene(a: string | null, b: string | null): string {
  const n = Math.floor(a == null ? 0 : +a) + 1
  if (b == null || n < +b) return String(n)
  return between(a, b)
}

export const TRANSITIONS: { id: NonNullable<Beat['t']>; glyph: string; title: string }[] = [
  { id: 'fly', glyph: '⤴', title: 'Fly: zoom out, travel, zoom in' },
  { id: 'glide', glyph: '→', title: 'Glide: straight move' },
  { id: 'cut', glyph: '|', title: 'Cut: instant' },
  { id: 'dip', glyph: '◐', title: 'Dip through the background' },
  { id: 'whip', glyph: '≫', title: 'Whip: fast, motion-blurred' }
]
export const FX = ['fade', 'rise', 'drop', 'left', 'right', 'scale', 'pop', 'blur', 'wipe', 'reveal', 'draw', 'type', 'count', 'stagger']

/** Elements alive at beat n (by lifetimes). */
export const aliveAt = (e: StageEl, n: string): boolean => (e.in == null || +n >= +e.in) && (e.out == null || +n < +e.out)
export const viewLabel = (v: View | undefined, m: StageModel | null): string => {
  if (v == null) return 'same as before'
  if (Array.isArray(v)) return `region ${v.map((x) => Math.round(x)).join(', ')}`
  if (v === 'all') return 'everything'
  const f = m?.frames.find((x) => x.id === v)
  if (f) return `frame · ${f.label}`
  const e = m?.els.find((x) => x.id === v)
  return e ? `${e.id} · ${e.label}` : v
}
