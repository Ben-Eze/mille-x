// P5.15 · Tables in the notes editor (D35). A table is always drawn as a table, never as its pipes (like the cards,
// P5.14): one block widget over its lines (and its <!-- table: … --> comment). The cell being edited is a small
// CodeMirror of its own (notes' look, lite: chips, maths, links); each change to it rewrites the table in the note as
// one change (pipes lined up), so the note's Ctrl+Z undoes it. Keys (P5.15.3): Tab / Shift+Tab, Enter (the cell
// below), Shift+Enter (a line in the cell), arrows cross cell edges, Esc leaves. A block of cells (P5.15.4: drag,
// Shift+click, Shift+arrows past an edge) is empty, copied, cut or pasted as one; a line under it sums its numbers.
// Right-click (P5.15.5): the cell menu. Hover a border: + inserts a row or a column there.
import { EditorSelection, EditorState, Prec, Transaction, type Extension } from '@codemirror/state'
import { EditorView, WidgetType, keymap, type ViewUpdate } from '@codemirror/view'
import { defaultKeymap, isolateHistory, redo, undo } from '@codemirror/commands'
import * as T from '@shared/tables'
import { keyLabel } from '@/commands/keys'
import { keysFor } from '@/commands/registry'
import { iconSvg, type IconName } from './iconSet'
import { cellsFromClipboard } from './tablePaste'
import { api } from '@/state/data'
import { useStore } from '@/state/store'
import { copySuffix, typeOf } from '@/panes/registry'
import { STATUS_COLOUR, STATUS_LABEL, type TicketStatus } from '@shared/tickets'
import { moveTo, ticketByKey } from '@/state/tickets'
import { watchCsv } from './liveData'
import { DEFAULT_TICKET_COLS, TICKET_COLS } from '@shared/liveTables'
import { addToDeck, noteFrom } from '@/state/tray'

/** P5.15.9 · a live table: where its rows come from, and what working them out found. */
export interface LiveInfo {
  live: T.Live
  /** tickets: each row's ticket ('' for the heading row) */
  keys?: string[]
  /** tickets: the columns' names (key, title, status …) */
  columns?: string[]
  /** rows not drawn (a long file) */
  more: number
  error?: string
}

type Place = 'start' | 'end' | 'all' | { x: number; y: number }
interface Cell {
  r: number
  c: number
}

/** What notesLive lends: the cell editor's extensions, a cell's drawing, the editor commands act on, and where the
 *  table drawn at `pos` is in the note (kept here so this file doesn't import notesLive). */
interface Host {
  cellExtensions: () => Extension
  cellHTML: (text: string) => string
  setActive: (v: EditorView | null) => void
  tableRange: (view: EditorView, pos: number) => [number, number] | null
  /** a press on a chip or a link in a drawn cell: true when it was theirs (a chip's card, Ctrl+click on a link) */
  cellClick: (el: HTMLElement, e: MouseEvent) => boolean
}
let host: Host | null = null
export const setTableHost = (h: Host): void => void (host = h)

/** Every table drawn in an editor (for the keys and commands: the one being edited). */
const live = new Set<TableCtl>()
let focused: TableCtl | null = null
/** The table being edited (a cell, or a block of cells), for the table.* commands. */
export const activeTable = (): TableCtl | null => (focused && focused.dom.isConnected && focused.editing() ? focused : null)

/** A table drawn after its widget was rebuilt (not updated in place) picks up editing where the old one was. */
let resume: { view: EditorView; from: number; cell: Cell; anchor: number; head: number; at: number } | null = null
/** … or the caption (or label) being typed (P5.15.8) */
let resumeCap: { view: EditorView; from: number; label: boolean; caret: number; at: number } | null = null

export class TableWidget extends WidgetType {
  /** `num`: its number down the note (P5.15.8), 0 when it has no caption or label */
  constructor(readonly src: string, readonly table: T.Table, readonly sig: string, readonly num = 0, readonly live?: LiveInfo) {
    super()
  }
  eq(o: TableWidget): boolean {
    return o.src === this.src && o.sig === this.sig && o.num === this.num
  }
  toDOM(view: EditorView): HTMLElement {
    return new TableCtl(view, this).dom
  }
  updateDOM(dom: HTMLElement, view: EditorView): boolean {
    const c = ctlOf(dom)
    if (!c || c.view !== view) return false
    c.setWidget(this)
    return true
  }
  destroy(dom: HTMLElement): void {
    ctlOf(dom)?.destroy()
  }
  get estimatedHeight(): number {
    return 14 + this.table.rows.length * 33
  }
  ignoreEvent(): boolean {
    return true
  }
}

const CTL = Symbol('table')
const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>')
/** Figure spaces (as wide as a digit) after a number, so the points line up down its column. */
const figPad = (n: number): string => (n > 0 ? `<span class="tb-pad">${'\u2007'.repeat(n)}</span>` : '')
const STYLE_ICON: Record<T.Style, IconName> = { grid: 'tgrid', paper: 'tpaper', plain: 'tplain' }
/** P5.15.9 · a status cell: a pill in the status's colour (a word that isn't a status: a grey one). */
const pillHTML = (text: string): string => {
  const st = T.statusOfText(text)
  if (!text.trim()) return '<span class="tb-pill empty" title="Pick a status">·</span>'
  return `<span class="tb-pill${st ? ` s-${st}` : ''}" style="--pill:${st ? STATUS_COLOUR[st] : '#7D8794'}" title="Click: change">${esc(st ? STATUS_LABEL[st] : text)}</span>`
}
/** A heading's sort arrow (P5.15.9): ↑ A to Z, ↓ Z to A. */
const sortHTML = (dir: T.SortDir | null, on: boolean): string => `<span class="tb-sort${on ? ' on' : ''}" title="Sort by this column">${iconSvg(dir === 'desc' ? 'down' : 'up', 11)}</span>`
const ctlOf = (dom: HTMLElement): TableCtl | undefined => (dom as unknown as Record<symbol, TableCtl>)[CTL]

/** The table drawn at `from` in `view` (just after a change drew it). */
export function tableAt(view: EditorView, from: number): TableCtl | null {
  for (const c of live) if (c.view === view && c.dom.isConnected && c.range()?.[0] === from) return c
  return null
}

export class TableCtl {
  readonly dom: HTMLDivElement
  private scroller: HTMLDivElement
  private tableEl: HTMLTableElement
  private status: HTMLDivElement
  private plus: HTMLButtonElement
  private grip: HTMLDivElement
  private drop: HTMLDivElement
  private bar: HTMLDivElement
  private barBtns: Record<string, HTMLButtonElement> = {}
  /** P5.15.9: a live table's source (the ticket filter, the file), typed into at the bar's start */
  private srcIn!: HTMLInputElement
  private srcBox!: HTMLSpanElement
  private sink: HTMLTextAreaElement
  /** P5.15.8: the caption above it ("Table 2. …"; typed into while the table is edited) and its label */
  private cap: HTMLDivElement
  private capN: HTMLSpanElement
  private capText: HTMLSpanElement
  private capIn: HTMLInputElement
  private labIn: HTMLInputElement
  /** how it looks now (P5.15.7): what render() drew */
  L: T.Looks
  private lastEdge = { c: -1, at: 0 }
  private tds: HTMLTableCellElement[][] = []
  private shape = ''
  w: TableWidget
  t: T.Table
  active: Cell | null = null
  sel: T.Rect | null = null
  cell: EditorView | null = null
  private syncing = false
  private plusAt: { kind: 'row' | 'col'; at: number } | null = null
  private gripAt: { kind: 'row' | 'col'; at: number } | null = null

  constructor(readonly view: EditorView, w: TableWidget) {
    this.w = w
    this.t = w.table
    this.L = T.looks(w.table)
    const dom = (this.dom = document.createElement('div'))
    dom.className = 'tb-wrap'
    dom.dataset.specId = 'P5.15'
    ;(dom as unknown as Record<symbol, TableCtl>)[CTL] = this
    this.scroller = document.createElement('div')
    this.scroller.className = 'tb-scroll'
    this.tableEl = document.createElement('table')
    this.tableEl.className = 'tb'
    this.scroller.append(this.tableEl)
    this.status = document.createElement('div')
    this.status.className = 'tb-status'
    this.plus = document.createElement('button')
    this.plus.className = 'tb-plus'
    this.plus.tabIndex = -1
    this.plus.innerHTML = iconSvg('plus', 12)
    // a row's grip (left of it) and a column's (above it): click selects the row / column, drag moves it
    this.grip = document.createElement('div')
    this.grip.className = 'tb-grip'
    this.grip.innerHTML = iconSvg('grip', 12)
    this.drop = document.createElement('div')
    this.drop.className = 'tb-drop'
    // a block of cells takes the keys through a hidden text box (so copy and paste work as in any text box)
    this.sink = document.createElement('textarea')
    this.sink.className = 'tb-sink'
    this.sink.setAttribute('aria-label', 'Selected cells')
    this.bar = this.buildBar()
    this.cap = document.createElement('div')
    this.cap.className = 'tb-cap'
    this.cap.dataset.specId = 'P5.15.8'
    this.capN = document.createElement('span')
    this.capN.className = 'tb-cap-n'
    this.capText = document.createElement('span')
    this.capText.className = 'tb-cap-text'
    this.capIn = document.createElement('input')
    this.capIn.className = 'tb-cap-in'
    this.capIn.spellcheck = true
    this.capIn.setAttribute('aria-label', 'Caption')
    const lab = document.createElement('span')
    lab.className = 'tb-cap-lab'
    lab.title = 'Label: links to this table use it (#tab:…)'
    this.labIn = document.createElement('input')
    this.labIn.spellcheck = false
    this.labIn.setAttribute('aria-label', 'Label')
    lab.append('#', this.labIn)
    this.cap.append(this.capN, this.capText, this.capIn, lab)
    dom.append(this.bar, this.cap, this.scroller, this.status, this.plus, this.grip, this.drop, this.sink)
    view.scrollDOM.addEventListener('scroll', this.onScroll, { passive: true })
    this.watch()
    this.render()
    this.wire()
    live.add(this)
    if (resume && resume.view === view && Date.now() - resume.at < 1000) {
      const r = resume
      queueMicrotask(() => {
        if (this.dom.isConnected && this.range()?.[0] === r.from && !this.editing()) {
          resume = null
          this.openCell(r.cell.r, r.cell.c, 'end')
          this.cell?.dispatch({ selection: EditorSelection.range(Math.min(r.anchor, this.cell.state.doc.length), Math.min(r.head, this.cell.state.doc.length)) })
        }
      })
    }
    if (resumeCap && resumeCap.view === view && Date.now() - resumeCap.at < 1000) {
      const r = resumeCap
      queueMicrotask(() => {
        if (this.dom.isConnected && this.range()?.[0] === r.from && !this.editing()) {
          resumeCap = null
          const box = r.label ? this.labIn : this.capIn
          this.focusCaption(r.label)
          box.setSelectionRange(r.caret, r.caret)
        }
      })
    }
  }

  destroy(): void {
    const box = document.activeElement === this.capIn ? this.capIn : document.activeElement === this.labIn ? this.labIn : null
    if (box) {
      const r = this.range()
      if (r) resumeCap = { view: this.view, from: r[0], label: box === this.labIn, caret: box.selectionStart ?? box.value.length, at: Date.now() }
    }
    if (this.active && this.cell) {
      const r = this.range()
      const s = this.cell.state.selection.main
      if (r) resume = { view: this.view, from: r[0], cell: this.active, anchor: s.anchor, head: s.head, at: Date.now() }
    }
    this.cell?.destroy()
    this.cell = null
    this.watching?.off()
    this.watching = null
    this.view.scrollDOM.removeEventListener('scroll', this.onScroll)
    live.delete(this)
    if (focused === this) focused = null
  }

  editing(): boolean {
    return !!(this.cellFocused() || this.capFocused() || document.activeElement === this.srcIn || (this.sel && document.activeElement === this.sink))
  }
  /** The caption or the label is being typed (P5.15.8). */
  capFocused(): boolean {
    return document.activeElement === this.capIn || document.activeElement === this.labIn
  }
  /** The cell's editor has the keyboard (not view.hasFocus: that also wants the window focused). */
  private cellFocused(): boolean {
    return !!this.cell && document.activeElement === this.cell.contentDOM
  }

  // ---------------------------------------------------------------- where it is, and writing it back

  /** The table's lines in the note (the comment's included). */
  range(): [number, number] | null {
    let pos: number
    try {
      pos = this.view.posAtDOM(this.dom)
    } catch {
      return null
    }
    return host?.tableRange(this.view, pos) ?? null
  }

  /** Write `next` into the note as one change (the pipes lined up); `then` runs once it is drawn. */
  commit(next: T.Table, userEvent = 'input.table', then?: (c: TableCtl) => void, extra: { from: number; to: number; insert: string }[] = []): void {
    const r = this.range()
    if (!r) return
    // a live table is written as its block: its source and settings, never its rows (P5.15.9)
    const md = this.w.live ? T.liveToMd(next, this.w.live.live) : T.tableToMd(next)
    const old = this.view.state.sliceDoc(r[0], r[1])
    if (md !== old || extra.length) {
      let p = 0
      while (p < md.length && p < old.length && md[p] === old[p]) p++
      let s = 0
      while (s < md.length - p && s < old.length - p && md[md.length - 1 - s] === old[old.length - 1 - s]) s++
      this.t = next
      const own = md !== old ? [{ from: r[0] + p, to: r[1] - s, insert: md.slice(p, md.length - s) }] : []
      this.view.dispatch({ changes: [...own, ...extra], userEvent })
    }
    then?.(tableAt(this.view, r[0]) ?? this)
  }

  setWidget(w: TableWidget): void {
    this.w = w
    this.t = w.table
    this.watch()
    this.render()
  }

  /** P5.15.9 · a live table from a file: the file is checked for changes while the table is drawn. */
  private watching: { path: string; off: () => void } | null = null
  private watch(): void {
    const lv = this.w.live
    const path = lv?.live.kind === 'csv' ? lv.live.arg.trim() : ''
    if (this.watching?.path === path) return
    this.watching?.off()
    this.watching = path ? { path, off: watchCsv(path) } : null
  }

  // ---------------------------------------------------------------- drawing

  private render(): void {
    const t = this.t
    const n = T.cols(t)
    const hr = T.headerRow(t)
    const hc = T.headerCol(t)
    const L = (this.L = T.looks(t))
    const shape = `${t.rows.length}x${n}|${hr}|${hc}|${L.foot ? 1 : 0}|${t.meta.merge ?? ''}`
    const num = L.num
    const lv = this.w.live
    if (shape !== this.shape) {
      // a new shape: draw it again (the cell being edited moves into its new place)
      const ed = this.cell && this.active ? this.cell.dom.parentElement : null
      const had = this.cellFocused()
      this.tableEl.textContent = ''
      this.tds = []
      const head = hr ? this.tableEl.createTHead() : null
      const body = this.tableEl.createTBody()
      t.rows.forEach((row, r) => {
        const tr = (r === 0 && head ? head : body).insertRow()
        this.tds.push(row.map((_, c) => {
          const td = document.createElement((r === 0 && hr) || (c === 0 && hc) ? 'th' : 'td')
          tr.append(td)
          return td
        }))
      })
      if (L.foot) {
        const tr = this.tableEl.createTFoot().insertRow()
        for (let c = 0; c < n; c++) tr.append(document.createElement('td'))
      }
      // P5.15.9: a merged block is its top left cell, spanning; the cells inside it aren't drawn
      L.span.forEach((row, r) =>
        row.forEach((sp, c) => {
          const td = this.tds[r][c]
          td.rowSpan = sp?.rs ?? 1
          td.colSpan = sp?.cs ?? 1
          td.style.display = sp ? '' : 'none'
        })
      )
      this.shape = shape
      if (ed && this.active) {
        this.active = T.anchorOf(t, Math.min(this.active.r, t.rows.length - 1), Math.min(this.active.c, n - 1))
        const td = this.tds[this.active.r][this.active.c]
        td.classList.add('editing')
        td.append(ed)
        if (had) this.cell?.focus() // moving it lost the focus (an undo that changed the table's shape)
      }
    }
    // a column made wider (or narrower) by dragging its border: its width is set on its first cell of its own
    const widthRow = Array.from({ length: n }, (_, c) => L.span.findIndex((row) => row[c]?.cs === 1))
    const sort = lv ? T.sortOf(t) : null
    t.rows.forEach((row, r) =>
      row.forEach((text, c) => {
        const td = this.tds[r][c]
        if (!L.span[r][c]) return
        const head = r === 0 && hr
        const a = t.align[c] ?? (num[c] && !head ? 'r' : null)
        const st = L.status[c] && !head
        const col = lv?.columns?.[c]
        td.className = [a ? `al-${a}` : '', num[c] && !head ? 'num' : '', st ? 'tb-st' : '', col ? `tb-col-${col}` : '', L.colour[r][c] ? `c-${L.colour[r][c]}` : '', L.bold[r][c] ? 'best' : '', td.classList.contains('editing') ? 'editing' : '', this.inSel(r, c) ? 'sel' : ''].filter(Boolean).join(' ')
        td.style.width = r === widthRow[c] && L.widths[c] ? `${L.widths[c]}px` : ''
        td.style.maxWidth = r === widthRow[c] && L.widths[c] ? 'none' : ''
        if (this.active && this.active.r === r && this.active.c === c && this.cell) {
          // the cell being edited: its editor follows the note (an undo, a change made elsewhere); not when it only
          // differs by what writing the table drops (a space typed at its end, before the next word)
          const cur = this.cell.state.doc.toString()
          if (cur !== text && T.cellFromMd(T.cellToMd(cur)) !== text) {
            this.syncing = true
            this.cell.dispatch({ changes: { from: 0, to: this.cell.state.doc.length, insert: text }, selection: EditorSelection.cursor(text.length) })
            this.syncing = false
          }
          return
        }
        // what it shows: its text, a number rounded to the table's significant figures, padded to line up the points;
        // a status as its pill (P5.15.9); a heading its sort arrow
        const shown = L.shown[r][c]
        const arrow = head && t.rows.length > 2 ? (sort?.c === c ? sortHTML(sort.dir, true) : sortHTML(lv ? null : T.sortedBy(t, c) === 'asc' ? 'desc' : null, false)) : ''
        const key = `${shown}|${L.pad[r][c]}|${st}|${arrow}`
        if (td.dataset.src !== key || td.dataset.sig !== this.w.sig) {
          td.dataset.src = key
          td.dataset.sig = this.w.sig
          td.innerHTML = (st ? pillHTML(shown) : (host ? host.cellHTML(shown) : esc(shown)) + figPad(L.pad[r][c])) + arrow
        }
      })
    )
    this.tableEl.className = `tb style-${L.style}`
    this.dom.classList.toggle('live', !!lv)
    this.dom.classList.toggle('live-tickets', lv?.live.kind === 'tickets')
    if (L.foot && this.tableEl.tFoot) {
      const f = L.foot
      ;[...this.tableEl.tFoot.rows[0].cells].forEach((td, c) => {
        td.className = num[c] ? `num al-${t.align[c] ?? 'r'}` : 'tb-foot-label'
        td.innerHTML = esc(f.cells[c]) + figPad(f.pad[c])
      })
    }
    this.dom.classList.toggle('editing', !!this.active || !!this.sel || this.capFocused())
    this.drawCaption()
    this.showStatus()
    this.drawBar()
    this.fitGutter()
    this.onScroll()
  }

  /** A long table's header row stays in sight while the note scrolls past it (P5.15.7). */
  private onScroll = (): void => {
    const head = this.tableEl.tHead
    if (!head) return
    if (this.t.rows.length < 10) {
      if (head.style.transform) head.style.transform = ''
      return
    }
    this.view.requestMeasure({
      key: `${this.shape}-stick`,
      read: () => {
        const top = this.view.scrollDOM.getBoundingClientRect().top
        const tb = this.tableEl.getBoundingClientRect()
        const hh = head.getBoundingClientRect().height
        return Math.max(0, Math.min(top - tb.top, tb.height - hh * 2))
      },
      write: (y) => {
        head.style.transform = y > 0 ? `translateY(${y}px)` : ''
        head.classList.toggle('stuck', y > 0)
      }
    })
  }

  /** The gutter (row numbers, the row +) sits left of the text when the note has room there; in a narrow pane the
   *  text starts at the editor's edge, so the table steps in to keep the gutter visible. */
  private fitGutter(): void {
    this.view.requestMeasure({
      key: this,
      read: () => {
        const cs = getComputedStyle(this.view.contentDOM)
        return this.view.contentDOM.getBoundingClientRect().left + parseFloat(cs.paddingLeft) - this.view.scrollDOM.getBoundingClientRect().left
      },
      write: (room) => void this.dom.classList.toggle('tight', room < 24)
    })
  }

  private inSel(r: number, c: number): boolean {
    if (!this.sel) return false
    const b = T.norm(this.sel)
    return r >= b.r0 && r <= b.r1 && c >= b.c0 && c <= b.c1
  }

  private showStatus(): void {
    const b = this.sel && T.norm(this.sel)
    const st = b ? T.stats(T.block(this.t, b)) : null
    const fmt = (v: number): string => (Math.abs(v) >= 1e6 || (v !== 0 && Math.abs(v) < 1e-3) ? v.toExponential(3) : String(Math.round(v * 1000) / 1000))
    // P5.15.9: under a live table, what it couldn't show (its file can't be read; a long file's other rows)
    const lv = this.w.live
    const note = lv?.error ? lv.error : lv?.more ? `${(this.t.rows.length - 1).toLocaleString()} of ${(this.t.rows.length - 1 + lv.more).toLocaleString()} rows` : ''
    this.status.textContent = b ? `${b.r1 - b.r0 + 1} × ${b.c1 - b.c0 + 1}${st ? ` · Σ ${fmt(st.sum)} · mean ${fmt(st.mean)}` : ''}` : note
    this.status.classList.toggle('warn', !b && !!lv?.error)
    this.status.style.display = b || note ? '' : 'none'
  }

  // ---------------------------------------------------------------- the cell being edited

  openCell(r: number, c: number, place: Place = 'end'): void {
    r = Math.max(0, Math.min(r, this.t.rows.length - 1))
    c = Math.max(0, Math.min(c, T.cols(this.t) - 1))
    // inside a merged block: its top left cell (P5.15.9)
    ;({ r, c } = T.anchorOf(this.t, r, c))
    // a live table's cells come from elsewhere: they're selected, not typed in (P5.15.9)
    if (this.w.live) return this.selectBlock({ r0: r, c0: c, r1: r, c1: c })
    this.closeCell()
    this.setSel(null)
    const td = this.tds[r][c]
    this.active = { r, c }
    td.classList.add('editing')
    td.textContent = ''
    delete td.dataset.src
    const box = document.createElement('div')
    box.className = 'tb-ed'
    td.append(box)
    const text = this.t.rows[r][c]
    this.cell = new EditorView({
      parent: box,
      state: EditorState.create({ doc: text, extensions: [this.cellKeys(), host?.cellExtensions() ?? [], keymap.of(defaultKeymap), EditorView.lineWrapping, EditorView.updateListener.of((u) => this.onCell(u))] })
    })
    this.cell.contentDOM.addEventListener('paste', (e) => this.onPaste(e), true)
    const len = text.length
    const sel =
      place === 'start' ? EditorSelection.cursor(0)
      : place === 'all' ? EditorSelection.range(0, len)
      : place === 'end' ? EditorSelection.cursor(len)
      : EditorSelection.cursor(this.cell.posAtCoords(place) ?? len)
    this.cell.dispatch({ selection: sel })
    this.cell.focus()
    focused = this
    host?.setActive(this.cell)
    this.dom.classList.add('editing')
    td.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }

  /** Stop editing the cell (its text is already in the note). */
  closeCell(): void {
    if (!this.cell || !this.active) return
    const { r, c } = this.active
    const ed = this.cell
    this.cell = null
    this.active = null
    ed.destroy()
    const td = this.tds[r]?.[c]
    if (td) {
      td.classList.remove('editing')
      td.textContent = ''
      delete td.dataset.src
    }
    this.render()
  }

  private onCell(u: ViewUpdate): void {
    if (!u.docChanged || this.syncing || !this.active) return
    const ev = u.transactions.map((tr) => tr.annotation(Transaction.userEvent)).find(Boolean) ?? 'input.type'
    this.commit(T.setCell(this.t, this.active.r, this.active.c, u.state.doc.toString()), ev)
  }

  /** Go to another cell (Tab, Enter, arrows); past the last row Tab and Enter add one. */
  private go(r: number, c: number, place: Place, grow = false): void {
    const n = T.cols(this.t)
    if (r >= this.t.rows.length) {
      if (!grow) return this.leave('down')
      return this.commit(T.insertRow(this.t, this.t.rows.length), 'input.table', () => this.openCell(this.t.rows.length - 1, Math.min(c, n - 1), place))
    }
    if (r < 0) return this.focusCaption()
    this.openCell(r, c, place)
  }

  /** Leave the table: the cursor goes to the line above or under it (made when there's none). */
  leave(dir: 'up' | 'down'): void {
    const r = this.range()
    this.closeCell()
    this.setSel(null)
    this.dom.classList.remove('editing')
    if (focused === this) focused = null
    host?.setActive(this.view)
    if (!r) return
    const doc = this.view.state.doc
    if (dir === 'down') {
      if (r[1] < doc.length) this.view.dispatch({ selection: EditorSelection.cursor(r[1] + 1), scrollIntoView: true, userEvent: 'select' })
      else this.view.dispatch({ changes: { from: r[1], insert: '\n' }, selection: EditorSelection.cursor(r[1] + 1), scrollIntoView: true, userEvent: 'input' })
    } else if (r[0] > 0) this.view.dispatch({ selection: EditorSelection.cursor(r[0] - 1), scrollIntoView: true, userEvent: 'select' })
    else this.view.dispatch({ changes: { from: 0, insert: '\n' }, selection: EditorSelection.cursor(0), scrollIntoView: true, userEvent: 'input' })
    this.view.focus()
  }

  /** From the text: ↓ on the line above (or ↑ under it) comes in at the top (bottom) row. */
  enter(from: 'top' | 'bottom'): void {
    this.openCell(from === 'top' ? 0 : this.t.rows.length - 1, 0, from === 'top' ? 'start' : 'end')
  }

  private cellKeys(): Extension {
    const at = (v: EditorView, dir: 'up' | 'down'): boolean => {
      // on the cell's first (last) line as drawn: the next move would leave it
      const s = v.state.selection.main
      const next = v.moveVertically(s, dir === 'down')
      if (next.head === s.head) return true
      const a = v.coordsAtPos(s.head)
      const b = v.coordsAtPos(next.head)
      return !a || !b || Math.abs(a.top - b.top) < 2
    }
    const cur = (): Cell => this.active ?? { r: 0, c: 0 }
    const n = (): number => T.cols(this.t)
    // P5.15.9: the cell being edited may be a merged block: step past all of it
    const size = (): { rs: number; cs: number } => this.L.span[cur().r]?.[cur().c] ?? { rs: 1, cs: 1 }
    /** The next cell drawn in reading order after (r, c) (the cells inside merged blocks aren't). */
    const next = (r: number, c: number): Cell => {
      for (;;) {
        c++
        if (c >= n()) {
          c = 0
          r++
        }
        if (r >= this.t.rows.length || this.L.span[r]?.[c]) return { r, c }
      }
    }
    const extend = (dr: number, dc: number): boolean => {
      const { r, c } = cur()
      const r1 = Math.max(0, Math.min(this.t.rows.length - 1, r + dr))
      const c1 = Math.max(0, Math.min(n() - 1, c + dc))
      this.selectBlock({ r0: r, c0: c, r1, c1 })
      return true
    }
    return Prec.highest(
      keymap.of([
        { key: 'Tab', run: () => { const to = next(cur().r, cur().c + size().cs - 1); this.go(to.r, to.c, 'all', true); return true } },
        { key: 'Shift-Tab', run: () => { const { r, c } = cur(); if (c > 0) this.go(r, c - 1, 'all'); else if (r > 0) this.go(r - 1, n() - 1, 'all'); return true } },
        { key: 'Enter', run: () => { const { r, c } = cur(); this.go(r + size().rs, c, 'all', true); return true } },
        { key: 'Shift-Enter', run: (v) => { v.dispatch(v.state.replaceSelection('\n'), { userEvent: 'input' }); return true } },
        { key: 'Escape', run: () => (this.leave('down'), true) },
        { key: 'ArrowUp', run: (v) => { if (!v.state.selection.main.empty || !at(v, 'up')) return false; const { r, c } = cur(); this.go(r - 1, c, 'end'); return true } },
        { key: 'ArrowDown', run: (v) => { if (!v.state.selection.main.empty || !at(v, 'down')) return false; const { r, c } = cur(); this.go(r + size().rs, c, 'end'); return true } },
        { key: 'ArrowLeft', run: (v) => { const s = v.state.selection.main; if (!s.empty || s.head > 0) return false; const { r, c } = cur(); if (c > 0) this.go(r, c - 1, 'end'); else this.go(r - 1, n() - 1, 'end'); return true } },
        { key: 'ArrowRight', run: (v) => { const s = v.state.selection.main; if (!s.empty || s.head < v.state.doc.length) return false; const to = next(cur().r, cur().c + size().cs - 1); this.go(to.r, to.c, 'start'); return true } },
        // past the cell's edge, Shift+arrows select cells
        { key: 'Shift-ArrowUp', run: (v) => at(v, 'up') && v.state.selection.main.head === 0 ? extend(-1, 0) : false },
        { key: 'Shift-ArrowDown', run: (v) => at(v, 'down') && v.state.selection.main.head === v.state.doc.length ? extend(1, 0) : false },
        { key: 'Shift-ArrowLeft', run: (v) => (v.state.selection.main.head === 0 ? extend(0, -1) : false) },
        { key: 'Shift-ArrowRight', run: (v) => (v.state.selection.main.head === v.state.doc.length ? extend(0, 1) : false) },
        // Ctrl+A: the cell, then the whole table (then, from there, the note)
        { key: 'Mod-a', run: (v) => { const s = v.state.selection.main; if (s.from === 0 && s.to === v.state.doc.length) { this.selectBlock({ r0: 0, c0: 0, r1: this.t.rows.length - 1, c1: n() - 1 }); return true } return false } },
        // the note's own undo: every change to the table is a change to the note
        { key: 'Mod-z', run: () => (undo(this.view), true), preventDefault: true },
        { key: 'Mod-y', run: () => (redo(this.view), true), preventDefault: true },
        { key: 'Mod-Shift-z', run: () => (redo(this.view), true), preventDefault: true }
      ])
    )
  }

  // ---------------------------------------------------------------- a block of cells

  selectBlock(s: T.Rect | null): void {
    if (s) {
      this.closeCell()
      this.setSel(s)
      this.sink.value = T.toTSV(T.block(this.t, s)) || ' '
      this.sink.focus()
      this.sink.select()
      focused = this
      this.dom.classList.add('editing')
    } else this.setSel(null)
  }

  private setSel(s: T.Rect | null): void {
    this.sel = s
    this.tds.forEach((row, r) => row.forEach((td, c) => td.classList.toggle('sel', this.inSel(r, c))))
    this.showStatus()
  }

  private onSinkKey(e: KeyboardEvent): void {
    const s = this.sel
    if (!s) return
    const k = e.key
    const mod = e.ctrlKey || e.metaKey
    const last = { r: this.t.rows.length - 1, c: T.cols(this.t) - 1 }
    const clampR = (r: number): number => Math.max(0, Math.min(last.r, r))
    const clampC = (c: number): number => Math.max(0, Math.min(last.c, c))
    const stop = (): void => {
      e.preventDefault()
      e.stopPropagation()
    }
    const d = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[k as 'ArrowUp']
    if (d && e.shiftKey && !mod) {
      stop()
      this.selectBlock({ ...s, r1: clampR(s.r1 + d[0]), c1: clampC(s.c1 + d[1]) })
    } else if (d && !mod && !e.altKey) {
      stop()
      this.openCell(clampR(s.r1 + d[0]), clampC(s.c1 + d[1]), 'end')
    } else if ((k === 'Backspace' || k === 'Delete') && !mod) {
      stop()
      if (!this.w.live) this.commit(T.clearBlock(this.t, s), 'delete', () => this.selectBlock(s))
    } else if (k === 'Escape') {
      stop()
      this.leave('down')
    } else if (k === 'Enter' || k === 'F2' || k === 'Tab') {
      stop()
      const b = T.norm(s)
      this.openCell(b.r0, b.c0, 'end')
    } else if (mod && (k === 'a' || k === 'A')) {
      // a whole table already: the note
      const b = T.norm(s)
      if (b.r0 === 0 && b.c0 === 0 && b.r1 === last.r && b.c1 === last.c) {
        stop()
        this.leave('down')
        this.view.dispatch({ selection: EditorSelection.range(0, this.view.state.doc.length) })
      } else {
        stop()
        this.selectBlock({ r0: 0, c0: 0, r1: last.r, c1: last.c })
      }
    } else if (mod && (k === 'z' || k === 'Z' || k === 'y')) {
      stop()
      if (k === 'y' || e.shiftKey) redo(this.view)
      else undo(this.view)
    }
  }

  // typing a letter with cells selected starts the first one afresh (Excel)
  private onSinkInput(): void {
    const s = this.sel
    const text = this.sink.value
    if (!s || this.w.live || this.sink.selectionStart !== this.sink.selectionEnd || !text.trim()) return
    const b = T.norm(s)
    const typed = text.slice(-1)
    this.commit(T.setCell(this.t, b.r0, b.c0, typed), 'input.type', () => this.openCell(b.r0, b.c0, 'end'))
  }

  private onCopy(e: ClipboardEvent, cut: boolean): void {
    if (!this.sel || !e.clipboardData) return
    e.preventDefault()
    const cells = T.block(this.t, this.sel)
    const b = T.norm(this.sel)
    e.clipboardData.setData('text/plain', T.toTSV(cells))
    e.clipboardData.setData('text/html', T.toHTML(cells, b.r0 === 0 && T.headerRow(this.t)))
    e.clipboardData.setData('text/millex-table', T.mdFromCells(cells))
    if (cut && !this.w.live) this.commit(T.clearBlock(this.t, this.sel), 'delete.cut', () => this.selectBlock(this.sel))
  }

  /** Paste cells (from Excel, a web page, CSV, markdown, LaTeX) at the cell or the block's top left. Text that isn't
   *  cells goes into the cell as usual. */
  private onPaste(e: ClipboardEvent): void {
    if (this.w.live) return e.preventDefault()
    const cells = cellsFromClipboard(e.clipboardData)
    const at = this.sel ? { r: T.norm(this.sel).r0, c: T.norm(this.sel).c0 } : this.active
    if (!at) return
    if (!cells || (cells.length === 1 && cells[0].length === 1 && !this.sel)) {
      if (this.sel) {
        e.preventDefault()
        const text = e.clipboardData?.getData('text/plain') ?? ''
        this.commit(T.setCell(this.t, at.r, at.c, text.replace(/\r/g, '')), 'input.paste', () => this.openCell(at.r, at.c, 'end'))
      }
      return
    }
    e.preventDefault()
    e.stopPropagation()
    const h = cells.length - 1
    const w = Math.max(...cells.map((r) => r.length)) - 1
    this.commit(T.pasteBlock(this.t, at.r, at.c, cells), 'input.paste', () => this.selectBlock({ r0: at.r, c0: at.c, r1: at.r + h, c1: at.c + w }))
  }

  // ---------------------------------------------------------------- the mouse

  private cellOf(el: EventTarget | null): Cell | null {
    const td = (el as HTMLElement | null)?.closest?.('td, th')
    if (!td || !this.tableEl.contains(td)) return null
    for (let r = 0; r < this.tds.length; r++) {
      const c = this.tds[r].indexOf(td as HTMLTableCellElement)
      if (c >= 0) return { r, c }
    }
    return null
  }

  private wire(): void {
    const dom = this.dom
    dom.addEventListener('mousedown', (e) => {
      // a right-click keeps the cell or the block selected (its menu acts on it)
      if (e.button === 2 && !this.cell?.dom.contains(e.target as Node)) e.preventDefault()
      if (e.button !== 0) return
      if ((e.target as HTMLElement).closest('.tb-plus, .tb-grip, .tb-bar')) return
      if ((e.target as HTMLElement).closest('.tb-cap')) {
        // the caption: typed into while the table is edited; a click on it (drawn) starts that
        if ((e.target as HTMLElement).closest('input')) return
        e.preventDefault()
        return this.focusCaption((e.target as HTMLElement).closest('.tb-cap-lab') !== null)
      }
      const edge = this.borderAt(e)
      if (edge !== null) {
        e.preventDefault()
        return this.pressBorder(e, edge)
      }
      const at = this.cellOf(e.target)
      if (!at) {
        e.preventDefault()
        return
      }
      // inside the cell being edited: its editor handles it
      if (this.active && this.active.r === at.r && this.active.c === at.c && this.cell?.dom.contains(e.target as Node)) return
      // a ticked box in a drawn cell ticks; a chip opens its card (on release); Ctrl+click on a link opens it
      const el = e.target as HTMLElement
      e.preventDefault()
      // P5.15.9: a heading's arrow sorts by its column; a status pill picks another status
      if (el.closest('.tb-sort')) return this.cycleSort(at.c)
      const pill = el.closest<HTMLElement>('.tb-pill')
      if (pill && !e.shiftKey) return this.pickStatus(at, pill)
      if (el.closest('.tb-task')) return this.toggleTask(at)
      const chip = el.closest<HTMLElement>('.sc-chip, a')
      if (chip && !e.shiftKey) {
        if (chip.matches('a') && (e.ctrlKey || e.metaKey)) return void host?.cellClick(chip, e)
        if (chip.matches('.sc-chip')) {
          const upChip = (u: MouseEvent): void => {
            window.removeEventListener('mouseup', upChip, true)
            if (chip.contains(u.target as Node)) host?.cellClick(chip, u)
          }
          window.addEventListener('mouseup', upChip, true)
          return
        }
      }
      if (e.shiftKey) {
        const from = this.active ?? (this.sel ? { r: this.sel.r0, c: this.sel.c0 } : at)
        return this.selectBlock({ r0: from.r, c0: from.c, r1: at.r, c1: at.c })
      }
      const start = { x: e.clientX, y: e.clientY }
      let dragged = false
      const move = (m: MouseEvent): void => {
        const over = this.cellOf(document.elementFromPoint(m.clientX, m.clientY))
        if (!over || (over.r === at.r && over.c === at.c && !dragged)) return
        dragged = true
        this.selectBlock({ r0: at.r, c0: at.c, r1: over.r, c1: over.c })
      }
      const up = (): void => {
        window.removeEventListener('mousemove', move)
        window.removeEventListener('mouseup', up)
        if (!dragged) this.openCell(at.r, at.c, start)
      }
      window.addEventListener('mousemove', move)
      window.addEventListener('mouseup', up)
    })
    dom.addEventListener('contextmenu', (e) => {
      e.preventDefault()
      e.stopPropagation()
      const at = this.cellOf(e.target)
      if (at && !this.inSel(at.r, at.c) && !(this.active && this.active.r === at.r && this.active.c === at.c)) this.openCell(at.r, at.c, 'end')
      openTableMenu(this, e.clientX, e.clientY)
    })
    // hover a border: + inserts a row (left edge) or a column (top edge) there
    dom.addEventListener('mousemove', (e) => {
      if (!(e.buttons & 1)) this.dom.classList.toggle('tb-edge', this.borderAt(e) !== null)
      this.hoverPlus(e)
    })
    dom.addEventListener('mouseleave', () => {
      this.hidePlus()
      this.hideGrip()
    })
    this.grip.addEventListener('mousedown', (e) => this.pressGrip(e))
    this.plus.addEventListener('mousedown', (e) => {
      e.preventDefault()
      e.stopPropagation()
      const p = this.plusAt
      if (!p) return
      this.hidePlus()
      if (p.kind === 'row') this.commit(T.insertRow(this.t, p.at), 'input.table', () => this.openCell(p.at, 0, 'start'))
      else this.commit(T.insertCol(this.t, p.at), 'input.table', () => this.openCell(this.active?.r ?? 0, p.at, 'start'))
    })
    this.sink.addEventListener('keydown', (e) => this.onSinkKey(e))
    this.sink.addEventListener('input', () => this.onSinkInput())
    this.sink.addEventListener('copy', (e) => this.onCopy(e, false))
    this.sink.addEventListener('cut', (e) => this.onCopy(e, true))
    this.sink.addEventListener('paste', (e) => this.onPaste(e))
    this.wireCaption()
    this.wireSource()
    this.sink.addEventListener('blur', () => {
      // clicking elsewhere ends the block selection
      setTimeout(() => {
        if (document.querySelector('.tb-menu')) return // its menu is open
        if (document.activeElement !== this.sink && !this.cell) {
          this.setSel(null)
          if (!this.active && !this.dom.contains(document.activeElement)) this.dom.classList.remove('editing')
        }
      })
    })
    // leaving the cell for elsewhere (a click in the text, another pane): stop editing it
    dom.addEventListener('focusout', (e) => {
      const to = e.relatedTarget as Node | null
      if (to && dom.contains(to)) return
      setTimeout(() => {
        if (dom.contains(document.activeElement)) return
        if (document.querySelector('.tb-menu')) return // its menu is open
        if (this.cell && !this.cellFocused()) this.closeCell()
        if (document.activeElement !== this.sink) this.setSel(null)
        this.dom.classList.remove('editing')
        if (focused === this) focused = null
      })
    })
  }

  private toggleTask(at: Cell): void {
    if (this.w.live) return
    const text = this.t.rows[at.r][at.c]
    const next = text.replace(/^\s*\[( |x|X)?\]/, (_m, x?: string) => (!x || x === ' ' ? '[x]' : '[ ]'))
    if (next !== text) this.commit(T.setCell(this.t, at.r, at.c, next), 'input')
  }

  private hoverPlus(e: MouseEvent): void {
    if ((e.target as HTMLElement).closest('.tb-plus, .tb-grip') || (e.buttons & 1)) return
    this.hoverGrip(e)
    if (this.w.live) return this.hidePlus()
    const tb = this.tableEl.getBoundingClientRect()
    const wr = this.dom.getBoundingClientRect()
    const x = e.clientX
    const y = e.clientY
    const near = 6
    // the gutter left of the table: rows
    if (x < tb.left + 10 && x > tb.left - 22 && y > tb.top - near && y < tb.bottom + near) {
      const rows = [...this.tableEl.rows]
      const edges = [rows[0]?.getBoundingClientRect().top ?? tb.top, ...rows.map((r) => r.getBoundingClientRect().bottom)]
      const i = edges.findIndex((b) => Math.abs(b - y) <= near)
      // not above the header row: a row goes under it
      if (i >= (T.headerRow(this.t) ? 1 : 0)) return this.showPlus({ kind: 'row', at: i }, tb.left - wr.left - 9, edges[i] - wr.top - 8)
    }
    // the strip above the table: columns
    if (y < tb.top + 8 && y > tb.top - 18 && x > tb.left - near && x < tb.right + near) {
      const ce = this.colEdges()
      const edges = [ce[0]?.left ?? tb.left, ...ce.map((c) => c.right)]
      const i = edges.findIndex((b) => Math.abs(b - x) <= near)
      if (i >= 0) return this.showPlus({ kind: 'col', at: i }, edges[i] - wr.left - 8, tb.top - wr.top - 9)
    }
    this.hidePlus()
  }
  /** The column whose right border the mouse is on (within 4 px), in the table's rows. */
  private borderAt(e: MouseEvent): number | null {
    if (this.dom.classList.contains('md-table')) return null
    const tb = this.tableEl.getBoundingClientRect()
    if (e.clientY < tb.top || e.clientY > tb.bottom) return null
    const ce = this.colEdges()
    for (let c = 0; c < ce.length; c++) if (Math.abs(e.clientX - ce[c].right) <= 4) return c
    return null
  }
  /** P5.15.9 · the cell that sets column c's width: its first cell of its own (not inside a block merged across
   *  columns), else the top left of the block it's in. */
  private colCell(c: number): HTMLTableCellElement {
    const r = this.L.span.findIndex((row) => row[c]?.cs === 1)
    if (r >= 0) return this.tds[r][c]
    const a = T.anchorOf(this.t, 0, c)
    return this.tds[a.r][a.c]
  }
  /** Each column's left and right edges on screen (merged blocks span several columns). */
  private colEdges(): { left: number; right: number }[] {
    return Array.from({ length: T.cols(this.t) }, (_, c) => {
      const td = this.colCell(c)
      const b = td.getBoundingClientRect()
      if (td.colSpan <= 1) return { left: b.left, right: b.right }
      // every cell of it is inside a block merged across columns: share the block's width out
      const a = T.anchorOf(this.t, 0, c)
      const w = b.width / td.colSpan
      return { left: b.left + (c - a.c) * w, right: b.left + (c - a.c + 1) * w }
    })
  }
  /** Drag a column's border to make it wider or narrower; a double-click fits it to its content again. */
  private pressBorder(e: MouseEvent, c: number): void {
    const now = Date.now()
    if (this.lastEdge.c === c && now - this.lastEdge.at < 400) {
      this.lastEdge = { c: -1, at: 0 }
      return this.keep(T.setWidth(this.t, c, null))
    }
    this.lastEdge = { c, at: now }
    const head = this.colCell(c)
    const w0 = head.getBoundingClientRect().width
    const x0 = e.clientX
    let w = w0
    let moved = false
    document.body.classList.add('tb-col-resize')
    const move = (m: MouseEvent): void => {
      if (Math.abs(m.clientX - x0) > 2) moved = true
      if (!moved) return
      w = Math.max(40, w0 + m.clientX - x0)
      head.style.width = `${w}px`
      head.style.maxWidth = 'none'
    }
    const up = (): void => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
      document.body.classList.remove('tb-col-resize')
      if (moved) this.keep(T.setWidth(this.t, c, w))
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }

  /** Hover the gutter beside a row (the strip above a column), away from its borders: its grip. */
  private hoverGrip(e: MouseEvent): void {
    const tb = this.tableEl.getBoundingClientRect()
    const wr = this.dom.getBoundingClientRect()
    const x = e.clientX
    const y = e.clientY
    if (x < tb.left && x > tb.left - 24 && y > tb.top && y < tb.bottom) {
      const rows = [...this.tableEl.rows]
      const i = rows.findIndex((r) => { const b = r.getBoundingClientRect(); return y > b.top + 6 && y < b.bottom - 6 })
      if (i >= 0) {
        const b = rows[i].getBoundingClientRect()
        return this.showGrip({ kind: 'row', at: i }, tb.left - wr.left - 21, b.top - wr.top + b.height / 2 - 9, 'grip-row')
      }
    }
    if (y < tb.top && y > tb.top - 16 && x > tb.left && x < tb.right) {
      const ce = this.colEdges()
      const i = ce.findIndex((b) => x > b.left + 6 && x < b.right - 6)
      if (i >= 0) {
        const b = ce[i]
        return this.showGrip({ kind: 'col', at: i }, (b.left + b.right) / 2 - wr.left - 9, tb.top - wr.top - 15, 'grip-col')
      }
    }
    this.hideGrip()
  }
  private showGrip(at: { kind: 'row' | 'col'; at: number }, left: number, top: number, cls: string): void {
    this.gripAt = at
    this.grip.className = `tb-grip ${cls}`
    Object.assign(this.grip.style, { display: 'grid', left: `${left}px`, top: `${top}px` })
    this.grip.title = at.kind === 'row' ? 'Click: select the row · drag: move it' : 'Click: select the column · drag: move it'
  }
  private hideGrip(): void {
    this.gripAt = null
    this.grip.style.display = 'none'
  }

  /** The rows (columns) a grip acts on: the selected ones when it is one of them, else its own. */
  private gripSpan(kind: 'row' | 'col', i: number): [number, number] {
    const b = this.sel && T.norm(this.sel)
    const full = b && (kind === 'row' ? b.c0 === 0 && b.c1 === T.cols(this.t) - 1 : b.r0 === 0 && b.r1 === this.t.rows.length - 1)
    if (b && full && (kind === 'row' ? i >= b.r0 && i <= b.r1 : i >= b.c0 && i <= b.c1)) return kind === 'row' ? [b.r0, b.r1] : [b.c0, b.c1]
    return [i, i]
  }
  private selectLines(kind: 'row' | 'col', a: number, b: number): void {
    const lastR = this.t.rows.length - 1
    const lastC = T.cols(this.t) - 1
    this.selectBlock(kind === 'row' ? { r0: a, c0: 0, r1: b, c1: lastC } : { r0: 0, c0: a, r1: lastR, c1: b })
  }

  private pressGrip(e: MouseEvent): void {
    e.preventDefault()
    e.stopPropagation()
    const g = this.gripAt
    if (!g || e.button !== 0) return
    const kind = g.kind
    if (e.shiftKey && this.sel) {
      const b = T.norm(this.sel)
      return this.selectLines(kind, Math.min(kind === 'row' ? b.r0 : b.c0, g.at), Math.max(kind === 'row' ? b.r1 : b.c1, g.at))
    }
    const [a, b] = this.gripSpan(kind, g.at)
    if (this.w.live) return this.selectLines(kind, a, b)
    const sx = e.clientX
    const sy = e.clientY
    let dragging = false
    let gap: number | null = null
    const edges = (): number[] => {
      if (kind === 'row') {
        const rows = [...this.tableEl.rows].map((r) => r.getBoundingClientRect())
        return [rows[0].top, ...rows.map((r) => r.bottom)]
      }
      const ce = this.colEdges()
      return [ce[0].left, ...ce.map((c) => c.right)]
    }
    const move = (m: MouseEvent): void => {
      if (!dragging) {
        if (Math.hypot(m.clientX - sx, m.clientY - sy) < 5) return
        dragging = true
        this.hideGrip()
        this.selectLines(kind, a, b)
        document.body.classList.add('tb-dragging')
      }
      // the gap nearest the mouse (not inside or next to what's moving)
      const es = edges()
      const p = kind === 'row' ? m.clientY : m.clientX
      let best = 0
      es.forEach((v, i) => void (Math.abs(v - p) < Math.abs(es[best] - p) && (best = i)))
      gap = best >= a && best <= b + 1 ? null : best
      const tb = this.tableEl.getBoundingClientRect()
      const wr = this.dom.getBoundingClientRect()
      if (gap === null) return void (this.drop.style.display = 'none')
      Object.assign(this.drop.style, kind === 'row'
        ? { display: 'block', left: `${tb.left - wr.left}px`, top: `${es[gap] - wr.top - 2}px`, width: `${tb.width}px`, height: '3px' }
        : { display: 'block', left: `${es[gap] - wr.left - 2}px`, top: `${tb.top - wr.top}px`, width: '3px', height: `${tb.height}px` })
    }
    const end = (ok: boolean): void => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
      window.removeEventListener('keydown', key, true)
      document.body.classList.remove('tb-dragging')
      this.drop.style.display = 'none'
      if (!dragging) return ok ? this.selectLines(kind, a, b) : undefined
      if (!ok || gap === null) return
      const r = kind === 'row' ? T.moveRows(this.t, a, b, gap) : T.moveCols(this.t, a, b, gap)
      if (!r) return
      const n = b - a
      this.commit(r.table, 'move.table', (c) => c.selectLines(kind, r.at, r.at + n))
    }
    const up = (): void => end(true)
    const key = (k: KeyboardEvent): void => {
      if (k.key !== 'Escape') return
      k.preventDefault()
      k.stopPropagation()
      end(false)
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
    window.addEventListener('keydown', key, true)
  }

  private showPlus(at: { kind: 'row' | 'col'; at: number }, left: number, top: number): void {
    this.plusAt = at
    Object.assign(this.plus.style, { display: 'grid', left: `${left}px`, top: `${top}px` })
    this.plus.title = at.kind === 'row' ? 'Insert a row here' : 'Insert a column here'
  }
  private hidePlus(): void {
    this.plusAt = null
    this.plus.style.display = 'none'
  }

  // ---------------------------------------------------------------- commands (the cell menu, the table.* keys)

  /** The cell the commands act on: the one being edited, else the block's top left. */
  here(): Cell {
    if (this.active) return this.active
    if (this.sel) return { r: T.norm(this.sel).r0, c: T.norm(this.sel).c0 }
    return { r: 0, c: 0 }
  }
  private rows(): [number, number] {
    if (this.sel) return [T.norm(this.sel).r0, T.norm(this.sel).r1]
    const { r } = this.here()
    return [r, r]
  }
  private colsSel(): [number, number] {
    if (this.sel) return [T.norm(this.sel).c0, T.norm(this.sel).c1]
    const { c } = this.here()
    return [c, c]
  }

  /** Insert as many rows (columns) as are selected; a block selected stays a block: the new rows are selected. */
  insertRow(below: boolean): void {
    if (this.w.live) return
    const [r0, r1] = this.rows()
    const n = r1 - r0 + 1
    const at = below ? r1 + 1 : Math.max(r0, T.headerRow(this.t) ? 1 : 0)
    const c = this.here().c
    const block = !!this.sel
    this.commit(T.insertRows(this.t, at, n), 'input.table', (t) => (block ? t.selectLines('row', at, at + n - 1) : t.openCell(at, c, 'start')))
  }
  insertCol(right: boolean): void {
    if (this.w.live) return
    const [c0, c1] = this.colsSel()
    const n = c1 - c0 + 1
    const at = right ? c1 + 1 : c0
    const r = this.here().r
    const block = !!this.sel
    this.commit(T.insertCols(this.t, at, n), 'input.table', (t) => (block ? t.selectLines('col', at, at + n - 1) : t.openCell(r, at, 'start')))
  }
  /** Empty the selected cells (Backspace on a block). */
  clear(): void {
    const s = this.sel
    if (s && !this.w.live) this.commit(T.clearBlock(this.t, s), 'delete', (t) => t.selectBlock(s))
  }
  /** How many rows, columns and cells the commands act on. */
  span(): { rows: number; cols: number; cells: number } {
    const [r0, r1] = this.rows()
    const [c0, c1] = this.colsSel()
    return { rows: r1 - r0 + 1, cols: c1 - c0 + 1, cells: this.sel ? (r1 - r0 + 1) * (c1 - c0 + 1) : 1 }
  }
  selectedTSV(): string {
    return this.sel ? T.toTSV(T.block(this.t, this.sel)) : ''
  }
  /** Back to what was being edited (after its menu closes with Esc). */
  refocus(s: T.Rect | null, a: Cell | null): void {
    if (s) this.selectBlock(s)
    else if (a) this.openCell(a.r, a.c, 'end')
  }
  deleteRows(): void {
    if (this.w.live) return
    const [r0, r1] = this.rows()
    if (r1 - r0 + 1 >= this.t.rows.length) return this.deleteTable()
    let t = this.t
    for (let r = r1; r >= r0; r--) t = T.deleteRow(t, r)
    const c = this.here().c
    this.commit(t, 'delete', () => this.openCell(Math.min(r0, t.rows.length - 1), c, 'end'))
  }
  deleteCols(): void {
    if (this.w.live) return
    const [c0, c1] = this.colsSel()
    if (c1 - c0 + 1 >= T.cols(this.t)) return this.deleteTable()
    let t = this.t
    for (let c = c1; c >= c0; c--) t = T.deleteCol(t, c)
    const r = this.here().r
    this.commit(t, 'delete', () => this.openCell(r, Math.min(c0, T.cols(t) - 1), 'end'))
  }
  deleteTable(): void {
    const r = this.range()
    if (!r) return
    this.closeCell()
    this.setSel(null)
    focused = null
    host?.setActive(this.view)
    const doc = this.view.state.doc
    // the table's lines and one blank line around it
    const to = r[1] < doc.length ? r[1] + 1 : r[1]
    const from = r[1] >= doc.length && r[0] > 0 ? r[0] - 1 : r[0]
    this.view.dispatch({ changes: { from, to }, selection: EditorSelection.cursor(Math.min(from, doc.length - (to - from))), userEvent: 'delete', scrollIntoView: true })
    this.view.focus()
  }
  /** Ctrl+Alt+↑↓ move the row, Ctrl+Alt+←→ the column (with the cell being edited). */
  move(dr: number, dc: number): void {
    if (this.w.live) return
    if (this.sel) {
      const b = T.norm(this.sel)
      const res = dr ? T.moveRows(this.t, b.r0, b.r1, dr < 0 ? b.r0 - 1 : b.r1 + 2) : T.moveCols(this.t, b.c0, b.c1, dc < 0 ? b.c0 - 1 : b.c1 + 2)
      if (!res || (dr ? b.r0 + dr < 0 || b.r1 + dr >= this.t.rows.length : b.c0 + dc < 0 || b.c1 + dc >= T.cols(this.t))) return
      const s = { r0: b.r0 + dr, c0: b.c0 + dc, r1: b.r1 + dr, c1: b.c1 + dc }
      return this.commit(res.table, 'input.table', (t) => t.selectBlock(s))
    }
    const { r, c } = this.here()
    if (dr) {
      const to = r + dr
      if (to < 0 || to >= this.t.rows.length) return
      this.commit(T.moveRow(this.t, r, to), 'input.table', () => this.openCell(to, c, 'end'))
    } else {
      const to = c + dc
      if (to < 0 || to >= T.cols(this.t)) return
      this.commit(T.moveCol(this.t, c, to), 'input.table', () => this.openCell(r, to, 'end'))
    }
  }
  align(a: T.Align): void {
    const [c0, c1] = this.colsSel()
    let t = this.t
    for (let c = c0; c <= c1; c++) t = T.setAlign(t, c, t.align[c] === a ? null : a)
    this.keep(t)
  }
  toggleHeaderRow(): void {
    if (this.w.live) return // a live table always has its heading row
    this.keep(T.setMeta(this.t, 'header', T.headerRow(this.t) ? 'off' : ''))
  }
  toggleHeaderCol(): void {
    this.keep(T.setMeta(this.t, 'headcol', T.headerCol(this.t) ? '' : 'on'))
  }
  /** A change that keeps the cell (or block) being edited. */
  private keep(t: T.Table): void {
    const a = this.active
    const s = this.sel
    this.commit(t, 'input.table', (c) => (a ? c.openCell(a.r, a.c, 'end') : s ? c.selectBlock(s) : undefined))
  }

  // ---------------------------------------------------------------- sort, status, merge, live (P5.15.9)

  /** The heading's arrow, Ctrl+Alt+Shift+O: sort by the column, A to Z, then Z to A. A live table keeps its sort as
   *  a setting (A to Z, Z to A, then as it comes); an ordinary table has its rows put in order (one Ctrl+Z). */
  cycleSort(c = this.here().c): void {
    if (this.w.live) {
      const cur = T.sortOf(this.t)
      const next: { c: number; dir: T.SortDir } | null = cur?.c !== c ? { c, dir: 'asc' } : cur.dir === 'asc' ? { c, dir: 'desc' } : null
      return this.keep(T.setSort(this.t, next))
    }
    this.sort(c, T.sortedBy(this.t, c) === 'asc' ? 'desc' : 'asc')
  }
  sort(c: number, dir: T.SortDir | null): void {
    if (this.w.live) return this.keep(T.setSort(this.t, dir ? { c, dir } : null))
    if (dir) this.keep(T.sortRows(this.t, c, dir))
  }

  /** A status column (its cells drawn as pills: Backlog, To do, Doing, Done), on or off for the columns selected. */
  toggleStatusCol(): void {
    if (this.w.live) return
    const [c0, c1] = this.colsSel()
    const on = !this.L.status[c0]
    let t = this.t
    for (let c = c0; c <= c1; c++) t = T.setStatusCol(t, c, on)
    this.keep(t)
  }
  /** A status pill clicked: pick another status. In a live ticket table, the ticket moves (as on the board). */
  pickStatus(at: Cell, el: HTMLElement): void {
    const key = this.w.live?.keys?.[at.r]
    if (this.w.live && !key) return
    if (!this.w.live) this.selectBlock({ r0: at.r, c0: at.c, r1: at.r, c1: at.c })
    const cur = T.statusOfText(this.t.rows[at.r][at.c])
    const b = el.getBoundingClientRect()
    menuKit(this, b.left, b.bottom + 4, 'P5.15.9', (k) => {
      for (const st of T.STATUSES) {
        k.item(null, STATUS_LABEL[st], null, () => this.setStatus(at, st, key), cur === st ? 'on' : '')
        const dot = k.m.lastElementChild!.firstElementChild as HTMLElement
        dot.className = 'tb-dot'
        dot.style.background = STATUS_COLOUR[st]
      }
    })
  }
  private setStatus(at: Cell, st: TicketStatus, key?: string): void {
    if (key) {
      const tk = ticketByKey(key)
      if (tk) void moveTo(tk, st)
      return
    }
    if (this.w.live) return
    this.commit(T.setCell(this.t, at.r, at.c, T.statusText(st)), 'input', (c) => c.selectBlock({ r0: at.r, c0: at.c, r1: at.r, c1: at.c }))
  }

  /** Ctrl+Alt+Shift+M: merge the cells selected into one; on a merged cell, split it again. */
  mergeOrSplit(): void {
    if (this.w.live) return
    const b = this.sel && T.norm(this.sel)
    if (b && (b.r0 !== b.r1 || b.c0 !== b.c1)) return this.commit(T.mergeCells(this.t, b), 'input.table', (c) => c.openCell(b.r0, b.c0, 'end'))
    const { r, c } = this.here()
    if (T.mergeAt(this.t, r, c)) this.commit(T.splitCell(this.t, r, c), 'input.table', (t) => t.openCell(r, c, 'end'))
  }
  /** What the menu offers here: merge (a block selected) or split (a merged cell), else nothing. */
  mergeState(): 'merge' | 'split' | null {
    if (this.w.live) return null
    const b = this.sel && T.norm(this.sel)
    if (b && (b.r0 !== b.r1 || b.c0 !== b.c1)) return 'merge'
    const { r, c } = this.here()
    return T.mergeAt(this.t, r, c) ? 'split' : null
  }

  /** A live table's source or columns changed (the filter, the file, which columns). */
  setLive(patch: Partial<T.Live>): void {
    const lv = this.w.live
    const r = this.range()
    if (!lv || !r) return
    const md = T.liveToMd(this.t, { ...lv.live, ...patch })
    if (md === this.view.state.sliceDoc(r[0], r[1])) return
    this.view.dispatch({ changes: { from: r[0], to: r[1], insert: md }, userEvent: 'input.table' })
  }
  /** Freeze a live table: an ordinary table with the rows it shows now (it stops following; Ctrl+Z: live again). */
  freeze(): void {
    const r = this.range()
    if (!this.w.live || !r) return
    const t: T.Table = { ...this.t, rows: this.t.rows.map((x) => [...x]), align: [...this.t.align], meta: { ...this.t.meta } }
    delete t.meta.sort
    this.closeCell()
    this.setSel(null)
    this.view.dispatch({ changes: { from: r[0], to: r[1], insert: T.tableToMd(t) }, userEvent: 'input.table', scrollIntoView: true })
    tableAt(this.view, r[0])?.openCell(1, 0, 'end')
    useStore.getState().toast('Frozen: an ordinary table now · Ctrl+Z makes it live again', 'ok')
  }
  /** Type a live table's filter (tickets) or file (CSV): the box at the start of its bar. */
  focusSource(): void {
    this.closeCell()
    this.setSel(null)
    focused = this
    this.dom.classList.add('editing')
    this.srcIn.focus()
    this.srcIn.select()
  }

  // ---------------------------------------------------------------- looks (P5.15.7)

  /** The cells the looks act on: the block selected, else the cell being edited. */
  private target(): T.Rect {
    if (this.sel) return T.norm(this.sel)
    const { r, c } = this.here()
    return { r0: r, c0: c, r1: r, c1: c }
  }
  setStyle(st: T.Style): void {
    this.keep(T.setStyle(this.t, st))
  }
  cycleStyle(): void {
    this.setStyle(T.STYLES[(T.STYLES.indexOf(this.L.style) + 1) % T.STYLES.length])
  }
  colour(col: T.Colour | null): void {
    if (this.w.live) return // its rows come and go: a colour wouldn't stay on its row
    this.keep(T.setColour(this.t, this.target(), col))
  }
  /** Bold the lowest / highest number in the selected columns (null: neither). */
  best(how: 'min' | 'max' | null): void {
    const [c0, c1] = this.colsSel()
    let t = this.t
    for (let c = c0; c <= c1; c++) t = T.setBest(t, c, how)
    this.keep(t)
  }
  cycleBest(): void {
    const cur = T.bestOf(this.t)[this.here().c]
    this.best(cur === null ? 'min' : cur === 'min' ? 'max' : null)
  }
  sig(n: number | null): void {
    this.keep(T.setSig(this.t, n))
  }
  total(k: T.Total | null): void {
    this.keep(T.setTotal(this.t, k))
  }
  cycleTotal(): void {
    const cur = T.totalOf(this.t)
    const i = cur ? T.TOTALS.indexOf(cur) + 1 : 0
    this.total(i < T.TOTALS.length ? T.TOTALS[i] : null)
  }
  /** Columns back to fitting their content. */
  fitColumns(): void {
    this.keep(T.setMeta(this.t, 'widths', ''))
  }
  copyLatex(): void {
    void api('clipboard:write', T.toLatex(this.t))
    const b = this.barBtns.tex
    b?.classList.add('done')
    setTimeout(() => b?.classList.remove('done'), 900)
  }

  // ---------------------------------------------------------------- caption, label, links to it, the paper (P5.15.8)

  private drawCaption(): void {
    const t = this.t
    this.cap.classList.toggle('has', !!(t.caption || t.label))
    this.cap.classList.toggle('open', this.capFocused())
    this.capN.textContent = this.w.num ? `Table ${this.w.num}` : 'Table'
    const key = `${t.caption ?? ''}|${this.w.sig}`
    if (this.capText.dataset.src !== key) {
      this.capText.dataset.src = key
      this.capText.innerHTML = t.caption ? (host ? host.cellHTML(t.caption) : esc(t.caption)) : ''
    }
    if (document.activeElement !== this.capIn) this.capIn.value = t.caption ?? ''
    if (document.activeElement !== this.labIn) this.labIn.value = (t.label ?? '').replace(/^tab:/, '')
  }

  /** Type the caption (or the label): the box above the table. */
  focusCaption(label = false): void {
    this.closeCell()
    this.setSel(null)
    focused = this
    this.dom.classList.add('editing')
    this.cap.classList.add('open') // shown before it can take the focus
    const box = label ? this.labIn : this.capIn
    box.focus()
    if (label) box.select()
    else box.setSelectionRange(box.value.length, box.value.length)
  }

  private wireCaption(): void {
    // the note's own undo, as in the cells
    const history = (e: KeyboardEvent): boolean => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || !/^[zy]$/i.test(e.key)) return false
      e.preventDefault()
      if (e.key.toLowerCase() === 'y' || e.shiftKey) redo(this.view)
      else undo(this.view)
      return true
    }
    const first = (c: TableCtl): void => c.openCell(0, 0, 'all')
    // the box stays open while it's typed in (an empty caption closes when left)
    for (const box of [this.capIn, this.labIn]) {
      box.addEventListener('focus', () => {
        this.cap.classList.add('open')
        this.dom.classList.add('editing')
        focused = this
      })
      box.addEventListener('blur', () => setTimeout(() => !this.capFocused() && this.cap.classList.remove('open')))
    }
    this.capIn.addEventListener('input', () => this.commit(T.setCaption(this.t, this.capIn.value), 'input.caption'))
    this.capIn.addEventListener('keydown', (e) => {
      if (history(e)) return
      const k = e.key
      if (k === 'Tab' && !e.shiftKey) this.finishCaption((c) => c.focusCaption(true))
      else if (k === 'Enter' || k === 'ArrowDown') this.finishCaption(first)
      else if (k === 'ArrowUp' || k === 'Escape') this.finishCaption((c) => c.leave(k === 'Escape' ? 'down' : 'up'))
      else return
      e.preventDefault()
      e.stopPropagation()
    })
    this.capIn.addEventListener('blur', () => setTimeout(() => this.dom.isConnected && !this.capFocused() && this.finishCaption()))
    this.labIn.addEventListener('keydown', (e) => {
      if (history(e)) return
      const k = e.key
      if (k === 'Enter' || k === 'ArrowDown' || (k === 'Tab' && !e.shiftKey)) this.renameLabel(this.labIn.value, first)
      else if (k === 'Tab') this.renameLabel(this.labIn.value, (c) => c.focusCaption())
      else if (k === 'Escape') {
        this.labIn.value = (this.t.label ?? '').replace(/^tab:/, '')
        this.leave('down')
      } else return
      e.preventDefault()
      e.stopPropagation()
    })
    this.labIn.addEventListener('blur', () => setTimeout(() => this.dom.isConnected && document.activeElement !== this.labIn && this.renameLabel(this.labIn.value)))
  }

  /** P5.15.9 · the source box: Enter (or leaving it) applies what's typed; Esc puts it back; ↓ goes to the rows. */
  private wireSource(): void {
    const box = this.srcIn
    box.addEventListener('focus', () => {
      this.dom.classList.add('editing')
      focused = this
    })
    box.addEventListener('input', () => (box.size = Math.max(12, Math.min(48, box.value.length + 2))))
    box.addEventListener('keydown', (e) => {
      const k = e.key
      if (k === 'Enter' || k === 'ArrowDown') {
        this.setLive({ arg: box.value.trim() })
        const from = this.range()?.[0]
        setTimeout(() => (from !== undefined ? tableAt(this.view, from) ?? this : this).openCell(1, 0))
      } else if (k === 'Escape') {
        box.value = this.w.live?.live.arg ?? ''
        this.leave('down')
      } else if ((e.ctrlKey || e.metaKey) && /^[zy]$/i.test(k)) {
        if (k.toLowerCase() === 'y' || e.shiftKey) redo(this.view)
        else undo(this.view)
      } else return
      e.preventDefault()
      e.stopPropagation()
    })
    box.addEventListener('blur', () => setTimeout(() => this.dom.isConnected && document.activeElement !== box && this.w.live && box.value.trim() !== this.w.live.live.arg && this.setLive({ arg: box.value.trim() })))
  }

  /** The labels of the note's tables (but `except`). */
  private labelsInNote(except?: string): string[] {
    return T.findTables(this.view.state.doc.toString().split('\n'))
      .map((x) => x.table.label)
      .filter((l): l is string => !!l && l !== except)
  }

  /** Done typing the caption: a captioned table gets a label from it (tab:error-wall-time), so links can point at it. */
  private finishCaption(then?: (c: TableCtl) => void): void {
    const t = this.t
    if (t.caption && !t.label) this.commit(T.setCaption(t, t.caption, T.labelFor(t.caption, this.labelsInNote(), this.w.num || 1)), 'input.caption', then)
    else then?.(this)
  }

  /** A new label: the links to the table in this note follow it (one change, one Ctrl+Z). */
  private renameLabel(raw: string, then?: (c: TableCtl) => void): void {
    const old = this.t.label
    const want = T.cleanLabel(raw)
    const taken = new Set(this.labelsInNote(old))
    let l = want
    for (let i = 2; l && taken.has(l); i++) l = `${want}-${i}`
    if (l === (old ?? '')) {
      this.labIn.value = (old ?? '').replace(/^tab:/, '')
      return then?.(this)
    }
    const extra: { from: number; to: number; insert: string }[] = []
    const r = this.range()
    if (old && l && r) {
      const me = noteOf(this.dom)?.note
      for (const m of this.view.state.doc.toString().matchAll(/\]\(([^()\s]*#tab:[^\s()]+)\)/g)) {
        const ref = T.parseTableRef(m[1])
        const from = m.index! + 2
        if (!ref || ref.label !== old || (ref.note && ref.note !== me) || (from < r[1] && from + m[1].length > r[0])) continue
        extra.push({ from, to: from + m[1].length, insert: T.tableRefUrl(l, ref.note) })
      }
    }
    this.commit(T.setCaption(this.t, this.t.caption ?? '', l || null), 'input.label', then, extra)
  }

  /** Copy a link to this table ("Table 2", here or pasted into another note); it gets a label first if it has none. */
  copyRef(): void {
    const copy = (c: TableCtl): void => {
      const md = `[Table ${c.w.num || 1}](${T.tableRefUrl(c.t.label!, noteOf(c.dom)?.note || null)})`
      void api('clipboard:write', md)
      useStore.getState().toast(`Copied a link to Table ${c.w.num || 1} · paste it in any note`, 'ok')
    }
    if (this.t.label) copy(this)
    else this.commit(T.setCaption(this.t, this.t.caption ?? '', T.labelFor(this.t.caption ?? '', this.labelsInNote(), this.w.num || 1)), 'input.label', copy)
  }

  /** Put the table into the paper: its LaTeX at the cursor in Write (Overleaf): `pane`, else the first Write open. */
  toWrite(pane?: string): void {
    const tex = T.toLatex(this.t)
    const write = pane ?? [...document.querySelectorAll<HTMLElement>('[data-pane-id]')].map((e) => e.dataset.paneId!).find((id) => typeOf(id) === 'write')
    const toast = useStore.getState().toast
    void api('clipboard:write', tex)
    if (!write) return toast('Copied as LaTeX · open Write to put it straight into the paper', 'info')
    setTimeout(async () => {
      const ok = await window.millex?.invoke<boolean>('view:insertText', `overleaf${copySuffix(write)}`, tex)
      toast(ok ? `Put Table${this.w.num ? ` ${this.w.num}` : ''} into the paper (Write) · also copied` : 'Copied as LaTeX · click in the paper, then paste', ok ? 'ok' : 'info')
    }, 120) // the page comes back once the drag or menu is gone
  }

  /** Drag the LaTeX button onto Write: the table goes into the paper there. A press that doesn't move is a click. */
  private pressTex(e: MouseEvent): void {
    if (e.button !== 0) return
    const x0 = e.clientX
    const y0 = e.clientY
    let ghost: HTMLDivElement | null = null
    let layer: HTMLDivElement | null = null
    let over: HTMLElement | null = null
    const target = (x: number, y: number): HTMLElement | null => {
      const p = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-pane-id]')
      return p && typeOf(p.dataset.paneId!) === 'write' ? p : null
    }
    const move = (m: MouseEvent): void => {
      if (!ghost) {
        if (Math.hypot(m.clientX - x0, m.clientY - y0) < 5) return
        // the pages hide while something is dragged (they'd draw over it), so the drop lands on Write's pane
        layer = Object.assign(document.createElement('div'), { className: 'tb-drag-layer' })
        ghost = Object.assign(document.createElement('div'), { className: 'tb-ghost' })
        ghost.innerHTML = `${iconSvg('overleaf', 14)}<span>Table${this.w.num ? ` ${this.w.num}` : ''}</span>`
        document.body.append(layer, ghost)
      }
      ghost.style.transform = `translate(${m.clientX + 12}px, ${m.clientY + 10}px)`
      const t = target(m.clientX, m.clientY)
      if (t !== over) {
        over?.classList.remove('tb-drop-on')
        t?.classList.add('tb-drop-on')
        over = t
      }
    }
    const end = (u: MouseEvent | null): void => {
      window.removeEventListener('mousemove', move, true)
      window.removeEventListener('mouseup', up, true)
      window.removeEventListener('keydown', key, true)
      over?.classList.remove('tb-drop-on')
      const dropped = ghost && u ? target(u.clientX, u.clientY) : null
      ghost?.remove()
      layer?.remove()
      if (ghost) {
        // not a click: the button's click (copy) doesn't follow
        const b = this.barBtns.tex
        b.dataset.dragged = '1'
        setTimeout(() => delete b.dataset.dragged, 0)
      }
      if (dropped) this.toWrite(dropped.dataset.paneId)
    }
    const up = (u: MouseEvent): void => end(u)
    const key = (k: KeyboardEvent): void => {
      if (k.key !== 'Escape') return
      k.preventDefault()
      k.stopPropagation()
      end(null)
    }
    window.addEventListener('mousemove', move, true)
    window.addEventListener('mouseup', up, true)
    window.addEventListener('keydown', key, true)
  }

  // ---------------------------------------------------------------- the bar (P5.15.6): above the table while it's edited

  private buildBar(): HTMLDivElement {
    const bar = document.createElement('div')
    bar.className = 'tb-bar'
    bar.dataset.specId = 'P5.15.6'
    const btn = (id: string, icon: IconName | null, title: string, cmd: string | null, run: (b: HTMLButtonElement) => void): void => {
      const b = document.createElement('button')
      b.className = 'btn ghost sm'
      b.tabIndex = -1
      b.dataset.cmd = cmd ?? ''
      b.dataset.title = title
      if (icon) b.innerHTML = iconSvg(icon, 15)
      b.addEventListener('mousedown', (e) => e.preventDefault())
      b.addEventListener('click', (e) => {
        e.stopPropagation()
        run(b)
      })
      bar.append(b)
      this.barBtns[id] = b
    }
    const gap = (): void => void bar.append(Object.assign(document.createElement('span'), { className: 'tb-bar-sep' }))
    // P5.15.9: a live table's source: the tickets' filter, or the file
    this.srcBox = document.createElement('span')
    this.srcBox.className = 'tb-src'
    this.srcIn = document.createElement('input')
    this.srcIn.spellcheck = false
    this.srcIn.setAttribute('aria-label', 'Source')
    this.srcBox.append(document.createElement('span'), this.srcIn)
    bar.append(this.srcBox)
    btn('cap', 'captions', 'Caption and label', 'table.caption', () => this.focusCaption())
    gap()
    btn('head', 'headrow', 'Header row', 'table.headerRow', () => this.toggleHeaderRow())
    btn('headcol', 'headcol', 'Header column', 'table.headerCol', () => this.toggleHeaderCol())
    gap()
    btn('l', 'alignl', 'Align left', 'table.alignLeft', () => this.align('l'))
    btn('c', 'alignc', 'Centre', 'table.alignCentre', () => this.align('c'))
    btn('r', 'alignr', 'Align right', 'table.alignRight', () => this.align('r'))
    gap()
    btn('style', 'tgrid', 'Style: Grid, Paper, Plain', 'table.style', (b) => this.barMenu(b, 'style'))
    btn('colour', null, 'Cell colour', 'table.colour', (b) => this.barMenu(b, 'colour'))
    btn('best', 'medal', 'Bold the best in the column', 'table.best', (b) => this.barMenu(b, 'best'))
    btn('sig', null, 'Significant figures', 'table.sig', (b) => this.barMenu(b, 'sig'))
    btn('total', 'sigma', 'A total / mean / min / max row', 'table.total', (b) => this.barMenu(b, 'total'))
    gap()
    btn('tex', 'overleaf', 'Copy as LaTeX · drag onto Write to put it in the paper', 'table.copyLatex', (b) => b.dataset.dragged || this.copyLatex())
    this.barBtns.tex.addEventListener('mousedown', (e) => this.pressTex(e))
    btn('freeze', 'pin', 'Freeze: an ordinary table with these rows (it stops following)', 'table.freeze', () => this.freeze())
    btn('more', 'more', 'More', null, (b) => {
      const r = b.getBoundingClientRect()
      openTableMenu(this, r.left, r.bottom + 4)
    })
    return bar
  }

  /** The bar shows the state where the cursor is (the column's alignment, the cell's colour …). */
  private drawBar(): void {
    const B = this.barBtns
    if (!B.head) return
    const t = this.t
    const { r, c } = this.here()
    B.cap.classList.toggle('on', !!t.caption)
    B.head.classList.toggle('on', T.headerRow(t))
    B.headcol.classList.toggle('on', T.headerCol(t))
    for (const a of ['l', 'c', 'r'] as const) B[a].classList.toggle('on', t.align[c] === a)
    B.style.innerHTML = iconSvg(STYLE_ICON[this.L.style], 15)
    const col = this.L.colour[r]?.[c]
    B.colour.innerHTML = `<span class="tb-swatch ${col ? `c-${col}` : 'none'}"></span>`
    B.best.classList.toggle('on', !!T.bestOf(t)[c])
    const sig = T.sigOf(t)
    B.sig.innerHTML = `<span class="tb-bar-t">${sig ? `${sig} sf` : 'sf'}</span>`
    B.sig.classList.toggle('on', !!sig)
    B.total.classList.toggle('on', !!T.totalOf(t))
    // P5.15.9: a live table: its source first; nothing that would change its rows (they come from elsewhere)
    const lv = this.w.live
    this.srcBox.style.display = lv ? '' : 'none'
    if (lv) {
      this.srcBox.dataset.kind = lv.live.kind
      this.srcBox.title = lv.live.kind === 'tickets' ? 'The tickets shown: words, #label, status:todo,doing (status:open), type:bug, *star, !high' : 'The file (from the project folder, e.g. outputs/run/results.csv)'
      const icon = this.srcBox.firstElementChild as HTMLElement
      if (icon.dataset.kind !== lv.live.kind) {
        icon.dataset.kind = lv.live.kind
        icon.innerHTML = iconSvg(lv.live.kind === 'tickets' ? 'funnel' : 'folder', 13)
      }
      if (document.activeElement !== this.srcIn) this.srcIn.value = lv.live.arg
      this.srcIn.size = Math.max(12, Math.min(48, this.srcIn.value.length + 2))
    }
    for (const k of ['head', 'colour']) B[k].style.display = lv ? 'none' : ''
    B.freeze.style.display = lv ? '' : 'none'
    for (const b of Object.values(B)) {
      // the key, read when drawn (the user may have changed it)
      const k = b.dataset.cmd ? keysFor(b.dataset.cmd)[0] : undefined
      b.title = k ? `${b.dataset.title} (${keyLabel(k)})` : (b.dataset.title ?? '')
    }
  }

  /** A bar button's small menu. */
  barMenu(b: HTMLElement | null, kind: 'style' | 'colour' | 'best' | 'sig' | 'total'): void {
    const box = (b ?? this.barBtns[kind] ?? this.bar).getBoundingClientRect()
    const x = box.left
    const y = box.bottom + 4
    const t = this.t
    const c = this.here().c
    menuKit(this, x, y, 'P5.15.7', (k) => {
      if (kind === 'style') {
        for (const st of T.STYLES) k.item(STYLE_ICON[st], { grid: 'Grid', paper: 'Paper (booktabs)', plain: 'Plain' }[st], null, () => this.setStyle(st), this.L.style === st ? 'on' : '')
      } else if (kind === 'colour') {
        const row = k.row()
        const cur = this.L.colour[this.here().r]?.[c] ?? null
        for (const col of [...T.COLOURS, null]) {
          const sw = k.rowBtn(row, `<span class="tb-swatch ${col ? `c-${col}` : 'none'}"></span>`, col ?? 'No colour', () => this.colour(col))
          sw.classList.toggle('on', cur === col)
        }
      } else if (kind === 'best') {
        const cur = T.bestOf(t)[c]
        k.item('down', 'Lowest in bold', null, () => this.best('min'), cur === 'min' ? 'on' : '')
        k.item('up', 'Highest in bold', null, () => this.best('max'), cur === 'max' ? 'on' : '')
        k.item(null, 'None', null, () => this.best(null), cur === null ? 'on' : '')
      } else if (kind === 'sig') {
        const row = k.row()
        const cur = T.sigOf(t)
        for (const n of [null, 1, 2, 3, 4, 5, 6]) {
          const sb = k.rowBtn(row, `<span class="tb-bar-t">${n ?? 'all'}</span>`, n ? `${n} significant figures` : 'As typed', () => this.sig(n))
          sb.classList.toggle('on', cur === n)
        }
      } else {
        const cur = T.totalOf(t)
        for (const kk of T.TOTALS) k.item(null, { sum: 'Total', mean: 'Mean', min: 'Min', max: 'Max' }[kk], null, () => this.total(kk), cur === kk ? 'on' : '')
        k.item(null, 'None', null, () => this.total(null), cur === null ? 'on' : '')
      }
    })
  }
  markdown(): string {
    return T.tableToMd(this.t)
  }
  tsv(): string {
    return T.toTSV(this.t.rows)
  }
}

// ------------------------------------------------------------------ the cell menu (P5.15.5)

interface Kit {
  m: HTMLDivElement
  item(icon: IconName | null, label: string, cmd: string | null, run: () => void, cls?: string): void
  sep(): void
  row(): HTMLDivElement
  rowBtn(row: HTMLDivElement, html: string, title: string, run: () => void): HTMLButtonElement
}

/** A small menu at (x, y) that leaves the focus where it is (in the cell or on the block); Esc goes back to it. */
function menuKit(c: TableCtl, x: number, y: number, spec: string, fill: (k: Kit) => void): void {
  document.querySelector('.tb-menu')?.remove()
  const m = document.createElement('div')
  m.className = 'popover fadein note-ctx tb-menu'
  m.dataset.specId = spec
  Object.assign(m.style, { position: 'fixed', zIndex: '95', left: `${x}px`, top: `${y}px` })
  const close = (): void => {
    m.remove()
    window.removeEventListener('mousedown', off, true)
    window.removeEventListener('keydown', esc, true)
    window.removeEventListener('blur', close)
  }
  const off = (e: MouseEvent): void => void (!m.contains(e.target as Node) && close())
  const was = { sel: c.sel, active: c.active }
  const esc = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape') return
    e.stopPropagation()
    e.preventDefault()
    close()
    c.refocus(was.sel, was.active)
  }
  const item = (icon: Parameters<typeof iconSvg>[0] | null, label: string, cmd: string | null, run: () => void, cls = ''): void => {
    const el = document.createElement('div')
    el.className = `menu-item ${cls}`
    const k = cmd ? keysFor(cmd)[0] : undefined
    el.innerHTML = `${icon ? iconSvg(icon, 14) : '<span style="width:14px;display:inline-block"></span>'}<span></span>${k ? `<span class="keys muted">${keyLabel(k)}</span>` : ''}`
    el.children[1].textContent = label
    el.addEventListener('mousedown', (e) => e.preventDefault())
    el.addEventListener('click', () => {
      close()
      run()
    })
    m.append(el)
  }
  const sep = (): void => void m.append(Object.assign(document.createElement('div'), { className: 'note-ctx-sep' }))
  const row = (): HTMLDivElement => {
    const r = document.createElement('div')
    r.className = 'note-ctx-row'
    m.append(r)
    return r
  }
  const rowBtn = (r: HTMLDivElement, html: string, title: string, run: () => void): HTMLButtonElement => {
    const b = document.createElement('button')
    b.className = 'btn ghost sm'
    b.title = title
    b.innerHTML = html
    b.addEventListener('mousedown', (e) => e.preventDefault())
    b.addEventListener('click', () => {
      close()
      run()
    })
    r.append(b)
    return b
  }
  fill({ m, item, sep, row, rowBtn })
  document.body.append(m)
  const r = m.getBoundingClientRect()
  m.style.left = `${Math.max(6, Math.min(x, window.innerWidth - r.width - 6))}px`
  m.style.top = `${y + r.height > window.innerHeight - 6 ? Math.max(6, y - r.height) : y}px`
  window.addEventListener('mousedown', off, true)
  window.addEventListener('keydown', esc, true)
  window.addEventListener('blur', close)
}

function openTableMenu(c: TableCtl, x: number, y: number): void {
  menuKit(c, x, y, 'P5.15.5', ({ item, sep, row, rowBtn }) => {
  const align = row()
  for (const [icon, a, title] of [['alignl', 'l', 'Align left'], ['alignc', 'c', 'Centre'], ['alignr', 'r', 'Align right']] as const) {
    rowBtn(align, iconSvg(icon, 15), title, () => c.align(a)).classList.toggle('on', c.t.align[c.here().c] === a)
  }
  sep()
  const lv = c.w.live
  const col = c.here().c
  // P5.15.9: sort by this column
  const sorted = lv ? T.sortOf(c.t) : null
  item('up', 'Sort A → Z', 'table.sort', () => c.sort(col, 'asc'), sorted?.c === col && sorted.dir === 'asc' ? 'on' : '')
  item('down', 'Sort Z → A', null, () => c.sort(col, 'desc'), sorted?.c === col && sorted.dir === 'desc' ? 'on' : '')
  if (sorted) item(null, 'As it comes', null, () => c.sort(col, null))
  sep()
  if (lv) {
    // a live table: which columns (tickets), Freeze; nothing that would change its rows
    if (lv.live.kind === 'tickets') {
      const have = lv.columns ?? DEFAULT_TICKET_COLS
      for (const [k, name] of Object.entries(TICKET_COLS)) {
        const on = have.includes(k)
        item(on ? 'tasks' : null, name, null, () => c.setLive({ columns: on ? have.filter((x) => x !== k) : [...have, k] }))
      }
      sep()
    }
    item(T.headerCol(c.t) ? 'tasks' : null, 'Header column', 'table.headerCol', () => c.toggleHeaderCol())
    item('captions', c.t.caption ? 'Caption and label' : 'Add a caption', 'table.caption', () => c.focusCaption())
    item(lv.live.kind === 'tickets' ? 'funnel' : 'folder', lv.live.kind === 'tickets' ? 'Which tickets…' : 'Which file…', null, () => c.focusSource())
    item('pin', 'Freeze (an ordinary table)', 'table.freeze', () => c.freeze())
    sep()
    item('link', 'Copy a link to this table', 'table.copyRef', () => c.copyRef())
    item('send', 'Put into the paper (Write)', 'table.toWrite', () => c.toWrite())
    item('slide', 'Add to deck…', 'deck.addTo', () => addToDeck({ kind: 'table', md: c.markdown(), from: noteFrom(c.view) }, x, y))
    item('overleaf', 'Copy table as LaTeX', 'table.copyLatex', () => c.copyLatex())
    item('copy', 'Copy table as TSV (Excel)', null, () => void api('clipboard:write', c.tsv()))
    sep()
    item('bin', 'Delete table', 'table.delete', () => c.deleteTable(), 'bad')
    return
  }
  const n = c.span()
  const rows = n.rows > 1 ? `${n.rows} rows` : 'row'
  const cols = n.cols > 1 ? `${n.cols} columns` : 'column'
  // whole rows selected: no column commands (they would take every column); whole columns: no row commands
  const b = c.sel && T.norm(c.sel)
  const allCols = !!b && b.c0 === 0 && b.c1 === T.cols(c.t) - 1
  const allRows = !!b && b.r0 === 0 && b.r1 === c.t.rows.length - 1
  const rowCmds = !allRows || allCols
  const colCmds = !allCols || allRows
  if (rowCmds) item('up', `Insert ${rows} above`, 'table.rowAbove', () => c.insertRow(false))
  if (rowCmds) item('down', `Insert ${rows} below`, 'table.rowBelow', () => c.insertRow(true))
  if (colCmds) item('back', `Insert ${cols} left`, 'table.colLeft', () => c.insertCol(false))
  if (colCmds) item('forward', `Insert ${cols} right`, 'table.colRight', () => c.insertCol(true))
  sep()
  if (c.sel) {
    item('copy', `Copy ${n.cells} cells`, null, () => void api('clipboard:write', c.selectedTSV()))
    item('eraser', `Clear ${n.cells} cells`, null, () => c.clear())
  }
  // P5.15.9: merge the cells selected, or split a merged one
  const ms = c.mergeState()
  if (ms === 'merge') item('table', `Merge ${n.cells} cells`, 'table.merge', () => c.mergeOrSplit())
  if (ms === 'split') item('table', 'Split the cell', 'table.merge', () => c.mergeOrSplit())
  if (c.sel || ms) sep()
  item(T.headerRow(c.t) ? 'tasks' : null, 'Header row', 'table.headerRow', () => c.toggleHeaderRow())
  item(T.headerCol(c.t) ? 'tasks' : null, 'Header column', 'table.headerCol', () => c.toggleHeaderCol())
  if (colCmds) item(c.L.status[col] ? 'tasks' : 'status', n.cols > 1 ? 'Status columns' : 'Status column', 'table.statusCol', () => c.toggleStatusCol())
  if (T.widthsOf(c.t).some((w) => w)) item(null, 'Fit the columns to their content', null, () => c.fitColumns())
  item('captions', c.t.caption ? 'Caption and label' : 'Add a caption', 'table.caption', () => c.focusCaption())
  sep()
  item('link', 'Copy a link to this table', 'table.copyRef', () => c.copyRef())
  item('send', 'Put into the paper (Write)', 'table.toWrite', () => c.toWrite())
  // P10.8: the table as it is now, for a deck's tray
  item('slide', 'Add to deck…', 'deck.addTo', () => addToDeck({ kind: 'table', md: c.markdown(), from: noteFrom(c.view) }, x, y))
  item('overleaf', 'Copy table as LaTeX', 'table.copyLatex', () => c.copyLatex())
  item('copy', 'Copy table as Markdown', null, () => void api('clipboard:write', c.markdown()))
  item('copy', 'Copy table as TSV (Excel)', null, () => void api('clipboard:write', c.tsv()))
  sep()
  if (rowCmds && !allRows) item('bin', `Delete ${rows}`, 'table.deleteRow', () => c.deleteRows(), 'bad')
  if (colCmds && !allCols) item('bin', `Delete ${cols}`, 'table.deleteCol', () => c.deleteCols(), 'bad')
  item('bin', 'Delete table', 'table.delete', () => c.deleteTable(), 'bad')
  })
}

// ------------------------------------------------------------------ \table: the size grid (P5.15.2)

/** A grid under the cursor: pick the size with the mouse or the arrows, Enter (or a click) puts the table in. */
export function pickTableSize(view: EditorView, put: (rows: number, cols: number) => void): void {
  document.querySelector('.tb-picker')?.remove()
  const R = 8
  const C = 8
  let rows = 3
  let cols = 3
  const head = view.coordsAtPos(view.state.selection.main.head)
  const p = document.createElement('div')
  p.className = 'popover fadein tb-picker'
  p.dataset.specId = 'P5.15.2'
  const grid = document.createElement('div')
  grid.className = 'tb-picker-grid'
  const label = document.createElement('div')
  label.className = 'tb-picker-label'
  const boxes: HTMLElement[] = []
  for (let r = 0; r < R; r++)
    for (let c = 0; c < C; c++) {
      const b = document.createElement('span')
      b.addEventListener('mouseenter', () => set(r + 1, c + 1))
      b.addEventListener('mousedown', (e) => {
        e.preventDefault()
        set(r + 1, c + 1)
        done(true)
      })
      boxes.push(b)
      grid.append(b)
    }
  p.append(grid, label)
  const set = (r: number, c: number): void => {
    rows = Math.max(1, Math.min(R, r))
    cols = Math.max(1, Math.min(C, c))
    boxes.forEach((b, i) => {
      const br = Math.floor(i / C)
      const bc = i % C
      b.className = br < rows && bc < cols ? (br === 0 ? 'on head' : 'on') : ''
    })
    label.textContent = `${cols} × ${rows}`
  }
  const done = (ok: boolean): void => {
    p.remove()
    window.removeEventListener('keydown', key, true)
    window.removeEventListener('mousedown', off, true)
    view.focus()
    if (ok) put(rows, cols)
  }
  const key = (e: KeyboardEvent): void => {
    const d = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key as 'ArrowUp']
    if (d) set(rows + d[0], cols + d[1])
    else if (e.key === 'Enter') done(true)
    else if (e.key === 'Escape') done(false)
    else return
    e.preventDefault()
    e.stopPropagation()
  }
  const off = (e: MouseEvent): void => void (!p.contains(e.target as Node) && done(false))
  set(rows, cols)
  Object.assign(p.style, { position: 'fixed', zIndex: '95', left: '0px', top: '0px', visibility: 'hidden' })
  document.body.append(p)
  // Fully on screen: under the cursor, or above it when there isn't room below; clamped sideways
  const { width: w, height: h } = p.getBoundingClientRect()
  const W = window.innerWidth
  const H = window.innerHeight
  const x = head?.left ?? 200
  const below = (head?.bottom ?? 200) + 6
  const above = (head?.top ?? 200) - 6 - h
  const y = below + h <= H - 6 || above < 6 ? below : above
  Object.assign(p.style, {
    left: `${Math.max(6, Math.min(x - 6, W - w - 6))}px`,
    top: `${Math.max(6, Math.min(y, H - h - 6))}px`,
    visibility: '',
  })
  window.addEventListener('keydown', key, true)
  window.addEventListener('mousedown', off, true)
}

/** Put a table's markdown into the note at `from`…`to`, on lines of its own with a blank line around it (so other
 *  markdown readers see it as a table). Returns where the table starts. */
export function insertTableMd(view: EditorView, md: string, from: number, to: number, userEvent = 'input.table', ownStep = false): number {
  const doc = view.state.doc
  const a = doc.lineAt(from)
  const b = doc.lineAt(to)
  const before = doc.sliceString(a.from, from)
  const after = doc.sliceString(to, b.to)
  if (!before.trim()) from = a.from
  if (!after.trim()) to = b.to
  const prevBlank = a.number === 1 || !doc.line(a.number - 1).text.trim()
  const nextLine = b.number < doc.lines ? doc.line(b.number + 1).text : null
  const lead = before.trim() ? '\n\n' : prevBlank ? '' : '\n'
  const tail = after.trim() ? '\n\n' : nextLine === null ? '\n' : nextLine.trim() ? '\n' : ''
  view.dispatch({
    changes: { from, to, insert: lead + md + tail },
    selection: EditorSelection.cursor(from + lead.length + md.length + (tail ? 1 : 0)),
    scrollIntoView: true,
    userEvent,
    // a step of its own (the text pasted just before it stays one Ctrl+Z away)
    annotations: ownStep ? isolateHistory.of('before') : undefined
  })
  return from + lead.length
}

/** \table, the toolbar's table button, Ctrl+Alt+Shift+T: the size grid, then the table with its first cell open. */
export function insertTable(view: EditorView): boolean {
  if (tableOfCell(view)) return false // not inside a table's cell
  pickTableSize(view, (rows, cols) => {
    const r = view.state.selection.main
    const at = insertTableMd(view, T.tableToMd(T.emptyTable(rows, cols)), r.from, r.to)
    tableAt(view, at)?.openCell(0, 0, 'start')
  })
  return true
}

/** P5.15.9 · \tab_tickets, \tab_csv: a live table at the cursor (or in place of `from`…`to`); a ticket table's filter is
 *  typed straight away, a file's table is selected. */
export function insertLiveTable(view: EditorView, kind: T.Live['kind'], arg: string, from?: number, to?: number): boolean {
  if (tableOfCell(view)) return false // not inside a table's cell
  const r = view.state.selection.main
  const md = T.liveToMd({ rows: [], align: [], meta: {} }, { kind, arg, columns: null, align: [] })
  const at = insertTableMd(view, md, from ?? r.from, to ?? r.to)
  const c = tableAt(view, at)
  if (kind === 'tickets') c?.focusSource()
  else c?.selectBlock({ r0: 0, c0: 0, r1: 0, c1: 0 })
  return true
}

/** The table whose cell `v` is editing, if it is one. */
export function tableOfCell(v: EditorView): TableCtl | null {
  for (const c of live) if (c.cell === v) return c
  return null
}

// ------------------------------------------------------------------ links to tables (P5.15.8)

/** The pane an element is in, and the note that pane shows (its file name, e.g. "l96-runs.md"). */
export function noteOf(el: Element): { pane: string; note: string } | null {
  const pane = el.closest<HTMLElement>('[data-pane-id]')?.dataset.paneId
  if (!pane) return null
  const st = (useStore.getState().panes as unknown as Record<string, { note?: string } | undefined>)[pane]
  return { pane, note: st?.note ?? '' }
}

/** Scroll to the table labelled `label` in the pane `root` (its editor, else its preview), and make it glow. */
function revealTable(root: Element, label: string): boolean {
  const ed = root.querySelector<HTMLElement>('.cm-editor')
  const view = ed ? EditorView.findFromDOM(ed) : null
  if (view) {
    const at = T.findTables(view.state.doc.toString().split('\n')).find((x) => x.table.label === label)
    if (!at) return false
    const pos = view.state.doc.line(at.first + 1).from
    view.dispatch({ effects: EditorView.scrollIntoView(pos, { y: 'start', yMargin: 48 }) })
    requestAnimationFrame(() => glow(tableAt(view, pos)?.dom))
    return true
  }
  const el = root.querySelector<HTMLElement>(`.md-table[data-label="${CSS.escape(label)}"]`)
  if (!el) return false
  el.scrollIntoView({ block: 'start' })
  glow(el)
  return true
}
function glow(el: HTMLElement | null | undefined): void {
  if (!el) return
  el.classList.remove('tb-glow')
  void el.offsetWidth
  el.classList.add('tb-glow')
  setTimeout(() => el.classList.remove('tb-glow'), 1600)
}

/** Follow a link to a table ([Table 2](#tab:x) or [Table 2](other-note.md#tab:x)) from `from` (where it was clicked):
 *  in this note, scroll to it; in another, open that note in this pane (`beside`: next to it), then scroll to it. */
export function goToTable(from: Element, url: string, beside = false): void {
  const r = T.parseTableRef(url)
  if (!r) return
  const here = noteOf(from)
  const toast = useStore.getState().toast
  const root = from.closest('[data-pane-id]')
  if (!r.note || (here && r.note === here.note)) {
    if (!root || !revealTable(root, r.label)) toast(`No table labelled ${r.label} in this note`, 'info')
    return
  }
  const s = useStore.getState()
  const note = r.note
  const pane = beside || !here || typeOf(here.pane) !== 'notes' ? s.newCopy('notes', 'beside', { note }) : (s.setCopy(here.pane, { note }), here.pane)
  // once the note is open (its text read), scroll to the table
  const t0 = Date.now()
  const tryIt = (): void => {
    const el = document.querySelector(`[data-pane-id="${CSS.escape(pane)}"]`)
    if (el && revealTable(el, r.label)) return
    if (Date.now() - t0 < 3000) setTimeout(tryIt, 80)
    else toast(`No table labelled ${r.label} in ${note}`, 'info')
  }
  setTimeout(tryIt, 60)
}
