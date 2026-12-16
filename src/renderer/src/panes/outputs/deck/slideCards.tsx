// P10.5.18 · Cards on a slide: a ticket, note, reference or calendar event on a line of its own in a text box (dropped
// there from the board, the notes list, the Library, the calendar or the clipboard shelf, or typed) shows as a card,
// as it does in a note, but as plain HTML that works anywhere (no app CSS or script): the deck's own style (CARD_CSS,
// in <style id="mx-cards">) and the link it goes to (data-go), which the editor follows on Ctrl+click and the
// presenter as a jump link. What the card says is how things were when it was drawn: editing the box draws it again.
import type { ReactNode } from 'react'
import type { Clip, ItemType } from '@shared/types'
import { STATUS_LABEL, type Ticket } from '@shared/tickets'
import { EVENT_TYPE } from '@shared/calendar'
import { MONTHS } from '@shared/when'
import { quoteMarkdown } from '@shared/quote'
import { authorsShort, useData } from '@/state/data'
import { eventAt, eventWhen } from '@/state/calendar'
import { eventById, itemByKey, ticketByKey } from '@/components/SmartChips'
import { useNoteIndex } from '@/components/noteCards'
import { iconSvg, type IconName } from '@/components/iconSet'
import { TYPE_LABEL } from '@/components/colours'
import { ticketLink } from '@shared/tickets'

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
/** an icon that draws without the app's CSS */
const ic = (name: IconName): string => iconSvg(name, 24).replace('<svg class="ic-svg"', '<svg class="ic-svg" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"')

// colours that read on a light or a dark slide
const TICKET_COLOUR: Record<Ticket['type'], string> = { task: '#3b82f6', bug: '#e5484d', idea: '#8b5cf6' }
const TICKET_ICON: Record<Ticket['type'], IconName> = { task: 'tasks', bug: 'bug', idea: 'bulb' }
const ITEM_COLOUR: Record<ItemType, string> = { paper: '#d9653b', pdf: '#d9653b', video: '#e5484d', web: '#22a06b', repo: '#14a3a3', snippet: '#14a3a3' }
const ITEM_ICON: Record<ItemType, IconName> = { paper: 'page', pdf: 'page', video: 'play', web: 'computer', repo: 'code', snippet: 'code' }

const card = (go: string, colour: string, top: string, title: string, sub: string, extra = ''): string =>
  `<a class="mx-card${extra}" href="${esc(go)}" data-go="${esc(go)}" style="--c:${colour}"><span class="mx-card-top">${top}</span><span class="mx-card-title">${title}</span>${sub ? `<span class="mx-card-sub">${sub}</span>` : ''}</a>`

/** The card's HTML for a card line's key (MX-12, [[Title]], [@key], event:<id>#<day>); null: it stays text. */
export function slideCardHTML(key: string): string | null {
  if (key.startsWith('[[')) {
    const title = key.slice(2, -2)
    const n = useNoteIndex.getState().byTitle.get(title)
    if (!n) return null
    return card(`note:${title}`, '#8b93a1', `${ic('page')}<span class="mx-card-kind">Note</span>`, esc(n.title), esc(n.excerpt.slice(0, 140)))
  }
  if (key.startsWith('[@')) {
    const it = itemByKey(key.slice(2, -1))
    if (!it) return null
    const where = it.venue || (it.url ? hostOf(it.url) : '')
    const sub = [it.authors.length ? authorsShort(it) : '', it.year, where].filter(Boolean).join(' · ')
    return card(`cite:${it.key}`, ITEM_COLOUR[it.type], `${ic(ITEM_ICON[it.type])}<span class="mx-card-kind">${esc(TYPE_LABEL[it.type] ?? it.type)}</span>`, esc(it.title), esc(sub))
  }
  if (key.startsWith('event:')) {
    const [id, day] = key.slice(6).split('#')
    const ev = eventById(id)
    if (!ev) return null
    const at = eventAt(ev, day)
    const t = EVENT_TYPE[ev.type]
    const date = `<span class="mx-card-date"><b>${at.getDate()}</b>${MONTHS[at.getMonth()]}</span>`
    return card(key, t.colour, `${date}${ic(t.icon as IconName)}<span class="mx-card-kind">${esc(t.label)}</span>`, esc(ev.title), esc(eventWhen(ev, at)), ' mx-card-ev')
  }
  const t = ticketByKey(key)
  if (!t) return null
  const tasks = [...t.body.matchAll(/^\s*[-*+]\s\[( |x)\]/gim)]
  const done = tasks.filter((m) => m[1].toLowerCase() === 'x').length
  const sub = [
    ...t.labels,
    t.deadline ? `due ${new Date(t.deadline).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}` : '',
    tasks.length ? `${done}/${tasks.length} done` : ''
  ].filter(Boolean).join(' · ')
  const top = `${ic(TICKET_ICON[t.type])}<span class="mx-card-key">${esc(t.key)}</span>${t.high ? '<span class="mx-card-tag hi">High</span>' : ''}<span class="mx-card-tag s-${t.status}">${esc(STATUS_LABEL[t.status])}</span>`
  return card(`ticket:${t.key}`, TICKET_COLOUR[t.type], top, esc(t.title), esc(sub), t.status === 'done' ? ' done' : '')
}

/** For Markdown's card renderer (withPlainChips). */
export const renderSlideCard = (key: string, k: string): ReactNode | null => {
  const html = slideCardHTML(key)
  return html === null ? null : <div key={k} className="mx-card-wrap" dangerouslySetInnerHTML={{ __html: html }} />
}

const hostOf = (u: string): string => {
  try {
    return new URL(u).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

/** What a thing dragged onto a slide is, as a text box's markdown: a card (a ticket, note, reference, event), a
 *  quote with its reference, or null (not one of ours). */
export function droppedMd(dt: DataTransfer): string | null {
  const tkey = dt.getData('text/millex-ticket')
  if (tkey && ticketByKey(tkey)) return ticketLink(tkey)
  const note = dt.getData('text/millex-note')
  if (note) return `[[${note}]]`
  const item = dt.getData('text/millex-item')
  if (item) {
    const it = useData.getState().data?.allItems.find((i) => i.id === item)
    if (it?.key) return `[@${it.key}]`
  }
  const card = dt.getData('text/millex-card') || dt.getData('text/millex-inline')
  if (card) return card
  return null
}

/** A clip from the shelf as a text box's markdown: from a paper, its quote and reference (the card's link takes you to
 *  the passage); from a page or video, the text and a link back; a link, the reference's card when the library has it. */
export function clipMd(c: Clip): string {
  const items = useData.getState().data?.allItems ?? []
  const it = c.srcItem ? items.find((i) => i.id === c.srcItem || i.key === c.srcItem) : c.url ? items.find((i) => i.url === c.url) : undefined
  if (c.tag === 'LINK') {
    const url = c.url ?? c.text.trim()
    const lib = it ?? items.find((i) => i.url === url)
    if (lib?.key) return `[@${lib.key}]`
    return /^https?:\/\//.test(url) ? `[${url.replace(/^https?:\/\/(www\.)?/, '').replace(/[[\]]/g, '')}](${url})` : c.text
  }
  if (c.tag === 'CODE' || c.tag === 'MATH') return c.text
  if (it?.key && it.type !== 'web' && it.type !== 'video') return quoteMarkdown(c.text, it.key, c.page)
  const url = c.url ?? it?.url
  if (url && /^https?:\/\//.test(url)) return `> ${c.text.trim().replace(/\n+/g, ' ')}\n>\n> [${(it?.title ?? c.src ?? hostOf(url)).replace(/[[\]]/g, '')}](${url})`
  return c.text
}

/** A box that shows a card (or a quote with its reference). */
export const hasCard = (el: Element): boolean => !!el.querySelector('.mx-card, .md-quote.ref')

/** True when the markdown is just a card (a box sized for one). */
export const isCardMd = (md: string): boolean => /^\s*(\[[^\]\n]*\]\((ticket|event):[^)]+\)|\[\[[^\]\n]+\]\]|\[@[\w:.-]+\])\s*$/.test(md)

/** How cards look on a slide: sizes in em of the box's font, colours from the card's kind and the deck's theme. */
export const CARD_CSS = `.mx-md .mx-card-wrap { margin: 0 0 0.4em; }
.mx-md a.mx-card { display: flex; flex-direction: column; gap: 0.25em; padding: 0.55em 0.8em 0.6em; border: 1px solid rgba(127, 127, 127, 0.3); border-left: 0.22em solid var(--c); border-radius: 0.4em; background: rgba(127, 127, 127, 0.07); color: inherit; text-decoration: none; line-height: 1.25; text-align: left; }
.mx-md .mx-card-top { display: flex; align-items: center; gap: 0.45em; font-size: 0.62em; color: var(--muted, #6b7280); }
.mx-md .mx-card-top svg { width: 1.35em; height: 1.35em; color: var(--c); flex-shrink: 0; stroke-width: 2; }
.mx-md .mx-card-top svg .f { fill: currentColor; stroke: none; }
.mx-md .mx-card-key { font-weight: 700; font-family: 'JetBrains Mono', Consolas, monospace; color: inherit; }
.mx-md .mx-card-kind { font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; }
.mx-md .mx-card-tag { padding: 0.08em 0.6em; border-radius: 1em; background: rgba(127, 127, 127, 0.16); font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; }
.mx-md .mx-card-key + .mx-card-tag, .mx-md .mx-card-tag.hi + .mx-card-tag { margin-left: auto; }
.mx-md .mx-card-tag.hi { margin-left: auto; background: rgba(229, 72, 77, 0.16); color: #e5484d; }
.mx-md .mx-card-tag.s-doing { background: rgba(59, 130, 246, 0.16); color: #3b82f6; }
.mx-md .mx-card-tag.s-done { background: rgba(34, 160, 107, 0.16); color: #22a06b; }
.mx-md .mx-card-title { font-weight: 600; }
.mx-md .mx-card.done .mx-card-title { text-decoration: line-through; opacity: 0.65; }
.mx-md .mx-card-sub { font-size: 0.62em; color: var(--muted, #6b7280); overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.mx-md .mx-card-date { display: inline-flex; flex-direction: column; align-items: center; line-height: 1; padding: 0.15em 0.35em; border-radius: 0.25em; background: var(--c); color: #fff; font-size: 0.85em; text-transform: uppercase; }
.mx-md .mx-card-date b { font-size: 1.3em; }
.mx-md .md-quote.ref { padding: 0.45em 0.8em; border-radius: 0 0.4em 0.4em 0; background: rgba(127, 127, 127, 0.07); cursor: pointer; }
.box[data-card~="light"] .mx-card, .box[data-card~="light"] .md-quote.ref { background: #ffffff; color: #1f2328; border-color: rgba(0, 0, 0, 0.12); --muted: #6b7280; }
.box[data-card~="dark"] .mx-card, .box[data-card~="dark"] .md-quote.ref { background: #1f2328; color: #eef0f3; border-color: rgba(255, 255, 255, 0.14); --muted: #a3aab4; }
.box[data-card~="light"] .mx-card-top, .box[data-card~="light"] .mx-card-sub, .box[data-card~="dark"] .mx-card-top, .box[data-card~="dark"] .mx-card-sub, .box[data-card~="dark"] .md-cite { color: var(--muted); }
.box[data-card~="clear"] .mx-card, .box[data-card~="clear"] .md-quote.ref { background: transparent; }
.box[data-card~="mono"] .mx-card, .box[data-card~="mono"] .md-quote.ref { filter: grayscale(1); }`
