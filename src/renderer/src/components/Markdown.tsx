// Compact markdown renderer for notes (P5.2): headings, paragraphs, lists, tasks, quotes and clip blocks, code
// fences, inline code/bold/italic/links, $maths$ / $$display$$ (KaTeX), @citekey chips and [[links]].
import { cloneElement, isValidElement, useEffect, useReducer, type ReactNode } from 'react'
import { captionOf, findImages, imageRow, type Img } from './noteImages'
import katex from 'katex'
import 'katex/dist/katex.min.css'
import { classHighlighter, highlightCode } from '@lezer/highlight'
import type { Parser } from '@lezer/common'
import { pythonLanguage } from '@codemirror/lang-python'
import { javascriptLanguage, typescriptLanguage } from '@codemirror/lang-javascript'
import { jsonLanguage } from '@codemirror/lang-json'
import { mathError, readMathBlock } from '@shared/mathBlock'
import { texMacros } from './texMacros'
import { isWebUrl, webLink } from './mdLink'
import { parseRefCard, parseRefUrl } from '@shared/quote'
import { findTables, headerCol, headerRow, looks, parseTableRef, refText, sortOf, statusOfText, type Table, type TableAt } from '@shared/tables'
import { STATUS_COLOUR, STATUS_LABEL } from '@shared/tickets'
import { useNoteIndex } from './noteCards'
import { goToTable } from './noteTables'
import { liveResult, onLiveChange, watchCsv } from './liveData'
import { useData } from '@/state/data'

const PARSERS: Record<string, Parser> = {
  python: pythonLanguage.parser, py: pythonLanguage.parser, python3: pythonLanguage.parser,
  javascript: javascriptLanguage.parser, js: javascriptLanguage.parser, jsx: javascriptLanguage.parser,
  typescript: typescriptLanguage.parser, ts: typescriptLanguage.parser, tsx: typescriptLanguage.parser,
  json: jsonLanguage.parser
}

/** Fenced code block with syntax highlighting (tok-* classes, styled in base.css) for known languages. */
function codeBlock(code: string, lang: string, k: string): ReactNode {
  const p = PARSERS[lang.toLowerCase()]
  const out: ReactNode[] = []
  if (p) {
    let i = 0
    highlightCode(code, p.parse(code), classHighlighter, (text, cls) => out.push(cls ? <span key={i++} className={cls}>{text}</span> : text), () => out.push('\n'))
  } else out.push(code)
  return (
    <pre key={k} className="md-pre">
      {lang && <span className="md-pre-lang">{lang}</span>}
      <code>{out}</code>
    </pre>
  )
}

/** P5.12 · how citations and ticket keys render: the desktop plugs in its smart chips (main.tsx); elsewhere (the
 *  phone) a citation stays a plain @key chip and ticket keys stay text. Returns null when it isn't a chip. */
type ChipRenderer = (kind: 'cite' | 'ticket' | 'event', key: string, page: number | undefined, k: string, quote?: string, label?: string) => ReactNode | null
type SmartOpener = (kind: 'cite' | 'ticket', key: string, page?: number, passage?: string) => void
let chipRenderer: ChipRenderer | null = null
let opener: SmartOpener | null = null
/** P5.13: and how a reference link ([passage](cite:key#page=7)) opens its paper at the passage, and a link to a
 *  ticket's file its ticket. */
export const setChipRenderer = (f: ChipRenderer, open?: SmartOpener): void => void ((chipRenderer = f), (opener = open ?? null))
/** P5.12 · a ticket on a line of its own renders as its card (desktop only; null: not a ticket, so it stays text);
 *  P5.14: so does a note link ([[Title]]: `key` is the whole link).
 *  `onDelete` takes the line out of the note, when the note can be edited from here. */
type CardRenderer = (key: string, k: string, onDelete?: () => void) => ReactNode | null
let cardRenderer: CardRenderer | null = null
export const setCardRenderer = (f: CardRenderer): void => void (cardRenderer = f)
/** P10.5.5 · render without the desktop's smart chips and cards (a slide's text: plain HTML that works anywhere); a
 *  citation shows as `cite` writes it. */
/** P10.5.13: every link keeps where it goes as data-go (cite:key#page=7, note:…, ticket:…, event:…, #slide-5, a URL),
 *  which the presenter follows (a jump link). */
/** P10.5.18: `card`, a slide's own cards (plain HTML that keeps where it goes) for a ticket, note, reference or event
 *  on a line of its own. */
export function withPlainChips<T>(cite: (key: string, page?: number) => string, f: () => T, card?: CardRenderer): T {
  const was = [chipRenderer, cardRenderer, goLinks] as const
  chipRenderer = (kind, key, page, k, day, label) =>
    kind === 'cite' ? (
      <span key={k} className="md-cite" data-cite={key} data-go={`cite:${key}${page ? `#page=${page}` : ''}`}>{cite(key, page)}</span>
    ) : kind === 'ticket' ? (
      <span key={k} className="md-link" data-go={`ticket:${key}`}>{label ?? key}</span>
    ) : (
      <span key={k} className="md-link" data-go={`event:${key}${day ? `#${day}` : ''}`}>{label ?? 'Event'}</span>
    )
  cardRenderer = card ?? null
  goLinks = true
  try {
    return f()
  } finally {
    ;[chipRenderer, cardRenderer, goLinks] = was
  }
}
let goLinks = false
/** A link in a slide's text: a plain <a> that keeps its target. */
const goLink = (url: string, text: ReactNode, k: string): ReactNode => (
  <a key={k} className={parseRefUrl(url) ? 'md-reflink' : 'md-link'} href={url} data-go={url}>{text}</a>
)
// P5.14: and a link to a note ([[Title]]) on a line of its own, its note's card
// a ticket's link ([MX-12](ticket:MX-12)) or a note's ([[Title]]) on a line of its own: the card's key
// a ticket's link, a note's [[link]] or a reference, [@key] (P5.18), on a line of its own: its card
const TICKET_LINE = /^\s*(?:\[[^\]\n]{0,200}\]\(ticket:([A-Z][A-Z0-9]{1,9}-\d{1,5})\)|(\[\[[^\]\n]{1,200}\]\])|(\[@[a-z][\w:.-]*\w\]))\s*$/i
/** on a slide (P10.5.18), an event's link on a line of its own is a card too: its key is the link (event:<id>#<day>) */
const EVENT_LINE = /^\s*\[[^\]\n]{0,200}\]\((event:[^)\s]+)\)\s*$/i
const isCardLine = (l: string): boolean => !!cardRenderer && (TICKET_LINE.test(l) || (goLinks && EVENT_LINE.test(l)))
const cardKey = (l: string): string => {
  const e = goLinks ? EVENT_LINE.exec(l) : null
  if (e) return e[1]
  const m = TICKET_LINE.exec(l)!
  return m[1] ?? m[2] ?? m[3]
}

/** Plain text, with ticket keys (MX-12) as chips when there's a renderer and the ticket exists. */
function textWithTickets(t: string, k: string): ReactNode[] {
  // a bare key (MX-12) is just text: a ticket is its link, [MX-12](ticket:MX-12) (see the links below)
  void k
  return [t]
}

export interface MdHandlers {
  onCite?: (key: string) => void
  onLink?: (title: string) => void
  onToggleTask?: (line: number) => void
  /** take a line out of the note (a ticket card's Delete) */
  onDeleteLine?: (line: number) => void
  citeExists?: (key: string) => boolean
  /** resolve a relative image path (e.g. inbox/photo.jpg) to a URL */
  resolveImg?: (path: string) => string
  /** P5.15.8: this note's labelled tables (filled in by Markdown), for the "Table 2" links */
  tables?: Map<string, { n: number; caption: string }>
}

function math(src: string, display: boolean): ReactNode {
  try {
    return <span dangerouslySetInnerHTML={{ __html: katex.renderToString(src, { displayMode: display, throwOnError: true, strict: 'ignore', macros: texMacros() }) }} />
  } catch (e) {
    // A mistake in the TeX (the user's to fix): show the source plus one short reason, not KaTeX's red dump.
    return (
      <span className="md-math-err" title={src}>
        <code>{display ? `$$ ${src} $$` : `$${src}$`}</code> · {mathError(e)}
      </span>
    )
  }
}

// Maths follows the editor (notesLive): $$x$$ inline display, and $x$ with no space just inside the dollars and no
// digit straight after (so "$5 and $10" stays text).
const INLINE = /(!\[[^\]]*\]\([^)]+\)(?:\{[^}\n]*\})?|\$\$[^$\n]+\$\$|(?<![\\$])\$(?=[^\s$])[^$\n]*?[^\s\\$]\$(?![$\d])|(?<![\\$])\$[^\s$\\]\$(?![$\d])|`[^`]+`|\*\*[^*]+\*\*|\*[^*\s][^*]*\*|(?<![\w])_[^_\s][^_\n]*?_(?!\w)|\[\[[^\]]+\]\]|\[@[a-z][\w:.-]*\w(?:,[^\]\n]*)?\](?!\()|\[[^\]]+\]\([^)]+\)|<https?:\/\/[^\s>]+>|https?:\/\/[^\s)]+|@[a-z][\w-]*\d{2,4}[\w-]*)/gi

/** `quote`: the passage of the reference card this text is in (its citation chip lands on it, P5.13). */
function inline(text: string, h: MdHandlers, keyBase: string, quote?: string): ReactNode[] {
  const out: ReactNode[] = []
  let last = 0
  let i = 0
  for (const m of text.matchAll(INLINE)) {
    if (m.index! > last) out.push(...textWithTickets(text.slice(last, m.index), `${keyBase}-p${i}`))
    const t = m[0]
    const k = `${keyBase}-${i++}`
    if (t.startsWith('![')) {
      const im = findImages(t)[0]
      out.push(<NoteImg key={k} im={im} h={h} />)
    } else if (t.startsWith('$$')) out.push(<span key={k}>{math(t.slice(2, -2), true)}</span>)
    else if (t.startsWith('$')) out.push(<span key={k}>{math(t.slice(1, -1), false)}</span>)
    else if (t.startsWith('`')) out.push(<code key={k} className="md-code">{t.slice(1, -1)}</code>)
    else if (t.startsWith('**')) out.push(<strong key={k}>{t.slice(2, -2)}</strong>)
    // *single asterisks* are bold in mille-X notes (as in the editor); _underscores_ are italic.
    else if (t.startsWith('*')) out.push(<strong key={k}>{t.slice(1, -1)}</strong>)
    else if (t.startsWith('_')) out.push(<em key={k}>{t.slice(1, -1)}</em>)
    else if (t.startsWith('[@')) {
      const cm = /^\[@([^,\]\s]+)(?:,\s*(?:p\.|pp\.|page)\s*(\d+))?/i.exec(t)!
      out.push(chipRenderer?.('cite', cm[1], cm[2] ? Number(cm[2]) : undefined, k, quote) ?? <span key={k} className="md-cite" onClick={() => h.onCite?.(cm[1])}>@{cm[1]}{cm[2] ? `, p. ${cm[2]}` : ''}</span>)
    } else if (t.startsWith('[[')) out.push(<span key={k} className="md-wikilink" data-go={goLinks ? `note:${t.slice(2, -2)}` : undefined} onClick={() => h.onLink?.(t.slice(2, -2))}>{t.slice(2, -2)}</span>)
    else if (t.startsWith('[')) {
      const mm = t.match(/\[([^\]]+)\]\(([^)]+)\)/)!
      const url = mm[2].replace(/^<|>$/g, '')
      const ref = parseRefUrl(url)
      // D32: a calendar event (copied in the calendar): its chip
      const ev = /^event:([\w-]+)(?:#(\d{4}-\d{2}-\d{2}))?$/.exec(url)
      // P5.13: a reference link: the passage, linking to its place in the paper
      const ticket = /[\\/]tickets[\\/]([A-Z][A-Z0-9]{1,9}-\d{1,5})\.md$/.exec(url)?.[1]
      const tk = /^ticket:([A-Z][A-Z0-9]{1,9}-\d{1,5})$/.exec(url)?.[1]
      const tabRef = parseTableRef(url)
      if (tabRef) out.push(<TableRefLink key={k} text={mm[1]} url={url} r={tabRef} here={h.tables} />)
      else if (ev) out.push(chipRenderer?.('event', ev[1], undefined, k, ev[2], mm[1]) ?? <span key={k}>{mm[1]}</span>)
      // P5.12: a ticket's link: its chip
      else if (tk) out.push(chipRenderer?.('ticket', tk, undefined, k, undefined, goLinks ? mm[1] : undefined) ?? <span key={k}>{mm[1]}</span>)
      else if (goLinks) out.push(goLink(url, mm[1], k))
      else if (ref) out.push(<a key={k} className="md-reflink" data-spec-id="P5.13" href="#" title={`@${ref.key}${ref.page ? `, p. ${ref.page}` : ''} · click to open at the passage`} onClick={(e) => { e.preventDefault(); opener?.('cite', ref.key, ref.page, mm[1]) }}>{mm[1]}</a>)
      // a link to a ticket's file (Copy › Markdown link) opens the ticket on the board
      else if (ticket && opener) out.push(<a key={k} className="md-link" href="#" title={`${ticket} · open on the board`} onClick={(e) => { e.preventDefault(); opener?.('ticket', ticket) }}>{mm[1]}</a>)
      // Web links open in mille-X (hover for the default browser); file links open with their app, as before.
      else out.push(isWebUrl(url) ? webLink(url, mm[1], k) : <a key={k} className="md-link" onClick={(e) => { e.preventDefault(); window.millex?.invoke('shell:openExternal', url) }} href={url}>{mm[1]}</a>)
    } else if (t.startsWith('<')) out.push(goLinks ? goLink(t.slice(1, -1), t.slice(1, -1), k) : webLink(t.slice(1, -1), t.slice(1, -1), k))
    else if (t.startsWith('http')) out.push(goLinks ? goLink(t, t, k) : webLink(t, t, k))
    else if (t.startsWith('@') && chipRenderer) out.push(chipRenderer('cite', t.slice(1), undefined, k) ?? t)
    else if (t.startsWith('@')) {
      const key = t.slice(1)
      const ok = h.citeExists?.(key) ?? true
      out.push(<span key={k} className={`md-cite${ok ? '' : ' missing'}`} title={ok ? 'Citation · click to open' : 'Not in your library'} onClick={() => h.onCite?.(key)}>@{key}</span>)
    }
    last = m.index! + t.length
  }
  if (last < text.length) out.push(...textWithTickets(text.slice(last), `${keyBase}-end`))
  return out
}

const depthOf = (line: string): number => {
  const ws = /^[ \t]*/.exec(line)![0]
  return Math.min(4, Math.floor(ws.replace(/\t/g, '  ').length / 2))
}

// List items: - * + bullets, 1. 1) numbers, a) letters, i) roman numerals (as the editor, notesLists.ts).
const LIST_ITEM = /^(\s*)([-*+]|\d+[.)]|[a-zA-Z]\)|[ivxlcdmIVXLCDM]+\))\s/
// a box: after a bullet, after a number or letter ("1. [ ] x"), or at the line's start ("[ ] x", "[] x")
const TASK_ITEM = /^\s*(?:[-*+]\s+|\d+[.)]\s+|[a-zA-Z]\)\s+)?\[( |x)?\](?=\s|$)/i
const BULLET_MARKS = ['•', '◦', '▪']

function NoteImg({ im, h, caption = '', n = 0, k = '' }: { im: Img; h: MdHandlers; caption?: string; n?: number; k?: string }): ReactNode {
  const src = /^(https?|millex-file|data):/.test(im.path) ? im.path : h.resolveImg?.(im.path) ?? im.path
  const sized = im.width !== null
  const img = (
    <img
      src={src}
      alt={im.alt}
      style={{ width: sized ? (caption ? '100%' : `${im.width}%`) : undefined, maxWidth: '100%', maxHeight: sized ? undefined : 480, flex: sized ? '0 0 auto' : '0 1 auto', minWidth: 0, borderRadius: 8, border: '1px solid var(--line)', display: 'block', margin: '6px 0' }}
    />
  )
  if (!caption) return img
  // P5.8: a captioned picture is a figure, its caption under it
  return (
    <figure className="md-fig" data-spec-id="P5.8" style={{ width: sized ? `${im.width}%` : undefined, flex: sized ? '0 0 auto' : '0 1 auto' }}>
      {img}
      <figcaption>
        <b>Figure {n}.</b> {inline(caption, h, `fig-${k}`)}
      </figcaption>
    </figure>
  )
}

/** P5.15.8 · a link to a table: "Table 2" with the number it has now (red when there's no such table); click: go to it. */
function TableRefLink({ text, url, r, here }: { text: string; url: string; r: { note: string | null; label: string }; here?: Map<string, { n: number; caption: string }> }): ReactNode {
  const info = useNoteIndex((s) => (r.note ? s.byName.get(r.note) : undefined))
  const t = r.note ? (info?.tables.get(r.label) ?? (info ? here?.get(r.label) : undefined)) : here?.get(r.label)
  const where = r.note ? (info ? ` in “${info.title}”` : '') : ''
  return (
    <a
      className={`md-link md-tabref${t ? '' : ' broken'}`}
      data-spec-id="P5.15.8"
      href="#"
      title={t ? `Table ${t.n}${where}${t.caption ? ` · ${t.caption}` : ''}` : `No table labelled ${r.label}${where}`}
      onClick={(e) => {
        e.preventDefault()
        goToTable(e.currentTarget, url, e.shiftKey)
      }}
    >
      {t ? refText(text, t.n) : text}
    </a>
  )
}

/** P5.15 · a table as in the editor: header row and column, alignment, numbers right-aligned in mono, a ticked box
 *  at a cell's start, line breaks in a cell. Wide tables scroll sideways. */
function TableView({ t, h, k, n, live }: { t: Table; h: MdHandlers; k: string; n: number; live?: { columns?: string[]; note?: string; error?: boolean } }): ReactNode {
  const hr = headerRow(t)
  const hc = headerCol(t)
  const L = looks(t)
  const num = L.num
  const sort = live ? sortOf(t) : null
  const widthRow = t.align.map((_, c) => L.span.findIndex((row) => row[c]?.cs === 1))
  const fig = (n: number): ReactNode => (n > 0 ? <span className="tb-pad">{'\u2007'.repeat(n)}</span> : null)
  const cell = (raw: string, r: number, c: number): ReactNode => {
    const sp = L.span[r][c]
    if (!sp) return null // inside a merged block (P5.15.9)
    const head = (r === 0 && hr) || (c === 0 && hc)
    const text = L.shown[r][c] ?? raw
    const a = t.align[c] ?? (num[c] && !(r === 0 && hr) ? 'r' : null)
    const pill = L.status[c] && !(r === 0 && hr)
    const cls = [a ? `al-${a}` : '', num[c] && !(r === 0 && hr) ? 'num' : '', pill ? 'tb-st' : '', live?.columns?.[c] ? `tb-col-${live.columns[c]}` : '', L.colour[r][c] ? `c-${L.colour[r][c]}` : '', L.bold[r][c] ? 'best' : ''].filter(Boolean).join(' ') || undefined
    const style = r === widthRow[c] && L.widths[c] ? { width: L.widths[c]! } : undefined
    const span = { rowSpan: sp.rs > 1 ? sp.rs : undefined, colSpan: sp.cs > 1 ? sp.cs : undefined }
    if (pill) {
      const st = statusOfText(text)
      const body = text.trim() ? <span className="tb-pill" style={{ ['--pill' as string]: st ? STATUS_COLOUR[st] : '#7D8794' }}>{st ? STATUS_LABEL[st] : text}</span> : null
      return <td key={c} className={cls} style={style} {...span}>{body}</td>
    }
    const lines = text.split('\n')
    const body = lines.map((line, j) => {
      const task = /^\s*\[( |x|X)?\](?:\s|$)/.exec(line)
      const ticked = !!task?.[1] && task[1] !== ' '
      const rest = inline(task ? line.slice(task[0].length) : line, h, `${k}-${r}-${c}-${j}`)
      return (
        <span key={j}>
          {j > 0 && <br />}
          {task && <span className={`md-box${ticked ? ' on' : ''}`}>{ticked ? '✓' : ''}</span>}
          {ticked ? <span className="md-done">{rest}</span> : rest}
          {j === lines.length - 1 && fig(L.pad[r][c])}
        </span>
      )
    })
    const arrow = r === 0 && hr && sort?.c === c ? <span className="tb-sort on">{sort.dir === 'desc' ? '↓' : '↑'}</span> : null
    return head ? <th key={c} className={cls} style={style} {...span}>{body}{arrow}</th> : <td key={c} className={cls} style={style} {...span}>{body}</td>
  }
  return (
    <div className={`tb-wrap md-table${live ? ' live' : ''}${live?.columns ? ' live-tickets' : ''}`} data-spec-id={live ? 'P5.15.9' : 'P5.15'} data-label={t.label}>
      {t.caption && (
        <div className="tb-cap has" data-spec-id="P5.15.8">
          <span className="tb-cap-n">Table {n}</span>
          <span className="tb-cap-text">{inline(t.caption, h, `${k}-cap`)}</span>
        </div>
      )}
      <div className="tb-scroll">
        <table className={`tb style-${L.style}`}>
          {hr && (
            <thead>
              <tr>{t.rows[0].map((x, c) => cell(x, 0, c))}</tr>
            </thead>
          )}
          <tbody>
            {t.rows.slice(hr ? 1 : 0).map((row, i) => (
              <tr key={i}>{row.map((x, c) => cell(x, i + (hr ? 1 : 0), c))}</tr>
            ))}
          </tbody>
          {L.foot && (
            <tfoot>
              <tr>
                {L.foot.cells.map((x, c) => (
                  <td key={c} className={num[c] ? `num al-${t.align[c] ?? 'r'}` : undefined}>
                    {x}
                    {fig(L.foot!.pad[c])}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {live?.note && <div className={`tb-status${live.error ? ' warn' : ''}`}>{live.note}</div>}
    </div>
  )
}

/** P5.15.9 · a live table in the preview: its rows from the tickets or its file, redrawn when they change. */
function LiveTableView({ at, h, k }: { at: TableAt; h: MdHandlers; k: string }): ReactNode {
  const [, redraw] = useReducer((x: number) => x + 1, 0)
  useData((s) => s.data?.tickets) // the tickets changed: drawn again
  const path = at.live!.kind === 'csv' ? at.live!.arg.trim() : ''
  useEffect(() => onLiveChange(redraw), [])
  useEffect(() => (path ? watchCsv(path) : undefined), [path])
  const res = liveResult(at)
  const note = res.error ?? (res.more ? `${res.table.rows.length - 1} of ${res.table.rows.length - 1 + res.more} rows` : '')
  return <TableView t={res.table} h={h} k={k} n={at.n} live={{ columns: res.columns, note, error: !!res.error }} />
}

export function Markdown({ src, h = {} }: { src: string; h?: MdHandlers }): ReactNode {
  const lines = src.split('\n')
  const found = findTables(lines)
  const tables = new Map(found.map((t) => [t.first, t]))
  let fig = 0 // P5.8: captioned pictures, numbered down the note
  // P5.15.8: the labelled tables' numbers, for the links to them
  h = { ...h, tables: new Map(found.filter((t) => t.table.label).map((t) => [t.table.label!, { n: t.n, caption: t.table.caption ?? '' }])) }
  const blocks: ReactNode[] = []
  // Every block carries the line it starts on (data-line), so a double-click can open the editor right there.
  let start = 0
  const push = (b: ReactNode): void => void blocks.push(isValidElement(b) ? cloneElement(b as React.ReactElement<Record<string, unknown>>, { 'data-line': start }) : b)
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    const k = `b${i}`
    start = i
    if (!l.trim()) continue
    const tb = tables.get(i)
    if (tb) {
      push(tb.live ? <LiveTableView key={k} at={tb} h={h} k={k} /> : <TableView key={k} t={tb.table} h={h} k={k} n={tb.n} />)
      i = tb.last
    } else if (l.startsWith('```')) {
      const body: string[] = []
      while (i + 1 < lines.length && !lines[i + 1].startsWith('```')) body.push(lines[++i])
      i++
      push(codeBlock(body.join('\n'), l.slice(3).trim().split(/\s/)[0] ?? '', k))
    } else if (l.trim().startsWith('$$')) {
      const m = readMathBlock(lines, i)
      if (m) {
        push(<div key={k} className="md-math">{math(m.tex, true)}</div>)
        i = m.end
      } else {
        // The user's to fix: say so briefly and carry on rendering the rest of the note normally.
        push(<div key={k} className="md-math-err">Line {i + 1}: maths block opened with $$ but never closed. Add a line with $$ after the maths.</div>)
      }
    } else if (/^#{1,4}\s/.test(l)) {
      const lvl = l.match(/^#+/)![0].length
      push(<div key={k} className={`md-h md-h${lvl}`}>{inline(l.replace(/^#+\s*/, ''), h, k)}</div>)
    } else if (/^>\s?\[!(clip|claude)\]/i.test(l)) {
      const src2 = l.replace(/^>\s?\[!\w+\]\s*/i, '')
      const body: string[] = []
      while (lines[i + 1]?.startsWith('>')) body.push(lines[++i].replace(/^>\s?/, ''))
      const claude = /\[!claude\]/i.test(l)
      push(
        <div key={k} className="md-clip" style={{ borderColor: claude ? '#5A3A2E' : undefined }}>
          <span className="mono" style={{ fontSize: 10, fontWeight: 700, color: claude ? '#D97757' : '#7FB8FF' }}>{claude ? 'CLAUDE' : 'CLIP'}</span>
          <div>{inline(body.join(' '), h, k)}</div>
          {src2 && <span className="muted" style={{ fontSize: 12 }}>{inline(src2, h, k + 's')}</span>}
        </div>
      )
    } else if (l.startsWith('>')) {
      const body: string[] = [l.replace(/^>\s?/, '')]
      while (lines[i + 1]?.startsWith('>')) body.push(lines[++i].replace(/^>\s?/, ''))
      // P5.13: a reference card (a quote ending in its citation): Ctrl+click it to land on the passage
      const card = parseRefCard(body.join('\n'))
      push(
        <blockquote key={k} className={`md-quote${card ? ' ref' : ''}`} data-go={goLinks && card ? `cite:${card.key}${card.page ? `#page=${card.page}` : ''}` : undefined} onClick={card ? (e) => { if ((e.ctrlKey || e.metaKey) && opener) { e.preventDefault(); opener('cite', card.key, card.page, card.passage) } } : undefined}>
          {inline(body.join(' '), h, k, card?.passage)}
        </blockquote>
      )
    } else if (TASK_ITEM.test(l)) {
      const done = /\[x\]/i.test(l)
      const line = i
      const mark = /^\s*(\d+[.)]|[a-zA-Z]\))\s/.exec(l)?.[1]
      push(
        <div key={k} className="md-task" style={{ marginLeft: depthOf(l) * 22 }} onClick={() => h.onToggleTask?.(line)}>
          {mark && <span className="md-li-mark">{mark}</span>}
          <span className={`md-box${done ? ' on' : ''}`}>{done ? '✓' : ''}</span>
          <span className={done ? 'md-done' : undefined}>{inline(l.replace(TASK_ITEM, '').trimStart(), h, k)}</span>
        </div>
      )
    } else if (LIST_ITEM.test(l)) {
      const items: { text: string; line: number }[] = [{ text: l, line: i }]
      while (lines[i + 1] && LIST_ITEM.test(lines[i + 1]) && !TASK_ITEM.test(lines[i + 1])) items.push({ text: lines[++i], line: i })
      // Depth from indentation (a stack, so 2-, 3- or 4-space nesting all work). Bullets show • ◦ ▪ by depth;
      // numbers, letters and roman numerals show as written (1. / a) / iv)).
      const stack: number[] = []
      const els = items.map(({ text, line }, j) => {
        const m = LIST_ITEM.exec(text)!
        const w = m[1].replace(/\t/g, '    ').length
        while (stack.length && w < stack[stack.length - 1]) stack.pop()
        if (!stack.length || w > stack[stack.length - 1]) stack.push(w)
        const d = stack.length - 1
        const bullet = /^[-*+]$/.test(m[2])
        return (
          <div key={j} className="md-li" data-line={line} style={{ marginLeft: d * 22 }}>
            <span className={`md-li-mark${bullet ? ' bullet' : ''}`}>{bullet ? BULLET_MARKS[d % 3] : m[2]}</span>
            <span>{inline(text.slice(m[0].length), h, `${k}-${j}`)}</span>
          </div>
        )
      })
      push(<div key={k} className="md-list">{els}</div>)
    } else if (imageRow(l)) {
      // P5.8: a line of only pictures is a row, side by side, each at its {width=…%}.
      // Their alt text is their caption (pandoc's figures), "Figure n." numbered down the note.
      push(<div key={k} className="md-img-row">{imageRow(l)!.map((im, j) => { const c = captionOf(im); return <NoteImg key={j} im={im} h={h} caption={c} n={c ? ++fig : 0} k={`${k}-${j}`} /> })}</div>)
    } else if (isCardLine(l) && cardRenderer!(cardKey(l), k)) {
      const at = i
      push(cardRenderer!(cardKey(l), k, h.onDeleteLine ? () => h.onDeleteLine!(at) : undefined))
    } else {
      const para: string[] = [l]
      while (lines[i + 1]?.trim() && !/^(#|>|```|\$\$)/.test(lines[i + 1]) && !LIST_ITEM.test(lines[i + 1]) && !TASK_ITEM.test(lines[i + 1]) && !imageRow(lines[i + 1]) && !isCardLine(lines[i + 1]) && !tables.has(i + 1)) para.push(lines[++i])
      push(<p key={k} className="md-p">{inline(para.join(' '), h, k)}</p>)
    }
  }
  return <div className="md">{blocks}</div>
}
