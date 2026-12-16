// P10.5.14 · comparing two versions of a deck, as git / VS Code compare files but for slides. Pure (no DOM): the
// versions come in as SlideInfo lists (extract.ts reads them from the HTML), so the rules are unit-tested.
//
// Slides and objects are matched by their data-id (stable across edits). Each gets one status:
//   added (only in the new one) · deleted (only in the old) · modified (its content or look changed; for a slide:
//   anything on it did) · moved (only its place, size, turn or order changed; for a slide: its place in the deck)
//   · updated (only a live image refreshed from its file) · same.
// A thing both moved and changed is "modified" with `moved` set, so the move still shows (an arrow).
import type { Rect } from '../model'

export type St = 'same' | 'added' | 'deleted' | 'modified' | 'moved' | 'updated'
export type ElKind = 'text' | 'image' | 'shape' | 'line' | 'group' | 'other'

export interface ElInfo {
  id: string
  kind: ElKind
  /** what to call it in the list ("Text: Results…", "Image: err.png") */
  label: string
  /** on the slide (groups' places added) */
  r: Rect
  rot: number
  /** how it looks: its style but not its place, its classes and attributes that change its look */
  look: string
  /** what it holds: markdown / text for text and shapes, the HTML for other boxes, '' for images and groups */
  content: string
  /** the text a person reads (markdown source for markdown boxes), for word diffs; null when it has none */
  text: string | null
  /** the text as drawn, when it isn't `text` (a markdown box: `text` is its source) */
  shown?: string
  /** an image's file (src, or its data-live link) */
  src: string
  /** a live image's last good copy (changes when its file was refreshed) */
  good: string
}
export interface SlideInfo {
  id: string
  /** its first line of text, for labels */
  title: string
  /** the slide's own style and classes (background…) */
  look: string
  notes: string
  els: ElInfo[]
}
export interface ElDiff {
  id: string
  st: St
  /** its place, size, turn or order changed (also for a modified one) */
  moved: boolean
  /** what changed: text · style · image · position · size · rotation · order · refreshed */
  what: string[]
  a?: ElInfo
  b?: ElInfo
}
export interface SlideDiff {
  id: string
  st: St
  /** its place in the deck changed */
  moved: boolean
  /** where it is in the old and the new deck (0-based), null where it isn't */
  ai: number | null
  bi: number | null
  a?: SlideInfo
  b?: SlideInfo
  els: ElDiff[]
  /** slide-level changes: notes · background */
  what: string[]
}
export interface DeckDiff {
  /** one per slide in either version: the new deck's order, deleted slides where they were */
  rows: SlideDiff[]
  counts: Record<St, number>
}

export const STATUSES: St[] = ['deleted', 'added', 'modified', 'moved', 'updated', 'same']

/** The ids kept in order by the longest common subsequence of a and b; ids of b not in it have moved. */
export function lcsKept(a: string[], b: string[]): Set<string> {
  const inB = new Set(b)
  const inA = new Set(a)
  const x = a.filter((i) => inB.has(i))
  const y = b.filter((i) => inA.has(i))
  const n = x.length
  const m = y.length
  const t: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i][j] = x[i] === y[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1])
  const kept = new Set<string>()
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (x[i] === y[j]) {
      kept.add(x[i])
      i++
      j++
    } else if (t[i + 1][j] >= t[i][j + 1]) i++
    else j++
  }
  return kept
}

const near = (p: number, q: number): boolean => Math.abs(p - q) < 0.5

/** One object in two versions. `reordered`: its order among the slide's objects changed. */
export function diffEl(a: ElInfo | undefined, b: ElInfo | undefined, reordered = false): ElDiff {
  const id = (a ?? b)!.id
  if (!a) return { id, st: 'added', moved: false, what: [], b }
  if (!b) return { id, st: 'deleted', moved: false, what: [], a }
  const what: string[] = []
  if (a.text !== null || b.text !== null) {
    if (a.text !== b.text) what.push('text')
  } else if (a.content !== b.content) what.push('content')
  if (a.look !== b.look) what.push('style')
  if (a.src !== b.src) what.push('image')
  if (!near(a.r.l, b.r.l) || !near(a.r.t, b.r.t)) what.push('position')
  if (!near(a.r.w, b.r.w) || !near(a.r.h, b.r.h)) what.push('size')
  if (!near(a.rot, b.rot)) what.push('rotation')
  if (reordered) what.push('order')
  const refreshed = a.src === b.src && a.good !== b.good && !!(a.good || b.good)
  if (refreshed) what.push('refreshed')
  const changed = what.some((w) => w === 'text' || w === 'content' || w === 'style' || w === 'image')
  const moved = what.some((w) => w === 'position' || w === 'size' || w === 'rotation' || w === 'order')
  const st: St = changed ? 'modified' : moved ? 'moved' : refreshed ? 'updated' : 'same'
  return { id, st, moved, what, a, b }
}

/** One slide in two versions (its objects matched by id). */
export function diffSlide(a: SlideInfo | undefined, b: SlideInfo | undefined, ai: number | null, bi: number | null, slideMoved = false): SlideDiff {
  const id = (a ?? b)!.id
  if (!a || !b) {
    const only = (a ?? b)!
    const st: St = a ? 'deleted' : 'added'
    return { id, st, moved: false, ai, bi, a, b, what: [], els: only.els.map((e) => ({ id: e.id, st, moved: false, what: [], ...(a ? { a: e } : { b: e }) })) }
  }
  const am = new Map(a.els.map((e) => [e.id, e]))
  const bm = new Map(b.els.map((e) => [e.id, e]))
  const kept = lcsKept(a.els.map((e) => e.id), b.els.map((e) => e.id))
  const els: ElDiff[] = []
  for (const e of b.els) els.push(diffEl(am.get(e.id), e, am.has(e.id) && !kept.has(e.id)))
  // deleted ones where they were (after the object before them in the old version)
  a.els.forEach((e, i) => {
    if (bm.has(e.id)) return
    const d = diffEl(e, undefined)
    const prev = a.els.slice(0, i).reverse().find((x) => bm.has(x.id))
    const at = prev ? els.findIndex((x) => x.id === prev.id) + 1 : 0
    els.splice(at, 0, d)
  })
  const what: string[] = []
  if (a.notes !== b.notes) what.push('notes')
  if (a.look !== b.look) what.push('background')
  const changed = what.length > 0 || els.some((e) => e.st !== 'same' && e.st !== 'updated')
  const st: St = changed ? 'modified' : els.some((e) => e.st === 'updated') ? 'updated' : slideMoved ? 'moved' : 'same'
  return { id, st, moved: slideMoved, ai, bi, a, b, els, what }
}

/** Two versions of a deck. */
export function diffDeck(a: SlideInfo[], b: SlideInfo[]): DeckDiff {
  const am = new Map(a.map((s, i) => [s.id, { s, i }]))
  const bm = new Map(b.map((s, i) => [s.id, { s, i }]))
  const kept = lcsKept(a.map((s) => s.id), b.map((s) => s.id))
  const rows: SlideDiff[] = b.map((s, i) => {
    const o = am.get(s.id)
    return diffSlide(o?.s, s, o ? o.i : null, i, !!o && !kept.has(s.id))
  })
  a.forEach((s, i) => {
    if (bm.has(s.id)) return
    const prev = a.slice(0, i).reverse().find((x) => bm.has(x.id))
    // after the row of the slide before it (and after other deleted slides already put there)
    let at = prev ? rows.findIndex((r) => r.id === prev.id) + 1 : 0
    while (at < rows.length && rows[at].st === 'deleted' && (rows[at].ai ?? 0) < i) at++
    rows.splice(at, 0, diffSlide(s, undefined, i, null))
  })
  const counts = Object.fromEntries(STATUSES.map((k) => [k, 0])) as Record<St, number>
  for (const r of rows) counts[r.st]++
  return { rows, counts }
}

// ------------------------------------------------------------------------------------------------ words

export interface Piece {
  /** -1 only in the old text · 0 in both · 1 only in the new */
  op: -1 | 0 | 1
  t: string
}

/** Words, runs of space and single other characters: what the word diff compares. */
export const tokens = (s: string): string[] => s.match(/\s+|[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu) ?? []

/** A word-by-word diff (spaces and punctuation kept as their own pieces), like a word-diff in git. Long texts that
 *  would cost too much are shown as all old → all new. */
export function wordDiff(a: string, b: string): Piece[] {
  if (a === b) return a ? [{ op: 0, t: a }] : []
  const tok = tokens
  const x = tok(a)
  const y = tok(b)
  // the same start and end aren't part of the table
  let p = 0
  while (p < x.length && p < y.length && x[p] === y[p]) p++
  let q = 0
  while (q < x.length - p && q < y.length - p && x[x.length - 1 - q] === y[y.length - 1 - q]) q++
  const xs = x.slice(p, x.length - q)
  const ys = y.slice(p, y.length - q)
  const out: Piece[] = []
  const push = (op: -1 | 0 | 1, t: string): void => {
    const last = out[out.length - 1]
    if (last && last.op === op) last.t += t
    else if (t) out.push({ op, t })
  }
  push(0, x.slice(0, p).join(''))
  const n = xs.length
  const m = ys.length
  if (n * m > 4_000_000) {
    push(-1, xs.join(''))
    push(1, ys.join(''))
  } else {
    const t: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i][j] = xs[i] === ys[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1])
    let i = 0
    let j = 0
    while (i < n || j < m) {
      if (i < n && j < m && xs[i] === ys[j]) {
        push(0, xs[i])
        i++
        j++
      } else if (j < m && (i >= n || t[i][j + 1] > t[i + 1][j])) {
        push(1, ys[j])
        j++
      } else {
        push(-1, xs[i])
        i++
      }
    }
  }
  push(0, x.slice(x.length - q).join(''))
  // a space alone between two changes reads better as part of them
  return out
}

/** "+3 −1 words" for a list. */
export function wordCount(ps: Piece[]): { add: number; del: number } {
  const n = (s: string): number => (s.match(/[\p{L}\p{N}_]+/gu) ?? []).length
  return { add: ps.filter((x) => x.op === 1).reduce((k, x) => k + n(x.t), 0), del: ps.filter((x) => x.op === -1).reduce((k, x) => k + n(x.t), 0) }
}

/** A short line for an object's change: "moved · text +3 −1". */
export function describe(d: ElDiff): string {
  if (d.st === 'added' || d.st === 'deleted' || d.st === 'same') return d.st
  const parts = d.what.filter((w) => w !== 'text').map((w) => (w === 'position' ? 'moved' : w === 'size' ? 'resized' : w === 'rotation' ? 'turned' : w === 'order' ? 'reordered' : w))
  if (d.what.includes('text') && d.a?.text != null && d.b?.text != null) {
    const c = wordCount(wordDiff(d.a.text, d.b.text))
    parts.unshift(`text +${c.add} −${c.del}`)
  } else if (d.what.includes('text')) parts.unshift('text')
  return parts.join(' · ')
}
