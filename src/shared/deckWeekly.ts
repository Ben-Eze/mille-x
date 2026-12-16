// P10.5.11 / P10.5.15–16 · the weekly deck, the pure parts (shared by the deck editor, main and the unit tests):
// slide layouts and how a slide changes layout, the footer and logo (CSS made from the deck's settings), the theme's
// colours and fonts, the dates a deck moves on to when it's copied for next week, and the markdown of snapshots
// (tickets, the calendar, deadlines, a note's section) and of the references slide.

export interface R {
  l: number
  t: number
  w: number
  h: number
}

// ------------------------------------------------------------------------------------------------ layouts

export type LayoutId = 'title' | 'content' | 'two' | 'section' | 'picture' | 'blank'

export const LAYOUTS: { id: LayoutId; label: string }[] = [
  { id: 'title', label: 'Title' },
  { id: 'content', label: 'Title + content' },
  { id: 'two', label: 'Two columns' },
  { id: 'section', label: 'Section' },
  { id: 'picture', label: 'Picture + caption' },
  { id: 'blank', label: 'Blank' }
]

/** A placeholder a layout places: `ph` names it (data-ph on the box); `pic` is a picture's place, the rest are text. */
export interface Slot {
  ph: 'title' | 'sub' | 'body' | 'left' | 'right' | 'pic' | 'caption'
  r: R
  /** how its text looks (inline style, besides the place) */
  style: string
}

const HEAD = 'font-size:64px;font-weight:700'
const TOP_TITLE: Slot = { ph: 'title', r: { l: 120, t: 90, w: 1680, h: 150 }, style: HEAD }

export function slotsOf(id: LayoutId | string | null | undefined): Slot[] {
  switch (id) {
    case 'title':
      return [
        { ph: 'title', r: { l: 160, t: 330, w: 1600, h: 220 }, style: 'font-size:96px;font-weight:700;text-align:center;justify-content:flex-end' },
        { ph: 'sub', r: { l: 160, t: 590, w: 1600, h: 140 }, style: 'font-size:44px;text-align:center;color:var(--muted)' }
      ]
    case 'content':
      return [TOP_TITLE, { ph: 'body', r: { l: 120, t: 280, w: 1680, h: 700 }, style: 'font-size:44px' }]
    case 'two':
      return [TOP_TITLE, { ph: 'left', r: { l: 120, t: 280, w: 820, h: 700 }, style: 'font-size:40px' }, { ph: 'right', r: { l: 980, t: 280, w: 820, h: 700 }, style: 'font-size:40px' }]
    case 'section':
      return [
        { ph: 'title', r: { l: 160, t: 380, w: 1600, h: 200 }, style: 'font-size:88px;font-weight:700;justify-content:flex-end' },
        { ph: 'sub', r: { l: 160, t: 600, w: 1600, h: 110 }, style: 'font-size:40px;color:var(--muted)' }
      ]
    case 'picture':
      return [TOP_TITLE, { ph: 'pic', r: { l: 260, t: 270, w: 1400, h: 640 }, style: '' }, { ph: 'caption', r: { l: 260, t: 930, w: 1400, h: 90 }, style: 'font-size:32px;text-align:center;color:var(--muted)' }]
    default:
      return []
  }
}

/** The layout a new slide after this one gets: the same, but a title slide is followed by title + content. */
export const nextLayout = (cur: string | null | undefined): LayoutId => (!cur || cur === 'title' || !LAYOUTS.some((l) => l.id === cur) ? 'content' : (cur as LayoutId))

/** Placeholders that stand for each other when a slide changes layout (the body becomes the left column…). */
const ALIAS: Record<string, string[]> = { body: ['left'], left: ['body'], sub: ['caption'], caption: ['sub'] }

export interface PlacedBox {
  id: string
  ph: string
  r: R
  /** nothing typed in it (an empty placeholder) */
  empty: boolean
}
export interface RelayoutPlan {
  /** untouched placeholders moved to the new layout's place (and look), renamed to its slot */
  move: { id: string; slot: Slot }[]
  /** slots nothing fills: new empty placeholders */
  add: Slot[]
  /** the old layout's empty placeholders that the new one has no place for */
  remove: string[]
}

const near = (a: R, b: R): boolean => Math.abs(a.l - b.l) <= 2 && Math.abs(a.t - b.t) <= 2 && Math.abs(a.w - b.w) <= 2 && Math.abs(a.h - b.h) <= 2

/** P10.5.11 · changing a slide's layout. A layout is not a binding master: only placeholders still where the old
 *  layout put them ("untouched") move; one the user moved or resized keeps its place (but still fills its slot). */
export function relayoutPlan(boxes: PlacedBox[], from: string | null | undefined, to: LayoutId): RelayoutPlan {
  const old = slotsOf(from)
  const plan: RelayoutPlan = { move: [], add: [], remove: [] }
  const used = new Set<string>()
  for (const slot of slotsOf(to)) {
    const b = boxes.find((x) => !used.has(x.id) && x.ph === slot.ph) ?? boxes.find((x) => !used.has(x.id) && (ALIAS[slot.ph] ?? []).includes(x.ph))
    if (!b) {
      plan.add.push(slot)
      continue
    }
    used.add(b.id)
    const was = old.find((s) => s.ph === b.ph)
    if (!was || near(was.r, b.r)) plan.move.push({ id: b.id, slot })
  }
  for (const b of boxes) if (!used.has(b.id) && b.empty) plan.remove.push(b.id)
  return plan
}

// ------------------------------------------------------------------------------------------------ footer and logo

export type Corner = 'tl' | 'tr' | 'bl' | 'br'
export interface Foot {
  number: boolean
  /** the deck's date (YYYY-MM-DD), shown in the footer; null: no date */
  date: string | null
  text: string
  /** the logo's file in the deck (assets/…), drawn in a corner of every slide */
  logo: string | null
  corner: Corner
}
export const NO_FOOT: Foot = { number: false, date: null, text: '', logo: null, corner: 'tr' }

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const isoDay = /^(\d{4})-(\d{2})-(\d{2})$/

/** "15 Dec 2026" */
export function fmtDay(iso: string): string {
  const m = isoDay.exec(iso)
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : iso
}
export const dayIso = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** The footer's settings, kept as attributes of <style id="mx-foot"> (so the CSS beside them can be made again). */
export function readFoot(attr: (n: string) => string | null): Foot {
  const show = (attr('data-show') ?? '').split(/\s+/)
  const date = attr('data-date')
  const corner = attr('data-corner') as Corner | null
  return {
    number: show.includes('number'),
    date: show.includes('date') && date && isoDay.test(date) ? date : null,
    text: show.includes('text') ? attr('data-text') ?? '' : '',
    logo: attr('data-logo') || null,
    corner: corner && ['tl', 'tr', 'bl', 'br'].includes(corner) ? corner : 'tr'
  }
}
export function footAttrs(f: Foot): Record<string, string | null> {
  return {
    'data-show': [f.number && 'number', f.date && 'date', f.text.trim() && 'text'].filter(Boolean).join(' ') || null,
    'data-date': f.date,
    'data-text': f.text.trim() || null,
    'data-logo': f.logo,
    'data-corner': f.logo ? f.corner : null
  }
}
export const hasFoot = (f: Foot): boolean => f.number || !!f.date || !!f.text.trim() || !!f.logo

const cssStr = (s: string): string => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, ' ')}"`

/** The CSS for the footer (date · text at the left, the slide's number at the right, from data-n) and the logo (a
 *  picture in one corner of every slide). None of it on title slides' footers, nor on hidden slides' numbers. */
export function footCss(f: Foot): string {
  const out: string[] = []
  const left = [f.date ? fmtDay(f.date) : '', f.text.trim()].filter(Boolean).join('   ·   ')
  const base = 'position: absolute; bottom: 30px; font: 24px/1 var(--font); color: var(--muted); z-index: 50; pointer-events: none;'
  if (left) out.push(`section.slide::before { content: ${cssStr(left)}; ${base} left: 60px; }`)
  if (f.number) out.push(`section.slide[data-n]::after { content: attr(data-n); ${base} right: 60px; }`)
  if (left || f.number) out.push('section.slide[data-layout="title"]::before, section.slide[data-layout="title"]::after { content: none; }')
  if (f.logo) {
    const [v, h] = [f.corner[0] === 't' ? 'top 40px' : 'bottom 40px', f.corner[1] === 'l' ? 'left 60px' : 'right 60px']
    out.push(`section.slide { background-image: url("${f.logo.replace(/"/g, '%22')}"); background-repeat: no-repeat; background-size: auto 72px; background-position: ${h} ${v}; }`)
  }
  return out.join('\n')
}

/** Each slide's number as shown in the footer: shown slides counted, hidden ones skipped (they get none). */
export function slideNumbers(hidden: boolean[]): (number | null)[] {
  let n = 0
  return hidden.map((h) => (h ? null : ++n))
}

// ------------------------------------------------------------------------------------------------ theme

export interface Palette {
  id: string
  label: string
  bg: string
  fg: string
  muted: string
  accent: string
}
export const PALETTES: Palette[] = [
  { id: 'paper', label: 'Paper', bg: '#ffffff', fg: '#1d2024', muted: '#6b7280', accent: '#c2410c' },
  { id: 'ivory', label: 'Ivory', bg: '#fbf8f1', fg: '#2a2622', muted: '#7a7064', accent: '#a0522d' },
  { id: 'sky', label: 'Sky', bg: '#f5f8fc', fg: '#14213d', muted: '#5c6b82', accent: '#1f6feb' },
  { id: 'forest', label: 'Forest', bg: '#f6f8f4', fg: '#1f2a1f', muted: '#66735f', accent: '#2f7d4a' },
  { id: 'night', label: 'Night', bg: '#15181d', fg: '#eef1f5', muted: '#98a2b3', accent: '#f2a541' },
  { id: 'navy', label: 'Navy', bg: '#0f1b33', fg: '#f3f6fb', muted: '#9fb0cc', accent: '#5fd3c4' }
]
export const FONT_PAIRS: { label: string; head: string; body: string }[] = [
  { label: 'Inter', head: "'Inter', 'Segoe UI', system-ui, sans-serif", body: "'Inter', 'Segoe UI', system-ui, sans-serif" },
  { label: 'Serif', head: "Georgia, 'Times New Roman', serif", body: "Georgia, 'Times New Roman', serif" },
  { label: 'Serif titles', head: "Georgia, 'Times New Roman', serif", body: "'Inter', 'Segoe UI', system-ui, sans-serif" },
  { label: 'Segoe', head: "'Segoe UI', system-ui, sans-serif", body: "'Segoe UI', system-ui, sans-serif" },
  { label: 'Mono titles', head: "'Cascadia Code', Consolas, monospace", body: "'Segoe UI', system-ui, sans-serif" }
]

/** A variable of the theme's :root rule (e.g. --bg), or null. */
export function themeVar(css: string, name: string): string | null {
  const root = /:root\s*\{([^}]*)\}/.exec(css)
  if (!root) return null
  const m = new RegExp(`(?:^|;|\\s)${name.replace(/[-]/g, '\\-')}\\s*:\\s*([^;]+)`).exec(root[1])
  return m ? m[1].trim() : null
}
/** The theme's CSS with these :root variables set (added when missing; a :root rule made if there's none). */
export function setThemeVars(css: string, vars: Record<string, string>): string {
  const root = /:root\s*\{([^}]*)\}/.exec(css)
  let body = root ? root[1] : ' '
  for (const [k, v] of Object.entries(vars)) {
    const re = new RegExp(`(^|;|\\s)(${k.replace(/[-]/g, '\\-')})\\s*:\\s*[^;]+`)
    body = re.test(body) ? body.replace(re, (_m, p: string) => `${p}${k}: ${v}`) : `${body.replace(/\s*$/, '')}${/;\s*$|^\s*$/.test(body) ? '' : ';'} ${k}: ${v}; `
  }
  return root ? `${css.slice(0, root.index)}:root {${body}}${css.slice(root.index + root[0].length)}` : `:root {${body}}\n${css}`
}
/** The rule that gives titles the heading font (added to the theme once). */
export const HEAD_RULE = 'section.slide [data-ph="title"], section.slide .title { font-family: var(--font-head, var(--font)); }'

// ------------------------------------------------------------------------------------------------ dates: next week's deck

/** The next meeting after `last` on the same weekday, on or after today (15 Dec → 22 Dec, or later if weeks passed). */
export function nextWeekly(last: string, today: Date): string {
  const m = isoDay.exec(last)
  if (!m) return dayIso(today)
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  const t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  do d.setDate(d.getDate() + 7)
  while (d < t0)
  return dayIso(d)
}

/** The ways a day is written in a title or on a slide, longest first. */
function dayForms(iso: string): string[] {
  const m = isoDay.exec(iso)
  if (!m) return []
  const [y, mo, d] = [m[1], Number(m[2]), Number(m[3])]
  const [mon, month] = [MONTHS[mo - 1], MONTHS_LONG[mo - 1]]
  const dd = String(d).padStart(2, '0')
  const mm = String(mo).padStart(2, '0')
  return [
    `${d} ${month} ${y}`, `${month} ${d}, ${y}`, `${d} ${mon} ${y}`, `${mon} ${d}, ${y}`, iso, `${dd}/${mm}/${y}`, `${d}/${mo}/${y}`, `${dd}.${mm}.${y}`,
    `${d} ${month}`, `${month} ${d}`, `${d} ${mon}`, `${mon} ${d}`,
    // a deck's folder name (slugified title)
    `${d}-${mon.toLowerCase()}-${y}`, `${d}-${mon.toLowerCase()}`, `${mon.toLowerCase()}-${d}`
  ]
}
const reEsc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')

/** Every way `from` is written in `text`, written as `to` instead (same form). */
export function shiftDates(text: string, from: string, to: string): string {
  const a = dayForms(from)
  const b = dayForms(to)
  if (!a.length || !b.length) return text
  const re = new RegExp(`(?<!\\w)(${a.map(reEsc).join('|')})(?!\\w)`, 'g')
  return text.replace(re, (s) => b[a.indexOf(s)] ?? s)
}

/** A day written in a deck's title or name (2026-12-15, 15 Dec 2026, 15-dec…), given the year to assume. */
export function dayIn(text: string, year: number): string | null {
  const iso = /(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/.exec(text)
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`
  const mon = MONTHS.map((x) => x.toLowerCase())
  const dm = /(?<![\w])(\d{1,2})[\s-]+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*(?:[\s,-]+(\d{4}))?/i.exec(text)
  const md = /(?<![\w])(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s-]+(\d{1,2})(?:,?[\s-]+(\d{4}))?(?![\d])/i.exec(text)
  const hit = dm ? { d: dm[1], m: dm[2], y: dm[3] } : md ? { d: md[2], m: md[1], y: md[3] } : null
  if (!hit) return null
  const mi = mon.indexOf(hit.m.toLowerCase().slice(0, 3))
  return `${hit.y ?? year}-${String(mi + 1).padStart(2, '0')}-${hit.d.padStart(2, '0')}`
}

// ------------------------------------------------------------------------------------------------ snapshots

/** P10.5.15 · what a snapshot shows: data-snap="tickets:doing" | "week" | "deadlines" | "note:<name>#<heading>" | "refs". */
export type SnapKind = 'tickets' | 'week' | 'deadlines' | 'note' | 'refs'
export const snapKind = (v: string | null | undefined): SnapKind | null => {
  const k = (v ?? '').split(':')[0] as SnapKind
  return ['tickets', 'week', 'deadlines', 'note', 'refs'].includes(k) ? k : null
}

export const TICKET_SETS: { id: string; label: string }[] = [
  { id: 'doing', label: 'In progress' },
  { id: 'star', label: 'Starred' },
  { id: 'todo', label: 'To do' },
  { id: 'done7', label: 'Done this week' },
  { id: 'high', label: 'High priority (open)' },
  { id: 'open', label: 'All open' }
]

export interface SnapTicket {
  key: string
  title: string
  status: string
  star?: boolean
  high?: boolean
  done?: string
  deadline?: string
  rank: number
}
const STATUS_LABEL: Record<string, string> = { backlog: 'Backlog', todo: 'To do', doing: 'In progress', done: 'Done' }
const cell = (s: string): string => s.replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim()
const shortDay = (iso: string): string => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : `${d.getDate()} ${MONTHS[d.getMonth()]}`
}

/** The tickets of one set (TICKET_SETS), as a markdown table whose keys link to the tickets. */
export function ticketsMd(all: SnapTicket[], set: string, now: Date): string {
  const week = now.getTime() - 7 * 86400000
  const pick = all.filter((t) => {
    switch (set) {
      case 'doing': return t.status === 'doing'
      case 'star': return !!t.star && t.status !== 'done'
      case 'todo': return t.status === 'todo'
      case 'done7': return t.status === 'done' && !!t.done && Date.parse(t.done) >= week
      case 'high': return !!t.high && t.status !== 'done'
      default: return t.status !== 'done'
    }
  })
  if (!pick.length) return `*No tickets: ${(TICKET_SETS.find((s) => s.id === set)?.label ?? set).toLowerCase()}*`
  const order = ['doing', 'todo', 'backlog', 'done']
  pick.sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || a.rank - b.rank)
  const due = pick.some((t) => t.deadline)
  const rows = pick.map((t) => `| [${t.key}](ticket:${t.key}) | ${cell(t.title)} | ${STATUS_LABEL[t.status] ?? t.status} |${due ? ` ${t.deadline ? shortDay(t.deadline) : ''} |` : ''}`)
  return [`| Ticket | What | Status |${due ? ' Due |' : ''}`, `| --- | --- | --- |${due ? ' --- |' : ''}`, ...rows].join('\n')
}

export interface SnapEntry {
  title: string
  at: Date
  allDay: boolean
  kind: string
  key?: string
  eventId?: string
  project?: string
}
const hm = (d: Date): string => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const what = (e: SnapEntry): string => (e.key ? `[${e.key}](ticket:${e.key}) ${cell(e.title)}` : e.eventId ? `[${cell(e.title)}](event:${e.eventId})` : cell(e.title))

/** A week of the calendar (events and ticket dates), as a table: day, time, what. */
export function weekMd(entries: SnapEntry[]): string {
  if (!entries.length) return '*Nothing in the calendar this week*'
  let last = ''
  const rows = entries.map((e) => {
    const day = `${WD[e.at.getDay()]} ${e.at.getDate()} ${MONTHS[e.at.getMonth()]}`
    const show = day === last ? '' : day
    last = day
    return `| ${show} | ${e.allDay ? '' : hm(e.at)} | ${what(e)}${e.kind === 'deadline' ? ' (due)' : ''} |`
  })
  return ['| Day | Time | What |', '| --- | --- | --- |', ...rows].join('\n')
}

/** Upcoming deadlines (tickets' and deadline events), as a table: due, what. */
export function deadlinesMd(entries: SnapEntry[]): string {
  if (!entries.length) return '*No deadlines coming up*'
  const rows = entries.map((e) => `| ${WD[e.at.getDay()]} ${e.at.getDate()} ${MONTHS[e.at.getMonth()]}${e.allDay ? '' : ` ${hm(e.at)}`} | ${what(e)} |`)
  return ['| Due | What |', '| --- | --- |', ...rows].join('\n')
}

/** The headings of a note (for picking a section): level and text. */
export function noteHeadings(md: string): { level: number; text: string }[] {
  const out: { level: number; text: string }[] = []
  let fence = false
  for (const l of md.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(l)) fence = !fence
    const m = !fence && /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(l)
    if (m) out.push({ level: m[1].length, text: m[2] })
  }
  return out
}

/** A note's section: from its heading to the next heading of the same or a higher level (the heading itself left
 *  out: it becomes the slide's title). No heading: the whole note. Pictures (in the note's folder) are left out. */
export function sectionMd(md: string, heading: string | null): string {
  const lines = md.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '').split(/\r?\n/)
  let from = 0
  let to = lines.length
  if (heading) {
    let fence = false
    let level = 0
    for (let i = 0; i < lines.length; i++) {
      if (/^\s*(```|~~~)/.test(lines[i])) fence = !fence
      const m = !fence && /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(lines[i])
      if (!m) continue
      if (!level && m[2] === heading) {
        level = m[1].length
        from = i + 1
      } else if (level && m[1].length <= level) {
        to = i
        break
      }
    }
    if (!level) return ''
  }
  return lines
    .slice(from, to)
    .filter((l) => !/^\s*!\[[^\]]*\]\((?!https?:)[^)]*\)\s*(\{[^}]*\})?\s*$/.test(l))
    .join('\n')
    .replace(/^\s*\n+|\n\s*$/g, '')
    .replace(/\n{3,}/g, '\n\n')
}

/** P10.5.16 · the papers cited in the deck, in order of first citation: [@key], @key, cite:key links. */
export function citedKeys(texts: string[]): string[] {
  const out: string[] = []
  const add = (k: string): void => {
    const key = k.replace(/[.,;:]+$/, '')
    if (key && !out.includes(key)) out.push(key)
  }
  for (const t of texts) {
    for (const m of t.matchAll(/(?:\bcite:|(?<![\w@.])@)([A-Za-z][\w:.-]*\w)/g)) add(m[1])
  }
  return out
}
