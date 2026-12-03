// P5.2 · Lists in notes: bullets (- * +), tasks (- [ ]), and numbered 1. 2. 3. (or 1) 2) 3)), lettered a) b) c) and
// roman i) ii) iii), at any depth. Keys:
//   Enter       on an item: a new item below, numbered on (later items renumber); on an empty item: ends the list
//               (a nested one steps out a level first)
//   Tab         on an item: nests it one level (its content column), starting a sub-list 1. → a) → i) → 1.
//   Shift+Tab   on an item: steps it out a level; at the top level it removes the bullet or number
//   Backspace   just after a bullet or number: the same as Shift+Tab
// Each command works out its change from the editor state alone (so the unit tests can drive it without a view).
import { ChangeSet, EditorSelection, Prec, type ChangeSpec, type EditorState, type TransactionSpec } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import { syntaxTree } from '@codemirror/language'
import { completionStatus } from '@codemirror/autocomplete'

export type ListKind = 'bullet' | 'num' | 'alpha' | 'roman'

export interface ListItem {
  indent: string
  /** "-", "1.", "b)", "iv)" */
  marker: string
  kind: ListKind
  /** position in its list, from 1 (bullets: 0) */
  n: number
  /** "." or ")" for numbered items */
  delim: string
  upper: boolean
  /** "[ ] " / "[x] " for tasks, else "" */
  task: string
  /** where the item's text starts */
  contentFrom: number
}

// Letters and roman numerals take ")" only, so a sentence starting "A. Smith" or "I. e." is never a list.
export const LIST_LINE = /^([ \t]*)([-*+]|\d{1,9}[.)]|[a-zA-Z]\)|[ivxlcdmIVXLCDM]{1,8}\))([ \t]+|$)(\[[ xX]\](?:[ \t]+|$))?/

const ROMAN: [number, string][] = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]
export function toRoman(n: number): string {
  let out = ''
  for (const [v, s] of ROMAN) while (n >= v) (out += s), (n -= v)
  return out
}
function fromRoman(s: string): number | null {
  const v: Record<string, number> = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 }
  let n = 0
  const t = s.toLowerCase()
  for (let i = 0; i < t.length; i++) n += v[t[i]] < (v[t[i + 1]] ?? 0) ? -v[t[i]] : v[t[i]]
  return n > 0 && toRoman(n) === t ? n : null
}

export const width = (indent: string): number => indent.replace(/\t/g, '    ').length

/** The marker for item n of a list like `like`. */
export function markerFor(kind: ListKind, n: number, like?: Pick<ListItem, 'marker' | 'delim' | 'upper'>): string {
  if (kind === 'bullet') return like?.marker ?? '-'
  if (kind === 'num') return `${n}${like?.delim ?? '.'}`
  const s = kind === 'alpha' ? String.fromCharCode(97 + ((n - 1) % 26)) : toRoman(n)
  return `${like?.upper ? s.toUpperCase() : s})`
}

function inFencedCode(state: EditorState, pos: number): boolean {
  for (let n: { name: string; parent: unknown } | null = syntaxTree(state).resolveInner(pos, 1); n; n = n.parent as typeof n) if (n.name === 'FencedCode') return true
  return false
}

/** The list item on line `lineNo` (1-based), or null. */
export function listItem(state: EditorState, lineNo: number, context = true): ListItem | null {
  const line = state.doc.line(lineNo)
  const m = LIST_LINE.exec(line.text)
  if (!m || inFencedCode(state, line.from)) return null
  const [all, indent, marker, , task = ''] = m
  const body = marker.slice(0, -1)
  const delim = marker.slice(-1)
  let kind: ListKind
  let n = 0
  if (/^[-*+]$/.test(marker)) kind = 'bullet'
  else if (/^\d+$/.test(body)) (kind = 'num'), (n = Number(body))
  else {
    const roman = fromRoman(body)
    const letter = body.length === 1 ? body.toLowerCase().charCodeAt(0) - 96 : null
    if (roman !== null && letter !== null) {
      // i) v) x): roman, unless the item before is the letter before (h) i), u) v), w) x)).
      const prev = context ? sibling(state, lineNo, width(indent), -1) : null
      if (prev && prev.kind === 'alpha' && prev.n === letter - 1) (kind = 'alpha'), (n = letter)
      else (kind = 'roman'), (n = roman)
    } else if (roman !== null) (kind = 'roman'), (n = roman)
    else if (letter !== null) (kind = 'alpha'), (n = letter)
    else return null
  }
  return { indent, marker, kind, n, delim, upper: body !== body.toLowerCase(), task: task ? `${task.trim()} ` : '', contentFrom: line.from + all.length }
}

/** The nearest item at indent `w` before (dir -1) or after (+1) line `lineNo`, within the same list: deeper lines
 *  (sub-items, continuation text) are skipped; a blank line, or anything shallower, ends the search. */
function sibling(state: EditorState, lineNo: number, w: number, dir: -1 | 1): (ListItem & { line: number }) | null {
  for (let l = lineNo + dir; l >= 1 && l <= state.doc.lines; l += dir) {
    const text = state.doc.line(l).text
    if (!text.trim()) return null
    const lw = width(/^[ \t]*/.exec(text)![0])
    if (lw > w) continue
    if (lw < w) return null
    const it = listItem(state, l, false)
    return it ? { ...it, line: l } : null
  }
  return null
}

/** The item a nested line `lineNo` hangs from (the nearest shallower item above), or null. */
function parent(state: EditorState, lineNo: number, w: number): ListItem | null {
  for (let l = lineNo - 1; l >= 1; l--) {
    const text = state.doc.line(l).text
    if (!text.trim()) return null
    const lw = width(/^[ \t]*/.exec(text)![0])
    if (lw >= w) continue
    return listItem(state, l)
  }
  return null
}

/** Renumber the numbered items at indent `w` after line `lineNo`, starting from `n`, in the style of `like`. */
function renumberAfter(state: EditorState, lineNo: number, w: number, n: number, like: ListItem): ChangeSpec[] {
  if (like.kind === 'bullet') return []
  const out: ChangeSpec[] = []
  for (let l = lineNo; ; ) {
    const s = sibling(state, l, w, 1)
    if (!s || s.kind === 'bullet') break
    const want = markerFor(like.kind, n++, like)
    const from = state.doc.line(s.line).from + s.indent.length
    if (s.marker !== want) out.push({ from, to: from + s.marker.length, insert: want })
    l = s.line
  }
  return out
}

const lineNumbers = (state: EditorState): number[] => {
  const out = new Set<number>()
  for (const r of state.selection.ranges) for (let l = state.doc.lineAt(r.from).number; l <= state.doc.lineAt(r.to).number; l++) out.add(l)
  return [...out]
}

/** Apply a per-line change to each line in turn (later lines see the earlier ones' changes), as one transaction. */
function perLine(state: EditorState, lines: number[], f: (s: EditorState, line: number) => ChangeSpec[] | null): TransactionSpec | null {
  let s = state
  let all = ChangeSet.empty(state.doc.length)
  let any = false
  for (const l of lines) {
    const c = f(s, l)
    if (!c) continue
    any = true
    const tr = s.update({ changes: c })
    all = all.compose(tr.changes)
    s = tr.state
  }
  if (!any) return null
  return { changes: all, selection: state.selection.map(all, 1), scrollIntoView: true, userEvent: 'input.indent' }
}

function outdentOne(s: EditorState, lineNo: number): ChangeSpec[] | null {
  const it = listItem(s, lineNo)
  if (!it) return null
  const line = s.doc.line(lineNo)
  const w = width(it.indent)
  if (w === 0) return [{ from: line.from, to: it.contentFrom, insert: '' }] // top level: just the text
  const up = parent(s, lineNo, w)
  const indent = up ? up.indent : ''
  const marker = up ? markerFor(up.kind, up.n + 1, up) : it.marker
  const like = up ?? it
  // It joins its parent's list: the parent's later items renumber after it, and the items that followed it at its old
  // level now hang from it, so they start again from 1.
  return [
    { from: line.from, to: it.contentFrom, insert: `${indent}${marker} ${it.task}` },
    ...renumberAfter(s, lineNo, w, 1, it),
    ...(up ? renumberAfter(s, lineNo, width(indent), up.n + 2, like) : [])
  ]
}

function indentOne(s: EditorState, lineNo: number): ChangeSpec[] | null {
  const it = listItem(s, lineNo)
  if (!it) return null
  const line = s.doc.line(lineNo)
  const deeper = it.indent + ' '.repeat(it.marker.length + 1)
  const prev = sibling(s, lineNo, width(deeper), -1)
  const next: Record<ListKind, ListKind> = { bullet: 'bullet', num: 'alpha', alpha: 'roman', roman: 'num' }
  const marker = prev ? markerFor(prev.kind, prev.n + 1, prev) : it.kind === 'bullet' ? it.marker : markerFor(next[it.kind], 1, { marker: '', delim: '.', upper: false })
  return [{ from: line.from, to: it.contentFrom, insert: `${deeper}${marker} ${it.task}` }, ...renumberAfter(s, lineNo, width(it.indent), it.n, it)]
}

/** Shift+Tab: step the selected items out a level (top level: remove the bullet/number). */
export const outdentSpec = (state: EditorState): TransactionSpec | null => perLine(state, lineNumbers(state), outdentOne)
/** Tab: nest the selected items a level. */
export const indentSpec = (state: EditorState): TransactionSpec | null => perLine(state, lineNumbers(state), indentOne)

/** Enter on a list item. */
export function enterSpec(state: EditorState): TransactionSpec | null {
  const sel = state.selection.main
  if (state.selection.ranges.length > 1 || !sel.empty) return null
  const line = state.doc.lineAt(sel.head)
  const it = listItem(state, line.number)
  if (!it || sel.head < it.contentFrom) return null
  if (!state.sliceDoc(it.contentFrom, line.to).trim()) {
    // An empty item ends the list: a nested one steps out a level, a top-level one loses its bullet.
    if (width(it.indent) > 0) return outdentSpec(state)
    return { changes: { from: line.from, to: line.to }, selection: EditorSelection.cursor(line.from), scrollIntoView: true, userEvent: 'delete' }
  }
  const prefix = `${it.indent}${markerFor(it.kind, it.n + 1, it)} ${it.task ? '[ ] ' : ''}`
  const rest = state.sliceDoc(sel.head, line.to).replace(/^[ \t]+/, '')
  return {
    changes: [{ from: sel.head, to: line.to, insert: `\n${prefix}${rest}` }, ...renumberAfter(state, line.number, width(it.indent), it.n + 2, it)],
    selection: EditorSelection.cursor(sel.head + 1 + prefix.length),
    scrollIntoView: true,
    userEvent: 'input'
  }
}

/** Backspace straight after an item's bullet or number: the same as Shift+Tab. */
export function backspaceSpec(state: EditorState): TransactionSpec | null {
  const sel = state.selection.main
  if (state.selection.ranges.length > 1 || !sel.empty) return null
  const line = state.doc.lineAt(sel.head)
  const it = listItem(state, line.number)
  if (!it || sel.head !== it.contentFrom) return null
  return perLine(state, [line.number], outdentOne)
}

const cmd = (f: (s: EditorState) => TransactionSpec | null) => (view: EditorView): boolean => {
  if (completionStatus(view.state) === 'active') return false // Enter/Tab pick a completion
  const spec = f(view.state)
  if (!spec) return false
  view.dispatch(spec)
  return true
}

/** Highest precedence, so these beat the markdown keymap's own list handling (which falls back for other lines). */
export const listKeys = Prec.highest(
  keymap.of([
    { key: 'Enter', run: cmd(enterSpec) },
    { key: 'Tab', run: cmd(indentSpec) },
    { key: 'Shift-Tab', run: cmd(outdentSpec) },
    { key: 'Backspace', run: cmd(backspaceSpec) }
  ])
)
