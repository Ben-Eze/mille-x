// P10.5.13 · Jump links: places in mille-X written as ordinary link addresses, the schemes notes already use:
//   cite:<key>#page=7 (a paper, at a page) · note:<name or title> · ticket:MX-12 · event:<id>#<day> · #slide-5 (a slide
//   of the same deck) · any web address. openPlace() goes there; placeLabel() says where that is, in a few words.
import { parseRefUrl } from '@shared/quote'
import type { Item } from '@shared/types'
import { authorsShort, useData } from './data'
import { useStore } from './store'
import { openUrl } from './open'
import { openSmart } from '@/components/SmartChips'
import { ticketByKey } from './tickets'
import { useCal } from './calendar'

/** "Vlachas 2020", or the title when there are no authors. */
const whoOf = (it: Item): string => {
  const a = authorsShort(it)
  return a && a !== '—' ? `${a}${it.year ? ` ${it.year}` : ''}` : it.title
}

export type PlaceKind = 'paper' | 'note' | 'ticket' | 'event' | 'slide' | 'web'

export function placeKind(href: string): PlaceKind {
  if (parseRefUrl(href)) return 'paper'
  if (href.startsWith('note:')) return 'note'
  if (/^ticket:/.test(href)) return 'ticket'
  if (/^event:/.test(href)) return 'event'
  if (/^#(slide-)?\d+$/.test(href)) return 'slide'
  return 'web'
}

/** #slide-5 / #5 → 5, else 0. */
export const slideOfHref = (href: string): number => Number(/^#(?:slide-)?(\d+)$/.exec(href)?.[1] ?? 0)

const noteOf = (ref: string): { name: string; title: string } | undefined => {
  const notes = useData.getState().data?.notes ?? []
  const want = decodeURIComponent(ref).replace(/#.*$/, '')
  return notes.find((n) => n.name === want || n.name === `${want}.md`) ?? notes.find((n) => n.title.toLowerCase() === want.toLowerCase())
}

/** Where a jump link goes, for people: "Reader · Vlachas 2020 p. 7", "Note · Weekly plan", "MX-12 · Fix the loss". */
export function placeLabel(href: string): string {
  const ref = parseRefUrl(href)
  if (ref) {
    const it = useData.getState().data?.allItems.find((i) => i.key === ref.key)
    return `Reader · ${it ? whoOf(it) : `@${ref.key}`}${ref.page ? ` p. ${ref.page}` : ''}`
  }
  if (href.startsWith('note:')) {
    const n = noteOf(href.slice(5))
    return `Note · ${n?.title ?? decodeURIComponent(href.slice(5))}`
  }
  const tk = /^ticket:(.+)$/.exec(href)?.[1]
  if (tk) {
    const t = ticketByKey(tk)
    return t ? `${t.key} · ${t.title}` : tk
  }
  const ev = /^event:([\w-]+)/.exec(href)?.[1]
  if (ev) return `Calendar · ${useCal.getState().data?.events.find((e) => e.id === ev)?.title ?? 'event'}`
  const n = slideOfHref(href)
  if (n) return `Slide ${n}`
  try {
    return `Browser · ${new URL(href).hostname.replace(/^www\./, '')}`
  } catch {
    return href
  }
}

/** Go there in mille-X. A slide link is the deck's business (false: not opened here). */
export function openPlace(href: string): boolean {
  const s = useStore.getState()
  const ref = parseRefUrl(href)
  if (ref) return openSmart('cite', ref.key, ref.page), true
  if (href.startsWith('note:')) {
    const n = noteOf(href.slice(5))
    if (!n) return s.toast(`There's no note “${decodeURIComponent(href.slice(5))}”`, 'info'), true
    s.setPane('notes', { note: n.name })
    s.openPane('notes')
    return true
  }
  const tk = /^ticket:(.+)$/.exec(href)?.[1]
  if (tk) return openSmart('ticket', tk), true
  const ev = /^event:([\w-]+)(?:#(\d{4}-\d{2}-\d{2}))?$/.exec(href)
  if (ev) return openSmart('event', ev[1], undefined, ev[2]), true
  if (slideOfHref(href)) return false
  openUrl(href)
  return true
}

// ------------------------------------------------------------------ the picker (the link box suggests places)

export interface Place {
  href: string
  /** what the link's text becomes when none was typed */
  label: string
  /** the row: what it is */
  title: string
  kind: PlaceKind
}

/** The open deck's slides, for #slide-n links (set by the deck editor while it's open). */
let slidePlaces: (() => { n: number; title: string }[]) | null = null
export const setSlidePlaces = (f: typeof slidePlaces): void => void (slidePlaces = f)

const words = (q: string): string[] => q.toLowerCase().split(/\s+/).filter(Boolean)
const fits = (ws: string[], s: string): boolean => {
  const t = s.toLowerCase()
  return ws.every((w) => t.includes(w))
}

/** Places whose name has every word typed: papers ("vlachas p7" → at page 7), notes, tickets, events, slides. */
export function findPlaces(q: string, o: { slides?: boolean } = {}, max = 8): Place[] {
  const pg = /\s+p(?:age|\.)?\s*(\d{1,4})$/i.exec(q)
  const ws = words(pg ? q.slice(0, pg.index) : q)
  if (!ws.length) return []
  const page = pg ? Number(pg[1]) : undefined
  const d = useData.getState().data
  const out: Place[] = []
  // a few of each kind, so one kind never crowds out the rest
  const room = (kind: PlaceKind, n: number): boolean => out.filter((p) => p.kind === kind).length < n
  if (o.slides && slidePlaces) {
    for (const s of slidePlaces()) if (room('slide', 3) && fits(ws, `slide ${s.n} ${s.title}`)) out.push({ href: `#slide-${s.n}`, label: s.title || `slide ${s.n}`, title: `Slide ${s.n}${s.title ? ` · ${s.title}` : ''}`, kind: 'slide' })
  }
  for (const it of d?.allItems ?? []) {
    if (!room('paper', 4)) break
    if (!it.key || !fits(ws, `${it.title} ${it.authors.join(' ')} ${it.year ?? ''} ${it.key}`)) continue
    const who = whoOf(it)
    out.push({ href: `cite:${it.key}${page ? `#page=${page}` : ''}`, label: `${who}${page ? `, p. ${page}` : ''}`, title: `${who === it.title ? it.title : `${who} · ${it.title}`}${page ? ` · p. ${page}` : ''}`, kind: 'paper' })
  }
  for (const n of d?.notes ?? []) if (room('note', 3) && fits(ws, `${n.title} ${n.name}`)) out.push({ href: `note:${n.name.replace(/\.md$/, '')}`, label: n.title, title: n.title, kind: 'note' })
  for (const t of d?.tickets ?? []) if (room('ticket', 3) && fits(ws, `${t.key} ${t.title}`)) out.push({ href: `ticket:${t.key}`, label: t.key, title: `${t.key} · ${t.title}`, kind: 'ticket' })
  for (const e of useCal.getState().data?.events ?? []) if (room('event', 2) && fits(ws, e.title)) out.push({ href: `event:${e.id}`, label: e.title, title: `${e.title} · ${new Date(e.start).toLocaleDateString([], { day: 'numeric', month: 'short' })}`, kind: 'event' })
  // the best first: a title that starts with what's typed, then in this order of kinds
  const starts = (p: Place): number => Number(!p.title.toLowerCase().startsWith(ws[0]))
  return out.sort((a, b) => starts(a) - starts(b)).slice(0, max)
}
