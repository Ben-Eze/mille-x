// P5.7.1 · Image → LaTeX in the background: the chip that stands in the note where the maths will go while it's
// being read. It's a widget in the editor, so it moves with the text as you keep writing; when the reading is done
// the LaTeX replaces it (see ImgLatex.tsx), or it turns into an error you click to open the panel again.
import { EditorState, StateEffect, StateField, type Extension, type Transaction } from '@codemirror/state'
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view'

export type ChipState = 'busy' | 'check' | 'error' | 'done'
export interface Chip {
  key: string
  pos: number
  state: ChipState
  /** shown on the chip: what it's doing, or what went wrong */
  label: string
}

type Fx = { set: Chip } | { remove: string }
const chipFx = StateEffect.define<Fx>({ map: (v, ch) => ('set' in v ? { set: { ...v.set, pos: ch.mapPos(v.set.pos, -1) } } : v) })

/** Clicked chips are routed here (the panel that owns the chip registers itself): open its panel, or dismiss it. */
export type ChipAction = 'open' | 'dismiss'
const handlers = new Map<string, (el: HTMLElement, a: ChipAction) => void>()
export const onChipClick = (key: string, f: ((el: HTMLElement, a: ChipAction) => void) | null): void => void (f ? handlers.set(key, f) : handlers.delete(key))
export const clickChip = (key: string, el: HTMLElement, a: ChipAction = 'open'): void => handlers.get(key)?.(el, a)

const ICON: Record<ChipState, string> = { busy: '', check: '?', error: '!', done: '✓' }

class ChipWidget extends WidgetType {
  constructor(readonly chip: Chip) {
    super()
  }
  eq(o: ChipWidget): boolean {
    return o.chip.key === this.chip.key && o.chip.state === this.chip.state && o.chip.label === this.chip.label
  }
  toDOM(): HTMLElement {
    const el = document.createElement('span')
    el.className = 'ilx-chip'
    el.dataset.specId = 'P5.7.1'
    el.dataset.ilx = this.chip.key
    el.dataset.state = this.chip.state
    el.setAttribute('role', 'button')
    el.title =
      this.chip.state === 'busy' ? 'Reading the maths in the background; it goes here when it’s done. Click to open the panel.'
      : this.chip.state === 'error' ? 'Click to open the panel: try another image, Ask Claude, or type it yourself'
      : 'Click to open the panel and check it'
    const mark = document.createElement('span')
    mark.className = 'ilx-mark'
    if (this.chip.state === 'busy') mark.innerHTML = '<i></i><i></i><i></i>'
    else mark.textContent = ICON[this.chip.state]
    const label = document.createElement('span')
    label.className = 'ilx-label'
    label.textContent = this.chip.label
    const x = document.createElement('span')
    x.className = 'ilx-x'
    x.textContent = '×'
    x.title = this.chip.state === 'busy' ? 'Stop reading it' : 'Dismiss'
    el.append(mark, label, x)
    el.addEventListener('mousedown', (e) => {
      e.preventDefault()
      e.stopPropagation()
      clickChip(this.chip.key, el, e.target === x ? 'dismiss' : 'open')
    })
    return el
  }
  ignoreEvent(): boolean {
    return true
  }
}

/** A transaction that swaps the whole note (opening another note in the same editor) takes the chips with it. */
const swapsDoc = (tr: Transaction): boolean => {
  if (!tr.docChanged || tr.startState.doc.length === 0 || tr.isUserEvent('input') || tr.isUserEvent('delete')) return false
  let whole = false
  tr.changes.iterChangedRanges((fromA, toA) => void (fromA === 0 && toA === tr.startState.doc.length && (whole = true)))
  return whole
}

const chips = StateField.define<Chip[]>({
  create: () => [],
  update(list, tr) { // a chip stays put as you keep typing right after it (mapped to the left)
    let out = swapsDoc(tr) ? [] : tr.docChanged ? list.map((c) => ({ ...c, pos: tr.changes.mapPos(c.pos, -1) })) : list
    for (const e of tr.effects) {
      if (!e.is(chipFx)) continue
      const v = e.value
      if ('remove' in v) out = out.filter((c) => c.key !== v.remove)
      else out = [...out.filter((c) => c.key !== v.set.key), v.set]
    }
    return out
  },
  provide: (f) =>
    EditorView.decorations.from(f, (list): DecorationSet =>
      Decoration.set(
        [...list].sort((a, b) => a.pos - b.pos).map((c) => Decoration.widget({ widget: new ChipWidget(c), side: -1 }).range(c.pos)),
        true
      )
    )
})

// Where the maths has just landed glows for a moment, so you see what came in while you were writing elsewhere.
const flashFx = StateEffect.define<{ from: number; to: number } | null>({ map: (v, ch) => v && { from: ch.mapPos(v.from, 1), to: ch.mapPos(v.to, -1) } })
const flashMark = Decoration.mark({ class: 'ilx-flash' })
const flash = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(d, tr) {
    d = d.map(tr.changes)
    for (const e of tr.effects) if (e.is(flashFx)) d = e.value && e.value.to > e.value.from ? Decoration.set([flashMark.range(e.value.from, e.value.to)]) : Decoration.none
    return d
  },
  provide: (f) => EditorView.decorations.from(f)
})

const ext: Extension = [chips, flash]

/** The chips in this editor (installing the field the first time). */
function ensure(view: EditorView): void {
  if (view.state.field(chips, false) === undefined) view.dispatch({ effects: StateEffect.appendConfig.of(ext) })
}

export function setChip(view: EditorView, chip: Chip): void {
  ensure(view)
  view.dispatch({ effects: chipFx.of({ set: chip }) })
}

/** Change a chip that's already there (its place stays wherever the edits since have moved it). */
export function updateChip(view: EditorView, key: string, patch: Partial<Omit<Chip, 'key' | 'pos'>>): boolean {
  const c = getChip(view, key)
  if (!c) return false
  view.dispatch({ effects: chipFx.of({ set: { ...c, ...patch } }) })
  return true
}

/** Put the text where the chip is (the chip goes), and let it glow there briefly. False if the chip isn't there. */
export function replaceChip(view: EditorView, key: string, make: (pos: number, state: EditorState) => { from: number; to: number; insert: string }): boolean {
  const c = getChip(view, key)
  if (!c) return false
  const { from, to, insert } = make(c.pos, view.state)
  const end = from + insert.length
  view.dispatch({ changes: { from, to, insert }, effects: [chipFx.of({ remove: key }), flashFx.of({ from, to: end })], userEvent: 'input.imglatex' })
  setTimeout(() => view.dom.isConnected && view.dispatch({ effects: flashFx.of(null) }), 1800)
  return true
}

export function removeChip(view: EditorView, key: string): void {
  if (getChip(view, key)) view.dispatch({ effects: chipFx.of({ remove: key }) })
}

/** The chip, if it's still in this editor (null once the note it was in has been swapped out, or the editor closed). */
export function getChip(view: EditorView | undefined, key: string): Chip | null {
  if (!view || !view.dom.isConnected) return null
  return view.state.field(chips, false)?.find((c) => c.key === key) ?? null
}

/** The chip's element on screen, if it's drawn (it isn't when scrolled far out of view). */
export const chipEl = (key: string): HTMLElement | null => document.querySelector<HTMLElement>(`.ilx-chip[data-ilx="${CSS.escape(key)}"]`)

/** For tests: the field and its effect, to drive with an EditorState (no DOM needed). */
export const _test = { chips, chipFx, EditorState }
