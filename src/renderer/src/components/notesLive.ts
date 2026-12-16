// P5.2 · Live preview for the notes editor (CodeMirror 6). While you type, markdown renders in place and the source
// comes back wherever the cursor is:
//   - bullets: "-", "*", "+" show as • / ◦ / ▪ by depth; "- [ ]" / "- [x]" show as a clickable checkbox
//   - code: fenced blocks get a code background, a mono font and syntax highlighting (python, js/ts, json, …);
//     `inline code` is mono with a tint
//   - maths: $x^2$ renders inline and $$…$$ on its own lines renders as a display block (KaTeX); while the cursor is
//     inside a block, a live preview sits under it
// Formatting commands (bullets, tasks, code, maths) are exported for the Notes toolbar and the command registry.
//   - *bold* (single asterisks) is bold, like **bold**; _underscores_ are italic
//   - images: ![alt](path) shows the picture; paste or drop an image to save it next to the note and embed it
//   - links (P5.9): [text](url) shows as the linked text, bare URLs are underlined; Ctrl+click opens in mille-X;
//     pasting a URL over selected text links that text
// Keys (Windows): Ctrl+L selects the line; Alt+←/→ go to the start/end of the line (Shift extends the selection).
import { EditorSelection, Facet, Prec, StateEffect, StateField, type EditorState, type Extension, type Line, type Range, type Transaction } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, WidgetType, closeHoverTooltips, hoverTooltip, keymap, type DecorationSet, type ViewUpdate } from '@codemirror/view'
import { cursorLineBoundaryBackward, cursorLineBoundaryForward, isolateHistory, selectLine, selectLineBoundaryBackward, selectLineBoundaryForward } from '@codemirror/commands'
import { syntaxTree } from '@codemirror/language'
import { acceptCompletion, startCompletion, type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete'
import type { SyntaxNode } from '@lezer/common'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { codeLanguages } from './codeLangs'
import katex from 'katex'
import 'katex/dist/katex.min.css'
import { macrosVersion, onMacrosChange, texMacros } from './texMacros'
import { LIST_LINE, listKeys, markerFor } from './notesLists'
import { IMAGE, captionOf, findImages, imageRow, moveImage, withCaption, withWidth, type Drop, type Img } from './noteImages'
import { moveLines, moveSpan } from './noteMove'
import { openItem, openUrl } from '@/state/open'
import { openPlace } from '@/state/places'
import { api, paneFor, saveCapture, shortLabel, useData } from '@/state/data'
import { urlKey } from '@shared/web'
import { byLastOpened, openedTimes } from '@shared/opened'
import { pastWhen } from '@shared/when'
import { TYPE_LABEL } from './colours'
import type { Item } from '@shared/types'
import { useStore } from '@/state/store'
import { cardFor, quoteFor, smartFor, smartPasteText, ticketFor } from '@/state/clips'
import { eventLink, eventWhen, useCal } from '@/state/calendar'
import { citationAt, parseRefCard, parseRefUrl, quoteMarkdown, refLinkMarkdown } from '@shared/quote'
import { TICKET_LINK_LINE, TICKET_URL, ticketLink, type Ticket, type TicketRef } from '@shared/tickets'
import { findTodos, todoKey } from '@shared/todos'
import { NOTE_LINE, noteCardClick, noteCardHTML, noteCardMenu, noteCardSig, useNoteIndex } from './noteCards'
import { CITE_RE, PAPER_LINE, chipClick, chipHTML, eventById, eventChipHTML, itemByKey, itemRefMd, openSmart, paperCardHTML, paperMenu, ticketByKey, ticketCardHTML, useSmartCard, useTicketMenu } from './SmartChips'
import { iconSvg } from './iconSet'
import { findLinks, linkAt, linkDecorations, linkMarkdown, linkTheme, looksLikeUrl, normaliseUrl, urlAtEvent, writeLink, type TableRefLook } from './noteLinks'
import { cellsFromText, findTables, labelFor, mdFromCells, parseTableRef, refText, tableRefUrl, tableToMd } from '@shared/tables'
import { TableWidget, activeTable, goToTable, insertLiveTable, insertTable, insertTableMd, noteOf, setTableHost, tableAt, tableOfCell } from './noteTables'
import { csvList, liveResult, liveSig, onLiveChange } from './liveData'
import { tableFromClipboard } from './tablePaste'
export { activeTable, insertTable, tableOfCell }
/** P5.15.9 · a live table of tickets (its filter typed next), or a table from a CSV (\tab_csv: a CSV in Notes,
 *  the clipboard, or any file on the computer, linked into Notes first: P5.16). */
export const insertTicketTable = (v: EditorView): boolean => insertLiveTable(v, 'tickets', 'status:open')
export const insertCsvTable = (v: EditorView): boolean => pickNext('\\tab_csv ')(v)

// ------------------------------------------------------------------ language


/** Markdown (GFM) with syntax highlighting inside fenced code blocks. Enter continues lists; Backspace undents. */
export const notesMarkdown = markdown({ base: markdownLanguage, codeLanguages })

// ------------------------------------------------------------------ KaTeX

const katexCache = new Map<string, string>()
let cacheVersion = -1
function renderTex(tex: string, display: boolean): string {
  // P5.6: rendered with the project's LaTeX macros; a change of macros empties the cache.
  if (cacheVersion !== macrosVersion()) {
    katexCache.clear()
    cacheVersion = macrosVersion()
  }
  const key = `${display ? 'D' : 'I'}${tex}`
  let html = katexCache.get(key)
  if (html === undefined) {
    try {
      html = katex.renderToString(tex, { displayMode: display, throwOnError: false, strict: 'ignore', macros: texMacros() })
    } catch {
      html = `<code>${tex.replace(/[<&]/g, (c) => (c === '<' ? '&lt;' : '&amp;'))}</code>`
    }
    if (katexCache.size > 500) katexCache.clear()
    katexCache.set(key, html)
  }
  return html
}

class MathWidget extends WidgetType {
  readonly macros = macrosVersion()
  constructor(readonly tex: string, readonly display: boolean, readonly preview = false) {
    super()
  }
  eq(o: MathWidget): boolean {
    return o.tex === this.tex && o.display === this.display && o.preview === this.preview && o.macros === this.macros
  }
  toDOM(): HTMLElement {
    const el = document.createElement(this.display ? 'div' : 'span')
    el.className = this.display ? `cm-md-math-block${this.preview ? ' preview' : ''}` : 'cm-md-math'
    el.innerHTML = renderTex(this.tex, this.display)
    if (!this.preview) el.title = 'Click to edit'
    return el
  }
  // Let clicks through so CodeMirror moves the cursor into the source, which reveals it.
  ignoreEvent(): boolean {
    return false
  }
}

// ------------------------------------------------------------------ bullets and checkboxes

const BULLETS = ['•', '◦', '▪']

class BulletWidget extends WidgetType {
  constructor(readonly depth: number) {
    super()
  }
  eq(o: BulletWidget): boolean {
    return o.depth === this.depth
  }
  toDOM(): HTMLElement {
    const el = document.createElement('span')
    el.className = 'cm-md-bullet'
    el.textContent = BULLETS[this.depth % BULLETS.length]
    return el
  }
  ignoreEvent(): boolean {
    return false
  }
}

class TaskWidget extends WidgetType {
  constructor(readonly done: boolean) {
    super()
  }
  eq(o: TaskWidget): boolean {
    return o.done === this.done
  }
  toDOM(view: EditorView): HTMLElement {
    const el = document.createElement('span')
    el.className = `cm-md-task${this.done ? ' on' : ''}`
    el.textContent = this.done ? '✓' : ''
    el.title = this.done ? 'Done · click to untick' : 'Click to tick'
    el.addEventListener('mousedown', (e) => {
      e.preventDefault()
      e.stopPropagation()
      const pos = view.posAtDOM(el)
      const line = view.state.doc.lineAt(pos)
      const m = /\[( |x|X)?\]/.exec(line.text)
      if (!m) return
      const at = line.from + m.index
      view.dispatch({ changes: { from: at, to: at + m[0].length, insert: this.done ? '[ ]' : '[x]' } })
    })
    return el
  }
  ignoreEvent(): boolean {
    return true
  }
}

// ------------------------------------------------------------------ images

/** Set by the Notes pane: turns a path written in the note into a URL, and saves pasted/dropped image bytes. */
interface NoteImages {
  resolve: (path: string) => string
  save: (bytes: Uint8Array, ext: string) => Promise<string>
}
let images: NoteImages | null = null
export const setNoteImages = (h: NoteImages | null): void => {
  images = h
}

interface RowImg {
  src: string
  alt: string
  raw: string
  width: number | null
  /** P5.8: its caption ('' none; only on a line of only pictures) and figure number down the note (0: none) */
  caption: string
  n: number
  /** its pixel size, once known (picSize): the picture keeps its place before it loads */
  size: PicSize | null
}

/** P5.8 · Pictures' own sizes, by address. A picture's row is drawn each time it scrolls into view, and its picture
 *  loads a moment later; without its size the row would be a caption's height until then and then grow, pushing the
 *  note down under the reader (and CodeMirror would guess one line's height for rows it hasn't drawn). So each
 *  picture's size is read once (all of a note's, when it opens) and its box keeps that shape from the start. */
interface PicSize {
  w: number
  h: number
}
const picSizes = new Map<string, PicSize | null>() // null: loading, or it couldn't be read
const picSizeWaiters = new Set<() => void>()
let picSizeTimer = 0
function learnPicSize(src: string, w: number, h: number): void {
  const was = picSizes.get(src)
  if (!w || !h || (was && was.w === w && was.h === h)) return
  picSizes.set(src, { w, h })
  clearTimeout(picSizeTimer)
  picSizeTimer = window.setTimeout(() => picSizeWaiters.forEach((f) => f()), 30) // one redraw for a note's worth
}
function picSize(src: string): PicSize | null {
  const s = picSizes.get(src)
  if (s !== undefined) return s
  picSizes.set(src, null)
  const im = new Image()
  im.onload = () => learnPicSize(src, im.naturalWidth, im.naturalHeight)
  im.src = src
  return null
}
const picSized = StateEffect.define<null>()
/** The width the notes' text (and so a row of pictures) has, as last measured. */
let picRowWidth = 0
const picSizeWatch = ViewPlugin.define((view) => {
  const measure = (): void =>
    view.requestMeasure({
      key: picSizeWatch,
      read: (v) => {
        const cs = getComputedStyle(v.contentDOM)
        return v.contentDOM.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
      },
      write: (w) => {
        if (w > 0) picRowWidth = w
      }
    })
  const redraw = (): void => view.dispatch({ effects: picSized.of(null) })
  picSizeWaiters.add(redraw)
  measure()
  return {
    update: (u: ViewUpdate) => void (u.geometryChanged && measure()),
    destroy: () => void picSizeWaiters.delete(redraw)
  }
})
/** CSS for a picture of known size: the shape it will have once loaded (max-height 480px unless it has a width). */
function picStyle(img: HTMLImageElement, im: RowImg): void {
  if (!im.size) return
  img.style.aspectRatio = `auto ${im.size.w} / ${im.size.h}` // (auto: of the picture, not its border)
  img.style.width = im.width === null ? `${Math.min(im.size.w, (480 * im.size.w) / im.size.h)}px` : ''
}
/** A row's height as drawn (see the .cm-md-img CSS), or -1 while a picture's size isn't known. */
function rowHeight(imgs: RowImg[], row: boolean): number {
  const W = picRowWidth
  if (!W || imgs.some((i) => !i.size)) return -1
  const gaps = (W * (imgs.length - 1)) / 100
  const own = imgs.map((i) => (i.width !== null ? (W * i.width) / 100 : Math.min(i.size!.w, (480 * i.size!.w) / i.size!.h)))
  const fixed = imgs.reduce((a, i, k) => a + (i.width !== null ? own[k] : 0), 0)
  const free = own.reduce((a, w, k) => a + (imgs[k].width === null ? w : 0), 0)
  const shrink = free && fixed + free + gaps > W ? Math.max(0, (W - gaps - fixed) / free) : 1
  let h = 0
  imgs.forEach((i, k) => {
    const w = Math.min(i.width === null ? own[k] * shrink : own[k], W)
    // a caption: 6px above, lines of 0.88em × 1.45 (≈ 7px a character, 12.3px font)
    const cap = row && i.caption ? 6 + Math.ceil(((`Figure ${i.n}. `.length + i.caption.length) * 6.6) / Math.max(40, w - 4)) * 17.9 : 0
    h = Math.max(h, (w * i.size!.h) / i.size!.w + 2 + cap)
  })
  return Math.round(h + 12)
}

/** P5.8: the pictures of one line. A line of only pictures is a row (side by side); pictures inside a line of text
 *  show under it. Each picture has a grip (drag it beside another picture, or onto a line of its own) and a corner
 *  handle (drag to resize; double-click for its own size). */
/** P5.12 · a citation or ticket shown as its chip (click: card · Ctrl+click: go there); `sig` redraws it when the
 *  paper or ticket changes (title, status). */
class ChipWidget extends WidgetType {
  constructor(readonly kind: 'cite' | 'ticket', readonly key: string, readonly page: number | undefined, readonly sig: string, readonly quote?: string) {
    super()
  }
  eq(o: ChipWidget): boolean {
    return o.kind === this.kind && o.key === this.key && o.page === this.page && o.sig === this.sig && o.quote === this.quote
  }
  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('span')
    wrap.className = 'sc-wrap'
    wrap.innerHTML = chipHTML(this.kind, this.key, this.page, this.quote)
    // a reference card's citation drags the whole card; any other chip, itself
    const what: DragWhat = this.quote
      ? { kind: 'lines', at: (v) => { const r = widgetRange(v, wrap); const c = r && cardAt(v.state, r[0]); return c ? [c.from, c.to] : null } }
      : { kind: 'span', at: (v) => widgetRange(v, wrap) }
    wrap.addEventListener('mousedown', onPress(view, wrap, '.sc-chip', what, chipClick))
    return wrap
  }
  ignoreEvent(): boolean {
    return true
  }
}

/** P5.12 · a ticket on a line of its own shows as its card (the line is just the key; P5.14: never shown as it). Click:
 *  more · Ctrl+click: the board · drag: move it up or down the note · right-click: Copy, Delete (out of the note, not
 *  off the board). */
class TicketCardWidget extends WidgetType {
  constructor(readonly key: string, readonly sig: string) {
    super()
  }
  eq(o: TicketCardWidget): boolean {
    return o.key === this.key && o.sig === this.sig
  }
  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('div')
    wrap.className = 'tc-wrap'
    wrap.innerHTML = ticketCardHTML(this.key, true) + CARET
    // a click opens the card (on release, so a press that moves can drag it instead)
    wrap.addEventListener('mousedown', onPress(view, wrap, '.tc-card', { kind: 'lines', at: (v) => cardLines(v, wrap) }, chipClick))
    wrap.addEventListener('contextmenu', (e) => {
      e.preventDefault()
      e.stopPropagation()
      useTicketMenu.setState({ at: { key: this.key, x: e.clientX, y: e.clientY, del: () => removeLineAt(view, view.posAtDOM(wrap)) } })
    })
    return wrap
  }
  ignoreEvent(): boolean {
    return true
  }
}

/** P5.18 · a reference on a line of its own, [@key], shows as its card (what it is, status, title, authors). Click:
 *  more · Ctrl+click: open it · drag: move it in the note · right-click: Copy, Delete (out of the note). */
class PaperCardWidget extends WidgetType {
  constructor(readonly key: string, readonly sig: string) {
    super()
  }
  eq(o: PaperCardWidget): boolean {
    return o.key === this.key && o.sig === this.sig
  }
  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('div')
    wrap.className = 'tc-wrap'
    wrap.dataset.specId = 'P5.18'
    wrap.innerHTML = paperCardHTML(this.key, true) + CARET
    wrap.addEventListener('mousedown', onPress(view, wrap, '.tc-card', { kind: 'lines', at: (v) => cardLines(v, wrap) }, chipClick))
    wrap.addEventListener('contextmenu', (e) => {
      e.preventDefault()
      e.stopPropagation()
      paperMenu(this.key, e.clientX, e.clientY, () => removeLineAt(view, view.posAtDOM(wrap)))
    })
    return wrap
  }
  ignoreEvent(): boolean {
    return true
  }
}
const paperSig = (it: Item): string => `${it.title}|${it.status}|${it.type}|${it.year ?? ''}|${it.authors.length}|${it.venue ?? ''}`

/** P5.14 · a link to another note on a line of its own shows as the note's card (title, first lines, when edited);
 *  the line is just [[Title]], never shown as it. Click: open · Shift+click: beside · drag: move it in the note · right-click:
 *  Copy, Delete (out of this note). */
class NoteCardWidget extends WidgetType {
  constructor(readonly title: string, readonly sig: string) {
    super()
  }
  eq(o: NoteCardWidget): boolean {
    return o.title === this.title && o.sig === this.sig
  }
  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('div')
    wrap.className = 'nc-wrap'
    wrap.dataset.specId = 'P5.14'
    wrap.innerHTML = noteCardHTML(this.title) + CARET
    wrap.addEventListener('mousedown', onPress(view, wrap, '.nc-card', { kind: 'lines', at: (v) => cardLines(v, wrap) }, (_el, e) => noteCardClick(wrap, e)))
    wrap.addEventListener('contextmenu', (e) => noteCardMenu(this.title, e, () => removeLineAt(view, view.posAtDOM(wrap))))
    return wrap
  }
  ignoreEvent(): boolean {
    return true
  }
}

/** P5.12 · what a press on a card or chip drags: whole lines (a ticket, note or reference card) or a span of text (a
 *  paper, ticket or event chip), found when the drag ends (the note may have changed meanwhile). */
type DragWhat = { kind: 'lines'; at: (view: EditorView) => [number, number] | null } | { kind: 'span'; at: (view: EditorView) => [number, number] | null }

/** The doc range of the card or chip widget `wrap` draws (the atomic decoration starting where it is). */
function widgetRange(view: EditorView, wrap: HTMLElement): [number, number] | null {
  let pos: number
  try {
    pos = view.posAtDOM(wrap)
  } catch {
    return null
  }
  let hit: [number, number] | null = null
  view.state.field(livePreview).atoms.between(pos, pos, (from, to) => {
    if (from === pos && to > from) {
      hit = [from, to]
      return false
    }
    return undefined
  })
  return hit
}
const cardLines = (view: EditorView, wrap: HTMLElement): [number, number] | null => {
  const r = widgetRange(view, wrap)
  return r && [view.state.doc.lineAt(r[0]).from, view.state.doc.lineAt(r[1]).to]
}

/** P5.12 · a press on a card or chip in the note: released where it was, it's a click (`click`); moved a few pixels,
 *  it drags it: lines go up or down the note (a line shows where), a chip goes to another spot in the text (a caret
 *  shows where); release puts it there (one undo step), Esc cancels. Never into code or maths. */
function pressCard(view: EditorView, wrap: HTMLElement, card: HTMLElement, start: MouseEvent, what: DragWhat, click: (e: MouseEvent) => void): void {
  let ghost: HTMLElement | null = null
  let mark: HTMLElement | null = null
  let gap: number | null = null // lines: the gap above line `gap` (0-based) · span: the position
  const place = (x: number, y: number): void => {
    ghost!.style.left = `${x + 12}px`
    ghost!.style.top = `${y + 12}px`
    gap = null
    mark!.style.display = 'none'
    const sr = view.scrollDOM.getBoundingClientRect()
    if (x < sr.left || x > sr.right || y < sr.top || y > sr.bottom) return
    const doc = view.state.doc
    if (what.kind === 'span') {
      const pos = view.posAtCoords({ x, y })
      if (pos === null || inCodeOrMaths(view.state, pos) || isCardLine(doc.lineAt(pos).text)) return
      const c = view.coordsAtPos(pos)
      if (!c) return
      gap = pos
      Object.assign(mark!.style, { display: 'block', left: `${c.left - 1}px`, top: `${c.top}px`, width: '3px', height: `${Math.max(14, c.bottom - c.top)}px` })
      return
    }
    const h = y - view.documentTop
    const blk = view.lineBlockAtHeight(h)
    const before = h < blk.top + blk.height / 2
    const g = before ? doc.lineAt(blk.from).number - 1 : doc.lineAt(blk.to).number // the gap above line g (0-based)
    if (g < doc.lines && inCodeOrMaths(view.state, doc.line(g + 1).from)) return // not inside code or maths
    gap = g
    const cr = view.contentDOM.getBoundingClientRect()
    Object.assign(mark!.style, { display: 'block', left: `${cr.left + 8}px`, top: `${view.documentTop + (before ? blk.top : blk.bottom) - 2}px`, width: `${Math.min(cr.width, 820) - 16}px`, height: '4px' })
  }
  const begin = (): void => {
    useSmartCard.setState({ at: null }) // an open card would stay where the chip was
    ghost = document.createElement('div')
    ghost.className = `tc-ghost${what.kind === 'span' ? ' chip' : ''}`
    ghost.appendChild(card.cloneNode(true))
    mark = document.createElement('div')
    mark.className = 'millex-img-drop'
    document.body.append(ghost, mark)
    wrap.classList.add('dragging')
    document.body.classList.add('tc-dragging')
  }
  const move = (e: MouseEvent): void => {
    if (!ghost) {
      if (Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY) < 5) return
      begin()
    }
    place(e.clientX, e.clientY)
  }
  const end = (e: MouseEvent | null): void => {
    window.removeEventListener('mousemove', move)
    window.removeEventListener('mouseup', up)
    window.removeEventListener('keydown', key, true)
    if (!ghost) {
      if (e) click(e) // never moved: a click
      return
    }
    ghost.remove()
    mark!.remove()
    wrap.classList.remove('dragging')
    document.body.classList.remove('tc-dragging')
    if (!e || gap === null) return
    const r = what.at(view)
    if (!r) return
    const doc = view.state.doc
    const changes = what.kind === 'span' ? moveSpan(doc.toString(), r[0], r[1], gap) : moveLines(doc.toString(), doc.lineAt(r[0]).number - 1, doc.lineAt(r[1]).number - 1, gap)
    if (!changes) return
    const set = view.state.changes(changes)
    view.dispatch({ changes: set, selection: view.state.selection.map(set, 1), userEvent: 'move.card' })
  }
  const up = (e: MouseEvent): void => end(e)
  const key = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape') return
    e.preventDefault()
    e.stopPropagation()
    end(null)
  }
  window.addEventListener('mousemove', move)
  window.addEventListener('mouseup', up)
  window.addEventListener('keydown', key, true)
}

/** A press on a chip or card: left button only; the press itself never moves the cursor. */
function onPress(view: EditorView, wrap: HTMLElement, sel: string, what: DragWhat, click: (el: HTMLElement, e: MouseEvent) => void): (e: MouseEvent) => void {
  return (e) => {
    if (e.button !== 0) return
    const el = (e.target as HTMLElement).closest<HTMLElement>(sel)
    e.preventDefault()
    e.stopPropagation()
    // beside the card (its line is wider than it): the cursor goes to the end of the line, as beside any text
    if (!el) return caretAfter(view, wrap, what.kind === 'lines')
    pressCard(view, wrap, el, e, what, (up) => click(el, up))
  }
}

/** Put the cursor just after the widget `wrap` draws (a click beside a card or picture, not on it). */
function caretAfter(view: EditorView, wrap: HTMLElement, lineEnd: boolean): void {
  const r = widgetRange(view, wrap)
  if (!r) return
  view.dispatch({ selection: EditorSelection.cursor(lineEnd ? view.state.doc.lineAt(r[1]).to : r[1]), userEvent: 'select.pointer' })
  view.focus()
}

/** Take out the line at `pos` (with its line break). */
function removeLineAt(view: EditorView, pos: number): void {
  const doc = view.state.doc
  const line = doc.lineAt(pos)
  const from = line.number < doc.lines ? line.from : line.number > 1 ? doc.line(line.number - 1).to : line.from
  const to = line.number < doc.lines ? doc.line(line.number + 1).from : line.to
  view.dispatch({ changes: { from, to }, userEvent: 'delete' })
}

/** A line of only a ticket's link, [MX-12](ticket:MX-12) (its card). */
const TICKET_LINE = TICKET_LINK_LINE

/** Put a ticket's link (or a note's [[link]]) into the note as a line of its own (so it shows as its card), replacing `at`…`to`: text before it on
 *  the line stays above, text after it moves to the next line, and the cursor goes there (off the card's line, so the
 *  card shows straight away). */
function insertTicketLine(view: EditorView, md: string, at: number, to = at): void {
  const line = view.state.doc.lineAt(at)
  to += /^[ \t]*/.exec(view.state.doc.sliceString(to, view.state.doc.lineAt(to).to))![0].length // no stray space starting the next line
  const lead = view.state.doc.sliceString(line.from, at)
  if (lead.trim()) at -= /[ \t]*$/.exec(lead)![0].length // nor ending the line above
  const insert = `${view.state.doc.sliceString(line.from, at).trim() ? '\n' : ''}${md}\n`
  view.dispatch({ changes: { from: at, to, insert }, selection: EditorSelection.cursor(at + insert.length), scrollIntoView: true, userEvent: 'input.paste' })
}

/** D32 · a calendar event's chip ([Title · Tue 9 Dec, 14:00](event:<id>#<day>)): click: card · Ctrl+click: the
 *  calendar · drag: move it in the note. */
class EventWidget extends WidgetType {
  constructor(readonly id: string, readonly day: string | undefined, readonly label: string, readonly sig: string) {
    super()
  }
  eq(o: EventWidget): boolean {
    return o.id === this.id && o.day === this.day && o.label === this.label && o.sig === this.sig
  }
  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('span')
    wrap.className = 'sc-wrap'
    wrap.innerHTML = eventChipHTML(this.id, this.day, this.label)
    wrap.addEventListener('mousedown', onPress(view, wrap, '.sc-chip', { kind: 'span', at: (v) => widgetRange(v, wrap) }, chipClick))
    return wrap
  }
  ignoreEvent(): boolean {
    return true
  }
}
const EVENT_LINK = /^event:([\w-]+)(?:#(\d{4}-\d{2}-\d{2}))?$/

// ------------------------------------------------------------------ P5.13 · reference cards and reference links

type Ref = { passage: string; key: string; page?: number }
type RefForm = 'card' | 'link' | 'plain'

/** The reference card (a quote ending in its citation) that `pos` is in: its lines and what it holds. */
function cardAt(state: EditorState, pos: number): (Ref & { from: number; to: number }) | null {
  for (let n: SyntaxNode | null = syntaxTree(state).resolveInner(pos, 1); n; n = n.parent) {
    if (n.name !== 'Blockquote') continue
    const from = state.doc.lineAt(n.from).from
    const to = state.doc.lineAt(Math.max(n.from, n.to - 1)).to
    const card = parseRefCard(state.sliceDoc(from, to))
    return card ? { from, to, ...card } : null
  }
  return null
}

/** A pasted passage as another form: the reference card (on its own lines), just a link to its place, or plain text
 *  (as if pasted without its source). The cursor goes after it, so a link shows as a link. */
function rewriteRef(view: EditorView, from: number, to: number, ref: Ref, form: RefForm): void {
  const { state } = view
  let insert = form === 'plain' ? ref.passage : form === 'link' ? refLinkMarkdown(ref.passage, ref.key, ref.page) : quoteMarkdown(ref.passage, ref.key, ref.page)
  if (form === 'card') {
    if (state.sliceDoc(state.doc.lineAt(from).from, from).trim()) insert = '\n' + insert
    if (state.sliceDoc(to, state.doc.lineAt(to).to).trim()) insert += '\n'
  }
  if (form !== 'plain' && to === state.doc.length) insert += '\n'
  const end = from + insert.length
  const after = form === 'plain' ? end : Math.min(end + (insert.endsWith('\n') ? 0 : 1), state.doc.length - (to - from) + insert.length)
  view.dispatch({ changes: { from, to, insert }, selection: EditorSelection.cursor(after), userEvent: 'input.ref', annotations: isolateHistory.of('full') })
  view.focus()
}

/** On a reference card (top right, on hover): "Just link" and "Remove context". */
class RefActions extends WidgetType {
  eq(): boolean {
    return true
  }
  toDOM(view: EditorView): HTMLElement {
    const el = document.createElement('span')
    el.className = 'cm-ref-acts'
    el.dataset.specId = 'P5.13'
    el.innerHTML = `<button data-form="link" title="Just link" aria-label="Just link">${iconSvg('link', 13)}</button><button data-form="plain" title="Remove context" aria-label="Remove context">${iconSvg('unlink', 13)}</button>`
    el.addEventListener('mousedown', (e) => {
      e.preventDefault()
      e.stopPropagation()
      const b = (e.target as HTMLElement).closest<HTMLElement>('button')
      const c = b && cardAt(view.state, view.posAtDOM(el))
      if (c) rewriteRef(view, c.from, c.to, c, b.dataset.form as RefForm)
    })
    return el
  }
  ignoreEvent(): boolean {
    return true
  }
}
const refActions = Decoration.widget({ widget: new RefActions(), side: -1 })

/** Hovering a reference link: its paper (the chip) and "Reference card" / "Remove context". */
const refTips = hoverTooltip(
  (view, pos) => {
    const l = linkAt(view.state, pos)
    const ref = l && parseRefUrl(l.url)
    if (!l || !ref) return null
    return {
      pos: l.textFrom,
      end: l.textTo,
      above: true,
      create: () => {
        const dom = document.createElement('div')
        dom.className = 'cm-ref-tip'
        dom.dataset.specId = 'P5.13'
        dom.innerHTML = `${chipHTML('cite', ref.key, ref.page, l.text)}<button data-form="card" title="Reference card" aria-label="Reference card">${iconSvg('quote', 13)}</button><button data-form="plain" title="Remove context" aria-label="Remove context">${iconSvg('unlink', 13)}</button>`
        dom.addEventListener('mousedown', (e) => {
          const t = e.target as HTMLElement
          const chip = t.closest<HTMLElement>('.sc-chip')
          if (chip) return chipClick(chip, e)
          const b = t.closest<HTMLElement>('button')
          if (!b) return
          e.preventDefault()
          const now = linkAt(view.state, l.from)
          if (now && parseRefUrl(now.url)) rewriteRef(view, now.from, now.to, { passage: now.text, key: ref.key, page: ref.page }, b.dataset.form as RefForm)
        })
        return { dom }
      }
    }
  },
  { hideOnChange: true, hoverTime: 250 }
)

class ImageRowWidget extends WidgetType {
  constructor(readonly imgs: RowImg[], readonly row: boolean) {
    super()
  }
  /** the same pictures (a size learnt since only reshapes them: updateDOM) */
  get key(): string {
    return `${this.row ? 1 : 0}\n${this.imgs.map((i) => `${i.raw}\n${i.src}\n${i.n}`).join('\n')}`
  }
  eq(o: ImageRowWidget): boolean {
    return o.key === this.key && o.imgs.every((x, i) => x.size?.w === this.imgs[i].size?.w && x.size?.h === this.imgs[i].size?.h)
  }
  get estimatedHeight(): number {
    return rowHeight(this.imgs, this.row)
  }
  updateDOM(dom: HTMLElement): boolean {
    if (dom.dataset.key !== this.key) return false
    dom.querySelectorAll<HTMLImageElement>(':scope > .cm-md-img-box > img').forEach((img, k) => this.imgs[k] && picStyle(img, this.imgs[k]))
    return true
  }
  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('div')
    wrap.className = 'cm-md-img'
    wrap.dataset.row = this.row ? '1' : ''
    wrap.dataset.key = this.key
    this.imgs.forEach((im, idx) => wrap.appendChild(imageBox(view, wrap, im, idx)))
    wrap.insertAdjacentHTML('beforeend', CARET)
    // beside the pictures (the row is wider than they are): the cursor goes to the end of the line
    wrap.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || e.target !== wrap) return
      e.preventDefault()
      e.stopPropagation()
      caretAfter(view, wrap, true)
    })
    return wrap
  }
  ignoreEvent(e: Event): boolean {
    return !!(e.target as HTMLElement).closest?.('.cm-md-img-capin') // typing a caption: the box's, not the note's
  }
}

/** The line a row widget belongs to, and its pictures as they are in the note now. */
function rowLine(view: EditorView, wrap: HTMLElement): { line: { from: number; number: number; text: string }; imgs: Img[] } {
  const line = view.state.doc.lineAt(view.posAtDOM(wrap))
  return { line, imgs: findImages(line.text) }
}

/** P5.8 · Under a picture on a line of only pictures: its caption ("Figure 2. …"; click to change it), and on hover a
 *  button to add one. Typed in a box there; Enter or leaving keeps it, Esc doesn't, empty takes it off. */
function captionParts(view: EditorView, wrap: HTMLElement, box: HTMLElement, im: RowImg, idx: number): void {
  if (wrap.dataset.row !== '1') return
  const cap = document.createElement('span')
  cap.className = 'cm-md-img-cap'
  cap.dataset.specId = 'P5.8'
  if (im.caption) {
    cap.innerHTML = `<b>Figure ${im.n}.</b> ${cellHTML(im.caption)}`
    cap.title = 'Click to change the caption'
    box.appendChild(cap)
  }
  const edit = (): void => {
    if (box.querySelector('.cm-md-img-capin')) return
    const input = document.createElement('input')
    input.className = 'cm-md-img-capin'
    input.value = im.caption
    let done = false
    const finish = (keep: boolean): void => {
      if (done) return
      done = true
      const { line, imgs } = rowLine(view, wrap)
      const cur = imgs[idx]
      const insert = cur && keep ? withCaption(cur, input.value) : null
      input.remove()
      cap.style.display = ''
      if (cur && insert !== null && insert !== cur.raw) view.dispatch({ changes: { from: line.from + cur.from, to: line.from + cur.to, insert }, userEvent: 'input.caption' })
      else view.focus()
    }
    input.onkeydown = (e) => {
      e.stopPropagation()
      if (e.key === 'Enter') (e.preventDefault(), finish(true))
      if (e.key === 'Escape') (e.preventDefault(), finish(false))
    }
    input.onmousedown = (e) => e.stopPropagation()
    input.onblur = () => finish(true)
    cap.style.display = 'none'
    box.appendChild(input)
    input.focus()
    input.select()
  }
  cap.onmousedown = (e) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('a, .sc-chip')) return
    e.preventDefault()
    e.stopPropagation()
    edit()
  }
  if (!im.caption) {
    const add = document.createElement('span')
    add.className = 'cm-md-img-capbtn'
    add.title = 'Add a caption (Figure n.)'
    add.innerHTML = iconSvg('caption', 14)
    add.onmousedown = (e) => {
      if (e.button !== 0) return
      e.preventDefault()
      e.stopPropagation()
      edit()
    }
    box.appendChild(add)
  }
}

function setImageWidth(view: EditorView, wrap: HTMLElement, idx: number, width: number | null): void {
  const { line, imgs } = rowLine(view, wrap)
  const im = imgs[idx]
  if (!im) return
  const insert = withWidth(im, width)
  if (insert !== im.raw) view.dispatch({ changes: { from: line.from + im.from, to: line.from + im.to, insert }, userEvent: 'input' })
}

/** Replace the whole note with `next`, changing only the part that differs (so undo and the cursor behave). */
function replaceDoc(view: EditorView, next: string): void {
  const cur = view.state.doc.toString()
  let a = 0
  while (a < cur.length && a < next.length && cur[a] === next[a]) a++
  let b = 0
  while (b < cur.length - a && b < next.length - a && cur[cur.length - 1 - b] === next[next.length - 1 - b]) b++
  view.dispatch({ changes: { from: a, to: cur.length - b, insert: next.slice(a, next.length - b) }, userEvent: 'move' })
}

const SNAPS = [25, 33, 50, 66, 75, 100]

/** P5.8 · a picture clicked in a note is picked: an outline round it, the cursor after its line; Delete or Backspace
 *  takes it out (one undo step), Esc, typing, a click elsewhere or an edit lets it go. */
let picked: { view: EditorView; wrap: HTMLElement; box: HTMLElement; idx: number } | null = null
function unpick(): void {
  picked?.box.classList.remove('picked')
  picked = null
}
function pickImage(view: EditorView, wrap: HTMLElement, box: HTMLElement, idx: number): void {
  unpick()
  caretAfter(view, wrap, true)
  picked = { view, wrap, box, idx }
  box.classList.add('picked')
}
function removePicked(): void {
  if (!picked) return
  const { view, wrap, idx } = picked
  unpick()
  const { line, imgs } = rowLine(view, wrap)
  const im = imgs[idx]
  if (!im) return
  const rest = (line.text.slice(0, im.from) + line.text.slice(im.to)).trim()
  if (!rest) return removeLineAt(view, line.from)
  // (and the space it leaves)
  let from = line.from + im.from
  let to = line.from + im.to
  if (line.text[im.to] === ' ') to++
  else if (im.from > 0 && line.text[im.from - 1] === ' ') from--
  view.dispatch({ changes: { from, to }, userEvent: 'delete' })
  view.focus()
}
const imagePick: Extension = [
  EditorView.domEventHandlers({
    mousedown: () => void unpick(),
    blur: () => void unpick(),
    keydown: (e, view) => {
      if (!picked) return false
      if (picked.view !== view || !picked.box.isConnected) return void unpick()
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault()
        removePicked()
        return true
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        unpick()
        return true
      }
      if (!['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) unpick()
      return false
    }
  }),
  EditorView.updateListener.of((u) => void (u.docChanged && picked?.view === u.view && unpick()))
]

function imageBox(view: EditorView, wrap: HTMLElement, im: RowImg, idx: number): HTMLElement {
  const box = document.createElement('span')
  box.className = 'cm-md-img-box'
  if (im.width !== null) (box.style.width = `${im.width}%`), box.classList.add('sized')
  const img = document.createElement('img')
  img.src = im.src
  img.alt = im.alt
  img.draggable = false
  picStyle(img, im)
  img.onload = () => {
    learnPicSize(im.src, img.naturalWidth, img.naturalHeight)
    view.requestMeasure()
  }
  img.onerror = () => view.requestMeasure()
  // a click picks it (an outline; Delete takes it out)
  img.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    pickImage(view, wrap, box, idx)
  })
  box.appendChild(img)
  captionParts(view, wrap, box, im, idx)

  // Resize: drag the corner. Width is a % of the text width; it snaps to ¼ ⅓ ½ ⅔ ¾ and full.
  const size = document.createElement('span')
  size.className = 'cm-md-img-size'
  size.title = 'Drag to resize · double-click: its own size'
  size.onmousedown = (e) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    const full = wrap.clientWidth || 1
    const left = box.getBoundingClientRect().left
    const badge = document.createElement('span')
    badge.className = 'cm-md-img-badge'
    box.appendChild(badge)
    box.classList.add('resizing')
    let pct: number | null = null
    const move = (ev: MouseEvent): void => {
      let p = Math.round(((ev.clientX - left) / full) * 100)
      const snap = SNAPS.find((s) => Math.abs(s - p) <= 2)
      p = Math.max(10, Math.min(100, snap ?? p))
      pct = p
      box.style.width = `${p}%`
      box.classList.add('sized')
      img.style.width = '' // (its own size's width, from picStyle, would hold it)
      badge.textContent = `${p}%`
    }
    const up = (): void => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
      badge.remove()
      box.classList.remove('resizing')
      if (pct !== null) setImageWidth(view, wrap, idx, pct)
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }
  size.ondblclick = (e) => {
    e.preventDefault()
    e.stopPropagation()
    setImageWidth(view, wrap, idx, null)
  }
  box.appendChild(size)

  // Move: drag the grip beside another picture (side by side) or between lines (a line of its own).
  const grip = document.createElement('span')
  grip.className = 'cm-md-img-grip'
  grip.textContent = '⠿'
  grip.title = 'Drag beside another picture to put them side by side, or between lines to move it'
  grip.onmousedown = (e) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    dragImage(view, wrap, box, img, idx, e)
  }
  box.appendChild(grip)

  // P5.7: if the model reads this picture as maths, it shines now and then, and offers its LaTeX on hover.
  void import('./mathocr/ocr').then(({ detect }) =>
    detect(im.src).then((d) => {
      if (!d || !wrap.isConnected) return
      box.classList.add('has-tex')
      box.style.setProperty('--shine-delay', `${(Math.random() * 6).toFixed(1)}s`)
      const bar = document.createElement('span')
      bar.className = 'cm-md-img-tex'
      const btn = (label: string, title: string, how: 'above' | 'replace' | 'below'): void => {
        const b = document.createElement('button')
        b.textContent = label
        b.title = title
        b.onmousedown = (e) => {
          // Keep the cursor where it is (moving it onto the line would show the link instead of the picture).
          e.preventDefault()
          e.stopPropagation()
          placeTex(view, wrap, im.raw, d.latex, how)
        }
        bar.appendChild(b)
      }
      btn('LaTeX above', `Add the maths above the picture:\n${d.latex}`, 'above')
      btn('Convert to LaTeX', `Replace the picture with:\n${d.latex}`, 'replace')
      btn('LaTeX below', `Add the maths below the picture:\n${d.latex}`, 'below')
      box.appendChild(bar)
    })
  )
  return box
}

function dragImage(view: EditorView, wrap: HTMLElement, box: HTMLElement, img: HTMLImageElement, idx: number, start: MouseEvent): void {
  const from = { line: rowLine(view, wrap).line.number - 1, idx }
  const ghost = document.createElement('img')
  ghost.src = img.src
  ghost.className = 'millex-img-ghost'
  const mark = document.createElement('div')
  mark.className = 'millex-img-drop'
  document.body.append(ghost, mark)
  box.classList.add('dragging')
  let drop: Drop | null = null
  const place = (x: number, y: number): void => {
    ghost.style.left = `${x + 12}px`
    ghost.style.top = `${y + 12}px`
    drop = null
    mark.style.display = 'none'
    const el = document.elementFromPoint(x, y) as HTMLElement | null
    const tb = el?.closest<HTMLElement>('.cm-md-img-box')
    const tw = tb?.parentElement
    if (tb && tw && view.dom.contains(tb) && tw.dataset.row === '1') {
      const r = tb.getBoundingClientRect()
      const side = x < r.left + r.width / 2 ? 'left' : 'right'
      drop = { kind: 'beside', line: rowLine(view, tw).line.number - 1, idx: [...tw.children].indexOf(tb), side }
      Object.assign(mark.style, { display: 'block', left: `${(side === 'left' ? r.left : r.right) - 2}px`, top: `${r.top}px`, width: '4px', height: `${r.height}px` })
      return
    }
    const sr = view.scrollDOM.getBoundingClientRect()
    if (x < sr.left || x > sr.right || y < sr.top || y > sr.bottom) return
    const h = y - view.documentTop
    const blk = view.lineBlockAtHeight(h)
    const before = h < blk.top + blk.height / 2
    const line = view.state.doc.lineAt(before ? blk.from : blk.to).number - 1
    drop = { kind: 'line', line, where: before ? 'before' : 'after' }
    const cr = view.contentDOM.getBoundingClientRect()
    Object.assign(mark.style, { display: 'block', left: `${cr.left + 8}px`, top: `${view.documentTop + (before ? blk.top : blk.bottom) - 2}px`, width: `${Math.min(cr.width, 820) - 16}px`, height: '4px' })
  }
  place(start.clientX, start.clientY)
  const move = (e: MouseEvent): void => place(e.clientX, e.clientY)
  const end = (commit: boolean): void => {
    window.removeEventListener('mousemove', move)
    window.removeEventListener('mouseup', up)
    window.removeEventListener('keydown', key, true)
    ghost.remove()
    mark.remove()
    box.classList.remove('dragging')
    if (!commit || !drop) return
    const next = moveImage(view.state.doc.toString(), from, drop)
    if (next !== null) replaceDoc(view, next)
  }
  const up = (): void => end(true)
  const key = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape') return
    e.preventDefault()
    e.stopPropagation()
    end(false)
  }
  window.addEventListener('mousemove', move)
  window.addEventListener('mouseup', up)
  window.addEventListener('keydown', key, true)
}

/** Put the LaTeX read from a picture above it, below it, or in its place ($$ block, or $…$ if the picture sits in a line). */
function placeTex(view: EditorView, dom: HTMLElement, raw: string, tex: string, how: 'above' | 'replace' | 'below'): void {
  const { doc } = view.state
  const line = doc.lineAt(view.posAtDOM(dom))
  const at = line.text.indexOf(raw)
  if (at < 0) return
  const block = `$$\n${tex}\n$$`
  const alone = line.text.trim() === raw
  const change =
    how === 'above'
      ? { from: line.from, insert: `${block}\n` }
      : how === 'below'
        ? { from: line.to, insert: `\n${block}` }
        : alone
          ? { from: line.from, to: line.to, insert: block }
          : { from: line.from + at, to: line.from + at + raw.length, insert: `$${tex}$` }
  view.dispatch({ changes: change, userEvent: 'input' })
}

const imageFiles = (dt: DataTransfer | null): File[] => (dt ? [...dt.files].filter((f) => f.type.startsWith('image/')) : [])

async function insertImages(view: EditorView, files: File[], at: number | null): Promise<void> {
  if (!images) return
  const links: string[] = []
  for (const f of files) {
    const ext = (f.type.split('/')[1] ?? 'png').replace('jpeg', 'jpg').replace('svg+xml', 'svg')
    try {
      const rel = await images.save(new Uint8Array(await f.arrayBuffer()), ext)
      const alt = f.name && !/^image\.\w+$/i.test(f.name) ? f.name.replace(/\.\w+$/, '').replace(/[[\]]/g, '') : 'image'
      links.push(`![${alt}](${rel})`)
    } catch (e) {
      console.error('saving pasted image failed', e)
    }
  }
  if (!links.length) return
  const { state } = view
  const r = at === null ? state.selection.main : EditorSelection.cursor(Math.min(at, state.doc.length))
  const line = state.doc.lineAt(r.from)
  const lead = state.sliceDoc(line.from, r.from).trim() ? '\n' : ''
  const insert = `${lead}${links.join('\n')}\n`
  view.dispatch({ changes: { from: r.from, to: r.to, insert }, selection: EditorSelection.cursor(r.from + insert.length), scrollIntoView: true, userEvent: 'input.paste' })
}

/** A line that shows as a card (a ticket's or a note's). */
function isCardLine(text: string): boolean {
  const t = TICKET_LINE.exec(text)
  const p = PAPER_LINE.exec(text)
  return !!(t && ticketByKey(t[1])) || NOTE_LINE.test(text) || !!(p && itemByKey(p[1]))
}

/** P5.14 · Backspace at the start of the line under a card, or Delete at the end of the line over one, takes the card
 *  out as one thing (Ctrl+Z puts it back) instead of joining the text onto its key. An empty line next to it just goes. */
function deleteCardNext(view: EditorView, back: boolean): boolean {
  const r = view.state.selection.main
  if (!r.empty || view.state.selection.ranges.length > 1) return false
  const doc = view.state.doc
  const line = doc.lineAt(r.from)
  if (back ? r.from !== line.from || line.number === 1 : r.from !== line.to || line.number === doc.lines) return false
  const other = doc.line(line.number + (back ? -1 : 1))
  // P5.15: next to a table, the empty line goes; else the cursor goes into the table (its last or first cell)
  const tb = view.state.field(livePreview).tables.find(([f, t]) => other.from >= f && other.from <= t)
  if (tb) {
    if (line.text.trim()) {
      tableAt(view, tb[0])?.enter(back ? 'bottom' : 'top')
      return true
    }
    view.dispatch({ changes: back ? { from: other.to, to: line.to } : { from: line.from, to: other.from }, selection: EditorSelection.cursor(back ? other.to : line.from), userEvent: 'delete' })
    return true
  }
  if (!isCardLine(other.text)) return false
  if (!line.text.trim()) {
    // an empty line beside the card: take that line, the card stays
    const from = back ? other.to : line.from
    const to = back ? line.to : other.from
    view.dispatch({ changes: { from, to }, selection: EditorSelection.cursor(back ? other.to : line.from), userEvent: 'delete' })
    return true
  }
  const from = back ? other.from : line.to
  const to = back ? line.from : other.to
  view.dispatch({ changes: { from, to }, selection: EditorSelection.cursor(back ? other.from : line.to), userEvent: 'delete' })
  return true
}
const cardKeys = Prec.highest(keymap.of([
  { key: 'Backspace', run: (v) => deleteCardNext(v, true) },
  { key: 'Delete', run: (v) => deleteCardNext(v, false) }
]))

/** The cursor beside a card or a row of pictures: their line is drawn as a block, so CodeMirror would draw the cursor
 *  under it; with the cursor at the end of that line, the card's own caret (CARET, after the card) blinks instead. */
const CARET = '<span class="card-caret" aria-hidden="true"></span>'
const caretBeside = ViewPlugin.fromClass(
  class {
    constructor(view: EditorView) {
      this.sync(view)
    }
    update(u: ViewUpdate): void {
      if (u.selectionSet || u.docChanged || u.focusChanged || u.viewportChanged || u.geometryChanged) this.sync(u.view)
    }
    sync(view: EditorView): void {
      view.requestMeasure({
        key: this,
        read: () => {
          const sel = view.state.selection
          const head = sel.main.head
          const line = view.state.doc.lineAt(head)
          if (!view.hasFocus || !sel.main.empty || sel.ranges.length > 1 || head !== line.to) return null
          for (const w of view.contentDOM.querySelectorAll<HTMLElement>('.tc-wrap, .nc-wrap, .cm-md-img')) {
            const r = widgetRange(view, w)
            if (r && r[0] === line.from && r[1] === line.to) return w
          }
          return null
        },
        write: (on) => {
          for (const w of view.contentDOM.querySelectorAll('.caret-here')) if (w !== on) w.classList.remove('caret-here')
          on?.classList.add('caret-here')
        }
      })
    }
  }
)

/** P5.14 · typing next to a card on its line (right after it, or just before it) starts a line of its own, so the
 *  card stays a card instead of the text running into its key. */
function typeBesideCard(view: EditorView, from: number, text: string): boolean {
  if (!text || text.includes('\n') || view.state.selection.ranges.length > 1) return false
  const line = view.state.doc.lineAt(from)
  if (!(isCardLine(line.text) || imageRow(line.text)) || (from !== line.to && from !== line.from)) return false
  const after = from === line.to
  const insert = after ? '\n' + text : text + '\n'
  view.dispatch({ changes: { from, insert }, selection: EditorSelection.cursor(after ? from + insert.length : from + text.length), scrollIntoView: true, userEvent: 'input.type' })
  return true
}
/** P5.2 · Typing $ with text selected makes it maths, as Ctrl+B makes it bold: $…$ inside a line, a $$ block across
 *  lines; again on the same selection removes it. Not in code, where a $ is just a $. */
const dollarWraps = EditorView.inputHandler.of((view, _from, _to, text) => {
  if (text !== '$') return false
  const { state } = view
  const rs = state.selection.ranges
  if (rs.some((r) => r.empty || inCode(state, r.from) || inCode(state, r.to))) return false
  const r = state.selection.main
  if (rs.length === 1 && state.doc.lineAt(r.from).number !== state.doc.lineAt(r.to).number) return block(view, '$$', '$$')
  return wrap(view, '$', '$')
})

const besideCard = [
  EditorView.inputHandler.of((view, from, to, text) => from === to && typeBesideCard(view, from, text)),
  // the card's line is a block with no text, so the browser's own caret sits at the start of the next line and would
  // type there: with the cursor beside a card or pictures, take the keystroke before the browser does
  EditorView.domEventHandlers({
    beforeinput(e, view) {
      const r = view.state.selection.main
      if (e.inputType !== 'insertText' || !e.data || !r.empty || r.head !== view.state.doc.lineAt(r.head).to) return false
      if (!typeBesideCard(view, r.head, e.data)) return false
      e.preventDefault()
      return true
    }
  })
]

const imageInput = EditorView.domEventHandlers({
  paste(e, view) {
    // P5.9: a URL pasted over selected text (not a URL itself) links the text.
    const pasted = e.clipboardData?.getData('text/plain') ?? ''
    const r = view.state.selection.main
    if (!r.empty && looksLikeUrl(pasted) && view.state.selection.ranges.length === 1) {
      const sel = view.state.sliceDoc(r.from, r.to)
      if (!sel.includes('\n') && !looksLikeUrl(sel) && !linkAt(view.state, r.from)) {
        e.preventDefault()
        writeLink(view, r.from, r.to, sel, pasted)
        return true
      }
    }
    if (r.empty && pasteUrlNamed(view, pasted)) {
      e.preventDefault()
      return true
    }
    // P5.11: a passage copied from a paper in the Reader goes in as a quote with its citation (Ctrl+Shift+V's history
    // pastes it plain)
    // a ticket copied on the board (or from a card) goes in as its key on a line of its own: the ticket's card (P5.12)
    // D32: a calendar event copied in the calendar goes in as its chip
    const sm = view.state.selection.ranges.length === 1 && !inCodeOrMaths(view.state, r.from) ? smartFor(pasted) : null
    if (sm) {
      e.preventDefault()
      const pad = /\S$/.test(view.state.sliceDoc(Math.max(0, r.from - 1), r.from)) ? ' ' : ''
      view.dispatch({ changes: { from: r.from, to: r.to, insert: pad + sm + ' ' }, selection: EditorSelection.cursor(r.from + pad.length + sm.length + 1), scrollIntoView: true, userEvent: 'input.paste' })
      return true
    }
    const tk = view.state.selection.ranges.length === 1 && !inCodeOrMaths(view.state, r.from) ? ticketFor(pasted) : null
    if (tk) {
      e.preventDefault()
      insertTicketLine(view, ticketLink(tk), r.from, r.to)
      return true
    }
    // P5.18: a reference copied in the Library or the Web goes in as its card, on a line of its own
    const cd = view.state.selection.ranges.length === 1 && !inCodeOrMaths(view.state, r.from) ? cardFor(pasted) : null
    if (cd) {
      e.preventDefault()
      insertTicketLine(view, cd, r.from, r.to)
      return true
    }
    // P5.14: a note copied (right-click › Copy in the list, ⋯ › Copy as a card) goes in as its card, on a line of its own
    const nl = pasted.trim()
    if (view.state.selection.ranges.length === 1 && !inCodeOrMaths(view.state, r.from) && NOTE_LINE.test(nl) && useNoteIndex.getState().byTitle.has(NOTE_LINE.exec(nl)![1])) {
      e.preventDefault()
      insertTicketLine(view, nl, r.from, r.to)
      return true
    }
    const quote = view.state.selection.ranges.length === 1 && !inCodeOrMaths(view.state, r.from) ? quoteFor(pasted) : null
    if (quote) {
      e.preventDefault()
      const line = view.state.doc.lineAt(r.from)
      const before = view.state.sliceDoc(line.from, r.from).trim() ? '\n' : ''
      const after = view.state.sliceDoc(r.to, line.to).trim() ? '\n' : ''
      const insert = `${before}${quote}\n${after}`
      view.dispatch({ changes: { from: r.from, to: r.to, insert }, selection: EditorSelection.cursor(r.from + insert.length), scrollIntoView: true, userEvent: 'input.paste' })
      return true
    }
    // P5.15.2: cells from Excel / Sheets / a web page, a CSV, a markdown table or a LaTeX tabular: a table. First the
    // text as copied, then (an undo step of its own) the table, so Ctrl+Z gives the text back
    const tb = view.state.selection.ranges.length === 1 && !inCodeOrMaths(view.state, r.from) ? tableFromClipboard(e.clipboardData) : null
    if (tb && (tb.cells.length > 1 || (tb.cells[0]?.length ?? 0) > 1)) {
      e.preventDefault()
      // P5.15.8: a copy of a table already here (its label taken) comes without the label, so links stay one-to-one
      const taken = tb.table?.label && findTables(view.state.doc.toString().split('\n')).some((x) => x.table.label === tb.table!.label)
      const md = tb.table ? tableToMd(taken ? { ...tb.table, label: undefined } : tb.table) : mdFromCells(tb.cells)
      const plain = pasted.replace(/\r/g, '')
      if (plain) view.dispatch({ changes: { from: r.from, to: r.to, insert: plain }, selection: EditorSelection.cursor(r.from + plain.length), scrollIntoView: true, userEvent: 'input.paste' })
      insertTableMd(view, md, r.from, plain ? r.from + plain.length : r.to, 'input.paste', !!plain)
      return true
    }
    const files = imageFiles(e.clipboardData)
    // Office apps put a picture of copied text on the clipboard too: when there's text, paste the text.
    if (!files.length || e.clipboardData?.getData('text/plain').trim()) return false
    e.preventDefault()
    void insertImages(view, files, null)
    return true
  },
  drop(e, view) {
    // P5.12: a ticket dragged from the board goes in as its card, on its own line where it's dropped
    // P5.14: and a note dragged from the notes list, as its card
    // D32: a calendar event dragged from the calendar goes in as its chip, where it's dropped
    // P5.11: a passage dragged from a paper in the Reader, as its reference card (text/millex-card: lines of their own)
    // P5.18: a reference dragged from the Library (its list or Journeys), as its card
    const ref = e.dataTransfer?.getData('text/millex-item')
    if (ref) {
      e.preventDefault()
      const at = view.posAtCoords({ x: e.clientX, y: e.clientY }) ?? view.state.doc.length
      void itemRefMd(ref).then((md) => md && view.dom.isConnected && dropLines(view, Math.min(at, view.state.doc.length), md))
      return true
    }
    const tkey = e.dataTransfer?.getData('text/millex-ticket')
    const note = e.dataTransfer?.getData('text/millex-note')
    const block = e.dataTransfer?.getData('text/millex-card')
    const inline = e.dataTransfer?.getData('text/millex-inline')
    const key = tkey && ticketByKey(tkey) ? ticketLink(tkey) : note ? `[[${note}]]` : block || ''
    const at = view.posAtCoords({ x: e.clientX, y: e.clientY }) ?? view.state.doc.length
    if (inline && !inCodeOrMaths(view.state, at) && !isCardLine(view.state.doc.lineAt(at).text)) {
      e.preventDefault()
      const doc = view.state.doc
      const before = at > 0 ? doc.sliceString(at - 1, at) : ''
      const after = doc.sliceString(at, at + 1)
      const insert = `${before && !/[\s([]/.test(before) ? ' ' : ''}${inline}${after && !/[\s.,;:!?)\]]/.test(after) ? ' ' : ''}`
      view.dispatch({ changes: { from: at, insert }, selection: EditorSelection.cursor(at + insert.length), userEvent: 'input.drop' })
      view.focus()
      return true
    }
    if (key) {
      e.preventDefault()
      dropLines(view, at, key)
      return true
    }
    const files = imageFiles(e.dataTransfer)
    if (!files.length) return false
    e.preventDefault()
    void insertImages(view, files, view.posAtCoords({ x: e.clientX, y: e.clientY }))
    return true
  }
})

/** Where lines dropped at `at` go: under that line (on it, when it's empty; never inside code or maths). */
export function dropLineAt(view: EditorView, at: number): Line {
  const doc = view.state.doc
  return doc.lineAt(inCodeOrMaths(view.state, at) ? doc.length : at)
}

/** Put `md` (a card: lines of their own) into the note where it was dropped (`at`), as dropLineAt says. */
export function dropLines(view: EditorView, at: number, md: string): void {
  const doc = view.state.doc
  const line = dropLineAt(view, at)
  // a quote straight above a line of text would take that line in: a blank line between them
  const next = line.number < doc.lines ? doc.line(line.number + 1).text : ''
  const tail = md.startsWith('>') && next.trim() ? '\n' : ''
  if (line.text.trim()) view.dispatch({ changes: { from: line.to, insert: '\n' + md + tail }, userEvent: 'input.drop' })
  else view.dispatch({ changes: { from: line.from, to: line.to, insert: md + tail }, userEvent: 'input.drop' })
  view.focus()
}

// ------------------------------------------------------------------ links (P5.9)

/** URLs pasted on their own, waiting for their page's title (positions follow edits made meanwhile). */
const pendingAdd = StateEffect.define<{ from: number; to: number; url: string }>()
const pendingDone = StateEffect.define<string>()
const pendingTitles = StateField.define<{ from: number; to: number; url: string }[]>({
  create: () => [],
  update(list, tr) {
    let out = tr.docChanged ? list.map((p) => ({ ...p, from: tr.changes.mapPos(p.from, 1), to: tr.changes.mapPos(p.to, -1) })).filter((p) => p.to > p.from) : list
    for (const e of tr.effects) {
      if (e.is(pendingAdd)) out = [...out, e.value]
      if (e.is(pendingDone)) out = out.filter((p) => p.url !== e.value)
    }
    return out
  },
  provide: (f) => EditorView.decorations.from(f, (list) => Decoration.set(list.map((p) => Decoration.mark({ class: 'cm-md-link-pending' }).range(p.from, p.to)), true))
})

/** P5.9: a web address pasted on its own goes in as it is, then becomes [Page title](url) once the title is known
 *  (the library's title straight away, else the page's own). Ctrl+Z gives back the bare address. */
function pasteUrlNamed(view: EditorView, pasted: string): boolean {
  const raw = pasted.trim()
  if (!/^(https?:\/\/|www\.)\S+$/i.test(raw) || view.state.selection.ranges.length > 1) return false
  const at = view.state.selection.main.from
  // not inside code / maths, nor where markdown is being written by hand: (… [… <… or right after a word
  if (inCodeOrMaths(view.state, at) || /[(\[<\w]$/.test(view.state.sliceDoc(Math.max(0, at - 1), at))) return false
  view.dispatch({
    changes: { from: at, insert: raw },
    selection: EditorSelection.cursor(at + raw.length),
    effects: [pendingAdd.of({ from: at, to: at + raw.length, url: raw }), sugAdd.of({ from: at, to: at + raw.length, url: raw })],
    scrollIntoView: true,
    userEvent: 'input.paste'
  })
  const url = normaliseUrl(raw)
  const known = useData.getState().data?.allItems.find((i) => i.url && normaliseUrl(i.url) === url)?.title
  void (known ? Promise.resolve(known) : api<string | null>('ingest:linkTitle', url).catch(() => null)).then((title) => {
    if (!view.dom.isConnected) return
    const p = view.state.field(pendingTitles, false)?.find((x) => x.url === raw)
    // Only if the address is still there, untouched
    if (!title || !p || view.state.sliceDoc(p.from, p.to) !== raw) return void view.dispatch({ effects: pendingDone.of(raw) })
    const md = linkMarkdown(title, raw)
    const head = view.state.selection.main.head
    view.dispatch({
      changes: { from: p.from, to: p.to, insert: md },
      // the cursor stays where it was (after the link if it was at its end)
      selection: EditorSelection.cursor(head >= p.to ? head + md.length - raw.length : head <= p.from ? head : p.from + md.length),
      effects: [pendingDone.of(raw), sugAdd.of({ from: p.from, to: p.from + md.length, url: raw })],
      userEvent: 'input.link',
      annotations: isolateHistory.of('before')
    })
  })
  return true
}

/** P5.15.8 · a link to a table ([Table 2](#tab:x), [Table 2](other-note.md#tab:x)): the number the table has now. */
function tableRefLook(url: string, text: string, here: Map<string, { n: number; caption: string }>): TableRefLook | null {
  const r = parseTableRef(url)
  if (!r) return null
  const about = (t: { n: number; caption: string }, where: string): string => `Table ${t.n}${where}${t.caption ? ` · ${t.caption}` : ''}\nCtrl+click to go to it`
  if (!r.note) {
    const t = here.get(r.label)
    return t ? { text: refText(text, t.n), title: about(t, ''), ok: true } : { text, title: `No table labelled ${r.label} in this note`, ok: false }
  }
  const info = useNoteIndex.getState().byName.get(r.note)
  // a link to this note's own table (copied here): the index may not know the table yet
  const t = info?.tables.get(r.label) ?? (info && here.get(r.label))
  if (info && t) return { text: refText(text, t.n), title: about(t, ` in “${info.title}”`), ok: true }
  return { text, title: info ? `No table labelled ${r.label} in “${info.title}”` : `No note ${r.note} in this project`, ok: false }
}

/** Ctrl+click a link: open it in mille-X's Browser; a citation: open the paper (P5.11). */
const linkClicks = EditorView.domEventHandlers({
  mousedown(e, view) {
    if (e.button !== 0 || !(e.ctrlKey || e.metaKey)) return false
    const pos = view.posAtCoords({ x: e.clientX, y: e.clientY })
    const url = urlAtEvent(view, e)
    if (url) {
      e.preventDefault()
      // P5.13: a reference link opens its paper at the passage; a link to a ticket's file, the ticket
      const ref = parseRefUrl(url)
      const tk = /[\\/]tickets[\\/]([A-Z][A-Z0-9]{1,9}-\d{1,5})\.md$/.exec(url)
      if (ref) openSmart('cite', ref.key, ref.page, (pos != null && linkAt(view.state, pos)?.text) || undefined)
      else if (tk && ticketByKey(tk[1])) openSmart('ticket', tk[1])
      else if (parseTableRef(url)) goToTable(view.dom, url, e.shiftKey) // P5.15.8: a link to a table
      else openPlace(url) // P10.5.13: note:, ticket:, event: go there; a web address opens in mille-X
      return true
    }
    if (pos == null) return false
    // P5.13: anywhere on a reference card: the paper, at the passage
    const card = cardAt(view.state, pos)
    if (card) {
      e.preventDefault()
      openSmart('cite', card.key, card.page, card.passage)
      return true
    }
    // P5.11: Ctrl+click a citation ([@key, p. 7]) opens the paper, at that page
    const line = view.state.doc.lineAt(pos)
    const c = citationAt(line.text, pos - line.from)
    const it = c && useData.getState().data?.allItems.find((i) => i.key === c.key)
    if (!it) return false
    e.preventDefault()
    openItem(it)
    if (c.page && paneFor(it) === 'reader') useStore.getState().setPane('reader', { gotoPage: c.page })
    return true
  }
})

/** While Ctrl is held, links show a hand (cm-ctrl on the editor). */
const ctrlHeld = ViewPlugin.define((view) => {
  const set = (e: KeyboardEvent | MouseEvent): void => void view.dom.classList.toggle('cm-ctrl', e.ctrlKey || e.metaKey)
  const off = (): void => void view.dom.classList.remove('cm-ctrl')
  window.addEventListener('keydown', set, true)
  window.addEventListener('keyup', set, true)
  view.dom.addEventListener('mousemove', set)
  window.addEventListener('blur', off)
  return {
    destroy: () => {
      window.removeEventListener('keydown', set, true)
      window.removeEventListener('keyup', set, true)
      view.dom.removeEventListener('mousemove', set)
      window.removeEventListener('blur', off)
    }
  }
})

// ------------------------------------------------------------------ keys

const notesKeys = Prec.high(
  keymap.of([
    { key: 'Mod-l', run: selectLine, preventDefault: true },
    { key: 'Alt-ArrowLeft', run: cursorLineBoundaryBackward, shift: selectLineBoundaryBackward, preventDefault: true },
    { key: 'Alt-ArrowRight', run: cursorLineBoundaryForward, shift: selectLineBoundaryForward, preventDefault: true }
  ])
)

// ------------------------------------------------------------------ decorations

const touches = (state: EditorState, from: number, to: number): boolean =>
  state.selection.ranges.some((r) => r.from <= to && r.to >= from)

const lineDeco = (cls: string): Decoration => Decoration.line({ class: cls })
const inlineCodeMark = Decoration.mark({ class: 'cm-md-icode' })
const doneMark = Decoration.mark({ class: 'cm-md-done' })
const boldMark = Decoration.mark({ class: 'cm-md-bold' })

// $x^2$ · not "$5 and $10": no space just inside the dollars, no digit straight after the closing one.
const INLINE_MATH = /(?<![\\$])\$(?=[^\s$])([^$\n]*?[^\s\\$])\$(?![$\d])|(?<![\\$])\$([^\s$\\])\$(?![$\d])/g
const BLOCK_MATH = /(?<!\\)\$\$([\s\S]+?)\$\$/g

/** P11.3 · a ticket's description: notes' look with fewer features (lists, checkboxes, inline maths, links, inline
 *  code, chips): no pictures, maths blocks or cards on lines of their own. */
const liteNotes = Facet.define<boolean, boolean>({ combine: (v) => v.some(Boolean) })
/** P5.15 · a table's cell being edited: no tables inside it (a ticket's description may have them) */
const inCell = Facet.define<boolean, boolean>({ combine: (v) => v.some(Boolean) })
/** A box at a line's start outside a bullet list: "[ ] x", "[x] x", "[] x", "1. [ ] x" (P5.4). */
const BOX_LINE = /^(\s*(?:(?:\d+[.)]|[a-zA-Z]\)|[ivxlcdmIVXLCDM]+\))\s+)?)\[( |x|X)?\](?=\s|$)/
/** A fence that is a live table (P5.15.9): drawn as the table, not as code. */
const LIVE_FENCE_LINE = /^\s*```(tickets|csv)\b/

function build(state: EditorState): Built {
  const lite = state.facet(liteNotes)
  const doc = state.doc
  const text = doc.toString()
  const out: Range<Decoration>[] = []
  const atoms: Range<Decoration>[] = []
  const skip: [number, number][] = [] // code: no maths or bullets inside
  const cards: { from: number; to: number; passage: string }[] = [] // P5.13 reference cards
  let refQuote: [number, number] | null = null

  syntaxTree(state).iterate({
    enter: (n) => {
      // An "indented code block" that starts with a list marker is a nested a) / i) list, not code.
      if (n.name === 'CodeBlock' && LIST_LINE.test(doc.lineAt(n.from).text)) return false
      if (n.name === 'FencedCode' || n.name === 'CodeBlock') {
        skip.push([n.from, n.to])
        if (n.name === 'FencedCode' && LIVE_FENCE_LINE.test(doc.lineAt(n.from).text)) return false
        const first = doc.lineAt(n.from).number
        const last = doc.lineAt(n.to).number
        for (let l = first; l <= last; l++) {
          const fence = n.name === 'FencedCode' && (l === first || l === last)
          const cls = ['cm-md-code', l === first ? 'first' : '', l === last ? 'last' : '', fence ? 'fence' : ''].filter(Boolean).join(' ')
          out.push(lineDeco(cls).range(doc.line(l).from))
        }
        return false
      }
      if (n.name === 'InlineCode') {
        skip.push([n.from, n.to])
        out.push(inlineCodeMark.range(n.from, n.to))
        return false
      }
      // P5.12: a quote is a block with a bar (Confluence-style); its "> " shows only on the line you're editing
      if (n.name === 'Blockquote') {
        const first = doc.lineAt(n.from).number
        const last = doc.lineAt(n.to).number
        // P5.13: a quote ending in its citation is a reference card (hover: Just link · Remove context)
        const card = parseRefCard(doc.sliceString(doc.line(first).from, doc.line(last).to))
        if (card) cards.push({ from: doc.line(first).from, to: doc.line(last).to, passage: card.passage })
        if (card) refQuote = [doc.line(first).from, doc.line(last).to]
        for (let l = first; l <= last; l++) out.push(lineDeco(['cm-md-quote', card ? 'ref' : '', l === first ? 'first' : '', l === last ? 'last' : ''].filter(Boolean).join(' ')).range(doc.line(l).from))
        if (card) out.push(refActions.range(doc.line(first).from))
      }
      if (n.name === 'QuoteMark') {
        const line = doc.lineAt(n.from)
        const end = doc.sliceString(n.to, n.to + 1) === ' ' ? n.to + 1 : n.to
        // P5.14: a reference card's ">" never shows (it's a card, not markdown); a plain quote's shows while editing it
        const inRef = refQuote && n.from >= refQuote[0] && n.from <= refQuote[1]
        if (inRef) {
          const d = Decoration.replace({}).range(n.from, end)
          out.push(d)
          atoms.push(d)
        } else if (!touches(state, line.from, line.to)) out.push(Decoration.replace({}).range(n.from, end))
      }
      // *single asterisks* are bold here (markdown would make them italic); _underscores_ stay italic.
      if (n.name === 'Emphasis' && doc.sliceString(n.from, n.from + 1) === '*') out.push(boldMark.range(n.from, n.to))
      if (n.name === 'ListMark' && n.node.parent?.parent?.name === 'BulletList') {
        const item = n.node.parent
        let depth = 0
        for (let p = item.parent; p; p = p.parent) if (p.name === 'BulletList' || p.name === 'OrderedList') depth++
        const task = item.getChild('Task')
        const marker = task?.getChild('TaskMarker')
        if (marker) {
          const end = Math.min(marker.to + 1, doc.lineAt(marker.to).to)
          if (!touches(state, n.from, end)) {
            const done = /x/i.test(doc.sliceString(marker.from, marker.to))
            out.push(Decoration.replace({ widget: new TaskWidget(done) }).range(n.from, end))
            if (done && task && end < task.to) out.push(doneMark.range(end, Math.min(task.to, doc.lineAt(end).to)))
          }
        } else if (!touches(state, n.from, n.to)) {
          out.push(Decoration.replace({ widget: new BulletWidget(depth - 1) }).range(n.from, n.to))
        }
      }
    }
  })

  const inSkip = (a: number, b: number): boolean => skip.some(([f, t]) => a < t && b > f)
  const blocks: [number, number][] = []
  // P5.14: cards and chips (tickets, notes, papers, events) always show as themselves, never as their markdown: the
  // cursor steps over each as one thing, and Backspace / Delete takes the whole of it
  const asCard = (d: Range<Decoration>): void => {
    out.push(d)
    atoms.push(d)
  }

  // P5.15: a table is always drawn as a table (never its pipes): one block, an atom like the cards
  const tables: [number, number][] = []
  const maths: [number, number][] = []
  // P5.15.8: the labelled tables' numbers, for the "Table 2" links
  const labels = new Map<string, { n: number; caption: string }>()
  if (!state.facet(inCell) && (text.includes('|') || text.includes('```'))) {
    for (const t of findTables(text.split('\n'))) {
      // a caption line being typed by hand stays text until the cursor leaves it (then the table takes it)
      const head = doc.line(t.head + 1).from
      const capOpen = t.first < t.head && state.selection.ranges.some((r) => r.head >= doc.line(t.first + 1).from && r.head < head)
      const from = capOpen ? head : doc.line(t.first + 1).from
      const to = doc.line(t.last + 1).to
      // (a live table is a fence of its own: only another block around it counts)
      if (t.live ? skip.some(([f, e]) => f < from && e > from) : inSkip(from, to)) continue
      if (t.table.label) labels.set(t.table.label, { n: t.n, caption: t.table.caption ?? '' })
      blocks.push([from, to])
      tables.push([from, to])
      const sig = `${chipsSeq}|${macrosVersion()}`
      if (t.live) {
        // P5.15.9: its rows from the tickets or the file, now
        const res = liveResult(t)
        const table = capOpen ? { ...res.table, caption: undefined, label: undefined } : res.table
        const info = { live: t.live, keys: res.keys, columns: res.columns, more: res.more, error: res.error }
        asCard(Decoration.replace({ widget: new TableWidget(doc.sliceString(from, to), table, `${sig}|${liveSig(t)}`, capOpen ? 0 : t.n, info), block: true }).range(from, to))
        continue
      }
      const table = capOpen ? { ...t.table, caption: undefined, label: undefined } : t.table
      asCard(Decoration.replace({ widget: new TableWidget(doc.sliceString(from, to), table, sig, capOpen ? 0 : t.n), block: true }).range(from, to))
    }
  }

  // P5.4: a box at the start of a line outside a bullet list ("[ ] x", "1. [x] x"): drawn as the list's checkbox
  if (text.includes('[')) {
    for (let l = 1; l <= doc.lines; l++) {
      const line = doc.line(l)
      const m = line.length < 2000 ? BOX_LINE.exec(line.text) : null
      if (!m) continue
      const from = line.from + m[1].length
      const end = Math.min(line.from + m[0].length + 1, line.to)
      if (inSkip(from, end) || blocks.some(([f, t]) => from < t && end > f) || /^\s*[-*+]\s/.test(line.text) || touches(state, from, end)) continue
      const done = !!m[2] && m[2] !== ' '
      out.push(Decoration.replace({ widget: new TaskWidget(done) }).range(from, end))
      if (done && end < line.to) out.push(doneMark.range(end, line.to))
    }
  }

  for (const m of lite ? [] : text.matchAll(BLOCK_MATH)) {
    const from = m.index!
    const to = from + m[0].length
    if (inSkip(from, to)) continue
    blocks.push([from, to])
    const tex = m[1].trim()
    if (!tex) continue
    const a = doc.lineAt(from)
    const b = doc.lineAt(to)
    const ownLines = text.slice(a.from, from).trim() === '' && text.slice(to, b.to).trim() === ''
    if (touches(state, from, to)) {
      // Editing: keep the source and show a live preview underneath.
      if (ownLines) out.push(Decoration.widget({ widget: new MathWidget(tex, true, true), block: true, side: 1 }).range(b.to))
    } else if (ownLines) {
      out.push(Decoration.replace({ widget: new MathWidget(tex, true), block: true }).range(a.from, b.to))
      maths.push([a.from, b.to])
    } else if (a.number === b.number) {
      out.push(Decoration.replace({ widget: new MathWidget(tex, true) }).range(from, to))
    }
  }

  for (const m of text.matchAll(INLINE_MATH)) {
    const from = m.index!
    const to = from + m[0].length
    if (inSkip(from, to) || blocks.some(([f, t]) => from < t && to > f) || touches(state, from, to)) continue
    out.push(Decoration.replace({ widget: new MathWidget(m[1] ?? m[2], false) }).range(from, to))
  }

  out.push(...linkDecorations(state, (a, b) => inSkip(a, b) || blocks.some(([f, t]) => a < t && b > f), lite ? undefined : (url, txt) => tableRefLook(url, txt, labels)))
  // D32: calendar events as their chips
  for (const l of findLinks(text)) {
    const m = EVENT_LINK.exec(l.url)
    if (!m || inSkip(l.from, l.to)) continue
    const ev = eventById(m[1])
    asCard(Decoration.replace({ widget: new EventWidget(m[1], m[2], l.text, ev ? `${ev.title}|${ev.start}|${ev.type}|${ev.allDay}` : '-') }).range(l.from, l.to))
  }

  // P5.12: a ticket on a line of its own is its card (always: P5.14)
  for (let l = 1; l <= (lite ? 0 : doc.lines); l++) {
    const line = doc.line(l)
    if (line.length > 260 || !line.text.includes('](ticket:')) continue
    const m = TICKET_LINE.exec(line.text)
    const t = m ? ticketByKey(m[1]) : undefined
    if (!t || inSkip(line.from, line.to) || blocks.some(([f, to]) => line.from < to && line.to > f)) continue
    blocks.push([line.from, line.to])
    asCard(Decoration.replace({ widget: new TicketCardWidget(t.key, `${t.title}|${t.status}|${t.type}|${t.star}|${t.high}|${t.labels.join(',')}|${t.deadline ?? ''}|${t.body.length}`), block: true }).range(line.from, line.to))
  }

  // P5.18: a reference on a line of its own, [@key], is its card
  for (let l = 1; l <= (lite ? 0 : doc.lines); l++) {
    const line = doc.line(l)
    if (line.length > 120 || !line.text.includes('[@')) continue
    const m = PAPER_LINE.exec(line.text)
    const it = m ? itemByKey(m[1]) : undefined
    if (!it || inSkip(line.from, line.to) || blocks.some(([f, to]) => line.from < to && line.to > f)) continue
    blocks.push([line.from, line.to])
    asCard(Decoration.replace({ widget: new PaperCardWidget(m![1], paperSig(it)), block: true }).range(line.from, line.to))
  }

  // P5.14: a link to a note on a line of its own is the note's card
  for (let l = 1; l <= (lite ? 0 : doc.lines); l++) {
    const line = doc.line(l)
    if (line.length > 210 || !line.text.includes('[[')) continue
    const m = NOTE_LINE.exec(line.text)
    if (!m || inSkip(line.from, line.to) || blocks.some(([f, to]) => line.from < to && line.to > f)) continue
    blocks.push([line.from, line.to])
    asCard(Decoration.replace({ widget: new NoteCardWidget(m[1], noteCardSig(m[1])), block: true }).range(line.from, line.to))
  }

  // P5.12: citations and ticket keys as chips (always: P5.14)
  const taken = (a: number, b: number): boolean => inSkip(a, b) || blocks.some(([f, t]) => a < t && b > f) || !!linkAt(state, a)
  for (const m of text.matchAll(CITE_RE)) {
    const from = m.index!
    const to = from + m[0].length
    const key = m[1] ?? m[3]
    if (taken(from, to)) continue
    const it = itemByKey(key)
    if (!it && !m[1]) continue // a bare @word that isn't a citation key stays text
    const card = cards.find((c) => from >= c.from && to <= c.to && !text.slice(to, c.to).trim())
    asCard(Decoration.replace({ widget: new ChipWidget('cite', key, m[2] ? Number(m[2]) : undefined, it ? `${it.title}|${it.status}|${it.type}` : '-', card?.passage) }).range(from, to))
  }
  // P5.12: a ticket's link inside a line, as its chip (a bare key, MX-12, stays text)
  for (const l of findLinks(text)) {
    const m = TICKET_URL.exec(l.url)
    const t = m ? ticketByKey(m[1]) : undefined
    if (!t || inSkip(l.from, l.to) || blocks.some(([f, to]) => l.from < to && l.to > f)) continue
    asCard(Decoration.replace({ widget: new ChipWidget('ticket', t.key, undefined, `${t.title}|${t.status}|${t.type}`) }).range(l.from, l.to))
  }


  if (images && !lite) {
    const seen = new Set<number>()
    let fig = 0 // P5.8: captioned pictures are numbered down the note
    for (const m of text.matchAll(IMAGE)) {
      const line = doc.lineAt(m.index!)
      if (seen.has(line.number)) continue
      seen.add(line.number)
      const imgs = findImages(line.text).filter((i) => !inSkip(line.from + i.from, line.from + i.to))
      if (!imgs.length) continue
      const row = !!imageRow(line.text) && imgs.length === findImages(line.text).length
      const w = new ImageRowWidget(
        imgs.map((i) => {
          const caption = row ? captionOf(i) : ''
          const src = images!.resolve(i.path)
          return { src, alt: i.alt, raw: i.raw, width: i.width, caption, n: caption ? ++fig : 0, size: picSize(src) }
        }),
        row
      )
      // The markdown of a picture is never shown, wherever the cursor is: a line of only pictures is the row of
      // pictures; pictures inside a line of text are hidden in it and shown under it. The cursor steps over them, and
      // Backspace / Delete next to one removes the whole picture.
      if (row) {
        const d = Decoration.replace({ widget: w, block: true }).range(line.from, line.to)
        out.push(d)
        atoms.push(d)
      } else {
        for (const i of imgs) {
          const d = Decoration.replace({}).range(line.from + i.from, line.from + i.to)
          out.push(d)
          atoms.push(d)
        }
        out.push(Decoration.widget({ widget: w, block: true, side: 1 }).range(line.to))
      }
    }
  }

  return { deco: Decoration.set(out, true), atoms: Decoration.set(atoms, true), tables, maths }
}

/** Papers or tickets changed (a title, a status): redraw the chips (P5.12). */
const chipsChanged = StateEffect.define<null>()
/** Bumped when papers, tickets, events or notes change: tables redraw their cells' chips (P5.15). */
let chipsSeq = 0
const chipsWatch = ViewPlugin.define((view) => {
  let items = useData.getState().data?.allItems
  let tickets = useData.getState().data?.tickets
  let events = useCal.getState().data?.events
  const off = useData.subscribe((s) => {
    if (s.data?.allItems === items && s.data?.tickets === tickets) return
    items = s.data?.allItems
    tickets = s.data?.tickets
    chipsSeq++
    view.dispatch({ effects: chipsChanged.of(null) })
  })
  // D32: and calendar events (their chips: a title or a time changed)
  const offCal = useCal.subscribe((s) => {
    if (s.data?.events === events) return
    events = s.data?.events
    chipsSeq++
    view.dispatch({ effects: chipsChanged.of(null) })
  })
  // P5.14: and notes (their cards: a title, the first lines)
  const offNotes = useNoteIndex.subscribe(() => (chipsSeq++, view.dispatch({ effects: chipsChanged.of(null) })))
  // P5.15.9: and live tables' files (a CSV read again)
  const offLive = onLiveChange(() => (chipsSeq++, view.dispatch({ effects: chipsChanged.of(null) })))
  return {
    destroy: () => {
      off()
      offCal()
      offNotes()
      offLive()
    }
  }
})

/** Macros changed (Settings › Macros): re-render the maths in every open notes editor. */
const macrosChanged = StateEffect.define<null>()
const macrosWatch = ViewPlugin.define((view) => {
  const off = onMacrosChange(() => view.dispatch({ effects: macrosChanged.of(null) }))
  return { destroy: off }
})

interface Built {
  deco: DecorationSet
  /** pictures: the cursor moves and deletes over them as one piece */
  atoms: DecorationSet
  /** P5.15: the tables' lines (from the header row's start to the last line's end, the comment's included) */
  tables: [number, number][]
  /** P5.3: maths blocks drawn in place of their lines (↑ / ↓ step into their source, not over them) */
  maths: [number, number][]
}

const livePreview = StateField.define<Built>({
  create: build,
  update: (b, tr: Transaction) =>
    tr.docChanged || tr.selection || syntaxTree(tr.state) !== syntaxTree(tr.startState) || tr.effects.some((e) => e.is(macrosChanged) || e.is(chipsChanged) || e.is(picSized)) ? build(tr.state) : b,
  provide: (f) => [EditorView.decorations.from(f, (b) => b.deco), EditorView.atomicRanges.of((v) => v.state.field(f).atoms)]
})

const liveTheme = EditorView.theme({
  '.cm-scroller': { fontFamily: "Inter, 'Segoe UI', sans-serif", lineHeight: '1.7' },
  '.cm-content': { fontSize: '14px', maxWidth: '820px' },
  '.cm-md-code': { fontFamily: "'JetBrains Mono', Consolas, monospace", fontSize: '12.5px', backgroundColor: 'var(--code-tint)', padding: '0 14px !important', lineHeight: '1.6' },
  '.cm-md-code.first': { borderTopLeftRadius: '7px', borderTopRightRadius: '7px', paddingTop: '4px !important' },
  '.cm-md-code.last': { borderBottomLeftRadius: '7px', borderBottomRightRadius: '7px', paddingBottom: '4px !important' },
  '.cm-md-code.fence': { color: 'var(--faint)', fontSize: '11.5px' },
  '.cm-md-icode': { fontFamily: "'JetBrains Mono', Consolas, monospace", fontSize: '0.88em', color: 'var(--accent)', backgroundColor: 'rgba(242,165,65,.09)', borderRadius: '4px', padding: '1px 3px' },
  '.cm-md-bullet': { display: 'inline-block', width: '0.9em', color: 'var(--accent)', fontWeight: '700', textAlign: 'center' },
  '.cm-md-task': {
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '14px', height: '14px', marginRight: '6px',
    verticalAlign: '-2px', border: '1.5px solid var(--faint)', borderRadius: '4px', fontSize: '10px', fontWeight: '800', color: '#0E1114', cursor: 'pointer'
  },
  '.cm-md-task.on': { backgroundColor: 'var(--task-on)', borderColor: 'var(--task-on)' },
  // a ticked item: struck through with a faint line, so it still reads
  '.cm-md-done': { color: 'var(--text-2)', textDecoration: 'line-through', textDecorationColor: 'color-mix(in srgb, currentColor 35%, transparent)', textDecorationThickness: '1px' },
  // P5.12 · quotes: a block with a bar, as in Confluence
  '.cm-md-quote': { borderLeft: '3px solid var(--purple)', backgroundColor: 'rgba(181,156,255,.07)', paddingLeft: '14px !important', paddingRight: '10px !important', color: 'var(--text)' },
  '.cm-md-quote.first': { borderTopRightRadius: '7px', paddingTop: '5px !important', marginTop: '4px' },
  '.cm-md-quote.last': { borderBottomRightRadius: '7px', paddingBottom: '5px !important', marginBottom: '4px' },
  // P5.13 · a reference card: room on the right for its two buttons, shown on hover
  '.cm-md-quote.ref': { paddingRight: '62px !important' },
  '.cm-md-quote.ref.first': { position: 'relative' },
  '.cm-ref-acts': { position: 'absolute', top: '4px', right: '6px', display: 'flex', gap: '2px', opacity: '0', transition: 'opacity .12s' },
  '.cm-md-quote.ref:hover .cm-ref-acts': { opacity: '1' },
  '.cm-ref-acts button, .cm-ref-tip button': { all: 'unset', cursor: 'pointer', display: 'grid', placeItems: 'center', width: '24px', height: '24px', borderRadius: '6px', color: 'var(--ref-hi)' },
  '.cm-ref-acts button': { background: 'color-mix(in srgb, var(--bg) 70%, transparent)' },
  '.cm-ref-acts button:hover, .cm-ref-tip button:hover': { background: 'rgba(181,156,255,.22)', color: 'var(--text)' },
  '.cm-tooltip.cm-tooltip-hover': { background: 'transparent', border: 'none' },
  '.cm-ref-tip': { display: 'flex', alignItems: 'center', gap: '3px', padding: '4px 4px 4px 6px', background: 'var(--pop-bg)', border: '1px solid var(--line-strong)', borderRadius: '8px', boxShadow: '0 8px 24px rgb(0 0 0 / calc(.45 * var(--sh)))' },
  '.cm-ref-tip .sc-wrap, .cm-ref-tip > .sc-chip': { marginRight: '4px' },
  '.cm-md-bold': { fontWeight: '700', fontStyle: 'normal', color: 'var(--text)' },
  '.cm-md-bold span': { fontStyle: 'normal' },
  // P5.8: a line's pictures in a row (1% between them, as noteImages.fitRow counts); sized ones take their %.
  '.cm-md-img': { padding: '6px 0', display: 'flex', columnGap: '1%', alignItems: 'flex-start' },
  // the cursor beside a card or pictures (caretBeside): their own caret, as CodeMirror's would sit under them
  '.tc-wrap, .nc-wrap': { display: 'flex', alignItems: 'center' },
  '.tc-wrap > .tc-card, .nc-wrap > .nc-card': { flex: '1 1 auto', minWidth: '0' },
  '.card-caret': { display: 'none', flex: 'none', alignSelf: 'center', width: '2px', height: '1.3em', marginLeft: '2px', background: 'var(--accent)', animation: 'card-caret-blink 1.2s steps(1) infinite' },
  '.caret-here > .card-caret': { display: 'block' },
  '@keyframes card-caret-blink': { '50%': { opacity: '0' } },
  '&:has(.caret-here) .cm-cursor-primary': { display: 'none !important' }, // (a class on view.dom wouldn't last: CodeMirror resets it)
  '.cm-md-img img': { maxWidth: '100%', maxHeight: '480px', borderRadius: '8px', border: '1px solid var(--line)', display: 'block', cursor: 'pointer' },
  '.cm-md-img-box.picked img': { outline: '2px solid var(--accent)', outlineOffset: '2px' },
  '.cm-md-img-box:not(.sized)': { flex: '0 1 auto', minWidth: '0' },
  '.cm-md-img-box.sized': { flex: '0 0 auto' },
  '.cm-md-img-box.sized img': { width: '100%', maxHeight: 'none' },
  '.cm-md-img-box.dragging': { opacity: '0.35' },
  '.cm-md-img-grip, .cm-md-img-size': { position: 'absolute', opacity: '0', transition: 'opacity .12s', zIndex: '3', userSelect: 'none' },
  '.cm-md-img-box:hover .cm-md-img-grip, .cm-md-img-box:hover .cm-md-img-size, .cm-md-img-box.resizing .cm-md-img-size': { opacity: '1' },
  '.cm-md-img-grip': {
    top: '6px', left: '6px', padding: '1px 5px', borderRadius: '5px', background: 'rgba(14,17,20,.8)', color: '#C9CED6',
    border: '1px solid #3A424D', fontSize: '13px', lineHeight: '18px', cursor: 'grab'
  },
  '.cm-md-img-size': {
    right: '-5px', bottom: '-5px', width: '14px', height: '14px', borderRadius: '4px', background: 'var(--accent)', border: '2px solid var(--bg)', cursor: 'nwse-resize'
  },
  '.cm-md-img-badge': {
    position: 'absolute', right: '6px', top: '6px', padding: '1px 7px', borderRadius: '5px', background: 'rgba(14,17,20,.85)', color: '#F2A541',
    font: "600 12px 'JetBrains Mono', Consolas, monospace", zIndex: '3'
  },
  // P5.7: a picture the model reads as maths. Now and then a glossy, faintly holographic sheen sweeps across it (like
  // a sticker catching the light); on hover, three buttons put its LaTeX above, in place of, or below it.
  '.cm-md-img-box': { position: 'relative', display: 'inline-block', maxWidth: '100%', verticalAlign: 'top', borderRadius: '8px' },
  // P5.8 · a caption under the picture, its box while it's typed, and the button that adds one (on hover)
  '.cm-md-img-cap': { display: 'block', padding: '6px 2px 0', fontSize: '0.88em', lineHeight: '1.45', color: 'var(--text-2)', textAlign: 'center', cursor: 'text' },
  '.cm-md-img-cap b': { color: 'var(--text)', fontWeight: '600' },
  '.cm-md-img-capin': {
    display: 'block', width: '100%', boxSizing: 'border-box', marginTop: '6px', padding: '4px 8px', font: 'inherit', fontSize: '0.88em', textAlign: 'center',
    color: 'var(--text)', background: 'var(--bg-hover)', border: '1px solid var(--line-strong)', borderRadius: '6px', outline: 'none'
  },
  '.cm-md-img-capbtn': {
    position: 'absolute', top: '6px', right: '6px', zIndex: '3', display: 'inline-flex', padding: '3px 5px', borderRadius: '5px', cursor: 'pointer',
    background: 'rgba(14,17,20,.8)', color: '#C9CED6', border: '1px solid #3A424D', opacity: '0', transition: 'opacity .12s', userSelect: 'none'
  },
  '.cm-md-img-box:hover .cm-md-img-capbtn': { opacity: '1' },
  '.cm-md-img-box.has-tex::after': {
    content: '""', position: 'absolute', top: '0', left: '0', right: '0', bottom: '0', pointerEvents: 'none', borderRadius: '8px',
    background: 'linear-gradient(115deg, transparent 30%, rgba(140,190,255,.28) 42%, rgba(255,255,255,.85) 50%, rgba(255,170,225,.28) 58%, transparent 70%)',
    backgroundSize: '300% 100%', backgroundRepeat: 'no-repeat', backgroundPosition: '150% 0',
    animation: 'millex-shine 9s ease-in-out infinite', animationDelay: 'var(--shine-delay, 0s)'
  },
  '.cm-md-img-box.has-tex img': { animation: 'millex-lift 9s ease-in-out infinite', animationDelay: 'var(--shine-delay, 0s)' },
  '.cm-md-img-tex': {
    // Just under the picture, so it never hides the maths you're checking it against.
    position: 'absolute', top: 'calc(100% + 4px)', left: '50%', transform: 'translateX(-50%)', display: 'flex', gap: '4px', padding: '4px',
    background: 'rgba(14,17,20,.88)', border: '1px solid #3A424D', borderRadius: '8px', opacity: '0', pointerEvents: 'none',
    transition: 'opacity .15s', whiteSpace: 'nowrap', zIndex: '2'
  },
  '.cm-md-img-box:hover .cm-md-img-tex': { opacity: '1', pointerEvents: 'auto' },
  // a bridge over the gap, so moving the mouse down to the buttons doesn't lose the hover
  '.cm-md-img-tex::before': { content: '""', position: 'absolute', left: '0', right: '0', top: '-8px', height: '8px' },
  '.cm-md-img-tex button': {
    font: "500 12px Inter, 'Segoe UI', sans-serif", color: '#E6E8EB', background: 'transparent', border: '0', borderRadius: '5px',
    padding: '4px 9px', cursor: 'pointer'
  },
  '.cm-md-img-tex button:hover': { background: 'rgba(242,165,65,.18)', color: '#F2A541' },
  // P5.17 · a to-do: a faint underline, and now and then the shine of a picture read as maths (P5.7)
  '.cm-todo': {
    borderBottom: '1px dashed rgba(127,184,255,.45)', borderRadius: '3px', boxDecorationBreak: 'clone', WebkitBoxDecorationBreak: 'clone',
    backgroundImage: 'linear-gradient(115deg, transparent 30%, rgba(127,184,255,.3) 42%, rgba(181,156,255,.45) 50%, rgba(255,170,225,.3) 58%, transparent 70%)',
    backgroundSize: '300% 100%', backgroundRepeat: 'no-repeat', backgroundPosition: '150% 0',
    animation: 'millex-shine 9s ease-in-out infinite', animationDelay: 'var(--shine-delay, 0s)'
  },
  '.cm-todo-tip': { display: 'flex', alignItems: 'center', gap: '2px', padding: '3px', background: 'var(--pop-bg)', border: '1px solid var(--line-strong)', borderRadius: '8px', boxShadow: '0 8px 24px rgb(0 0 0 / calc(.45 * var(--sh)))' },
  '.cm-todo-tip button': {
    all: 'unset', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px', height: '24px', padding: '0 8px', borderRadius: '6px',
    font: "500 12px Inter, 'Segoe UI', sans-serif", color: 'var(--text)'
  },
  '.cm-todo-tip button[data-do="dismiss"]': { padding: '0', width: '24px', justifyContent: 'center', color: 'var(--text-2)' },
  '.cm-todo-tip button:hover': { background: 'rgba(127,184,255,.18)', color: '#7FB8FF' },
  '.cm-todo-tip button[disabled]': { opacity: '.5', cursor: 'default' },
  ...linkTheme,
  '.cm-md-math': { cursor: 'text', padding: '0 1px' },
  '.cm-md-math .katex': { fontSize: '1.08em' },
  '.cm-md-math-block': { cursor: 'text', padding: '6px 0', overflowX: 'auto', overflowY: 'hidden' },
  '.cm-md-math-block .katex-display': { margin: '0' },
  '.cm-md-math-block.preview': { opacity: '0.75', borderLeft: '2px solid var(--line-strong)', padding: '8px 0 12px 10px' }, // padding, not margin: CM doesn't count a block widget's margins, so ↑ / ↓ would land on the wrong line
})

/** P5.15.3 · the cursor reaching a table from the text goes into its top or bottom row: ↓ on the line above it, ↑ on
 *  the line under it (from the line's first / last line as drawn), → at the end of the line above, ← at the start of
 *  the line under it (CodeMirror's own moves would jump over the table: it is one atom), or a click that lands on it. */
function intoTable(view: EditorView, dir: 'up' | 'down' | 'left' | 'right'): boolean {
  const s = view.state.selection.main
  if (!s.empty || view.state.selection.ranges.length > 1) return false
  const line = view.state.doc.lineAt(s.head)
  const tables = view.state.field(livePreview).tables
  const back = dir === 'up' || dir === 'left'
  const t = back ? tables.find(([, to]) => to === line.from - 1) : tables.find(([f]) => f === line.to + 1)
  if (!t) return false
  if (dir === 'left' && s.head !== line.from) return false
  if (dir === 'right' && s.head !== line.to) return false
  if (dir === 'up' || dir === 'down') {
    // a long line wraps: only from its first (last) line as drawn
    const next = view.moveVertically(s, dir === 'down')
    if (next.head !== s.head && next.head >= line.from && next.head <= line.to) return false
  }
  const c = tableAt(view, t[0])
  if (!c) return false
  c.enter(back ? 'bottom' : 'top')
  return true
}
/** ↑ / ↓ next to a maths block drawn in place of its lines: into its source (its last line from below, its first from
 *  above), so it opens for editing, rather than over it to the line beyond (it is one piece, like a table). */
function intoMaths(view: EditorView, down: boolean): boolean {
  const s = view.state.selection.main
  if (!s.empty || view.state.selection.ranges.length > 1) return false
  const line = view.state.doc.lineAt(s.head)
  const m = view.state.field(livePreview).maths.find(([f, to]) => (down ? f === line.to + 1 : to === line.from - 1))
  if (!m) return false
  const next = view.moveVertically(s, down)
  if (next.head !== s.head && next.head >= line.from && next.head <= line.to) return false // a wrapped line: not yet
  view.dispatch({ selection: EditorSelection.cursor(down ? m[0] : m[1]), scrollIntoView: true, userEvent: 'select' })
  return true
}
const tableNav = Prec.high(
  keymap.of([
    { key: 'ArrowUp', run: (v) => intoTable(v, 'up') || intoMaths(v, false) },
    { key: 'ArrowDown', run: (v) => intoTable(v, 'down') || intoMaths(v, true) },
    { key: 'ArrowLeft', run: (v) => intoTable(v, 'left') },
    { key: 'ArrowRight', run: (v) => intoTable(v, 'right') }
  ])
)
const tableEnter = [
  tableNav,
  // a note that starts with a table gets room above it for the table's bar (and its caption stays clear of it)
  EditorView.editorAttributes.compute([livePreview], (s): Record<string, string> => {
    const t = s.field(livePreview).tables[0]
    // (a caption line still being typed above it is text of its own: it counts as the table's)
    return t && /^\s*(Table:[^\n]*\n\s*)?$/.test(s.doc.sliceString(0, t[0])) ? { class: 'cm-table-top' } : {}
  }),
  EditorView.updateListener.of((u) => {
    if (!u.selectionSet || document.activeElement !== u.view.contentDOM) return
    const s = u.state.selection.main
    if (!s.empty || u.state.selection.ranges.length > 1) return
    const t = u.state.field(livePreview).tables.find(([f, to]) => s.head >= f && s.head <= to)
    if (!t) return
    const prev = u.startState.selection.main.head
    const from = prev > t[1] || (prev >= t[0] && s.head === t[1] && s.head !== t[0]) ? 'bottom' : 'top'
    queueMicrotask(() => tableAt(u.view, t[0])?.enter(from))
  })
]

/** P5.15.1 · a cell as drawn (not being edited): maths, chips, links, code, bold and italic, a ticked box, lines. */
const escHTML = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const CELL_INLINE = /((?<![\\$])\$(?=[^\s$])[^$\n]*?[^\s\\$]\$(?![$\d])|(?<![\\$])\$[^\s$\\]\$(?![$\d])|`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\s][^*\n]*\*|(?<![\w])_[^_\s][^_\n]*?_(?!\w)|\[\[[^\]\n]+\]\]|\[@[a-z][\w:.-]*\w(?:,[^\]\n]*)?\](?!\()|\[[^\]\n]+\]\([^)\s]+\)|https?:\/\/[^\s)<]+|(?<![\w@[])@[a-z][\w-]*\d{2,4}[\w-]*)/gi
function cellLineHTML(line: string): string {
  let out = ''
  let rest = line
  const task = /^\s*\[( |x|X)?\](?:\s|$)/.exec(line)
  if (task) {
    const done = !!task[1] && task[1] !== ' '
    out += `<span class="tb-task cm-md-task${done ? ' on' : ''}" title="${done ? 'Done · click to untick' : 'Click to tick'}">${done ? '✓' : ''}</span>`
    rest = line.slice(task[0].length)
    if (done) return `${out}<span class="cm-md-done">${cellLineHTML(rest)}</span>`
  }
  let last = 0
  for (const m of rest.matchAll(CELL_INLINE)) {
    const t = m[0]
    out += escHTML(rest.slice(last, m.index))
    last = m.index! + t.length
    if (t.startsWith('$')) out += `<span class="cm-md-math">${renderTex(t.slice(1, -1), false)}</span>`
    else if (t.startsWith('`')) out += `<code class="cm-md-icode">${escHTML(t.slice(1, -1))}</code>`
    else if (t.startsWith('**')) out += `<b>${escHTML(t.slice(2, -2))}</b>`
    else if (t.startsWith('*')) out += `<b>${escHTML(t.slice(1, -1))}</b>`
    else if (t.startsWith('_')) out += `<i>${escHTML(t.slice(1, -1))}</i>`
    else if (t.startsWith('[[')) out += `<span class="tb-wiki">${escHTML(t.slice(2, -2))}</span>`
    else if (t.startsWith('[@')) {
      const c = /^\[@([^,\]\s]+)(?:,\s*(?:p\.|pp\.|page)\s*(\d+))?/i.exec(t)!
      out += chipHTML('cite', c[1], c[2] ? Number(c[2]) : undefined)
    } else if (t.startsWith('@')) out += itemByKey(t.slice(1)) ? chipHTML('cite', t.slice(1)) : escHTML(t)
    else if (t.startsWith('[')) {
      const l = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(t)!
      const tk = TICKET_URL.exec(l[2])
      const ev = EVENT_LINK.exec(l[2])
      if (tk && ticketByKey(tk[1])) out += chipHTML('ticket', tk[1])
      else if (ev) out += eventChipHTML(ev[1], ev[2], l[1])
      else out += `<a class="tb-link${parseRefUrl(l[2]) ? ' ref' : ''}" href="${escHTML(l[2])}" title="Ctrl+click to open">${escHTML(l[1])}</a>`
    } else out += `<a class="tb-link" href="${escHTML(t)}" title="Ctrl+click to open">${escHTML(t)}</a>`
  }
  return out + escHTML(rest.slice(last))
}
const cellHTML = (text: string): string => text.split('\n').map(cellLineHTML).join('<br>') || '&#8203;'

setTableHost({
  // the cell being edited: notes' look with fewer features (as a ticket's description), its own markdown
  cellExtensions: () => [
    liteNotes.of(true),
    inCell.of(true),
    notesMarkdown,
    livePreview,
    macrosWatch,
    chipsWatch,
    Prec.high(liveTheme),
    Prec.highest(EditorView.theme({ '.cm-content': { padding: '0', maxWidth: 'none', fontSize: 'inherit' }, '.cm-line': { padding: '0' }, '&.cm-focused': { outline: 'none' }, '.cm-scroller': { lineHeight: 'inherit', fontFamily: 'inherit', overflow: 'visible' } })),
    notesKeys,
    linkClicks,
    ctrlHeld,
    EditorView.domEventHandlers({ focus: (_e, view) => void (activeNotes = view) })
  ],
  cellHTML,
  setActive: (v) => void (activeNotes = v),
  tableRange: (view, pos) => view.state.field(livePreview, false)?.tables.find(([f, t]) => pos >= f && pos <= t) ?? null,
  cellClick: (el, e) => {
    if (el.matches('.sc-chip')) {
      chipClick(el, e)
      return true
    }
    const href = el.getAttribute('href')
    if (!href || !(e.ctrlKey || e.metaKey)) return false
    const ref = parseRefUrl(href)
    if (ref) openSmart('cite', ref.key, ref.page, el.textContent ?? undefined)
    else if (parseTableRef(href)) goToTable(el, href, e.shiftKey)
    else openUrl(href)
    return true
  }
})

// ------------------------------------------------------------------ to-dos (P5.17)

/** Dismissed just now, before main's copy (notes\.todos.json) comes back */
const dismissing = new Set<string>()
let dismissedOf: string[] | undefined
let dismissed = new Set<string>()
function todoDismissed(text: string): boolean {
  const d = useData.getState().data?.todosDismissed
  if (d !== dismissedOf) (dismissedOf = d), (dismissed = new Set(d))
  const k = todoKey(text)
  return dismissed.has(k) || dismissing.has(k)
}

interface DocTodo {
  from: number
  to: number
  text: string
}

/** The to-dos on the lines from `from` to `to` that still want an answer (not dismissed, not in code or maths). */
function todosIn(state: EditorState, from: number, to: number): DocTodo[] {
  const out: DocTodo[] = []
  for (let pos = from; pos <= to; ) {
    const line = state.doc.lineAt(pos)
    if (/to[ \t-]?do/i.test(line.text)) {
      for (const t of findTodos(line.text)) {
        const a = line.from + t.from
        if (!todoDismissed(t.text) && !inCodeOrMaths(state, a + 1)) out.push({ from: a, to: line.from + t.to, text: t.text })
      }
    }
    pos = line.to + 1
  }
  return out
}

const todosChanged = StateEffect.define<null>()
/** A to-do's shine starts at its own moment (from its words, so it doesn't jump as you type elsewhere). */
const shineDelay = (text: string): string => `${([...text].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 60) / 10}s`

function todoDecos(view: EditorView): DecorationSet {
  const ranges: Range<Decoration>[] = []
  for (const { from, to } of view.visibleRanges) {
    for (const t of todosIn(view.state, from, to)) {
      if (t.to > t.from) ranges.push(Decoration.mark({ class: 'cm-todo', attributes: { style: `--shine-delay:${shineDelay(t.text)}` } }).range(t.from, t.to))
    }
  }
  return Decoration.set(ranges, true)
}

/** P5.17 · to-dos shine now and then, as a picture read as maths does (P5.7). */
const todoMarks = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet
    off: () => void
    constructor(view: EditorView) {
      this.decorations = todoDecos(view)
      let cur = useData.getState().data?.todosDismissed
      this.off = useData.subscribe((st) => {
        if (st.data?.todosDismissed === cur) return
        cur = st.data?.todosDismissed
        view.dispatch({ effects: todosChanged.of(null) })
      })
    }
    update(u: ViewUpdate): void {
      if (u.docChanged || u.viewportChanged || syntaxTree(u.startState) !== syntaxTree(u.state) || u.transactions.some((t) => t.effects.some((e) => e.is(todosChanged)))) this.decorations = todoDecos(u.view)
    }
    destroy(): void {
      this.off()
    }
  },
  { decorations: (v) => v.decorations }
)

/** Make a ticket of the to-do (in To do, pointing back at this note); its link takes the to-do's place, so it reads as
 *  its chip (or its card, on a line of its own). */
async function todoToTicket(view: EditorView, t: DocTodo): Promise<void> {
  const note = noteOf(view.dom)?.note
  const meta = note ? useData.getState().data?.notes.find((n) => n.name === note) : undefined
  const refs: TicketRef[] = note ? [{ kind: 'note', label: meta?.title ?? note, note }] : []
  const made = await api<Ticket>('board:create', { title: t.text, status: 'todo', refs }).catch(() => null)
  if (!made || !view.dom.isConnected) return
  // The note may have changed meanwhile: the same to-do, nearest where it was.
  const now = todosIn(view.state, 0, view.state.doc.length)
    .filter((x) => x.text === t.text)
    .sort((a, b) => Math.abs(a.from - t.from) - Math.abs(b.from - t.from))[0]
  if (now) view.dispatch({ changes: { from: now.from, to: now.to, insert: ticketLink(made.key) }, userEvent: 'input' })
}

function dismissTodo(view: EditorView, t: DocTodo): void {
  const k = todoKey(t.text)
  dismissing.add(k)
  view.dispatch({ effects: [todosChanged.of(null), closeHoverTooltips] })
  void api('notes:dismissTodo', k).catch(() => dismissing.delete(k))
}

/** Hovering a to-do: "Convert to ticket" or dismiss it. */
const todoTips = hoverTooltip(
  (view, pos) => {
    const line = view.state.doc.lineAt(pos)
    const t = todosIn(view.state, line.from, line.from).find((x) => pos >= x.from && pos <= x.to)
    if (!t) return null
    return {
      pos: t.from,
      end: t.to,
      above: true,
      create: () => {
        const dom = document.createElement('div')
        dom.className = 'cm-todo-tip'
        dom.dataset.specId = 'P5.17'
        dom.innerHTML = `<button data-do="ticket" title="Make it a ticket (To do), its link in its place">${iconSvg('tasks', 13)}<span>Convert to ticket</span></button><button data-do="dismiss" title="Dismiss: stop offering it" aria-label="Dismiss">${iconSvg('close', 12)}</button>`
        dom.addEventListener('mousedown', (e) => {
          const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button')
          if (!b) return
          e.preventDefault()
          e.stopPropagation()
          if (b.dataset.do === 'ticket') {
            b.disabled = true
            void todoToTicket(view, t)
          } else dismissTodo(view, t)
        })
        return { dom }
      }
    }
  },
  { hideOnChange: true, hoverTime: 250 }
)

// ------------------------------------------------------------------ P5.18 · a web address pasted in

/** A web address just pasted (as its link): if it's something in the library, its card is offered; if not, adding it.
 *  It shines as a to-do does (P5.17) until it's answered or dismissed; only in this editor, for this paste. */
type UrlSug = { from: number; to: number; url: string }
const sugAdd = StateEffect.define<UrlSug>()
const sugDrop = StateEffect.define<string>()
const sugMark = Decoration.mark({ class: 'cm-todo cm-urlsug', attributes: { 'data-spec-id': 'P5.18' } })
const urlSugs = StateField.define<UrlSug[]>({
  create: () => [],
  update(v, tr) {
    let out = v
    if (tr.docChanged) {
      out = v
        .map((s) => ({ ...s, from: tr.changes.mapPos(s.from, 1), to: tr.changes.mapPos(s.to, -1) }))
        .filter((s) => s.to > s.from && tr.state.sliceDoc(s.from, s.to).includes(s.url))
    }
    for (const e of tr.effects) {
      if (e.is(sugAdd)) out = [...out.filter((s) => s.url !== e.value.url), e.value]
      if (e.is(sugDrop)) out = out.filter((s) => s.url !== e.value)
    }
    return out
  },
  provide: (f) => EditorView.decorations.from(f, (list) => Decoration.set(list.map((s) => sugMark.range(s.from, s.to)), true))
})

/** The library's item at this address, if any (the same page: scheme, www., #part, trailing slash ignored). */
const itemAtUrl = (url: string): Item | undefined => {
  const k = urlKey(url)
  return useData.getState().data?.allItems.find((i) => i.url && urlKey(i.url) === k)
}

/** Hovering a pasted address: "Reference card" (it's in the library) or "Add to library" (it isn't), or dismiss. */
const urlSugTips = hoverTooltip(
  (view, pos) => {
    const s = view.state.field(urlSugs, false)?.find((x) => pos >= x.from && pos <= x.to)
    if (!s) return null
    return {
      pos: s.from,
      end: s.to,
      above: true,
      create: () => {
        const it = itemAtUrl(s.url)
        const dom = document.createElement('div')
        dom.className = 'cm-todo-tip'
        dom.dataset.specId = 'P5.18'
        dom.innerHTML = it
          ? `<button data-do="card" title="${escAttr(shortLabel(it))} is in your library: show it as its card">${iconSvg('page', 13)}<span>Reference card</span></button>`
          : `<button data-do="add" title="Add this page to your library (and the Web)">${iconSvg('plus', 13)}<span>Add to library</span></button>`
        dom.innerHTML += `<button data-do="dismiss" title="Dismiss: keep it as a link" aria-label="Dismiss">${iconSvg('close', 12)}</button>`
        dom.addEventListener('mousedown', (e) => {
          const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button')
          if (!b) return
          e.preventDefault()
          e.stopPropagation()
          const now = (): UrlSug | undefined => view.state.field(urlSugs, false)?.find((x) => x.url === s.url)
          if (b.dataset.do === 'dismiss') return view.dispatch({ effects: [sugDrop.of(s.url), closeHoverTooltips] })
          b.disabled = true
          if (b.dataset.do === 'card' && it) {
            void itemRefMd(it.id).then((md) => {
              const n = now()
              if (!md || !n || !view.dom.isConnected) return
              view.dispatch({ effects: [sugDrop.of(s.url), closeHoverTooltips] })
              insertTicketLine(view, md, n.from, n.to)
            })
          } else if (b.dataset.do === 'add') {
            void saveCapture(s.url)
              .then((added) => {
                useStore.getState().toast(`Added to your library · ${shortLabel(added)} · hover the link for its card`, 'ok')
                if (view.dom.isConnected) view.dispatch({ effects: closeHoverTooltips })
              })
              .catch((err) => {
                b.disabled = false
                useStore.getState().toast(`Couldn't add it · ${err instanceof Error ? err.message : String(err)}`, 'warn')
              })
          }
        })
        return { dom }
      }
    }
  },
  { hideOnChange: true, hoverTime: 250 }
)
const escAttr = (t: string): string => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

/** Tab accepts a completion (\ commands, @ and [[), as Enter does. */
const acceptKeys = Prec.highest(keymap.of([{ key: 'Tab', run: acceptCompletion }]))

/** Everything the notes editor adds on top of the plain markdown editor. */
export function notesLive(): Extension {
  // Prec.high so the notes look (proportional prose) beats the shared code-editor theme.
  return [livePreview, macrosWatch, chipsWatch, picSizeWatch, refTips, todoMarks, todoTips, urlSugs, urlSugTips, Prec.high(liveTheme), notesKeys, listKeys, cardKeys, dollarWraps, besideCard, imageInput, pendingTitles, linkClicks, ctrlHeld, caretBeside, tableEnter, acceptKeys, Prec.highest(imagePick), EditorView.domEventHandlers({ focus: (_e, view) => void (activeNotes = view) })]
}

// ------------------------------------------------------------------ formatting commands

/** Toggle a line prefix ("- ", "- [ ] ", "1. ", "a) ", "i) ") on every line of the selection. */
function toggleLines(view: EditorView, kind: 'bullet' | 'task' | 'number' | 'alpha' | 'roman'): boolean {
  const { state } = view
  const lines = new Set<number>()
  for (const r of state.selection.ranges) for (let l = state.doc.lineAt(r.from).number; l <= state.doc.lineAt(r.to).number; l++) lines.add(l)
  const has = { bullet: /^(\s*)[-*+] (?!\[[ xX]\] )/, task: /^(\s*)[-*+] \[[ xX]\] /, number: /^(\s*)\d+[.)] /, alpha: /^(\s*)[a-z]\) /i, roman: /^(\s*)[ivxlcdm]+\) /i }[kind]
  const any = /^(\s*)([-*+] (\[[ xX]\] )?|\d+[.)] |[a-zA-Z]\) |[ivxlcdmIVXLCDM]+\) )/
  const all = [...lines].every((n) => has.test(state.doc.line(n).text))
  let i = 1
  const changes = [...lines].map((n) => {
    const line = state.doc.line(n)
    const m = any.exec(line.text)
    const indent = /^\s*/.exec(line.text)![0]
    const prefix = kind === 'bullet' ? '- ' : kind === 'task' ? '- [ ] ' : `${markerFor(kind === 'number' ? 'num' : kind, i++)} `
    const from = line.from + indent.length
    const to = m ? line.from + m[0].length : from
    return { from, to, insert: all ? '' : prefix }
  })
  dispatchKeepingText(view, changes)
  return true
}

/** Apply line-prefix changes with the cursor staying with the text: a cursor at the start of the line (or inside
 *  the old prefix) ends up after the new prefix, not before it. */
function dispatchKeepingText(view: EditorView, changes: { from: number; to: number; insert: string }[]): void {
  const set = view.state.changes(changes)
  view.dispatch({ changes: set, selection: view.state.selection.map(set, 1), scrollIntoView: true, userEvent: 'input.format' })
}

/** P11.3 · the editor for a ticket's description (New ticket and the ticket's view): notes' formatting, fewer
 *  features. A paste from a paper or a ticket goes in as it would in a plain text box (smartPasteText); Ctrl+Enter
 *  leaves the box (Esc does too, in commands/keyboard.ts: the box carries data-esc-blur). */
export function ticketText(): Extension {
  return [
    liteNotes.of(true),
    livePreview,
    macrosWatch,
    chipsWatch,
    Prec.high(liveTheme),
    Prec.highest(
      EditorView.theme({
        '&': { height: 'auto' },
        '.cm-scroller': { lineHeight: '1.55' },
        '.cm-content': { fontSize: '13px', maxWidth: 'none', padding: '6px 0' },
        '.cm-line': { padding: '0 10px' },
        '.cm-activeLine': { backgroundColor: 'transparent' }
      })
    ),
    notesKeys,
    listKeys,
    Prec.highest(keymap.of([{ key: 'Mod-Enter', run: (v) => (v.contentDOM.blur(), true) }])),
    linkClicks,
    ctrlHeld,
    // P5.15.9: tables in a description: ↓ / ↑ go into them, and the table keys (Ctrl+Alt+Shift+T …) act here
    tableEnter,
    EditorView.domEventHandlers({
      focus: (_e, view) => void (activeNotes = view),
      paste(e, view) {
        const pasted = e.clipboardData?.getData('text/plain')
        if (!pasted) return false
        const r = view.state.selection.main
        const out = smartPasteText(pasted, view.state.sliceDoc(0, r.from), view.state.sliceDoc(r.to))
        if (out == null) return false
        e.preventDefault()
        view.dispatch({ changes: { from: r.from, to: r.to, insert: out }, selection: EditorSelection.cursor(r.from + out.length), scrollIntoView: true, userEvent: 'input.paste' })
        return true
      }
    })
  ]
}

/** P10.5.5 · a slide's text box: the notes editor (lists, headings, maths, chips, cards, small tables, links, the
 *  formatting keys and right-click menu, which act on it as on a note: it's the active notes view while focused), at
 *  the box's own font size, colour and alignment (the container sets them; the editor inherits). */
export function slideText(): Extension {
  return [
    livePreview,
    macrosWatch,
    chipsWatch,
    refTips,
    Prec.high(liveTheme),
    Prec.highest(
      EditorView.theme({
        '&': { height: 'auto', background: 'transparent', color: 'inherit', fontSize: 'inherit' },
        '&.cm-focused': { outline: 'none' },
        '.cm-scroller': { lineHeight: 'inherit', fontFamily: 'inherit', overflow: 'hidden' },
        '.cm-content': { fontSize: 'inherit', maxWidth: 'none', padding: '0', textAlign: 'inherit', caretColor: 'currentColor' },
        '.cm-line': { padding: '0' },
        '.cm-activeLine': { backgroundColor: 'transparent' }
      })
    ),
    notesKeys,
    listKeys,
    cardKeys,
    dollarWraps,
    linkClicks,
    ctrlHeld,
    tableEnter,
    acceptKeys,
    EditorView.domEventHandlers({ focus: (_e, view) => void (activeNotes = view) })
  ]
}

export const toggleBullet = (v: EditorView): boolean => toggleLines(v, 'bullet')
export const toggleTask = (v: EditorView): boolean => toggleLines(v, 'task')
export const toggleNumbered = (v: EditorView): boolean => toggleLines(v, 'number')
export const toggleLettered = (v: EditorView): boolean => toggleLines(v, 'alpha')
export const toggleRoman = (v: EditorView): boolean => toggleLines(v, 'roman')

/** Wrap each selection in `open`…`close`, or insert the pair with the cursor between. */
function wrap(view: EditorView, open: string, close: string): boolean {
  view.dispatch(
    view.state.changeByRange((r) => {
      const sel = view.state.sliceDoc(r.from, r.to)
      if (sel.startsWith(open) && sel.endsWith(close) && sel.length >= open.length + close.length) {
        const inner = sel.slice(open.length, sel.length - close.length)
        return { changes: { from: r.from, to: r.to, insert: inner }, range: EditorSelection.range(r.from, r.from + inner.length) }
      }
      // The markers sit just outside the selection (e.g. select a bold word and press Ctrl+B again): remove them.
      const doc = view.state.doc
      if (!r.empty && r.from >= open.length && r.to + close.length <= doc.length && view.state.sliceDoc(r.from - open.length, r.from) === open && view.state.sliceDoc(r.to, r.to + close.length) === close) {
        return {
          changes: [{ from: r.from - open.length, to: r.from }, { from: r.to, to: r.to + close.length }],
          range: EditorSelection.range(r.from - open.length, r.to - open.length)
        }
      }
      return {
        changes: [{ from: r.from, insert: open }, { from: r.to, insert: close }],
        range: r.empty ? EditorSelection.cursor(r.from + open.length) : EditorSelection.range(r.from + open.length, r.to + open.length)
      }
    }),
    { scrollIntoView: true, userEvent: 'input.format' }
  )
  return true
}

/** Insert a block on its own lines with the cursor inside: wraps a multi-line selection, fills an empty line, or
 *  goes below the current line. */
function block(view: EditorView, open: string, close: string): boolean {
  const { state } = view
  const r = state.selection.main
  const a = state.doc.lineAt(r.from)
  const b = state.doc.lineAt(r.to)
  let from: number, to: number, lead: string, body: string, tail: string
  if (!r.empty && a.number !== b.number) [from, to, lead, body, tail] = [a.from, b.to, '', state.sliceDoc(a.from, b.to), '']
  else if (!r.empty) [from, to, lead, body, tail] = [r.from, r.to, '\n', state.sliceDoc(r.from, r.to), '\n']
  else if (!a.text.trim()) [from, to, lead, body, tail] = [a.from, a.to, '', '', '']
  else [from, to, lead, body, tail] = [a.to, a.to, '\n\n', '', '']
  const insert = `${lead}${open}\n${body}\n${close}${tail}`
  view.dispatch({
    changes: { from, to, insert },
    selection: EditorSelection.cursor(from + lead.length + open.length + 1 + body.length),
    scrollIntoView: true,
    userEvent: 'input.format'
  })
  return true
}

export const insertInlineCode = (v: EditorView): boolean => wrap(v, '`', '`')
export const insertInlineMath = (v: EditorView): boolean => wrap(v, '$', '$')
export const insertCodeBlock = (v: EditorView): boolean => {
  const r = v.state.selection.main
  // A selection inside one line becomes inline code; otherwise a fenced block.
  if (!r.empty && v.state.doc.lineAt(r.from).number === v.state.doc.lineAt(r.to).number) return wrap(v, '`', '`')
  return block(v, '```python', '```')
}
export const insertMathBlock = (v: EditorView): boolean => block(v, '$$', '$$')
/** Ctrl+B / Ctrl+I: *bold* (single asterisks are bold in mille-X) and _italic_; again to remove. */
export const toggleBold = (v: EditorView): boolean => wrap(v, '*', '*')
export const toggleItalic = (v: EditorView): boolean => wrap(v, '_', '_')

/** Ctrl+Alt+1/2/3: make the selected lines # / ## / ### headings (the same level again, or 0, makes them plain). */
export function setHeading(view: EditorView, level: number): boolean {
  const { state } = view
  const lines = new Set<number>()
  for (const r of state.selection.ranges) for (let l = state.doc.lineAt(r.from).number; l <= state.doc.lineAt(r.to).number; l++) lines.add(l)
  const all = level > 0 && [...lines].every((n) => new RegExp(`^#{${level}}\\s`).test(state.doc.line(n).text))
  const changes = [...lines].map((n) => {
    const line = state.doc.line(n)
    const m = /^#{1,6}\s+/.exec(line.text)
    return { from: line.from, to: line.from + (m ? m[0].length : 0), insert: all || level === 0 ? '' : '#'.repeat(level) + ' ' }
  })
  dispatchKeepingText(view, changes)
  return true
}

const prefixLine = (prefix: string) => (view: EditorView): boolean => {
  const line = view.state.doc.lineAt(view.state.selection.main.head)
  view.dispatch({ changes: { from: line.from, insert: prefix }, userEvent: 'input.format' })
  return true
}
const insertText = (text: string) => (view: EditorView): boolean => {
  const r = view.state.selection.main
  view.dispatch({ changes: { from: r.from, to: r.to, insert: text }, selection: EditorSelection.cursor(r.from + text.length), userEvent: 'input' })
  return true
}

// ------------------------------------------------------------------ \ commands

/** Type \ and a few letters, Enter: \codeblock, \inline (maths), \maths (block), \code, \h1, \bullet, \task, … */
const SLASH: { name: string; detail: string; aliases?: string[]; run: (v: EditorView) => boolean }[] = [
  { name: 'codeblock', detail: '``` code block', run: insertCodeBlockFenced },
  { name: 'code', detail: '`inline code`', run: insertInlineCode },
  { name: 'inline', detail: '$ inline maths $', run: insertInlineMath },
  { name: 'maths', detail: '$$ maths block $$', run: insertMathBlock },
  { name: 'h1', detail: '# Heading 1', run: (v) => setHeading(v, 1) },
  { name: 'h2', detail: '## Heading 2', run: (v) => setHeading(v, 2) },
  { name: 'h3', detail: '### Heading 3', run: (v) => setHeading(v, 3) },
  { name: 'bullet', detail: '• bullet list', run: toggleBullet },
  { name: 'numbered', detail: '1. numbered list', run: toggleNumbered },
  { name: 'lettered', detail: 'a) lettered list', run: toggleLettered },
  { name: 'roman', detail: 'i) roman-numeral list', run: toggleRoman },
  { name: 'task', detail: '☐ checklist', run: toggleTask },
  { name: 'quote', detail: '> quote', run: prefixLine('> ') },
  { name: 'bold', detail: '*bold*', run: toggleBold },
  { name: 'italic', detail: '_italic_', run: toggleItalic },
  { name: 'divider', detail: '--- line', run: insertText('\n---\n') },
  { name: 'table', detail: '▦ table… (pick its size)', run: (v) => insertTable(v) },
  { name: 'tab_csv', detail: '▦ a table from a CSV…', run: pickNext('\\tab_csv ') },
  { name: 'tab_tickets', detail: '▦ a live table of tickets (a filter)', run: (v) => insertLiveTable(v, 'tickets', 'status:open') },
  { name: 'imglatex', detail: 'image → LaTeX…', run: () => (void import('@/commands/registry').then((m) => m.run('notes.imgLatex', 'key')), true) },
  { name: 'today', detail: 'today’s date', run: (v) => insertText(new Date().toISOString().slice(0, 10))(v) },
  { name: 'now', detail: 'date and time', run: (v) => insertText(new Date().toLocaleString(undefined, { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }))(v) },
  { name: 'ticket', detail: 'a ticket… (its card or chip)', run: pickNext('\\ticket ') },
  { name: 'event', detail: 'a calendar event… (its chip)', run: pickNext('\\event ') },
  { name: 'url', detail: 'link… (a web address, named)', aliases: ['link'], run: (v) => (void import('@/panes/notes/NoteMenus').then((m) => m.openLinkEditor(v)), true) },
  { name: 'note', detail: '[[ a link to a note (its card on a line of its own)', run: pickNext('[[') },
  { name: 'ref', detail: 'Table 2… a link to a table (here or in another note)', aliases: ['tableref'], run: pickNext('\\ref ') },
  { name: 'cite', detail: '@ a paper from your library', run: pickNext('@') },
  { name: 'ref_card', detail: 'a reference… (its card: paper, video, page; last opened first)', aliases: ['refcard', 'card'], run: pickNext('\\ref_card ') },
  { name: 'newticket', detail: 'new ticket… (from this line)', run: () => (void import('@/commands/registry').then((m) => m.run('board.new', 'key')), true) }
]

/** P5.15.9 · \tab_csv › Paste: the CSV (or cells) on the clipboard as an ordinary table, in place of `from`…`to`; and a
 *  reminder that pasting it straight into the note does the same. */
async function pasteCsvTable(view: EditorView, from: number, to: number): Promise<void> {
  view.dispatch({ changes: { from, to }, selection: EditorSelection.cursor(from), userEvent: 'input.complete' })
  const clip = ((await api<string>('clipboard:read').catch(() => '')) ?? '').replace(/\r/g, '')
  const tb = clip.trim() ? cellsFromText(clip) : null
  const toast = useStore.getState().toast
  if (!tb || (tb.cells.length < 2 && (tb.cells[0]?.length ?? 0) < 2)) return void toast('No table on the clipboard', 'info')
  const taken = tb.table?.label && findTables(view.state.doc.toString().split('\n')).some((x) => x.table.label === tb.table!.label)
  const md = tb.table ? tableToMd(taken ? { ...tb.table, label: undefined } : tb.table) : mdFromCells(tb.cells)
  const at = view.state.selection.main.from
  insertTableMd(view, md, at, at, 'input.paste')
  view.focus()
  toast('Next time, just paste it into the note: Ctrl+V', 'info')
}

/** P5.15.9 · \tab_csv › Other file…: pick a CSV anywhere on the computer; a live table of it. */
async function pickCsvFile(view: EditorView, from: number, to: number): Promise<void> {
  view.dispatch({ changes: { from, to }, selection: EditorSelection.cursor(from), userEvent: 'input.complete' })
  const p = await api<string | null>('tables:csvPick').catch(() => null)
  view.focus()
  if (!p) return
  const at = view.state.selection.main.from
  insertLiveTable(view, 'csv', p, at, at)
}

/** Put `text` in and open the completions that follow it (\ticket → the tickets, [[ → the notes, @ → the library). */
function pickNext(text: string): (v: EditorView) => boolean {
  return (v) => {
    insertText(text)(v)
    setTimeout(() => startCompletion(v), 0)
    return true
  }
}

/** Put a ticket's or event's markdown where `from`…`to` was: a ticket alone on its line as its card, else inline. */
function putLink(view: EditorView, from: number, to: number, md: string, card: boolean): void {
  const line = view.state.doc.lineAt(from)
  const alone = !view.state.sliceDoc(line.from, from).trim() && !view.state.sliceDoc(to, line.to).trim()
  if (card && alone) return insertTicketLine(view, md, from, to)
  const before = from > 0 ? view.state.sliceDoc(from - 1, from) : ''
  const after = view.state.sliceDoc(to, to + 1)
  const insert = `${before && !/[\s([]/.test(before) ? ' ' : ''}${md}${/[\s.,;:!?)\]]/.test(after) ? '' : ' '}`
  view.dispatch({ changes: { from, to, insert }, selection: EditorSelection.cursor(from + insert.length), userEvent: 'input.complete' })
}

/** \ticket …: the project's tickets (open ones first); \event …: the calendar's events from today on. */
function pickList(kind: 'ticket' | 'event'): Completion[] {
  if (kind === 'ticket') {
    const order = { doing: 0, todo: 1, backlog: 2, done: 3 } as const
    const ts = [...(useData.getState().data?.tickets ?? [])].sort((a, b) => order[a.status] - order[b.status])
    return ts.map((t, i) => ({
      label: `\\ticket ${t.key} ${t.title}`,
      displayLabel: `${t.key}  ${t.title}`,
      detail: t.status,
      boost: -i / 1000,
      apply: (view: EditorView, _c: Completion, from: number, to: number) => putLink(view, from, to, ticketLink(t.key), true)
    }))
  }
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const evs = (useCal.getState().data?.events ?? []).filter((e) => new Date(e.end ?? e.start) >= today).sort((a, b) => a.start.localeCompare(b.start)).slice(0, 60)
  return evs.map((e, i) => ({
    label: `\\event ${e.title} ${eventWhen(e, new Date(e.start))}`,
    displayLabel: `${e.title}  ·  ${eventWhen(e, new Date(e.start))}`,
    boost: -i / 1000,
    apply: (view: EditorView, _c: Completion, from: number, to: number) => putLink(view, from, to, eventLink(e).md, false)
  }))
}

/** P5.18 · \ref_card …: the library, this project's last opened first, then the rest; picked, it goes in as its card
 *  (on a line of its own; given a citation key first if it has none). */
function refCardList(): Completion[] {
  const data = useData.getState().data
  if (!data) return []
  const times = openedTimes(data.allItems, data.trails)
  const order = byLastOpened(times)
  const here = new Set(data.items.map((i) => i.id))
  const list = [...[...data.items].sort(order), ...data.allItems.filter((i) => !here.has(i.id)).sort(order)]
  return list.map((it, i) => {
    const t = times.get(it.id)
    return {
      label: `\\ref_card ${it.title} ${it.authors.join(' ')} ${it.year ?? ''} ${it.key ?? ''}`,
      displayLabel: it.title.length > 72 ? `${it.title.slice(0, 70).trimEnd()}…` : it.title,
      detail: [TYPE_LABEL[it.type], it.year, t ? pastWhen(t) : '', here.has(it.id) ? '' : 'other project'].filter(Boolean).join(' · '),
      boost: (here.has(it.id) ? 0 : -1) - i / 10000,
      apply: (view: EditorView, _c: Completion, from: number, to: number) => {
        // the typed \ref_card … goes now; the card once its key is sure
        view.dispatch({ changes: { from, to }, selection: EditorSelection.cursor(from), userEvent: 'input.complete' })
        void itemRefMd(it.id).then((md) => {
          if (!md || !view.dom.isConnected) return
          const at = Math.min(from, view.state.doc.length)
          insertTicketLine(view, md, at)
          view.focus()
        })
      }
    }
  })
}

/** P5.15.8 · \ref …: the tables to link to: this note's with a caption or label (one without a label gets one from
 *  its caption), then the other notes' labelled ones. Puts in [Table 2](#tab:x), or [Table 2](other-note.md#tab:x). */
function tableRefList(ctx: CompletionContext): Completion[] {
  const here = findTables(ctx.state.doc.toString().split('\n')).filter((t) => t.n > 0)
  const taken = here.map((t) => t.table.label).filter((l): l is string => !!l)
  const me = ctx.view ? noteOf(ctx.view.dom)?.note : ''
  const out: Completion[] = here.map((t, i) => ({
    label: `\\ref Table ${t.n} ${t.table.caption ?? ''} ${t.table.label ?? ''}`,
    displayLabel: `Table ${t.n}${t.table.caption ? `  ·  ${t.table.caption}` : ''}`,
    detail: 'here',
    boost: -i / 1000,
    apply: (view: EditorView, _c: Completion, from: number, to: number) => {
      let label = t.table.label
      if (!label) {
        // the caption line gets a label: {#tab:…}
        label = labelFor(t.table.caption ?? '', taken, t.n)
        const line = view.state.doc.line(t.first + 1)
        const ch = view.state.changes({ from: line.to, insert: ` {#${label}}` })
        view.dispatch({ changes: ch, userEvent: 'input.label' })
        from = ch.mapPos(from)
        to = ch.mapPos(to, 1)
      }
      putLink(view, from, to, `[Table ${t.n}](${tableRefUrl(label)})`, false)
    }
  }))
  let i = 0
  for (const info of useNoteIndex.getState().byName.values()) {
    if (info.name === me) continue
    for (const [label, t] of info.tables) {
      out.push({
        label: `\\ref Table ${t.n} ${t.caption} ${label} ${info.title}`,
        displayLabel: `Table ${t.n}${t.caption ? `  ·  ${t.caption}` : ''}`,
        detail: info.title,
        boost: -1 - i++ / 1000,
        apply: (view: EditorView, _c: Completion, from: number, to: number) => putLink(view, from, to, `[Table ${t.n}](${tableRefUrl(label, info.name)})`, false)
      })
    }
  }
  return out
}

function insertCodeBlockFenced(v: EditorView): boolean {
  return block(v, '```python', '```')
}

/** True inside code or maths, where a backslash is LaTeX or code, not a command. */
/** In a code block or inline code (maths doesn't count). */
function inCode(state: EditorState, pos: number): boolean {
  for (let n: SyntaxNode | null = syntaxTree(state).resolveInner(pos, -1); n; n = n.parent) {
    if (['FencedCode', 'CodeBlock', 'InlineCode', 'CodeText'].includes(n.name)) return true
  }
  return false
}

function inCodeOrMaths(state: EditorState, pos: number): boolean {
  for (let n: SyntaxNode | null = syntaxTree(state).resolveInner(pos, -1); n; n = n.parent) {
    if (['FencedCode', 'CodeBlock', 'InlineCode', 'CodeText'].includes(n.name)) return true
  }
  const before = state.sliceDoc(0, pos)
  if (((before.match(/(?<!\\)\$\$/g) ?? []).length & 1) === 1) return true // inside a $$ … $$ block
  const line = state.doc.lineAt(pos)
  const onLine = state.sliceDoc(line.from, pos).replace(/(?<!\\)\$\$/g, '')
  return ((onLine.match(/(?<!\\)\$/g) ?? []).length & 1) === 1 // inside $ … $
}

/** Completion source for \ commands (used by the Notes editor alongside @cite and [[links). */
export function slashCompletions(ctx: CompletionContext): CompletionResult | null | Promise<CompletionResult | null> {
  // P5.15.9 · \tab_csv …: a CSV in Notes (P5.16: copied or linked there; or the path typed) as a live table; the CSV
  // on the clipboard; or any file on the computer (linked into Notes first, so live too)
  const csv = ctx.matchBefore(/\\tab_csv [^\n]*/i)
  if (csv && (csv.from === 0 || /\s/.test(ctx.state.sliceDoc(csv.from - 1, csv.from))) && !inCodeOrMaths(ctx.state, csv.from)) {
    const typed = csv.text.slice(9).trim()
    return csvList().then((paths) => {
      const list = [...paths.filter((p) => !typed || p.toLowerCase().includes(typed.toLowerCase())), ...(typed && !paths.includes(typed) ? [typed] : [])]
      const files: Completion[] = list.map((p, i) => ({
        label: `\\tab_csv ${p}`,
        displayLabel: p.replace(/^notes\//, '').replace(/\.link$/, ' 🔗'),
        boost: 99 - i / 1000,
        apply: (view: EditorView, _c: Completion, from: number, to: number) => void insertLiveTable(view, 'csv', p, from, to)
      }))
      return {
        from: csv.from,
        filter: false,
        options: [
          ...files,
          { label: '\\tab_csv ⎘', displayLabel: 'Paste', detail: 'Ctrl+V', boost: -1, apply: (view: EditorView, _c: Completion, from: number, to: number) => void pasteCsvTable(view, from, to) },
          { label: '\\tab_csv …', displayLabel: 'Other file…', boost: -2, apply: (view: EditorView, _c: Completion, from: number, to: number) => void pickCsvFile(view, from, to) }
        ]
      }
    })
  }
  // P5.18 · \ref_card …: a reference, as its card
  const rc = ctx.matchBefore(/\\ref_?card [^\n]*/i)
  if (rc && (rc.from === 0 || /\s/.test(ctx.state.sliceDoc(rc.from - 1, rc.from))) && !inCodeOrMaths(ctx.state, rc.from)) return { from: rc.from, options: refCardList() }
  // \ticket … / \event … / \ref …: pick one
  const pick = ctx.matchBefore(/\\(ticket|event|ref) [^\n]*/i)
  if (pick && (pick.from === 0 || /\s/.test(ctx.state.sliceDoc(pick.from - 1, pick.from))) && !inCodeOrMaths(ctx.state, pick.from)) {
    if (/^\\ref/i.test(pick.text)) return { from: pick.from, options: tableRefList(ctx) }
    return { from: pick.from, options: pickList(/^\\ticket/i.test(pick.text) ? 'ticket' : 'event') }
  }
  const m = ctx.matchBefore(/\\[a-z0-9_]*/i)
  if (!m) return null
  if (m.from > 0 && !/\s/.test(ctx.state.sliceDoc(m.from - 1, m.from))) return null
  if (inCodeOrMaths(ctx.state, m.from)) return null
  return {
    from: m.from,
    validFor: /^\\[a-z0-9_]*$/i,
    // an alias (\link) shows as the command it stands for (\url)
    options: SLASH.flatMap((c) =>
      [c.name, ...(c.aliases ?? [])].map((name) => ({
        label: `\\${name}`,
        displayLabel: `\\${c.name}`,
        detail: c.detail,
        apply: (view: EditorView, _c: unknown, from: number, to: number) => {
          view.dispatch({ changes: { from, to, insert: '' } })
          c.run(view)
        }
      }))
    )
  }
}

/** P5.12 · notes written before tickets were links: their ticket keys (MX-12, of tickets that exist; not in code,
 *  maths or links) become [MX-12](ticket:MX-12), so they show as cards and chips again. One Ctrl+Z undoes it. */
export function upgradeTicketKeys(view: EditorView): number {
  const text = view.state.doc.toString()
  const changes: { from: number; to: number; insert: string }[] = []
  for (const m of text.matchAll(/(?<![\w/\\.\[:-])([A-Z][A-Z0-9]{1,9}-\d{1,5})(?![\w-]|\.\w|\]\(ticket:)/g)) {
    const from = m.index!
    const to = from + m[0].length
    if (!ticketByKey(m[1]) || inCodeOrMaths(view.state, from) || linkAt(view.state, from)) continue
    changes.push({ from, to, insert: ticketLink(m[1]) })
  }
  if (changes.length) view.dispatch({ changes, userEvent: 'input.upgrade' })
  return changes.length
}

// ------------------------------------------------------------------ the editor the commands act on

let activeNotes: EditorView | null = null
export const setActiveNotesView = (v: EditorView | null): void => {
  activeNotes = v
}
export const activeNotesView = (): EditorView | null => (activeNotes && activeNotes.dom.isConnected ? activeNotes : null)

// ------------------------------------------------------------------ P5.8: pictures from the keyboard

/** The picture the cursor is on (or the line's first). */
function imageAtCursor(v: EditorView): { line: number; idx: number; img: Img; from: number } | null {
  const head = v.state.selection.main.head
  const line = v.state.doc.lineAt(head)
  const imgs = findImages(line.text)
  if (!imgs.length) return null
  const col = head - line.from
  let idx = imgs.findIndex((i) => col >= i.from && col <= i.to)
  if (idx < 0) idx = Math.max(0, imgs.filter((i) => i.to <= col).length - 1)
  return { line: line.number - 1, idx, img: imgs[idx], from: line.from }
}

/** Wider / narrower by 10% of the text width (a picture at its own size starts from 100%). */
export function resizeImage(v: EditorView, delta: number): boolean {
  const at = imageAtCursor(v)
  if (!at) return false
  const cur = at.img.width ?? 100
  const next = Math.max(10, Math.min(100, Math.round((cur + delta) / 10) * 10))
  const insert = withWidth(at.img, next === 100 && at.img.width === null ? null : next)
  if (insert === at.img.raw) return true
  v.dispatch({ changes: { from: at.from + at.img.from, to: at.from + at.img.to, insert }, selection: { anchor: at.from + at.img.from }, userEvent: 'input' })
  return true
}

/** Put the picture at the cursor beside the pictures in the nearest row above (blank lines skipped). */
export function imageBeside(v: EditorView): boolean {
  const at = imageAtCursor(v)
  if (!at) return false
  const lines = v.state.doc.toString().split('\n')
  let t = at.line - 1
  while (t >= 0 && !lines[t].trim()) t--
  const row = t >= 0 ? imageRow(lines[t]) : null
  if (!row) return false
  const next = moveImage(lines.join('\n'), { line: at.line, idx: at.idx }, { kind: 'beside', line: t, idx: row.length - 1, side: 'right' })
  if (next !== null) replaceDoc(v, next)
  return true
}

/** Take the picture at the cursor out of its row, onto a line of its own below. */
export function imageApart(v: EditorView): boolean {
  const at = imageAtCursor(v)
  if (!at) return false
  const next = moveImage(v.state.doc.toString(), { line: at.line, idx: at.idx }, { kind: 'line', line: at.line, where: 'after' })
  if (next !== null) replaceDoc(v, next)
  return true
}
