// SH · The clipboard history: every copy made inside mille-X (Ctrl+C anywhere in the app) goes into it with where it
// came from: the paper and page in the Reader, the note, the code file. Copies in other apps aren't caught (Q7: never).
// P5.11 · the last copy is remembered so Notes can paste a passage from the Reader as a quote with its citation.
import type { ClipTag } from '@shared/types'
import { quoteMarkdown, sameText, sameWords } from '@shared/quote'
import { ticketLink } from '@shared/tickets'
import { typeOf, paneLabel, type PaneId } from '@/panes/registry'
import { useStore } from './store'
import { api, itemById, shortLabel, useData } from './data'

export interface LastCopy {
  text: string
  item?: string
  page?: number
  pane?: string
}

let last: LastCopy | null = null
/** The clipboard history's paste is plain text: the next paste skips the quote (P5.11). */
let plain = false
export const pastePlainNext = (): void => {
  plain = true
  setTimeout(() => (plain = false), 500)
}

/** The pane state of a copy ('reader#2') or of its type's first copy. */
function paneState(id: PaneId): Record<string, unknown> {
  const panes = useStore.getState().panes as unknown as Record<string, Record<string, unknown>>
  return panes[id] ?? panes[typeOf(id)] ?? {}
}

/** Where a copy came from, from the element the selection is in. */
export function sourceOf(target: Node | null): { pane?: PaneId; item?: string; page?: number; src: string; tag: ClipTag } {
  const el = (target instanceof Element ? target : target?.parentElement) ?? null
  const pane = (el?.closest('[data-pane-id]') as HTMLElement | null)?.dataset.paneId as PaneId | undefined
  const type = pane ? typeOf(pane) : undefined
  if (type === 'reader') {
    // a passage is text on the paper's pages, which carry the paper the Reader shows (its saved `doc` is empty while
    // it shows the first paper); text in its side panel (the reference list, notes) isn't a passage of the paper
    const shown = (el?.closest('[data-reader-scroll]') as HTMLElement | null)?.dataset.itemId
    const item = shown ? itemById(shown) : undefined
    const page = Number((el?.closest('[data-page]') as HTMLElement | null)?.dataset.page) || undefined
    return { pane, item: item?.id, page, src: item ? `${shortLabel(item).split(' · ')[0]}${page ? ` · p. ${page}` : ''}` : 'Reader', tag: 'TEXT' }
  }
  if (type === 'notes') {
    const note = useData.getState().data?.notes.find((n) => n.name === paneState(pane!).note)
    return { pane, src: note ? `Notes · ${note.title}` : 'Notes', tag: 'TEXT' }
  }
  if (type === 'code') return { pane, src: String(paneState(pane!).file ?? '').split(/[\\/]/).pop() || 'Code', tag: 'CODE' }
  return { pane, src: pane ? paneLabel(pane) : 'mille-X', tag: 'TEXT' }
}

/** O2 · the text selected in a paper in the Reader, with the paper and page (Quick capture links it as quoted). */
export function selectionInPaper(): { text: string; item: string; page?: number } | null {
  const sel = window.getSelection()
  const text = sel?.toString().trim()
  if (!text) return null
  const src = sourceOf(sel!.anchorNode)
  return src.item ? { text, item: src.item, page: src.page } : null
}

/** Catches copies (and cuts) made inside mille-X's own panes. Embedded pages (Browser, claude.ai) keep their own. */
export function installCopyCatch(): () => void {
  const onCopy = (e: ClipboardEvent): void => {
    // where the copy came from: the selection, unless the copy is in a text box or terminal (the page's selection may
    // still be an old one in another pane)
    const sel = window.getSelection()
    const target = e.target as HTMLElement | null
    const typing = !!target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
    const anchor = !typing && sel && !sel.isCollapsed ? sel.anchorNode : target
    const src = sourceOf(anchor)
    // P5.11: a passage of a paper: what's selected is what's copied, so it's remembered now, as Ctrl+Shift+C does.
    // (Reading the clipboard back races the copy: when Windows wrote it late, the old clipboard was remembered and
    // the passage didn't paste as a reference card.)
    const passage = !typing && src.item && sel && !sel.isCollapsed ? sel.toString() : ''
    if (passage.trim() && passage.length <= 20_000) {
      last = { text: passage, item: src.item, page: src.page, pane: src.pane }
      if (window.millex) void api('shelf:add', { device: 'laptop', tag: src.tag, text: passage.slice(0, 4000), src: src.src, srcItem: src.item, srcPane: src.pane, page: src.page })
      return
    }
    // read what actually went onto the clipboard (editors such as CodeMirror and xterm write their own text)
    setTimeout(() => {
      if (!window.millex) return
      void api<string>('clipboard:read').then((text) => {
        if (!text?.trim() || text.length > 20_000) return
        last = { text, item: src.item, page: src.page, pane: src.pane }
        const tag: ClipTag = /^https?:\/\/\S+$/.test(text.trim()) ? 'LINK' : src.tag
        void api('shelf:add', { device: 'laptop', tag, text: text.slice(0, 4000), src: src.src, srcItem: src.item, srcPane: src.pane, page: src.page })
      })
    }, 30)
  }
  // P5.11 · a passage of a paper dragged out of the Reader (press on the selected text and drag) carries its reference
  // card too, so dropped into a note it's the card, as a paste would be; anywhere else it's the text.
  const onDrag = (e: DragEvent): void => {
    const sel = window.getSelection()
    const target = e.target as Node | null
    if (!e.dataTransfer || !sel || sel.isCollapsed || !target || !sel.containsNode(target, true)) return
    const src = sourceOf(sel.anchorNode)
    const text = sel.toString()
    const key = src.item ? itemById(src.item)?.key : undefined
    if (!key || !text.trim() || text.length > 20_000 || !useData.getState().research.quotePaste) return
    e.dataTransfer.setData('text/millex-card', quoteMarkdown(text, key, src.page))
  }
  document.addEventListener('copy', onCopy, true)
  document.addEventListener('cut', onCopy, true)
  document.addEventListener('dragstart', onDrag, true)
  return () => {
    document.removeEventListener('copy', onCopy, true)
    document.removeEventListener('cut', onCopy, true)
    document.removeEventListener('dragstart', onDrag, true)
  }
}

/** SH.3 · a copy made without the clipboard's copy event (Ctrl+Shift+C, Pin): remembered all the same, so it pastes
 *  into a note as a reference card when it's from a paper. */
export const rememberCopy = (text: string, item?: string, page?: number, pane?: string): void => void (last = { text, item, page, pane })

/** P5.12 · a ticket copied on the board (Ctrl+C, or Copy › Key / Commit prefix): pasting it in a note gives its key. */
let lastTicket: { key: string; text: string } | null = null
export const rememberTicketCopy = (key: string, text: string): void => void (lastTicket = { key, text })
export function ticketFor(pasted: string): string | null {
  if (plain) return null
  return lastTicket && sameText(pasted, lastTicket.text) ? lastTicket.key : null
}

/** P5.18 · a reference copied in the Library (or the Web): pasting it in a note gives its card, `[@key]` on a line of
 *  its own; anywhere else, its plain text. */
let lastCard: { text: string; md: string } | null = null
export const rememberCardCopy = (text: string, md: string): void => void (lastCard = { text, md })
export function cardFor(pasted: string): string | null {
  if (plain) return null
  return lastCard && sameText(pasted, lastCard.text) ? lastCard.md : null
}

/** D32 · something else copied in mille-X that pastes into a note as markdown of its own (a calendar event: its
 *  chip), and as plain text anywhere else. */
let lastSmart: { text: string; md: string } | null = null
export const rememberSmartCopy = (text: string, md: string): void => void (lastSmart = { text, md })
export function smartFor(pasted: string): string | null {
  if (plain) return null
  return lastSmart && sameText(pasted, lastSmart.text) ? lastSmart.md : null
}

/** For plain text boxes (a ticket's description): what to put in instead of a paste, if anything; a quote comes on
 *  its own lines. */
export function smartPasteText(pasted: string, before: string, after: string): string | null {
  const sm = smartFor(pasted)
  if (sm) return sm
  const t = ticketFor(pasted)
  if (t) return ticketLink(t) // P5.12: a ticket in a description is its link, so it shows as its chip
  const q = quoteFor(pasted)
  if (!q) return null
  const nl = '\n'
  return `${before && !before.endsWith(nl) ? nl : ''}${q}${nl}${after && !after.startsWith(nl) ? nl : ''}`
}

/** P5.11 · the markdown to paste instead of `pasted`, when it's the passage last copied from a paper in the Reader. */
export function quoteFor(pasted: string): string | null {
  if (plain) return (plain = false), null
  if (!last?.item || !useData.getState().research.quotePaste || !sameWords(pasted, last.text)) return null
  const it = itemById(last.item)
  if (!it?.key) return null
  return quoteMarkdown(pasted, it.key, last.page)
}
