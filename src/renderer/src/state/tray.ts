// P10.8 · Add to deck ▸: what a pane hands over (TrayDraft), the deck picker it opens (components/AddToDeck.tsx),
// the leader command's "what's selected here" (each pane registers a provider) and going back to where an item
// came from. The tray itself is stage\<name>.deck\tray.json (src/main/deckTray.ts).
import type { EditorView } from '@codemirror/view'
import { create } from 'zustand'
import { findTables } from '@shared/tables'
import { quoteMarkdown } from '@shared/quote'
import type { TrayDraft } from '@shared/tray'
import { STATUS_LABEL, type Ticket } from '@shared/tickets'
import type { NoteMeta } from '@shared/types'
import { api, itemById } from './data'
import { openItem } from './open'
import { sourceOf } from './clips'
import { useStore } from './store'
import { ticketByKey } from './tickets'

export interface AddReq {
  draft: TrayDraft
  x: number
  y: number
}
export const useAddToDeck = create<{ req: AddReq | null }>(() => ({ req: null }))

// a right-click menu's item opens the picker where the menu was
let lastCtx = { x: 0, y: 0, at: 0 }
window.addEventListener('contextmenu', (e) => void (lastCtx = { x: e.clientX, y: e.clientY, at: Date.now() }), true)

/** Opens the deck picker at (x, y) (default: where the last right-click was, else the middle of the window). */
export function addToDeck(draft: TrayDraft, x?: number, y?: number): void {
  const recent = Date.now() - lastCtx.at < 20_000
  useAddToDeck.setState({ req: { draft, x: x ?? (recent ? lastCtx.x : window.innerWidth / 2 - 150), y: y ?? (recent ? lastCtx.y : window.innerHeight / 3) } })
}

/** The pane the keyboard is in (its copy id), if any. */
export const focusedPane = (): string | null => (document.activeElement?.closest('[data-pane-id]') as HTMLElement | null)?.dataset.paneId ?? null

// ------------------------------------------------------------------------------------------------ leader: o a

type Provider = () => { draft: TrayDraft; x?: number; y?: number } | null
const providers = new Set<Provider>()
export function registerTrayTarget(p: Provider): () => void {
  providers.add(p)
  return () => void providers.delete(p)
}
/** Add what's selected where the keyboard is (a note's selection, image or table; a passage in the Reader; a ticket). */
export function addHereToDeck(): void {
  for (const p of providers) {
    const r = p()
    if (r) return addToDeck(r.draft, r.x, r.y)
  }
  useStore.getState().toast('Select something to add: text, a table or picture in a note, a passage, a ticket', 'info')
}

// ------------------------------------------------------------------------------------------------ last deck used

const LAST = 'millex.tray.lastDeck'
export const lastDeck = (): string | null => localStorage.getItem(LAST)
export const setLastDeck = (d: string): void => localStorage.setItem(LAST, d)

// ------------------------------------------------------------------------------------------------ back to the source

/** `note:<name>` · `paper:<item id>#<page>` · `ticket:<key>` */
export function openFrom(open: string): void {
  const s = useStore.getState()
  const [kind, ...rest] = open.split(':')
  const v = rest.join(':')
  if (kind === 'note') {
    s.setPane('notes', { note: v })
    return s.openPane('notes')
  }
  if (kind === 'paper') {
    const [id, page] = v.split('#')
    const it = itemById(id)
    if (!it) return s.toast('That paper is no longer in the library', 'warn')
    openItem(it, { how: 'open' })
    if (page) s.setPane('reader', { gotoPage: Number(page) })
    return
  }
  if (kind === 'ticket') {
    s.setPane('board', { sel: v, detail: v })
    return s.openPane('board')
  }
}

// ------------------------------------------------------------------------------------------------ Notes

/** The file behind a picture shown in a note (millex-file://local/<path>), or null. */
export function imageFile(src: string): string | null {
  const m = /^millex-file:\/\/local\/([^?#]+)/.exec(src)
  return m ? decodeURIComponent(m[1]) : null
}

/** The note a view shows, as where a tray item came from. */
export function noteFrom(view: EditorView): { label: string; open?: string } {
  const paneId = (view.dom.closest('[data-pane-id]') as HTMLElement | null)?.dataset.paneId
  const note = paneId ? ((useStore.getState().panes as Record<string, { note?: string } | undefined>)[paneId]?.note ?? '') : ''
  const title = view.state.doc.line(1).text.replace(/^#+\s*/, '').trim() || note.split('/').pop()?.replace(/\.md$/, '') || 'a note'
  return { label: title, ...(note ? { open: `note:${note}` } : {}) }
}

/** What a note offers at the cursor: a picture (right-clicked), the selection (a table if that's all it is), or the
 *  table the cursor is in. */
export function noteDraft(view: EditorView, img?: HTMLImageElement | null): TrayDraft | null {
  const from = noteFrom(view)
  if (img) {
    const path = imageFile(img.currentSrc || img.src)
    if (path) return { kind: 'image', path, from }
  }
  const r = view.state.selection.main
  const lines = view.state.doc.toString().split('\n')
  const tables = findTables(lines)
  const lineOf = (pos: number): number => view.state.doc.lineAt(pos).number - 1
  if (!r.empty) {
    const md = view.state.sliceDoc(r.from, r.to).trim()
    if (!md) return null
    const t = tables.find((x) => !x.live && x.first >= lineOf(r.from) && x.last <= lineOf(r.to))
    const only = t && lines.slice(t.first, t.last + 1).join('\n').trim() === md
    return { kind: only ? 'table' : 'text', md, from }
  }
  const at = lineOf(r.head)
  const t = tables.find((x) => !x.live && at >= x.first && at <= x.last)
  if (t) return { kind: 'table', md: lines.slice(t.first, t.last + 1).join('\n'), from }
  return null
}

// ------------------------------------------------------------------------------------------------ Reader

/** The passage selected in a paper, as its reference card (quote + citation + page). */
export function passageDraft(): TrayDraft | null {
  const sel = window.getSelection()
  if (!sel || sel.isCollapsed || !sel.rangeCount) return null
  const text = sel.toString()
  const src = sourceOf(sel.anchorNode)
  const it = src.item ? itemById(src.item) : undefined
  if (!it?.key || !text.trim() || text.length > 20_000) return null
  return { kind: 'quote', md: quoteMarkdown(text, it.key, src.page), from: { label: `${it.title}${src.page ? `, p. ${src.page}` : ''}`, open: `paper:${it.id}${src.page ? `#${src.page}` : ''}` } }
}

/** A region of a PDF page (canvas pixels) as a picture, its citation and page as where it came from. */
export async function regionDraft(canvas: HTMLCanvasElement, r: { x: number; y: number; w: number; h: number }, page: number, itemId: string): Promise<TrayDraft | null> {
  const box = canvas.getBoundingClientRect()
  const k = canvas.width / box.width
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(r.w * k))
  c.height = Math.max(1, Math.round(r.h * k))
  c.getContext('2d')!.drawImage(canvas, r.x * k, r.y * k, r.w * k, r.h * k, 0, 0, c.width, c.height)
  const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/png'))
  if (!blob) return null
  const it = itemById(itemId)
  const cite = it?.key ? `[@${it.key}, p. ${page}]` : ''
  return { kind: 'image', bytes: new Uint8Array(await blob.arrayBuffer()), ext: 'png', md: cite || undefined, from: { label: `${it?.title ?? 'paper'}, p. ${page}`, open: `paper:${itemId}#${page}`, region: [r.x / box.width, r.y / box.height, r.w / box.width, r.h / box.height] } }
}

// ------------------------------------------------------------------------------------------------ files, tickets

/** A picture or CSV in the notes list (copied there, or linked: the file on disk). */
export function fileDraft(n: NoteMeta, fileUrl: (name: string) => string): TrayDraft | null {
  if (n.kind !== 'image' && n.kind !== 'csv') return null
  const path = n.link?.path ?? imageFile(fileUrl(n.name))
  return path ? { kind: n.kind, path, from: { label: n.title, open: `note:${n.name}` } } : null
}

/** A ticket as a snapshot of its card (as it is now: P10.5.15 makes it refreshable). */
export function ticketDraft(t: Ticket): TrayDraft {
  const body = t.body.trim().split('\n').filter((l) => l.trim()).slice(0, 6).join('\n')
  const meta = [STATUS_LABEL[t.status], t.high ? 'high priority' : '', t.labels.join(', ')].filter(Boolean).join(' · ')
  return { kind: 'ticket', md: `**${t.key}** · ${t.title}\n\n${meta}${body ? `\n\n${body}` : ''}`, note: t.title, from: { label: `${t.key} ${t.title}`, open: `ticket:${t.key}` } }
}

// leader o a in the Reader (a selected passage) and on the Board (the selected ticket); Notes registers its own
registerTrayTarget(() => {
  const draft = passageDraft()
  if (!draft) return null
  const r = window.getSelection()!.getRangeAt(0).getBoundingClientRect()
  return { draft, x: r.left, y: r.bottom + 6 }
})
registerTrayTarget(() => {
  const id = focusedPane()
  if (!id?.startsWith('board')) return null
  const t = ticketByKey((useStore.getState().panes as Record<string, { sel?: string } | undefined>)[id]?.sel)
  return t ? { draft: ticketDraft(t) } : null
})

/** P10.5.11 · next week's deck: a copy of the last one changed (or of `from`), its date moved on a week, the tray
 *  empty; opened in Outputs. */
export async function newDeckFromLast(from?: string): Promise<void> {
  const S = useStore.getState()
  try {
    const n = await api<string>('deck:fromLast', from)
    S.openPane('outputs')
    S.setPane('outputs', { sel: n, deck: n })
    S.toast(`Next week's deck · ${n.replace(/\.deck$/, '')}`, 'ok')
  } catch (e) {
    S.toast(`Couldn't copy it: ${(e as Error).message}`, 'warn')
  }
}
