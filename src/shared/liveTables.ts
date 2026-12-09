// P5.15.9 · Live tables: the rows of a ```tickets or ```csv block (shared/tables.ts reads the block), worked out from
// the tickets or the file each time they change. Pure: the editor, the preview and the tests share it.
import { STATUSES, STATUS_LABEL, type Ticket, type TicketStatus } from './tickets'
import { parseDelimited, setMeta, setStatusCol, sortOf, sortOrder, type Align, type Live, type Table } from './tables'

// ------------------------------------------------------------------ tickets

/** The columns a ticket table can have, and their headings. */
export const TICKET_COLS: Record<string, string> = {
  key: 'Key',
  title: 'Title',
  status: 'Status',
  type: 'Type',
  labels: 'Labels',
  deadline: 'Deadline',
  updated: 'Updated',
  created: 'Created'
}
export const DEFAULT_TICKET_COLS = ['key', 'title', 'status', 'labels']

const statusWord = (w: string): TicketStatus | 'open' | null => {
  const k = w.toLowerCase().replace(/[\s_-]+/g, '')
  if (k === 'open') return 'open'
  return k === 'backlog' ? 'backlog' : k === 'todo' ? 'todo' : k === 'doing' || k === 'inprogress' ? 'doing' : k === 'done' ? 'done' : null
}

/** A ticket filter, as the board's (words, #label, *star, !high) plus status:todo,doing (status:open = not done),
 *  -status:done and type:bug. */
export function ticketFilter(q: string): (t: Ticket) => boolean {
  const tests: ((t: Ticket) => boolean)[] = []
  for (const raw of q.trim().split(/\s+/).filter(Boolean)) {
    const not = raw.startsWith('-') && raw.length > 1
    const w = not ? raw.slice(1) : raw
    const m = /^(status|type|label):(.+)$/i.exec(w)
    let test: (t: Ticket) => boolean
    if (m && m[1].toLowerCase() === 'status') {
      const want = m[2].split(',').map(statusWord).filter(Boolean)
      test = (t) => want.some((s) => (s === 'open' ? t.status !== 'done' : s === t.status))
    } else if (m && m[1].toLowerCase() === 'type') {
      const want = m[2].toLowerCase().split(',')
      test = (t) => want.includes(t.type)
    } else if (m) {
      const want = m[2].toLowerCase().split(',')
      test = (t) => t.labels.some((l) => want.includes(l.toLowerCase()))
    } else if (w.startsWith('#') && w.length > 1) {
      test = (t) => t.labels.some((l) => l.toLowerCase() === w.slice(1).toLowerCase())
    } else if (w === '*' || w === '*star') {
      test = (t) => !!t.star
    } else if (w === '!' || w === '!high') {
      test = (t) => !!t.high
    } else {
      const lw = w.toLowerCase()
      test = (t) => `${t.key} ${t.title} ${t.body}`.toLowerCase().includes(lw)
    }
    tests.push(not ? (t) => !test(t) : test)
  }
  return (t) => tests.every((f) => f(t))
}

const day = (iso: string | undefined | null): string => (iso ? iso.slice(0, 10) : '')

/** The ticket table: a heading row, then the tickets matching the filter (as on the board: by status, then rank).
 *  `keys`: each row's ticket (the heading row's is ''). */
export function ticketRows(all: Ticket[], live: Live): { rows: string[][]; keys: string[]; columns: string[] } {
  const columns = (live.columns ?? DEFAULT_TICKET_COLS).filter((c) => c in TICKET_COLS)
  if (!columns.length) columns.push(...DEFAULT_TICKET_COLS)
  const ok = ticketFilter(live.arg)
  const list = all.filter(ok).sort((a, b) => STATUSES.indexOf(a.status) - STATUSES.indexOf(b.status) || a.rank - b.rank)
  const cell = (t: Ticket, c: string): string => {
    switch (c) {
      case 'key':
        return `[${t.key}](ticket:${t.key})`
      case 'title':
        return t.title
      case 'status':
        return STATUS_LABEL[t.status]
      case 'type':
        return t.type
      case 'labels':
        return t.labels.map((l) => `#${l}`).join(' ')
      case 'deadline':
        return day(t.deadline)
      case 'updated':
        return day(t.updated)
      case 'created':
        return day(t.created)
      default:
        return ''
    }
  }
  return {
    rows: [columns.map((c) => TICKET_COLS[c]), ...list.map((t) => columns.map((c) => cell(t, c)))],
    keys: ['', ...list.map((t) => t.key)],
    columns
  }
}

// ------------------------------------------------------------------ CSV

/** The rows of a CSV / TSV file's text (the separator found from the first line: tab, ; or ,). */
export function csvCells(text: string, path = ''): string[][] {
  const first = text.split(/\r?\n/, 1)[0] ?? ''
  const count = (ch: string): number => first.split(ch).length - 1
  const sep = /\.tsv$/i.test(path) || count('\t') > Math.max(count(','), count(';')) ? '\t' : count(';') > count(',') ? ';' : ','
  const rows = parseDelimited(text, sep)
  const n = Math.max(1, ...rows.map((r) => r.length))
  return rows.filter((r) => r.some((x) => x.trim())).map((r) => Array.from({ length: n }, (_, c) => r[c] ?? ''))
}

/** At most this many rows are drawn (a long file says how many more there are). */
export const LIVE_MAX_ROWS = 300

// ------------------------------------------------------------------ the table drawn

export interface LiveResult {
  table: Table
  /** tickets: each row's ticket key ('' for the heading row) */
  keys?: string[]
  /** the columns' names (tickets), for their looks */
  columns?: string[]
  /** rows not drawn (past LIVE_MAX_ROWS) */
  more: number
  /** why there are no rows (the file can't be read …) */
  error?: string
}

/** A live table, filled in: its rows (sorted as asked), its alignment and its settings, caption and label kept. */
export function liveTable(base: Table, live: Live, rows: string[][], extra: { keys?: string[]; columns?: string[]; error?: string } = {}): LiveResult {
  const n = Math.max(1, ...rows.map((r) => r.length))
  const all = rows.length ? rows.map((r) => Array.from({ length: n }, (_, c) => r[c] ?? '')) : [['']]
  const align: Align[] = Array.from({ length: n }, (_, c) => live.align[c] ?? null)
  let t: Table = { ...base, rows: all, align, meta: { ...base.meta } }
  delete t.meta.header // a live table always has its heading row
  if (extra.columns) {
    const s = extra.columns.indexOf('status')
    if (s >= 0) t = setStatusCol(t, s, true)
  }
  // sorted as asked (the keys follow their rows)
  let keys = extra.keys
  const sort = sortOf(t)
  if (sort && sort.c < n) {
    const ro = sortOrder(t, sort.c, sort.dir)
    t = { ...t, rows: ro.map((i) => t.rows[i]) }
    keys = keys && ro.map((i) => keys![i])
  } else if (sort) t = setMeta(t, 'sort', '')
  const more = Math.max(0, t.rows.length - 1 - LIVE_MAX_ROWS)
  if (more) {
    t = { ...t, rows: t.rows.slice(0, LIVE_MAX_ROWS + 1) }
    keys = keys?.slice(0, LIVE_MAX_ROWS + 1)
  }
  return { table: t, keys, columns: extra.columns, more, error: extra.error }
}
