// P5.15 · Tables in notes (D35): GFM pipe tables, read and written as plain markdown.
//   | Model | RMSE |            ← the header row (D3: new tables have one; header=off draws it as a plain row)
//   | :---- | ---: |            ← alignment: :--- left, ---: right, :--: centre, --- none
//   | a     | 0.1  |
//   <!-- table: header=off headcol=on style=paper … -->   ← what markdown can't hold (optional, one line)
// A caption and label (P5.15.8) are pandoc's line above it: `Table: Error per model. {#tab:sweep}` (then a blank line).
// A cell's line breaks are written <br>, its pipes \|. Writing lines the pipes up, so the file reads as a table in any
// editor. Pure (no DOM): the editor, the preview, the phone and the tests share it.
// P5.15.9 · a live table is a fenced block holding where its rows come from, never the rows (so it stays current):
//   ```tickets #l96 status:open           ← the tickets matching a filter (as the board's, plus status: / type:)
//   ```csv outputs/l96/results.csv        ← a CSV (or TSV) file, read again when it changes
//   columns: key title status             ← optional (tickets): which columns, in order
//   table: style=paper sort=C:desc        ← optional: the same settings as a table's comment
//   ```
import { STATUSES, STATUS_LABEL, type TicketStatus } from './tickets'

export type Align = 'l' | 'c' | 'r' | null

export interface Table {
  /** every row has `align.length` cells; row 0 is the header row (drawn as one unless meta.header === 'off') */
  rows: string[][]
  align: Align[]
  /** the comment's settings, in order (header, headcol, style, widths, colour, merge, total …) */
  meta: Record<string, string>
  /** P5.15.8: the caption and label (`tab:sweep`), from the `Table: … {#tab:sweep}` line above it */
  caption?: string
  label?: string
}

const DELIM_CELL = /^\s*:?-+:?\s*$/
const META = /^\s*<!--\s*table:(.*?)-->\s*$/
/** pandoc's caption line: `Table: the caption {#tab:label}` (either part may be missing) */
const CAPTION = /^Table:[ \t]*(.*?)[ \t]*(?:\{#(tab:[^\s{}]+)\})?[ \t]*$/

/** The cells of a pipe row: split on pipes that aren't escaped (\|), outer pipes optional, cells trimmed. */
export function splitRow(line: string): string[] {
  let s = line.trim()
  if (s.startsWith('|')) s = s.slice(1)
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1)
  const out: string[] = []
  let cur = ''
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (ch === '\\' && s[i + 1] === '|') {
      cur += '\\|'
      i++
    } else if (ch === '|') {
      out.push(cur)
      cur = ''
    } else cur += ch
  }
  out.push(cur)
  return out.map((c) => c.trim())
}

/** A pipe row: has an unescaped pipe. */
const isRow = (line: string): boolean => /(^|[^\\])\|/.test(line) && line.trim() !== ''
/** The line under the header: only dashes, colons and pipes (at least one dash per cell). */
export function isDelimiter(line: string): boolean {
  if (!line.includes('-') || !/^[\s|:-]+$/.test(line)) return false
  const cells = splitRow(line)
  return cells.length > 0 && cells.every((c) => DELIM_CELL.test(c))
}

/** A cell as written → its text (\| → |, <br> → a line break). */
export const cellFromMd = (s: string): string => s.replace(/\\\|/g, '|').replace(/<br\s*\/?>/gi, '\n')
/** A cell's text → as written (| → \|, a line break → <br>). */
export const cellToMd = (s: string): string => s.replace(/\r/g, '').replace(/\|/g, '\\|').replace(/\n/g, '<br>').trim()

function parseMeta(s: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const part of s.trim().split(/\s+/)) {
    if (!part) continue
    const eq = part.indexOf('=')
    if (eq < 0) out[part] = 'on'
    else out[part.slice(0, eq)] = part.slice(eq + 1)
  }
  return out
}

export interface TableAt {
  /** 0-based line numbers: the first (the caption's, when there is one, else the header row's) and the last (the
   *  comment's, when there is one); `head` is the header row's */
  first: number
  head: number
  last: number
  table: Table
  /** P5.15.8: its number down the note (tables with a caption or a label are numbered, as in LaTeX), else 0 */
  n: number
  /** P5.15.9: a live table (its rows are filled in from the source; `table.rows` is empty here) */
  live?: Live
}

/** P5.15.9 · where a live table's rows come from. */
export interface Live {
  kind: 'tickets' | 'csv'
  /** the filter (tickets) or the file's path (csv) */
  arg: string
  /** the columns asked for (tickets), else null: the default ones */
  columns: string[] | null
  /** each column's alignment, as written (`align=l,,r`) */
  align: Align[]
}
const LIVE_FENCE = /^\s*```(tickets|csv)(?:[ \t]+(.*?))?[ \t]*$/
const FENCE_END = /^\s*```\s*$/

/** Every table in `lines` (none inside a ``` fence or a $$ block). A table is a pipe row, then a delimiter row with as
 *  many cells, then pipe rows; a `<!-- table: … -->` line straight under it belongs to it. */
export function findTables(lines: string[]): TableAt[] {
  const out: TableAt[] = []
  let fence = false
  let maths = false
  let numbered = 0
  let after = 0 // the first line the table before didn't take
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    // P5.15.9: a live table (a ```tickets or ```csv block that is closed)
    const lv = !fence ? LIVE_FENCE.exec(l) : null
    if (lv) {
      let j = i + 1
      while (j < lines.length && !FENCE_END.test(lines[j])) j++
      if (j < lines.length) {
        const live: Live = { kind: lv[1] as Live['kind'], arg: (lv[2] ?? '').trim(), columns: null, align: [] }
        let meta: Record<string, string> = {}
        for (const b of lines.slice(i + 1, j)) {
          const m = /^\s*(columns|table)\s*:\s*(.*)$/i.exec(b)
          if (m && m[1].toLowerCase() === 'columns') live.columns = m[2].split(/[\s,]+/).filter(Boolean).map((x) => x.toLowerCase())
          else if (m) meta = parseMeta(m[2])
        }
        if (meta.align !== undefined) {
          live.align = meta.align.split(',').map((a): Align => (a === 'l' || a === 'c' || a === 'r' ? a : null))
          delete meta.align
        }
        const table: Table = { rows: [], align: [], meta }
        const above = captionAbove(lines, i, after)
        if (above >= 0) {
          const c = CAPTION.exec(lines[above])!
          if (c[1]) table.caption = c[1]
          if (c[2]) table.label = c[2]
        }
        out.push({ first: above >= 0 ? above : i, head: i, last: j, table, n: table.caption || table.label ? ++numbered : 0, live })
        i = j
        after = j + 1
        continue
      }
    }
    if (/^\s*(```|~~~)/.test(l)) {
      fence = !fence
      continue
    }
    if (fence) continue
    // a $$ … $$ block: opened by a line starting with $$ (not closed on it), closed by the next line with a $$
    const dollars = (l.match(/(?<!\\)\$\$/g) ?? []).length
    if (maths) {
      if (dollars % 2 === 1) maths = false
      continue
    }
    if (/^\s*\$\$/.test(l) && dollars % 2 === 1) {
      maths = true
      continue
    }
    if (!isRow(l) || i + 1 >= lines.length || !isDelimiter(lines[i + 1])) continue
    const head = splitRow(l)
    const delim = splitRow(lines[i + 1])
    if (head.length !== delim.length) continue
    let j = i + 2
    while (j < lines.length && isRow(lines[j]) && !/^\s*(```|~~~|\$\$|>)/.test(lines[j])) j++
    let last = j - 1
    let meta: Record<string, string> = {}
    const m = j < lines.length ? META.exec(lines[j]) : null
    if (m) {
      meta = parseMeta(m[1])
      last = j
    }
    const n = head.length
    const fit = (r: string[]): string[] => (r.length >= n ? r.slice(0, n) : [...r, ...Array<string>(n - r.length).fill('')])
    const rows = [head, ...lines.slice(i + 2, j).map(splitRow)].map((r) => fit(r).map(cellFromMd))
    const align = delim.map((d): Align => {
      const t = d.trim()
      const left = t.startsWith(':')
      const right = t.endsWith(':')
      return left && right ? 'c' : right ? 'r' : left ? 'l' : null
    })
    // a caption straight above it, or above the blank line above it
    const above = captionAbove(lines, i, after)
    const table: Table = { rows, align, meta }
    if (above >= 0) {
      const c = CAPTION.exec(lines[above])!
      if (c[1]) table.caption = c[1]
      if (c[2]) table.label = c[2]
    }
    out.push({ first: above >= 0 ? above : i, head: i, last, table, n: table.caption || table.label ? ++numbered : 0 })
    i = last
    after = last + 1
  }
  return out
}

/** The caption line straight above line `i`, or above the blank line above it (not before line `after`), else -1. */
const captionAbove = (lines: string[], i: number, after: number): number =>
  i - 1 >= after && CAPTION.test(lines[i - 1]) ? i - 1 : i - 2 >= after && !lines[i - 1].trim() && CAPTION.test(lines[i - 2]) ? i - 2 : -1

/** Parse markdown that is exactly one table (and its comment), else null. */
export function parseTable(md: string): Table | null {
  const lines = md.replace(/\r/g, '').replace(/\n+$/, '').split('\n')
  const t = findTables(lines)
  return t.length === 1 && !t[0].live && t[0].first === 0 && t[0].last === lines.length - 1 ? t[0].table : null
}

/** How wide a cell's text is in a monospace editor (a wide character counts twice). */
function width(s: string): number {
  let w = 0
  for (const ch of s) w += /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]/.test(ch) ? 2 : 1
  return w
}
const pad = (s: string, w: number, a: Align): string => {
  const gap = Math.max(0, w - width(s))
  if (a === 'r') return ' '.repeat(gap) + s
  if (a === 'c') return ' '.repeat(Math.floor(gap / 2)) + s + ' '.repeat(gap - Math.floor(gap / 2))
  return s + ' '.repeat(gap)
}

/** Write a table as markdown, the pipes lined up (no trailing line break). */
export function tableToMd(t: Table): string {
  const n = Math.max(1, t.align.length, ...t.rows.map((r) => r.length))
  const align = Array.from({ length: n }, (_, c) => t.align[c] ?? null)
  const rows = t.rows.map((r) => Array.from({ length: n }, (_, c) => cellToMd(r[c] ?? '')))
  const w = align.map((a, c) => Math.max(a === 'c' ? 5 : a ? 4 : 3, ...rows.map((r) => width(r[c]))))
  const line = (cells: string[]): string => `| ${cells.join(' | ')} |`
  const out = [
    line(rows[0].map((s, c) => pad(s, w[c], align[c]))),
    line(align.map((a, c) => (a === 'c' ? ':' + '-'.repeat(w[c] - 2) + ':' : a === 'r' ? '-'.repeat(w[c] - 1) + ':' : a === 'l' ? ':' + '-'.repeat(w[c] - 1) : '-'.repeat(w[c])))),
    ...rows.slice(1).map((r) => line(r.map((s, c) => pad(s, w[c], align[c]))))
  ]
  const meta = metaText(t.meta)
  if (meta) out.push(`<!-- table: ${meta} -->`)
  const cap = captionLine(t)
  return (cap ? `${cap}\n\n` : '') + out.join('\n')
}
const metaText = (meta: Record<string, string>): string =>
  Object.entries(meta)
    .filter(([, v]) => v !== '' && v != null)
    .map(([k, v]) => (v === 'on' ? k : `${k}=${v}`))
    .join(' ')

/** P5.15.9 · the settings a live table works out itself (not written: they follow the source). */
const LIVE_OWN = ['status', 'colour', 'merge', 'header']

/** Write a live table: its caption, the fence with its source, its columns and settings (never its rows). */
export function liveToMd(t: Table, live: Live): string {
  const meta: Record<string, string> = {}
  for (const [k, v] of Object.entries(t.meta)) if (!LIVE_OWN.includes(k)) meta[k] = v
  const align = t.align.length ? t.align : live.align
  if (align.some(Boolean)) meta.align = align.map((a) => a ?? '').join(',')
  const m = metaText(meta)
  const out = ['```' + live.kind + (live.arg.trim() ? ` ${live.arg.trim()}` : '')]
  if (live.columns?.length) out.push(`columns: ${live.columns.join(' ')}`)
  if (m) out.push(`table: ${m}`)
  out.push('```')
  const cap = captionLine(t)
  return (cap ? `${cap}\n\n` : '') + out.join('\n')
}

// ------------------------------------------------------------------ caption, label, references (P5.15.8)

/** The `Table: … {#tab:x}` line, or '' when the table has neither. */
export function captionLine(t: Table): string {
  const cap = (t.caption ?? '').replace(/\s*\n\s*/g, ' ').trim()
  if (!cap && !t.label) return ''
  return `Table: ${cap}${t.label ? `${cap ? ' ' : ''}{#${t.label}}` : ''}`
}

/** The table with this caption (and, unless `label` is undefined, this label; null or '' takes it away). */
export function setCaption(t: Table, caption: string, label?: string | null): Table {
  const o = clone(t)
  const cap = caption.replace(/\s*\n\s*/g, ' ').trim()
  if (cap) o.caption = cap
  else delete o.caption
  if (label !== undefined) {
    const l = label ? cleanLabel(label) : ''
    if (l) o.label = l
    else delete o.label
  }
  return o
}

/** A label as written: `tab:` then letters, digits and - _ : . (spaces become -). */
export function cleanLabel(s: string): string {
  const body = s
    .trim()
    .replace(/^#/, '')
    .replace(/^tab:/i, '')
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^\w:.-]/g, '')
    .replace(/^[-.:]+|[-.:]+$/g, '')
  return body ? `tab:${body}` : ''
}

const STOP = new Set(['a', 'an', 'the', 'of', 'and', 'or', 'for', 'per', 'in', 'on', 'to', 'with', 'by', 'at', 'vs', 'from'])
/** A label made from the caption's first words (tab:error-wall-time), unlike any in `taken`. */
export function labelFor(caption: string, taken: Iterable<string>, n = 1): string {
  const words = caption
    .replace(/\$[^$]*\$/g, ' ')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !STOP.has(w))
  const base = cleanLabel(words.slice(0, 3).join('-')) || `tab:${n}`
  const used = new Set(taken)
  let l = base
  for (let i = 2; used.has(l); i++) l = `${base}-${i}`
  return l
}

/** A link to a table: `#tab:x` (in this note) or `other-note.md#tab:x` (in another). */
export function parseTableRef(url: string): { note: string | null; label: string } | null {
  const m = /^([^\s#()/\\:]+\.md)?#(tab:[^\s()]+)$/.exec(url)
  if (!m) return null
  let note: string | null = null
  try {
    note = m[1] ? decodeURIComponent(m[1]) : null
  } catch {
    note = m[1]
  }
  return { note, label: m[2] }
}
export const tableRefUrl = (label: string, note?: string | null): string => `${note ? encodeURI(note) : ''}#${label}`

/** A reference's text with the table's number now: "Table 3" → "Table 2" (its first number), else "Table 2". */
export const refText = (text: string, n: number): string => (/\d+/.test(text) ? text.replace(/\d+/, String(n)) : `Table ${n}`)

/** Every labelled table in a note's text, by label: its number and caption. */
export function tableNumbers(text: string): Map<string, { n: number; caption: string }> {
  const out = new Map<string, { n: number; caption: string }>()
  if (!text.includes('{#tab:')) return out
  for (const t of findTables(text.split('\n'))) if (t.table.label) out.set(t.table.label, { n: t.n, caption: t.table.caption ?? '' })
  return out
}

/** A new empty table: `cols` × `rows` (the header row counted), header row on (D3). */
export function emptyTable(rows: number, cols: number): Table {
  return { rows: Array.from({ length: Math.max(1, rows) }, () => Array<string>(Math.max(1, cols)).fill('')), align: Array<Align>(Math.max(1, cols)).fill(null), meta: {} }
}

const clone = (t: Table): Table => ({ ...t, rows: t.rows.map((r) => [...r]), align: [...t.align], meta: { ...t.meta } })
export const cols = (t: Table): number => t.align.length

// ------------------------------------------------------------------ changes (each returns a new table)

const ids = (n: number): number[] => Array.from({ length: n }, (_, i) => i)

export function insertRow(t: Table, at: number): Table {
  const o = clone(t)
  const ro = ids(t.rows.length)
  const r = Math.max(0, Math.min(at, o.rows.length))
  o.rows.splice(r, 0, Array<string>(cols(t)).fill(''))
  ro.splice(r, 0, -1)
  return follow(o, ro, null)
}
export function deleteRow(t: Table, at: number): Table {
  const o = clone(t)
  if (o.rows.length <= 1) return o
  const ro = ids(t.rows.length)
  o.rows.splice(at, 1)
  ro.splice(at, 1)
  return follow(o, ro, null)
}
export function insertCol(t: Table, at: number): Table {
  const o = clone(t)
  const co = ids(cols(t))
  const c = Math.max(0, Math.min(at, cols(t)))
  for (const r of o.rows) r.splice(c, 0, '')
  o.align.splice(c, 0, null)
  co.splice(c, 0, -1)
  return follow(o, null, co)
}
export function deleteCol(t: Table, at: number): Table {
  const o = clone(t)
  if (cols(o) <= 1) return o
  const co = ids(cols(t))
  for (const r of o.rows) r.splice(at, 1)
  o.align.splice(at, 1)
  co.splice(at, 1)
  return follow(o, null, co)
}
/** Move row `from` to `to` (both indices in the result). The header row moves too: it is just row 0. */
export function moveRow(t: Table, from: number, to: number): Table {
  if (to < 0 || to >= t.rows.length || from === to) return clone(t)
  return moveRows(t, from, from, to > from ? to + 1 : to)!.table
}
export function moveCol(t: Table, from: number, to: number): Table {
  if (to < 0 || to >= cols(t) || from === to) return clone(t)
  return moveCols(t, from, from, to > from ? to + 1 : to)!.table
}
/** `n` empty rows (columns) at `at`: the menu inserts as many as are selected. */
export function insertRows(t: Table, at: number, n: number): Table {
  let o = t
  for (let i = 0; i < Math.max(1, n); i++) o = insertRow(o, at)
  return o
}
export function insertCols(t: Table, at: number, n: number): Table {
  let o = t
  for (let i = 0; i < Math.max(1, n); i++) o = insertCol(o, at)
  return o
}
/** Move rows `r0`…`r1` to the gap before row `gap` (0 … rows.length, counted in `t`). Null when they wouldn't move. */
export function moveRows(t: Table, r0: number, r1: number, gap: number): { table: Table; at: number } | null {
  if (gap >= r0 && gap <= r1 + 1) return null
  const o = clone(t)
  const ro = ids(t.rows.length)
  const block = o.rows.splice(r0, r1 - r0 + 1)
  const at = gap > r1 ? gap - block.length : gap
  o.rows.splice(at, 0, ...block)
  ro.splice(at, 0, ...ro.splice(r0, block.length))
  return { table: follow(o, ro, null), at }
}
/** Move columns `c0`…`c1` to the gap before column `gap` (their alignment goes with them). */
export function moveCols(t: Table, c0: number, c1: number, gap: number): { table: Table; at: number } | null {
  if (gap >= c0 && gap <= c1 + 1) return null
  const o = clone(t)
  const n = c1 - c0 + 1
  const at = gap > c1 ? gap - n : gap
  const co = ids(cols(t))
  for (const r of o.rows) r.splice(at, 0, ...r.splice(c0, n))
  o.align.splice(at, 0, ...o.align.splice(c0, n))
  co.splice(at, 0, ...co.splice(c0, n))
  return { table: follow(o, null, co), at }
}
export function setCell(t: Table, r: number, c: number, text: string): Table {
  const o = clone(t)
  while (o.rows.length <= r) o.rows.push(Array<string>(cols(o)).fill(''))
  o.rows[r][c] = text
  return o
}
export function setAlign(t: Table, c: number, a: Align): Table {
  const o = clone(t)
  o.align[c] = a
  return o
}
/** A setting in the comment: '' (or 'off' for a default-on one) takes it out. */
export function setMeta(t: Table, key: string, value: string): Table {
  const o = clone(t)
  if (value === '') delete o.meta[key]
  else o.meta[key] = value
  return o
}
export const headerRow = (t: Table): boolean => t.meta.header !== 'off'
export const headerCol = (t: Table): boolean => t.meta.headcol === 'on'

export interface Rect {
  r0: number
  c0: number
  r1: number
  c1: number
}
export const norm = (s: Rect): Rect => ({ r0: Math.min(s.r0, s.r1), c0: Math.min(s.c0, s.c1), r1: Math.max(s.r0, s.r1), c1: Math.max(s.c0, s.c1) })

/** The cells of a block (rows of texts). */
export function block(t: Table, s: Rect): string[][] {
  const b = norm(s)
  return t.rows.slice(b.r0, b.r1 + 1).map((r) => r.slice(b.c0, b.c1 + 1))
}
/** Empty a block of cells (Backspace on a selection: the cells, not the table). */
export function clearBlock(t: Table, s: Rect): Table {
  const o = clone(t)
  const b = norm(s)
  for (let r = b.r0; r <= b.r1; r++) for (let c = b.c0; c <= b.c1; c++) if (o.rows[r]) o.rows[r][c] = ''
  return o
}
/** Paste a block of cells with its top left at (r, c), adding rows and columns as needed. */
export function pasteBlock(t: Table, r: number, c: number, cells: string[][]): Table {
  let o = clone(t)
  const w = Math.max(...cells.map((x) => x.length))
  while (cols(o) < c + w) o = insertCol(o, cols(o))
  while (o.rows.length < r + cells.length) o = insertRow(o, o.rows.length)
  cells.forEach((row, i) => row.forEach((s, j) => (o.rows[r + i][c + j] = s)))
  return o
}

// ------------------------------------------------------------------ numbers (P5.15.4 status line, P5.15.7 looks)

/** A cell that is a number (1 000, −0.4, 1e-3, 12 %, $0.097$): its value, else null. */
export function numberOf(s: string): number | null {
  const t = s.trim().replace(/^\$(.*)\$$/, '$1').replace(/[\s  ]/g, '').replace(/[−–]/g, '-').replace(/%$/, '')
  if (!/^[-+]?(\d+(?:[.,]\d+)?|\.\d+)(?:e[-+]?\d+)?$/i.test(t)) return null
  const v = Number(t.replace(',', '.'))
  return Number.isFinite(v) ? v : null
}
/** A column of numbers (every non-empty body cell is one, and there is at least one): drawn right-aligned and mono. */
export function numericCol(t: Table, c: number): boolean {
  const body = t.rows.slice(headerRow(t) ? 1 : 0).map((r) => r[c] ?? '').filter((s) => s.trim())
  return body.length > 0 && body.every((s) => numberOf(s) !== null)
}
/** Count, sum and mean of the numbers in a block (the line under a selection). */
export function stats(cells: string[][]): { n: number; sum: number; mean: number } | null {
  const v = cells.flat().map(numberOf).filter((x): x is number => x !== null)
  if (!v.length) return null
  const sum = v.reduce((a, b) => a + b, 0)
  return { n: v.length, sum, mean: sum / v.length }
}

// ------------------------------------------------------------------ looks (P5.15.7)
//   style=paper|plain (grid when absent) · widths=200,,120 (px; empty = fit) · colour=B2:green,C3:red (spreadsheet
//   names: row 1 is the header row) · best=B:min,C:max (bold the best per column) · sig=3 (shown rounded; the file
//   keeps every digit) · total=sum|mean|min|max (a row under the table, computed, never written)

export type Style = 'grid' | 'paper' | 'plain'
export const STYLES: Style[] = ['grid', 'paper', 'plain']
export const COLOURS = ['green', 'amber', 'red', 'blue', 'grey'] as const
export type Colour = (typeof COLOURS)[number]
export const TOTALS = ['sum', 'mean', 'min', 'max'] as const
export type Total = (typeof TOTALS)[number]

/** Column name → index: A → 0, AA → 26. */
export const colIndex = (s: string): number => [...s].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1
const cellRef = (r: number, c: number): string => `${colName(c)}${r + 1}`
const parseRef = (s: string): { r: number; c: number } | null => {
  const m = /^([A-Z]+)(\d+)$/.exec(s)
  return m ? { r: Number(m[2]) - 1, c: colIndex(m[1]) } : null
}
const pairs = (v: string | undefined): [string, string][] =>
  (v ?? '').split(',').filter(Boolean).map((p): [string, string] => {
    const i = p.indexOf(':')
    return i < 0 ? [p, ''] : [p.slice(0, i), p.slice(i + 1)]
  })
const put = (o: Table, key: string, v: string): Table => {
  if (v) o.meta[key] = v
  else delete o.meta[key]
  return o
}

/** After rows or columns were inserted, deleted or moved, the settings that name them follow them. `ro` (`co`): for
 *  each row (column) of `o`, the one it was in the old table, -1 for a new one; null when they didn't change. */
function follow(o: Table, ro: number[] | null, co: number[] | null): Table {
  const map = (order: number[] | null): ((i: number) => number) => {
    if (!order) return (i) => i
    const m = new Map<number, number>()
    order.forEach((old, i) => old >= 0 && m.set(old, i))
    return (i) => m.get(i) ?? -1
  }
  const R = map(ro)
  const C = map(co)
  if (o.meta.colour) {
    const out: string[] = []
    for (const [ref, col] of pairs(o.meta.colour)) {
      const at = parseRef(ref)
      if (!at) continue
      const r = R(at.r)
      const c = C(at.c)
      if (r >= 0 && c >= 0) out.push(`${cellRef(r, c)}:${col}`)
    }
    put(o, 'colour', out.join(','))
  }
  if (co && o.meta.widths) {
    const w = o.meta.widths.split(',')
    const next = co.map((old) => (old >= 0 ? (w[old] ?? '') : ''))
    put(o, 'widths', next.some(Boolean) ? next.join(',') : '')
  }
  if (co && o.meta.best) {
    const out: string[] = []
    for (const [name, how] of pairs(o.meta.best)) {
      const c = C(colIndex(name))
      if (c >= 0) out.push(`${colName(c)}:${how}`)
    }
    put(o, 'best', out.join(','))
  }
  if (co && o.meta.status) {
    const out: string[] = []
    for (const [name] of pairs(o.meta.status)) {
      const c = C(colIndex(name))
      if (c >= 0) out.push(colName(c))
    }
    put(o, 'status', out.sort((a, b) => colIndex(a) - colIndex(b)).join(','))
  }
  if (o.meta.merge) {
    // a merged block keeps the rows (columns) it had, plus any put in between; one torn apart (a row moved out of
    // it, its first row deleted …) is split
    const span = (order: number[] | null, a: number, b: number): [number, number] | null => {
      if (!order) return [a, b]
      const at = order.map((old, i) => (old >= a && old <= b ? i : -1)).filter((i) => i >= 0)
      if (!at.length) return null
      const lo = Math.min(...at)
      const hi = Math.max(...at)
      for (let i = lo; i <= hi; i++) if (order[i] >= 0 && (order[i] < a || order[i] > b)) return null
      return [lo, hi]
    }
    const out: Rect[] = []
    for (const m of mergesOf(o, true)) {
      const rs = span(ro, m.r0, m.r1)
      const cs = span(co, m.c0, m.c1)
      if (rs && cs && (rs[0] !== rs[1] || cs[0] !== cs[1])) out.push({ r0: rs[0], r1: rs[1], c0: cs[0], c1: cs[1] })
    }
    putMerges(o, out)
  }
  return o
}

export const styleOf = (t: Table): Style => (STYLES.includes(t.meta.style as Style) ? (t.meta.style as Style) : 'grid')
export const setStyle = (t: Table, s: Style): Table => put(clone(t), 'style', s === 'grid' ? '' : s)

/** Each column's width in px (null: fit to its content). */
export function widthsOf(t: Table): (number | null)[] {
  const w = (t.meta.widths ?? '').split(',')
  return ids(cols(t)).map((c) => (Number(w[c]) > 0 ? Number(w[c]) : null))
}
export function setWidth(t: Table, c: number, px: number | null): Table {
  const w = widthsOf(t).map((x) => (x ? String(x) : ''))
  w[c] = px && px > 0 ? String(Math.round(px)) : ''
  return put(clone(t), 'widths', w.some(Boolean) ? w.join(',') : '')
}

export function colourOf(t: Table): Map<string, Colour> {
  const m = new Map<string, Colour>()
  for (const [ref, col] of pairs(t.meta.colour)) {
    const at = parseRef(ref)
    if (at && (COLOURS as readonly string[]).includes(col)) m.set(`${at.r},${at.c}`, col as Colour)
  }
  return m
}
/** Colour a block of cells (null: no colour). */
export function setColour(t: Table, s: Rect, colour: Colour | null): Table {
  const m = colourOf(t)
  const b = norm(s)
  for (let r = b.r0; r <= b.r1; r++) for (let c = b.c0; c <= b.c1; c++) colour ? m.set(`${r},${c}`, colour) : m.delete(`${r},${c}`)
  const list = [...m].map(([k, v]) => [...k.split(',').map(Number), v] as [number, number, string]).sort((a, b) => a[0] - b[0] || a[1] - b[1])
  return put(clone(t), 'colour', list.map(([r, c, v]) => `${cellRef(r, c)}:${v}`).join(','))
}

export function bestOf(t: Table): ('min' | 'max' | null)[] {
  const b: ('min' | 'max' | null)[] = Array(cols(t)).fill(null)
  for (const [name, how] of pairs(t.meta.best)) {
    const c = colIndex(name)
    if (c >= 0 && c < b.length && (how === 'min' || how === 'max')) b[c] = how
  }
  return b
}
/** Bold the lowest (min) or highest (max) number of column c, or nothing (null). */
export function setBest(t: Table, c: number, how: 'min' | 'max' | null): Table {
  const b = bestOf(t)
  b[c] = how
  return put(clone(t), 'best', b.map((h, i) => (h ? `${colName(i)}:${h}` : '')).filter(Boolean).join(','))
}
export const sigOf = (t: Table): number | null => (Number(t.meta.sig) >= 1 && Number(t.meta.sig) <= 12 ? Number(t.meta.sig) : null)
export const setSig = (t: Table, n: number | null): Table => put(clone(t), 'sig', n ? String(n) : '')
export const totalOf = (t: Table): Total | null => (t.meta.total === 'on' ? 'sum' : (TOTALS as readonly string[]).includes(t.meta.total) ? (t.meta.total as Total) : null)
export const setTotal = (t: Table, k: Total | null): Table => put(clone(t), 'total', k ?? '')

/** A number to `sig` significant figures, trailing zeros kept (0.1 to 3 → 0.100), as a scientist would write it. */
export function roundSig(v: number, sig: number): string {
  if (v === 0) return '0'
  const e = Math.floor(Math.log10(Math.abs(v)))
  if (e >= 6 || e < -4) return v.toExponential(sig - 1)
  return v.toFixed(Math.max(0, sig - 1 - e))
}
/** Plain numbers only (a cell like $0.5$ or 12 % keeps its own form). */
const plainNumber = (s: string): boolean => /^\s*[-+−]?(\d[\d  ]*(?:[.,]\d+)?|[.,]\d+)(?:e[-+]?\d+)?\s*$/i.test(s)
const decimals = (s: string): number => {
  const m = /[.,](\d+)\s*$/.exec(s.trim())
  return /e/i.test(s) || !m ? 0 : m[1].length
}

export interface Looks {
  style: Style
  widths: (number | null)[]
  /** per column: a column of numbers (right-aligned, mono, rounded, lined up on the point) */
  num: boolean[]
  colour: (Colour | null)[][]
  bold: boolean[][]
  /** what a cell shows when it isn't being edited: its text, a number rounded to sig figs */
  shown: string[][]
  /** figure spaces after a number so the points line up down its column */
  pad: number[][]
  /** the total / mean / min / max row: a label in the first column, then a value under each column of numbers */
  foot: { kind: Total; cells: string[]; pad: number[] } | null
  /** P5.15.9: per column, a status column (its cells drawn as pills) */
  status: boolean[]
  /** P5.15.9: per cell, how many rows and columns it spans (a merged block's top left), or null: inside a merged block */
  span: ({ rs: number; cs: number } | null)[][]
}

/** How a table looks: what the editor and the preview draw (the same in both). */
export function looks(t: Table): Looks {
  const n = cols(t)
  const hr = headerRow(t)
  const sig = sigOf(t)
  const st = statusCols(t)
  const num = ids(n).map((c) => !st[c] && numericCol(t, c))
  const body = (r: number): boolean => !(hr && r === 0)
  const cm = colourOf(t)
  const colour = t.rows.map((row, r) => row.map((_, c) => cm.get(`${r},${c}`) ?? null))
  const shown = t.rows.map((row, r) => row.map((s, c) => (sig && num[c] && body(r) && plainNumber(s) ? roundSig(numberOf(s)!, sig) : s)))
  const best = bestOf(t)
  const bold = t.rows.map((row, r) => row.map(() => false))
  best.forEach((how, c) => {
    if (!how) return
    const vals = t.rows.map((row, r) => (body(r) ? numberOf(shown[r][c]) : null))
    const v = vals.filter((x): x is number => x !== null)
    if (!v.length) return
    const want = how === 'min' ? Math.min(...v) : Math.max(...v)
    vals.forEach((x, r) => x === want && (bold[r][c] = true))
  })
  // the total row
  const kind = totalOf(t)
  let foot: Looks['foot'] = null
  if (kind) {
    const cells = ids(n).map((c) => {
      if (!num[c]) return ''
      const v = t.rows.map((row, r) => (body(r) ? numberOf(row[c]) : null)).filter((x): x is number => x !== null)
      if (!v.length) return ''
      const x = kind === 'sum' ? v.reduce((a, b) => a + b, 0) : kind === 'mean' ? v.reduce((a, b) => a + b, 0) / v.length : kind === 'min' ? Math.min(...v) : Math.max(...v)
      if (sig) return roundSig(x, sig)
      const d = Math.max(0, ...t.rows.map((row, r) => (body(r) ? decimals(shown[r][c]) : 0)))
      return x.toFixed(Math.min(8, kind === 'mean' ? d + 1 : d))
    })
    if (!num[0]) cells[0] = { sum: 'Total', mean: 'Mean', min: 'Min', max: 'Max' }[kind]
    foot = { kind, cells, pad: [] }
  }
  // line the points up: pad each number with as many figure spaces as its column has more decimals
  const pad = t.rows.map((row) => row.map(() => 0))
  const fpad: number[] = Array(n).fill(0)
  for (let c = 0; c < n; c++) {
    if (!num[c]) continue
    const a = t.align[c] ?? 'r'
    if (a !== 'r') continue
    const ds: [number, number][] = [] // [row (-1: the total), decimals]
    t.rows.forEach((_, r) => body(r) && numberOf(shown[r][c]) !== null && ds.push([r, decimals(shown[r][c])]))
    if (foot && foot.cells[c]) ds.push([-1, decimals(foot.cells[c])])
    const most = Math.max(0, ...ds.map(([, d]) => d))
    for (const [r, d] of ds) {
      const p = most - d + (d === 0 && most > 0 ? 1 : 0)
      if (r < 0) fpad[c] = p
      else pad[r][c] = p
    }
  }
  if (foot) foot.pad = fpad
  return { style: styleOf(t), widths: widthsOf(t), num, colour, bold, shown, pad, foot, status: statusCols(t), span: spansOf(t) }
}

// ------------------------------------------------------------------ status columns, sorting, merged cells (P5.15.9)

/** A status cell's status: Backlog, To do, Doing, Done (the tickets' words; "todo", "in progress" too), else null. */
export function statusOfText(s: string): TicketStatus | null {
  const k = s.trim().toLowerCase().replace(/[\s_-]+/g, '')
  return k === 'backlog' ? 'backlog' : k === 'todo' ? 'todo' : k === 'doing' || k === 'inprogress' ? 'doing' : k === 'done' ? 'done' : null
}
/** What a status cell is written as. */
export const statusText = (s: TicketStatus): string => STATUS_LABEL[s]
export { STATUSES }

/** Per column: a status column (`status=C` in the comment). */
export function statusCols(t: Table): boolean[] {
  const on = new Set(pairs(t.meta.status).map(([name]) => colIndex(name)))
  return ids(cols(t)).map((c) => on.has(c))
}
export function setStatusCol(t: Table, c: number, on: boolean): Table {
  const s = statusCols(t)
  s[c] = on
  return put(clone(t), 'status', s.map((x, i) => (x ? colName(i) : '')).filter(Boolean).join(','))
}

export type SortDir = 'asc' | 'desc'
/** A cell's text without its markdown, to sort by. */
const sortText = (s: string): string =>
  s.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/^\s*\[( |x|X)?\]\s*/, '').replace(/[*_`$]/g, '').trim()
/** Two (non-empty) cells in order: statuses as on the board, numbers as numbers (before words), words A to Z
 *  (2 before 10, case ignored). */
export function compareCells(a: string, b: string, status = false): number {
  if (status) {
    const x = statusOfText(a)
    const y = statusOfText(b)
    if (x && y) return STATUSES.indexOf(x) - STATUSES.indexOf(y)
    if (x || y) return x ? -1 : 1
  }
  const na = numberOf(a)
  const nb = numberOf(b)
  if (na !== null && nb !== null) return na - nb
  if (na !== null || nb !== null) return na !== null ? -1 : 1
  return sortText(a).localeCompare(sortText(b), undefined, { numeric: true, sensitivity: 'base' })
}
/** The body rows (not the header row) in the order of column `c`; empty cells last, ties keep their order. */
export function sortOrder(t: Table, c: number, dir: SortDir): number[] {
  const start = headerRow(t) ? Math.min(1, t.rows.length) : 0
  const st = statusCols(t)[c]
  const body = ids(t.rows.length).slice(start)
  const sorted = [...body].sort((a, b) => {
    const x = t.rows[a][c] ?? ''
    const y = t.rows[b][c] ?? ''
    const ex = !x.trim()
    const ey = !y.trim()
    if (ex || ey) return ex === ey ? a - b : ex ? 1 : -1
    return (dir === 'asc' ? 1 : -1) * compareCells(x, y, st) || a - b
  })
  return [...ids(start), ...sorted]
}
/** Sort the rows by column `c` (the header row stays on top; colours go with their rows). Blocks merged across rows
 *  can't follow a sort: they are split. */
export function sortRows(t: Table, c: number, dir: SortDir): Table {
  const ro = sortOrder(t, c, dir)
  const o = clone(t)
  putMerges(o, mergesOf(t).filter((m) => m.r0 === m.r1))
  o.rows = ro.map((i) => [...t.rows[i]])
  return follow(o, ro, null)
}
/** How the body is sorted by column `c` now: 'asc', 'desc', or null (neither, or too few rows to tell). */
export function sortedBy(t: Table, c: number): SortDir | null {
  const start = headerRow(t) ? 1 : 0
  const v = t.rows.slice(start).map((r) => r[c] ?? '').filter((x) => x.trim())
  if (v.length < 2) return null
  const st = statusCols(t)[c]
  let up = true
  let down = true
  for (let i = 1; i < v.length; i++) {
    const d = compareCells(v[i - 1], v[i], st)
    if (d > 0) up = false
    if (d < 0) down = false
  }
  return up && !down ? 'asc' : down && !up ? 'desc' : null
}
/** A live table's sort (`sort=C:desc`), else null. */
export function sortOf(t: Table): { c: number; dir: SortDir } | null {
  const m = /^([A-Z]+):(asc|desc)$/.exec(t.meta.sort ?? '')
  return m ? { c: colIndex(m[1]), dir: m[2] as SortDir } : null
}
export const setSort = (t: Table, s: { c: number; dir: SortDir } | null): Table => put(clone(t), 'sort', s ? `${colName(s.c)}:${s.dir}` : '')

/** The merged blocks (`merge=A1:B2,C3:C4`): inside the table, more than one cell, not overlapping one before it
 *  (`raw`: as written, unchecked). */
export function mergesOf(t: Table, raw = false): Rect[] {
  const out: Rect[] = []
  for (const part of (t.meta.merge ?? '').split(',')) {
    const [a, b] = part.split(':').map(parseRef)
    if (!a || !b) continue
    const m = norm({ r0: a.r, c0: a.c, r1: b.r, c1: b.c })
    if (raw) {
      out.push(m)
      continue
    }
    if (m.r1 >= t.rows.length || m.c1 >= cols(t) || (m.r0 === m.r1 && m.c0 === m.c1)) continue
    if (out.some((x) => overlaps(x, m))) continue
    out.push(m)
  }
  return out
}
const overlaps = (a: Rect, b: Rect): boolean => a.r0 <= b.r1 && b.r0 <= a.r1 && a.c0 <= b.c1 && b.c0 <= a.c1
function putMerges(o: Table, ms: Rect[]): Table {
  const list = [...ms].sort((a, b) => a.r0 - b.r0 || a.c0 - b.c0)
  return put(o, 'merge', list.map((m) => `${cellRef(m.r0, m.c0)}:${cellRef(m.r1, m.c1)}`).join(','))
}
/** Per cell: its span (rows, columns) when it starts a merged block or stands alone, null inside a merged block. */
export function spansOf(t: Table): ({ rs: number; cs: number } | null)[][] {
  const out = t.rows.map((row) => row.map((): { rs: number; cs: number } | null => ({ rs: 1, cs: 1 })))
  for (const m of mergesOf(t)) {
    for (let r = m.r0; r <= m.r1; r++) for (let c = m.c0; c <= m.c1; c++) out[r][c] = null
    out[m.r0][m.c0] = { rs: m.r1 - m.r0 + 1, cs: m.c1 - m.c0 + 1 }
  }
  return out
}
/** The merged block cell (r, c) is in, else null. */
export const mergeAt = (t: Table, r: number, c: number): Rect | null => mergesOf(t).find((m) => r >= m.r0 && r <= m.r1 && c >= m.c0 && c <= m.c1) ?? null
/** The cell that shows (r, c): the top left of its merged block, else itself. */
export function anchorOf(t: Table, r: number, c: number): { r: number; c: number } {
  const m = mergeAt(t, r, c)
  return m ? { r: m.r0, c: m.c0 } : { r, c }
}
/** Merge a block into one cell: its texts in the top left one, a line each (nothing is lost), blocks it touches taken in. */
export function mergeCells(t: Table, s: Rect): Table {
  let b = norm(s)
  let ms = mergesOf(t)
  for (let grew = true; grew; ) {
    grew = false
    for (const m of ms) {
      if (!overlaps(m, b)) continue
      b = { r0: Math.min(b.r0, m.r0), c0: Math.min(b.c0, m.c0), r1: Math.max(b.r1, m.r1), c1: Math.max(b.c1, m.c1) }
      ms = ms.filter((x) => x !== m)
      grew = true
    }
  }
  if (b.r0 === b.r1 && b.c0 === b.c1) return clone(t)
  const o = clone(t)
  const texts: string[] = []
  for (let r = b.r0; r <= b.r1; r++)
    for (let c = b.c0; c <= b.c1; c++) {
      if (o.rows[r][c].trim()) texts.push(o.rows[r][c].trim())
      o.rows[r][c] = ''
    }
  o.rows[b.r0][b.c0] = texts.join('\n')
  return putMerges(o, [...ms, b])
}
/** Split the merged block cell (r, c) is in back into its cells (the text stays in the top left one). */
export const splitCell = (t: Table, r: number, c: number): Table => putMerges(clone(t), mergesOf(t).filter((m) => !(r >= m.r0 && r <= m.r1 && c >= m.c0 && c <= m.c1)))

// ------------------------------------------------------------------ LaTeX (P5.15.6 Copy as LaTeX, P5.15.8)

/** A cell's markdown → LaTeX: maths kept, the special characters escaped, bold / italic / code / links turned. */
export function texCell(s: string): string {
  const esc = (x: string): string =>
    x
      .replace(/\\/g, '\u0000')
      .replace(/([&%#_{}$])/g, '\\$1')
      .replace(/~/g, '\\textasciitilde{}')
      .replace(/\^/g, '\\textasciicircum{}')
      .replace(/\u0000/g, '\\textbackslash{}')
  const re = /(\$[^$\n]+\$)|\*\*(.+?)\*\*|(?<![*\w])[*_](.+?)[*_](?![*\w])|`([^`]+)`|\[\[([^\]|]+)(?:\|([^\]]+))?\]\]|\[([^\]]+)\]\([^)]*\)|(\n)|\[([ xX])\]/g
  let out = ''
  let i = 0
  for (let m = re.exec(s); m; m = re.exec(s)) {
    out += esc(s.slice(i, m.index))
    i = m.index + m[0].length
    if (m[1]) out += m[1]
    else if (m[2] !== undefined) out += `\\textbf{${texCell(m[2])}}`
    else if (m[3] !== undefined) out += `\\emph{${texCell(m[3])}}`
    else if (m[4] !== undefined) out += `\\texttt{${esc(m[4])}}`
    else if (m[5] !== undefined) out += esc(m[6] ?? m[5])
    else if (m[7] !== undefined) out += texCell(m[7])
    else if (m[8]) out += ' '
    else out += m[9] === ' ' ? '$\\square$' : '$\\boxtimes$'
  }
  return (out + esc(s.slice(i))).trim()
}

/** The table as LaTeX (booktabs; columns of numbers as siunitx S columns, the best bold), ready for the paper. */
export function toLatex(t: Table, opts: { caption?: string; label?: string } = {}): string {
  const L = looks(t)
  const n = cols(t)
  const hr = headerRow(t)
  const spec = ids(n).map((c) => (L.num[c] ? 'S' : (t.align[c] ?? 'l'))).join(' ')
  const line = (cells: string[]): string => `    ${cells.join(' & ')} \\\\`
  const cellTex = (r: number, c: number): string => {
    const head = hr && r === 0
    if (L.num[c] && !head) {
      const v = numberOf(L.shown[r][c])
      if (v === null) return L.shown[r][c].trim() ? `{${texCell(L.shown[r][c])}}` : ''
      const x = plainNumber(L.shown[r][c]) ? L.shown[r][c].trim().replace(/[  ]/g, '').replace('−', '-') : String(v)
      return L.bold[r][c] ? `\\bfseries ${x}` : x
    }
    const x = texCell(t.rows[r][c])
    const y = L.bold[r][c] ? `\\textbf{${x}}` : x
    return L.num[c] && head ? `{${y}}` : y
  }
  const out = ['\\begin{table}[t]', '  \\centering']
  const caption = opts.caption ?? t.caption
  const label = opts.label ?? t.label
  if (caption) out.push(`  \\caption{${texCell(caption)}}`)
  if (label) out.push(`  \\label{${label}}`)
  out.push(`  \\begin{tabular}{${spec}}`, '    \\toprule')
  // P5.15.9: merged cells as \multicolumn (across columns) and \multirow (across rows)
  const ms = mergesOf(t)
  let multirow = false
  t.rows.forEach((_, r) => {
    const cells: string[] = []
    for (let c = 0; c < n; ) {
      const sp = L.span[r][c]
      if (sp) {
        let x = cellTex(r, c)
        if (sp.rs > 1) {
          x = `\\multirow{${sp.rs}}{*}{${x}}`
          multirow = true
        }
        if (sp.cs > 1) x = `\\multicolumn{${sp.cs}}{${t.align[c] ?? 'c'}}{${x}}`
        cells.push(x)
        c += sp.cs
        continue
      }
      // under a block merged across rows: its columns, empty
      const m = ms.find((x) => r >= x.r0 && r <= x.r1 && c >= x.c0 && c <= x.c1)!
      const w = m.c1 - m.c0 + 1
      cells.push(w > 1 ? `\\multicolumn{${w}}{${t.align[m.c0] ?? 'c'}}{}` : '')
      c = m.c1 + 1
    }
    out.push(line(cells))
    if (hr && r === 0) out.push('    \\midrule')
  })
  if (L.foot) out.push('    \\midrule', line(L.foot.cells.map((x, c) => (L.num[c] ? x : texCell(x)))))
  out.push('    \\bottomrule', '  \\end{tabular}', '\\end{table}')
  if (multirow) out.unshift('% needs \\usepackage{multirow}')
  return out.join('\n')
}

// ------------------------------------------------------------------ in and out (P5.15.2, P5.15.4)

/** Tab-separated values: what Excel and Sheets put on the clipboard (quoted cells may hold tabs or line breaks). */
export function toTSV(cells: string[][]): string {
  const q = (s: string): string => (/[\t\n"]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s)
  return cells.map((r) => r.map(q).join('\t')).join('\n')
}

/** Read delimited text (TSV or CSV): quotes may hold the delimiter, line breaks and "" for a quote. */
export function parseDelimited(text: string, sep: '\t' | ',' | ';'): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cur = ''
  let q = false
  const s = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '')
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (q) {
      if (ch === '"' && s[i + 1] === '"') {
        cur += '"'
        i++
      } else if (ch === '"') q = false
      else cur += ch
    } else if (ch === '"' && cur.trim() === '') {
      q = true
      cur = ''
    } else if (ch === sep) {
      row.push(cur.trim())
      cur = ''
    } else if (ch === '\n') {
      row.push(cur.trim())
      rows.push(row)
      row = []
      cur = ''
    } else cur += ch
  }
  row.push(cur.trim())
  rows.push(row)
  return rows
}

/** Rows → a table with a header row: rows padded to the widest. */
export function tableFromCells(cells: string[][]): Table {
  const n = Math.max(1, ...cells.map((r) => r.length))
  return { rows: cells.map((r) => Array.from({ length: n }, (_, c) => r[c] ?? '')), align: Array<Align>(n).fill(null), meta: {} }
}

/** Cells pasted as text, if the text is a table: TSV (Excel, Sheets), a markdown table, a LaTeX tabular, or CSV
 *  (strict: every line the same number of fields, at least two, and not sentences). Else null: plain text. */
export function cellsFromText(text: string): { cells: string[][]; table?: Table; kind: 'tsv' | 'csv' | 'md' | 'latex' } | null {
  const s = text.replace(/\r\n?/g, '\n').trim()
  if (!s) return null
  const md = parseTable(s)
  if (md) return { cells: md.rows, table: md, kind: 'md' }
  const tex = cellsFromLatex(s)
  if (tex) return { cells: tex, kind: 'latex' }
  const lines = s.split('\n')
  if (s.includes('\t')) {
    const rows = parseDelimited(s, '\t')
    const n = rows[0].length
    // (one row of cells comes with a web table too, so the HTML makes that one: see tablePaste.ts)
    if (n >= 2 && rows.length >= 2 && rows.every((r) => r.length === n)) return { cells: rows, kind: 'tsv' }
  }
  if (lines.length >= 2) {
    for (const sep of [',', ';'] as const) {
      const rows = parseDelimited(s, sep)
      const n = rows[0].length
      const sentence = (r: string[]): boolean => r.some((c) => /[.!?]$/.test(c) && c.split(/\s+/).length > 4)
      // two lines of prose with a comma each would line up too: two lines need a number in them
      const enough = rows.length >= 3 || rows.flat().some((c) => numberOf(c) !== null)
      if (n >= 2 && rows.length >= 2 && enough && rows.every((r) => r.length === n) && !rows.some(sentence)) return { cells: rows, kind: 'csv' }
    }
  }
  return null
}

/** A LaTeX tabular (with or without the table environment; booktabs rules, \hline, \multicolumn, \textbf …) → cells. */
export function cellsFromLatex(s: string): string[][] | null {
  const m = /\\begin\{(tabular\*?|tabularx|longtable)\}(?:\{[^}]*\})?\s*(\{(?:[^{}]|\{[^{}]*\})*\})([\s\S]*?)\\end\{\1\}/.exec(s)
  if (!m) return null
  let body = m[3]
  body = body
    .replace(/(?<!\\)%.*$/gm, '')
    .replace(/\\(toprule|midrule|bottomrule|hline|endhead|endfirsthead|endfoot|endlastfoot)(\[[^\]]*\])?/g, '')
    .replace(/\\(cmidrule|cline)(\([^)]*\))?\{[^}]*\}/g, '')
  const rows = body
    .split(/\\\\(?:\[[^\]]*\])?/)
    .map((r) => r.trim())
    .filter((r) => r)
  if (!rows.length) return null
  const unTex = (c: string): string => {
    let t = c.trim().replace(/^\\(bfseries|itshape|bf|it)\b\s*/, '')
    t = t.replace(/\\multicolumn\{\d+\}\{[^}]*\}\{((?:[^{}]|\{[^{}]*\})*)\}/g, '$1').replace(/\\multirow\{\d+\}\{[^}]*\}\{((?:[^{}]|\{[^{}]*\})*)\}/g, '$1')
    t = t.replace(/\\textbf\{((?:[^{}]|\{[^{}]*\})*)\}/g, '*$1*').replace(/\\(textit|emph)\{((?:[^{}]|\{[^{}]*\})*)\}/g, '_$2_').replace(/\\texttt\{((?:[^{}]|\{[^{}]*\})*)\}/g, '`$1`')
    t = t.replace(/\\(num|SI)\{([^}]*)\}(\{[^}]*\})?/g, '$2').replace(/\\%/g, '%').replace(/\\&/g, '&').replace(/\\_/g, '_')
    return t.trim()
  }
  const cells = rows.map((r) => r.split(/(?<!\\)&/).map(unTex))
  if (cells.length === 1 && cells[0].length < 2) return null
  return cells
}

/** Markdown for cells pasted where there is no table: a new table, header row on. */
export const mdFromCells = (cells: string[][]): string => tableToMd(tableFromCells(cells))

/** A block of cells as an HTML table (Word and Excel paste it as cells). Cell text is escaped, not rendered. */
export function toHTML(cells: string[][], header: boolean): string {
  const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>')
  const row = (r: string[], tag: 'th' | 'td'): string => `<tr>${r.map((c) => `<${tag}>${esc(c)}</${tag}>`).join('')}</tr>`
  return `<table>${cells.map((r, i) => row(r, header && i === 0 ? 'th' : 'td')).join('')}</table>`
}

/** Spreadsheet-style names: column 0 → A, 26 → AA; a cell (0, 1) → B1. */
export const colName = (c: number): string => (c < 26 ? String.fromCharCode(65 + c) : colName(Math.floor(c / 26) - 1) + colName(c % 26))
