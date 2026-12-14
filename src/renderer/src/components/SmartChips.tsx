// P5.12 · Smart chips, as in Confluence / Jira: a citation (`[@key, p. 7]`, `@key`) shows as the paper's chip
// ("📄 Vlachas 2020 · p. 7"); a ticket key (MX-12) as the ticket's chip (type, key, title, status lozenge). In notes
// (the editor and the preview) and in ticket descriptions. Click: a card with more about it; Ctrl+click: go there
// (the paper at that page, the ticket on the board). One markup builder serves the editor's widgets and React.
import { useEffect, useRef, type ReactNode } from 'react'
import { create } from 'zustand'
import type { Item } from '@shared/types'
import { STATUS_LABEL, TYPE_COLOUR, type Ticket } from '@shared/tickets'
import { kindOf } from '@shared/web'
import { itemById, paneFor, shortLabel, useData, api, authorsShort } from '@/state/data'
import { openItem } from '@/state/open'
import { useStore } from '@/state/store'
import { rememberCardCopy, rememberTicketCopy } from '@/state/clips'
import { copyEvent, eventAt, eventWhen, revealEvent, useCal } from '@/state/calendar'
import { EVENT_TYPE, type CalEvent } from '@shared/calendar'
import { MONTHS, clock } from '@shared/when'
import { STATUS_COLOURS, TYPE_LABEL, themed } from './colours'
import { Icon, iconSvg, type IconName } from './iconSet'

/** `[@key]`, `[@key, p. 7]` (group 1, 2: any key, as PDFs without metadata get keys like anonndterm; not a
 *  [@text](link)) or a bare `@key` (group 3: needs a year-like number, so @someone stays text). */
export const CITE_RE = /\[@([a-z][\w:.-]*\w)(?:,\s*(?:p\.|pp\.|page)\s*(\d+))?[^\]\n]*\](?!\()|(?<![\w@[])@([a-z][\w-]*\d{2,4}[\w-]*)/gi
/** A ticket key (MX-12): a chip only when that ticket exists, and not inside a path or file name (tickets/MX-12.md). */
export const TICKET_RE = /(?<![\w/\\.-])([A-Z][A-Z0-9]{1,9}-\d{1,5})(?![\w-]|\.\w)/g

/** P5.18 · a reference on a line of its own, `[@key]`: its card. */
export const PAPER_LINE = /^[ \t]*\[@([a-z][\w:.-]*\w)\][ \t]*$/i

const KIND_ICON: Record<string, IconName> = { paper: 'page', video: 'play', web: 'computer', code: 'code' }
const KIND_COLOUR: Record<string, string> = themed({ paper: '#E58B6B', video: '#FF5C5C', web: '#5FD39A', code: '#7FD3C8' })
const TICKET_ICON: Record<Ticket['type'], IconName> = { task: 'tasks', bug: 'bug', idea: 'bulb' }
const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

export const itemByKey = (key: string): Item | undefined => useData.getState().data?.allItems.find((i) => i.key === key)
export const ticketByKey = (key: string): Ticket | undefined => useData.getState().data?.tickets?.find((t) => t.key === key)

/** The chip's markup (data-* carry what to open: the paper, its page, and the passage quoted, to land on it). */
export function chipHTML(kind: 'cite' | 'ticket', key: string, page?: number, quote?: string): string {
  if (kind === 'cite') {
    const it = itemByKey(key)
    if (!it) return `<span class="sc-chip sc-cite missing" data-sc="cite" data-key="${esc(key)}" title="@${esc(key)} isn't in your library">${iconSvg('page', 12)}<span class="sc-t">@${esc(key)}</span></span>`
    const k = kindOf(it.type)
    const q = quote ? ` data-quote="${esc(quote.slice(0, 400))}"` : ''
    return `<span class="sc-chip sc-cite" data-sc="cite" data-key="${esc(key)}"${page ? ` data-page="${page}"` : ''}${q} title="${esc(it.title)}\nclick: more · Ctrl+click: open${quote ? ' at the passage' : page ? ` at p. ${page}` : ''}"><span class="sc-ic" style="color:${KIND_COLOUR[k]}">${iconSvg(KIND_ICON[k], 12)}</span><span class="sc-t">${esc(shortLabel(it).split(' · ')[0])}</span>${page ? `<span class="sc-sub">p. ${page}</span>` : ''}</span>`
  }
  const t = ticketByKey(key)
  if (!t) return esc(key)
  return `<span class="sc-chip sc-ticket${t.status === 'done' ? ' done' : ''}" data-sc="ticket" data-key="${esc(key)}" title="${esc(`${t.key}: ${t.title}`)}\nclick: more · Ctrl+click: open on the board"><span class="sc-ic" style="color:${TYPE_COLOUR[t.type]}">${iconSvg(TICKET_ICON[t.type], 12)}</span><span class="sc-key">${esc(t.key)}</span><span class="sc-t">${esc(t.title)}</span><span class="sc-loz s-${t.status}">${esc(STATUS_LABEL[t.status])}</span></span>`
}

/** D32 · a calendar event's chip: a little calendar page (day, month) in the event type's colour, its time and title,
 *  so it reads apart from a paper (author year) and a ticket (key, status) at a glance. `day`: the day of a repeat it
 *  was copied from; `label`: the link's text, shown if the event has gone. */
export const eventById = (id: string): CalEvent | undefined => useCal.getState().data?.events.find((e) => e.id === id)
export function eventChipHTML(id: string, day: string | undefined, label: string): string {
  const ev = eventById(id)
  if (!ev) return `<span class="sc-chip sc-event gone" data-sc="event" data-key="${esc(id)}" title="This event isn't in the calendar any more">${iconSvg('calendar', 12)}<span class="sc-t">${esc(label)}</span></span>`
  const at = eventAt(ev, day)
  const t = EVENT_TYPE[ev.type]
  return `<span class="sc-chip sc-event" data-sc="event" data-key="${esc(id)}"${day ? ` data-day="${esc(day)}"` : ''} style="--ev:${t.colour}" title="${esc(`${ev.title} · ${eventWhen(ev, at)}`)}\nclick: more · Ctrl+click: open in the calendar"><span class="sc-date"><b>${at.getDate()}</b>${MONTHS[at.getMonth()]}</span><span class="sc-ic" style="color:${t.colour}">${iconSvg(t.icon as IconName, 12)}</span>${ev.allDay ? '' : `<span class="sc-time">${clock(at)}</span>`}<span class="sc-t">${esc(ev.title)}</span></span>`
}

/** P5.12 · a ticket on a line of its own in a note: a card (type, key, status, title, labels, due, checklist). Under the
 *  hood the line is still just the key. Click: more · Ctrl+click: the board · right-click: Copy, Delete. `movable`:
 *  in the note editor, where it can be dragged up or down (its tooltip says so). */
export function ticketCardHTML(key: string, movable = false): string {
  const t = ticketByKey(key)
  if (!t) return esc(key)
  const tasks = [...t.body.matchAll(/^\s*[-*+]\s\[( |x)\]/gim)]
  const done = tasks.filter((m) => m[1].toLowerCase() === 'x').length
  const foot = [
    ...t.labels.map((l) => `<span class="tc-lab">${esc(l)}</span>`),
    t.deadline ? `<span class="tc-due">${iconSvg('clock', 11)}${esc(new Date(t.deadline).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }))}</span>` : '',
    tasks.length ? `<span class="tc-prog"><span class="sc-bar"><i style="width:${(done / tasks.length) * 100}%"></i></span>${done}/${tasks.length}</span>` : ''
  ].join('')
  return `<div class="tc-card${t.status === 'done' ? ' done' : ''}" data-sc="ticket" data-key="${esc(t.key)}" title="${esc(`${t.key}: ${t.title}`)}\nclick: more · Ctrl+click: open on the board · ${movable ? 'drag: move it in the note · ' : ''}right-click: copy, delete"><div class="tc-top"><span class="sc-ic" style="color:${TYPE_COLOUR[t.type]}">${iconSvg(TICKET_ICON[t.type], 14)}</span><span class="tc-key">${esc(t.key)}</span><span class="sc-loz s-${t.status}">${esc(STATUS_LABEL[t.status])}</span>${t.star ? '<span class="tc-star">★</span>' : ''}${t.high ? '<span class="sc-loz tc-high">HIGH</span>' : ''}</div><div class="tc-title">${esc(t.title)}</div>${foot ? `<div class="tc-foot">${foot}</div>` : ''}</div>`
}

/** P5.18 · a reference on a line of its own in a note: its card (what it is, its status, title, authors, year, where
 *  from). Under the hood the line is `[@key]`. Click: more · Ctrl+click: open it · right-click: Copy, Delete. */
export function paperCardHTML(key: string, movable = false): string {
  const it = itemByKey(key)
  if (!it) return esc(`[@${key}]`)
  const k = kindOf(it.type)
  const col = STATUS_COLOURS[it.status]
  const where = it.venue || (it.url ? hostOf(it.url) : '')
  const sub = [it.authors.length ? authorsShort(it) : '', it.year, where].filter(Boolean).join(' · ')
  return `<div class="tc-card pc-card" data-sc="cite" data-key="${esc(key)}" style="border-left-color:${KIND_COLOUR[k]}" title="${esc(it.title)}\nclick: more · Ctrl+click: open · ${movable ? 'drag: move it in the note · ' : ''}right-click: copy, delete"><div class="tc-top"><span class="sc-ic" style="color:${KIND_COLOUR[k]}">${iconSvg(KIND_ICON[k], 14)}</span><span class="pc-kind">${esc(TYPE_LABEL[it.type])}</span><span class="sc-loz" style="background:${col}26;color:${col}">${LOZ_STATUS[it.status]}</span></div><div class="tc-title">${esc(it.title)}</div>${sub ? `<div class="tc-foot">${esc(sub)}</div>` : ''}</div>`
}
const hostOf = (u: string): string => {
  try {
    return new URL(u).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

/** P5.18 · copy a reference so that pasting it into a note gives its card (its name and link anywhere else). Gives
 *  it a citation key first if it has none. */
export async function copyItemRef(it: Item): Promise<void> {
  const key = it.key || (await api<string | null>('item:ensureKey', it.id))
  if (!key) return
  const text = [shortLabel(it), it.url].filter(Boolean).join(' · ')
  await api('clipboard:write', text)
  rememberCardCopy(text, `[@${key}]`)
  useStore.getState().toast(`Copied ${shortLabel(it).split(' · ')[0]} · paste it in a note for its card`, 'ok')
}

/** P5.18 · a reference row starts a drag: dropped in a note, its card; anywhere else, its name and link. */
export function dragItemRef(e: React.DragEvent, it: Item): void {
  e.dataTransfer.setData('text/millex-item', it.id)
  e.dataTransfer.setData('text/plain', [shortLabel(it), it.url].filter(Boolean).join(' · '))
  e.dataTransfer.effectAllowed = 'copy'
  e.stopPropagation() // a row in a side card: not the card itself being dragged (to swap panes)
}

/** P5.18 · the markdown a reference dragged into a note becomes: its card (a key given first if it has none). */
export async function itemRefMd(id: string): Promise<string | null> {
  const it = itemById(id)
  const key = it?.key || (await api<string | null>('item:ensureKey', id).catch(() => null))
  return key ? `[@${key}]` : null
}

/** Copy a ticket so that pasting it into a note gives its card again (and its key anywhere else). */
export function copyTicketKey(key: string): void {
  void api('clipboard:write', key)
  rememberTicketCopy(key, key)
  useStore.getState().toast(`Copied ${key}`, 'ok')
}

/** The right-click menu of a ticket card in a note. `del` takes the card out of the note (not off the board); without
 *  it (a card where the text can't be edited) there's only Copy. */
export const useTicketMenu = create<{ at: { key: string; x: number; y: number; del?: () => void; copy?: () => void } | null }>(() => ({ at: null }))

/** A ticket's card in React (the notes preview): the same markup as in the editor. */
function TicketCard({ k, onDelete }: { k: string; onDelete?: () => void }): ReactNode {
  useData((s) => s.data?.tickets) // re-render when tickets change
  return (
    <div
      className="tc-wrap"
      data-spec-id="P5.12"
      dangerouslySetInnerHTML={{ __html: ticketCardHTML(k) }}
      onClick={(e) => { const el = (e.target as HTMLElement).closest<HTMLElement>('.tc-card'); if (el) chipClick(el, e) }} // on the card itself, not beside it
      onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); useTicketMenu.setState({ at: { key: k, x: e.clientX, y: e.clientY, del: onDelete } }) }}
    />
  )
}

/** P5.18 · a reference's card in React (the notes preview): the same markup as in the editor. */
function PaperCard({ k, onDelete }: { k: string; onDelete?: () => void }): ReactNode {
  useData((s) => s.data?.allItems) // re-render when items change
  return (
    <div
      className="tc-wrap"
      data-spec-id="P5.18"
      dangerouslySetInnerHTML={{ __html: paperCardHTML(k) }}
      onClick={(e) => { const el = (e.target as HTMLElement).closest<HTMLElement>('.tc-card'); if (el) chipClick(el, e) }}
      onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); paperMenu(k, e.clientX, e.clientY, onDelete) }}
    />
  )
}
export const renderPaperCard = (key: string, k: string, onDelete?: () => void): ReactNode | null => (itemByKey(key) ? <PaperCard key={k} k={key} onDelete={onDelete} /> : null)
/** A reference card's right-click menu: Copy (its card again) · Delete (out of the note). */
export function paperMenu(key: string, x: number, y: number, del?: () => void): void {
  const it = itemByKey(key)
  useTicketMenu.setState({ at: { key, x, y, del, copy: it ? () => void copyItemRef(it) : undefined } })
}

/** Markdown's ticket cards on the desktop (see setCardRenderer): only when the ticket exists. */
export function renderTicketCard(key: string, k: string, onDelete?: () => void): ReactNode | null {
  return ticketByKey(key) ? <TicketCard key={k} k={key} onDelete={onDelete} /> : null
}

function TicketCardMenu(): ReactNode {
  const at = useTicketMenu((s) => s.at)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!at) return
    const close = (): void => useTicketMenu.setState({ at: null })
    const off = (e: MouseEvent): void => void (!box.current?.contains(e.target as Node) && close())
    const key = (e: KeyboardEvent): void => void (e.key === 'Escape' && close())
    window.addEventListener('mousedown', off, true)
    window.addEventListener('keydown', key, true)
    window.addEventListener('blur', close)
    return () => {
      window.removeEventListener('mousedown', off, true)
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('blur', close)
    }
  }, [at])
  if (!at) return null
  const close = (): void => useTicketMenu.setState({ at: null })
  return (
    <div ref={box} className="popover fadein note-ctx" data-spec-id="P5.12" style={{ position: 'fixed', zIndex: 95, left: Math.min(at.x, window.innerWidth - 170), top: Math.min(at.y, window.innerHeight - 90), minWidth: 150 }} onContextMenu={(e) => e.preventDefault()}>
      <div className="menu-item row-flex" style={{ gap: 8 }} onClick={() => { if (at.copy) at.copy(); else copyTicketKey(at.key); close() }}><Icon name="copy" size={14} />Copy</div>
      {at.del && <div className="menu-item row-flex" style={{ gap: 8, color: 'var(--bad)' }} onClick={() => { at.del?.(); close() }}><Icon name="bin" size={14} />Delete</div>}
    </div>
  )
}

/** Go there: the paper (at the page, and at the passage when there's one: the Reader finds it and lights it up), or
 *  the ticket on the board. */
export function openSmart(kind: 'cite' | 'ticket' | 'event', key: string, page?: number, passage?: string): void {
  const s = useStore.getState()
  // an event: `passage` is the day (of a repeat) its chip is for
  if (kind === 'event') return revealEvent(key, passage)
  if (kind === 'cite') {
    const it = itemByKey(key)
    if (!it) return s.toast(`@${key} isn't in your library`, 'info')
    openItem(it)
    if ((page || passage) && paneFor(it) === 'reader') s.setPane('reader', { gotoPage: page, gotoText: passage })
    return
  }
  if (!ticketByKey(key)) return
  s.setPane('board', { sel: key, detail: key })
  s.openPane('board')
}

// ------------------------------------------------------------------ the card (click)

interface CardAt {
  kind: 'cite' | 'ticket' | 'event'
  key: string
  page?: number
  /** the passage it was quoted from (a reference card) */
  text?: string
  /** an event's day (one of a repeat's) */
  day?: string
  x: number
  y: number
}
export const useSmartCard = create<{ at: CardAt | null }>(() => ({ at: null }))

/** A click on a chip element: Ctrl+click goes there, a plain click opens its card under it. */
export function chipClick(el: HTMLElement, e: MouseEvent | React.MouseEvent): void {
  const kind = el.dataset.sc as 'cite' | 'ticket' | 'event' | undefined
  const key = el.dataset.key
  if (!kind || !key) return
  e.preventDefault()
  e.stopPropagation()
  const page = el.dataset.page ? Number(el.dataset.page) : undefined
  const text = el.dataset.quote || undefined
  const day = el.dataset.day || undefined
  if (e.ctrlKey || e.metaKey) {
    useSmartCard.setState({ at: null })
    return openSmart(kind, key, page, kind === 'event' ? day : text)
  }
  const r = el.getBoundingClientRect()
  const cur = useSmartCard.getState().at
  useSmartCard.setState({ at: cur && cur.key === key && cur.kind === kind ? null : { kind, key, page, text, day, x: r.left, y: r.bottom + 6 } })
}

/** A chip in React (Markdown previews, ticket descriptions): the same markup as in the editor. */
export function SmartChip({ kind, k, page, quote }: { kind: 'cite' | 'ticket'; k: string; page?: number; quote?: string }): ReactNode {
  useData((s) => (kind === 'cite' ? s.data?.allItems : s.data?.tickets)) // re-render when they change
  return <span className="sc-wrap" dangerouslySetInnerHTML={{ __html: chipHTML(kind, k, page, quote) }} onClick={(e) => { const el = (e.target as HTMLElement).closest<HTMLElement>('.sc-chip'); if (el) chipClick(el, e) }} />
}

const LOZ_STATUS: Record<string, string> = { unread: 'UNREAD', reading: 'READING', read: 'READ', key: 'KEY' }

/** The card a chip opens, and a ticket card's right-click menu. Mounted once in the app. */
export function SmartCard(): ReactNode {
  return (
    <>
      <ChipCard />
      <TicketCardMenu />
    </>
  )
}

/** The card a chip opens: enough to know what it is without leaving the note. */
function ChipCard(): ReactNode {
  const at = useSmartCard((s) => s.at)
  const data = useData((s) => s.data)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!at) return
    const off = (e: MouseEvent): void => {
      const t = e.target as HTMLElement
      if (box.current?.contains(t) || t.closest('.sc-chip, .tc-card')) return
      useSmartCard.setState({ at: null })
    }
    const esc2 = (e: KeyboardEvent): void => void (e.key === 'Escape' && useSmartCard.setState({ at: null }))
    window.addEventListener('mousedown', off, true)
    window.addEventListener('keydown', esc2, true)
    return () => {
      window.removeEventListener('mousedown', off, true)
      window.removeEventListener('keydown', esc2, true)
    }
  }, [at])
  if (!at || !data) return null
  const close = (): void => useSmartCard.setState({ at: null })
  const go = (): void => {
    close()
    openSmart(at.kind, at.key, at.page, at.kind === 'event' ? at.day : at.text)
  }
  const left = Math.max(8, Math.min(at.x, window.innerWidth - 380))
  const top = at.y + 300 > window.innerHeight ? Math.max(8, at.y - 330) : at.y
  if (at.kind === 'event') {
    const ev = eventById(at.key)
    if (!ev) return null
    const t = EVENT_TYPE[ev.type]
    const when = eventAt(ev, at.day)
    const end = ev.end && !ev.allDay ? new Date(new Date(ev.end).getTime() - new Date(ev.start).getTime() + when.getTime()) : null
    const proj = ev.project ? useCal.getState().data?.projects.find((p) => p.slug === ev.project)?.name ?? ev.project : null
    return (
      <div ref={box} className="sc-card fadein" data-spec-id="P12.1" style={{ left, top }}>
        <div className="row-flex" style={{ gap: 6 }}>
          <span style={{ color: t.colour, display: 'grid' }}><Icon name={t.icon as IconName} size={14} /></span>
          <span className="sc-card-kind">{t.label}</span>
          <span className="grow" />
          {ev.repeat && <span className="muted" style={{ fontSize: 11 }}>repeats</span>}
        </div>
        <strong className="sc-card-title">{ev.title}</strong>
        <span className="muted" style={{ fontSize: 12 }}>{eventWhen(ev, when)}{end ? `–${clock(end)}` : ''}{proj ? ` · ${proj}` : ''}</span>
        {ev.notes && <span className="sc-card-body">{ev.notes}</span>}
        <div className="row-flex sc-card-foot">
          <button className="btn pri" onClick={go}>Open in the calendar<span className="sc-kbd">Ctrl+click</span></button>
          <button className="btn" onClick={() => { copyEvent(ev, when); close() }}>Copy</button>
        </div>
      </div>
    )
  }
  if (at.kind === 'cite') {
    const it = itemByKey(at.key) ?? itemById(at.key)
    if (!it) return null
    const k = kindOf(it.type)
    return (
      <div ref={box} className="sc-card fadein" data-spec-id="P5.12" style={{ left, top }}>
        <div className="row-flex" style={{ gap: 6 }}>
          <span style={{ color: KIND_COLOUR[k], display: 'grid' }}><Icon name={KIND_ICON[k]} size={14} /></span>
          <span className="sc-card-kind">{TYPE_LABEL[it.type]}</span>
          <span className="sc-loz" style={{ background: `${STATUS_COLOURS[it.status]}26`, color: STATUS_COLOURS[it.status] }}>{LOZ_STATUS[it.status]}</span>
          <span className="grow" />
          {at.page && <span className="muted" style={{ fontSize: 11 }}>quoted from p. {at.page}</span>}
        </div>
        <strong className="sc-card-title">{it.title}</strong>
        <span className="muted" style={{ fontSize: 12 }}>{authorsShort(it)}{it.year ? ` · ${it.year}` : ''}{it.venue ? ` · ${it.venue}` : ''}</span>
        {it.abstract && <span className="sc-card-body">{it.abstract}</span>}
        <div className="row-flex sc-card-foot">
          <button className="btn pri" onClick={go} title={at.text ? 'Open the paper at the passage you quoted' : undefined}>{paneFor(it) === 'reader' ? (at.page ? `Read at p. ${at.page}` : 'Read') : 'Open'}<span className="sc-kbd">Ctrl+click</span></button>
          <button className="btn" onClick={() => { close(); useStore.getState().setPane('library', { view: 'web', lens: 'around', focus: it.id }); useStore.getState().openPane('library', 'beside') }}>Around</button>
          {it.key && <button className="btn" title="Copy \cite{key}" onClick={() => { void api('clipboard:write', `\\cite{${it.key}}`); useStore.getState().toast(`Copied \\cite{${it.key}}`, 'ok') }}>\cite</button>}
        </div>
      </div>
    )
  }
  const t = ticketByKey(at.key)
  if (!t) return null
  const tasks = [...t.body.matchAll(/^\s*[-*+]\s\[( |x)\]/gim)]
  const done = tasks.filter((m) => m[1].toLowerCase() === 'x').length
  const body = t.body.replace(/^\s*[-*+]\s\[( |x)\].*$/gim, '').replace(/[#>*_`]/g, '').trim()
  return (
    <div ref={box} className="sc-card fadein" data-spec-id="P5.12" style={{ left, top }}>
      <div className="row-flex" style={{ gap: 6 }}>
        <span style={{ color: TYPE_COLOUR[t.type], display: 'grid' }}><Icon name={TICKET_ICON[t.type]} size={14} /></span>
        <span className="mono" style={{ fontSize: 12, color: 'var(--text-2)', textDecoration: t.status === 'done' ? 'line-through' : undefined }}>{t.key}</span>
        <span className={`sc-loz s-${t.status}`}>{STATUS_LABEL[t.status]}</span>
        {t.star && <span style={{ color: 'var(--accent)' }}>★</span>}
        {t.high && <span className="sc-loz" style={{ background: 'rgba(255,92,92,.15)', color: 'var(--bad)' }}>HIGH</span>}
      </div>
      <strong className="sc-card-title">{t.title}</strong>
      {(t.labels.length > 0 || t.deadline) && (
        <div className="row-flex" style={{ gap: 5, flexWrap: 'wrap' }}>
          {t.labels.map((l) => <span key={l} className="chip" style={{ fontSize: 10.5 }}>{l}</span>)}
          {t.deadline && <span className="muted" style={{ fontSize: 11 }}>due {new Date(t.deadline).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</span>}
        </div>
      )}
      {body && <span className="sc-card-body">{body}</span>}
      {tasks.length > 0 && (
        <div className="row-flex" style={{ gap: 8 }}>
          <div className="sc-bar"><i style={{ width: `${(done / tasks.length) * 100}%` }} /></div>
          <span className="muted" style={{ fontSize: 11 }}>{done}/{tasks.length}</span>
        </div>
      )}
      <div className="row-flex sc-card-foot">
        <button className="btn pri" onClick={go}>Open on the board<span className="sc-kbd">Ctrl+click</span></button>
        <button className="btn" onClick={() => { void api('clipboard:write', t.key); useStore.getState().toast(`Copied ${t.key}`, 'ok') }}>Copy key</button>
      </div>
    </div>
  )
}

/** Markdown's chips on the desktop (see setChipRenderer): a ticket key only when the ticket exists. */
export function renderChip(kind: 'cite' | 'ticket' | 'event', key: string, page: number | undefined, k: string, quote?: string, label?: string): ReactNode | null {
  if (kind === 'event') return <EventChip key={k} id={key} day={quote} label={label ?? key} />
  if (kind === 'ticket' && !ticketByKey(key)) return null
  return <SmartChip key={k} kind={kind} k={key} page={page} quote={quote} />
}

/** D32 · an event's chip in React (the notes preview). */
function EventChip({ id, day, label }: { id: string; day?: string; label: string }): ReactNode {
  useCal((s) => s.data?.events) // re-render when events change
  return <span className="sc-wrap" dangerouslySetInnerHTML={{ __html: eventChipHTML(id, day, label) }} onClick={(e) => { const el = (e.target as HTMLElement).closest<HTMLElement>('.sc-chip'); if (el) chipClick(el, e) }} />
}
