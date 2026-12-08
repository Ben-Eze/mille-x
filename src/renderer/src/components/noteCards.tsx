// P5.14 · Note cards: a link to another note ([[Its title]]) on a line of its own shows as a card: the note's title,
// its first lines and when it was edited. Copy a note (right-click › Copy in the list, ⋯ › Copy as a card) and paste,
// or drag it from the list into a note, and it goes in as its card. Click: open it here · Shift+click: beside ·
// right-click: Copy, Delete (out of this note, not the note itself). A card for a note that doesn't exist (yet) is
// dashed: click makes it. The text stays plain markdown ([[Title]]), so backlinks (P5.3) count it.
import type { ReactNode } from 'react'
import { create } from 'zustand'
import { api, useData } from '@/state/data'
import { useStore } from '@/state/store'
import { typeOf, type PaneId } from '@/panes/registry'
import { openCtxMenu } from './ContextMenu'
import { iconSvg } from './iconSet'
import { tableNumbers } from '@shared/tables'

/** A line of only a note link: its card. */
export const NOTE_LINE = /^[ \t]*\[\[([^\]\n]{1,200})\]\][ \t]*$/

interface NoteInfo {
  name: string
  title: string
  updated: string
  /** the first lines, as plain text */
  excerpt: string
  /** P5.15.8: its labelled tables (for "Table 2" links from other notes) */
  tables: Map<string, { n: number; caption: string }>
}

/** Every note of the project by title (read when the list of notes changes). */
export const useNoteIndex = create<{ byTitle: Map<string, NoteInfo>; byName: Map<string, NoteInfo>; sig: string }>(() => ({ byTitle: new Map(), byName: new Map(), sig: '' }))

let loading = ''
function refresh(): void {
  const notes = useData.getState().data?.notes
  if (!notes || !window.millex) return
  const sig = notes.map((n) => `${n.name}@${n.updated}`).join('|')
  if (sig === useNoteIndex.getState().sig || sig === loading) return
  loading = sig
  void api<{ name: string; title: string; updated: string; text: string }[]>('notes:all').then((all) => {
    const byTitle = new Map<string, NoteInfo>()
    const byName = new Map<string, NoteInfo>()
    for (const n of all) {
      const info = { name: n.name, title: n.title, updated: n.updated, excerpt: excerptOf(n.text), tables: tableNumbers(n.text) }
      byTitle.set(n.title, info)
      byName.set(n.name, info)
    }
    useNoteIndex.setState({ byTitle, byName, sig })
  })
}
useData.subscribe(refresh)
refresh()

/** A note's first lines without its title and markdown: what the card shows. */
export function excerptOf(text: string): string {
  const lines = text.split('\n')
  const first = lines.findIndex((l) => l.trim())
  const body = (first >= 0 && /^#/.test(lines[first]) ? lines.slice(first + 1) : lines.slice(first))
    .filter((l) => !/^\s*(```|\$\$|!\[)/.test(l))
    .join(' ')
  return body
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/\[([^\]\n]+)\]\([^)\s]+\)/g, '$1')
    .replace(/\[@([^\],\s]+)[^\]]*\]/g, '@$1')
    .replace(/[*_`>#]|^\s*[-+]\s|\$+/gm, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180)
}

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

export function noteCardHTML(title: string): string {
  const n = useNoteIndex.getState().byTitle.get(title)
  if (!n) return `<div class="nc-card missing" data-note="${esc(title)}" title="No note called “${esc(title)}” yet · click: make it">${iconSvg('page', 14)}<span class="nc-title">${esc(title)}</span><span class="nc-sub">No note yet · click to make it</span></div>`
  const when = new Date(n.updated).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
  return `<div class="nc-card" data-note="${esc(title)}" title="${esc(title)}\nclick: open · Shift+click: open beside · right-click: copy, delete"><div class="nc-top">${iconSvg('page', 14)}<span class="nc-title">${esc(n.title)}</span><span class="nc-when">edited ${esc(when)}</span></div>${n.excerpt ? `<div class="nc-ex">${esc(n.excerpt)}</div>` : ''}</div>`
}

/** Something the card's DOM changes with (its title, edit time, first lines): redraws it. */
export const noteCardSig = (title: string): string => {
  const n = useNoteIndex.getState().byTitle.get(title)
  return n ? `${n.updated}|${n.excerpt}` : '-'
}

/** Copy a note so that pasting it into a note gives its card ([[Title]] on a line of its own). */
export function copyNoteCard(title: string): void {
  void api('clipboard:write', `[[${title}]]`)
  useStore.getState().toast(`Copied “${title}” · paste into another note for its card`, 'ok')
}

/** Open the card's note: in the Notes it's in (Shift: a new Notes beside); a missing one is made first. */
export async function openNoteCard(el: HTMLElement, beside: boolean): Promise<void> {
  const title = el.dataset.note
  if (!title) return
  const s = useStore.getState()
  let name = useNoteIndex.getState().byTitle.get(title)?.name
  if (!name) {
    name = await api<string>('notes:create', title, '')
    s.toast(`Made the note “${title}”`, 'ok')
  }
  const pane = (el.closest('[data-pane-id]') as HTMLElement | null)?.dataset.paneId as PaneId | undefined
  if (beside || !pane || typeOf(pane) !== 'notes') s.newCopy('notes', 'beside', { note: name })
  else s.setCopy(pane, { note: name })
}

export function noteCardClick(wrap: HTMLElement, e: MouseEvent | React.MouseEvent): void {
  const el = wrap.querySelector<HTMLElement>('.nc-card')
  if (!el || e.button !== 0) return
  e.preventDefault()
  e.stopPropagation()
  void openNoteCard(el, e.shiftKey)
}

export function noteCardMenu(title: string, e: MouseEvent | React.MouseEvent, del?: () => void): void {
  e.preventDefault()
  e.stopPropagation()
  openCtxMenu(
    e.clientX,
    e.clientY,
    [
      { icon: 'copy', label: 'Copy', run: () => copyNoteCard(title) },
      ...(del ? [{ icon: 'bin' as const, label: 'Delete', hint: 'out of this note', danger: true, run: del }] : [])
    ],
    'P5.14'
  )
}

/** A note's card in React (the notes preview): the same markup as in the editor. */
function NoteCard({ title, onDelete }: { title: string; onDelete?: () => void }): ReactNode {
  useNoteIndex((s) => s.sig) // re-render when notes change
  return (
    <div
      className="nc-wrap"
      data-spec-id="P5.14"
      dangerouslySetInnerHTML={{ __html: noteCardHTML(title) }}
      onClick={(e) => (e.target as HTMLElement).closest('.nc-card') && noteCardClick(e.currentTarget, e)} // on the card itself, not beside it
      onContextMenu={(e) => noteCardMenu(title, e, onDelete)}
    />
  )
}

export const renderNoteCard = (title: string, k: string, onDelete?: () => void): ReactNode => <NoteCard key={k} title={title} onDelete={onDelete} />
