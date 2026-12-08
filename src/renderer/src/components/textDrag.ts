// Drag selected text, in Notes and in every text box: press on the selection and drag it somewhere else (another
// spot, another box, a note). On macOS a selection only drags after the button has been held for a moment (Chromium's
// text-drag delay), so a quick press-and-drag just started a new selection; here a press on the selection makes
// the box draggable for that press, which has no delay. Notes (CodeMirror) then move or copy it themselves; a plain
// text box moves it: dropped in the same box or another one, it goes where it's dropped and leaves where it was.
import { EditorView } from '@codemirror/view'

const TEXT_INPUTS = new Set(['text', 'search', 'url', 'email', 'tel', ''])
type Field = HTMLTextAreaElement | HTMLInputElement

const isField = (el: Element | null): el is Field =>
  el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && TEXT_INPUTS.has(el.getAttribute('type') ?? ''))

const inRects = (rects: ArrayLike<DOMRect>, x: number, y: number): boolean => {
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i]
    if (x >= r.left - 1 && x <= r.right + 1 && y >= r.top - 1 && y <= r.bottom + 1) return true
  }
  return false
}

/** Where the selected text of a text box is on screen: a copy of the box, laid out the same, measures it. */
function fieldSelectionRects(el: Field): DOMRect[] {
  const cs = getComputedStyle(el)
  const box = el.getBoundingClientRect()
  const m = document.createElement('div')
  const props = ['boxSizing', 'width', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth', 'borderStyle', 'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'letterSpacing', 'lineHeight', 'textTransform', 'textIndent', 'tabSize', 'wordSpacing'] as const
  for (const p of props) m.style[p] = cs[p]
  Object.assign(m.style, { position: 'fixed', left: `${box.left}px`, top: `${box.top}px`, visibility: 'hidden', overflow: 'hidden', pointerEvents: 'none', whiteSpace: el instanceof HTMLTextAreaElement ? 'pre-wrap' : 'pre', overflowWrap: 'break-word', height: `${box.height}px`, borderColor: 'transparent' })
  const v = el.value
  const s = el.selectionStart ?? 0
  const e = el.selectionEnd ?? 0
  m.append(document.createTextNode(v.slice(0, s)))
  const span = document.createElement('span')
  span.textContent = v.slice(s, e)
  m.append(span, document.createTextNode(v.slice(e) || ' '))
  document.body.append(m)
  const dx = -el.scrollLeft
  const dy = -el.scrollTop
  const rects = [...span.getClientRects()].map((r) => new DOMRect(r.left + dx, r.top + dy, r.width, r.height))
  m.remove()
  return rects
}

/** A small picture of the text being dragged (the box itself would be a picture of the whole box). */
function dragImage(e: DragEvent, text: string): void {
  if (!e.dataTransfer) return
  const g = document.createElement('div')
  g.className = 'text-drag-ghost'
  g.textContent = text.length > 80 ? `${text.slice(0, 80)}…` : text
  document.body.append(g)
  e.dataTransfer.setDragImage(g, -8, -8)
  setTimeout(() => g.remove(), 0)
}

/** Put the text box's new value in so React (and anything listening) sees it, as typing would. */
function setFieldText(el: Field, from: number, to: number): void {
  el.setRangeText('', from, to, 'end')
  el.dispatchEvent(new Event('input', { bubbles: true }))
}

export function installTextDrag(): () => void {
  const onDown = (e: MouseEvent): void => {
    if (e.button !== 0 || e.detail > 1 || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return
    const t = e.target as HTMLElement | null
    if (!t?.closest) return

    // Notes and other CodeMirror editors: the selection, not a card or chip in it
    const content = t.closest<HTMLElement>('.cm-content')
    if (content) {
      if (t.closest('[contenteditable="false"], .sc-wrap, .tc-wrap, .nc-wrap, .cm-widgetBuffer')) return
      const view = EditorView.findFromDOM(content)
      const sel = window.getSelection()
      if (!view || view.state.selection.main.empty || !sel?.rangeCount || !inRects(sel.getRangeAt(0).getClientRects(), e.clientX, e.clientY)) return
      const text = view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to)
      content.draggable = true
      const start = (d: DragEvent): void => dragImage(d, text) // CodeMirror sets the data and moves the text
      const done = (): void => {
        content.draggable = false
        content.removeEventListener('dragstart', start)
        window.removeEventListener('mouseup', done, true)
        window.removeEventListener('dragend', done, true)
      }
      content.addEventListener('dragstart', start)
      window.addEventListener('mouseup', done, true)
      window.addEventListener('dragend', done, true)
      return
    }

    // A text box
    if (!isField(t) || t.readOnly || t.disabled) return
    const s = t.selectionStart ?? 0
    const end = t.selectionEnd ?? 0
    if (s === end || !inRects(fieldSelectionRects(t), e.clientX, e.clientY)) return
    const before = t.value
    const text = before.slice(s, end)
    const box: HTMLElement = t
    t.draggable = true
    const start = (d: DragEvent): void => {
      if (!d.dataTransfer) return
      d.dataTransfer.setData('text/plain', text)
      d.dataTransfer.effectAllowed = 'copyMove'
      dragImage(d, text)
    }
    const ended = (d: DragEvent): void => {
      done()
      if (d.dataTransfer?.dropEffect !== 'move' && d.dataTransfer?.dropEffect !== 'copy') return
      // dropped into this box: find where it went in, and take it out of where it was
      const now = t.value
      if (now === before) return
      if (now.length === before.length + text.length) {
        let i = 0
        while (i < before.length && now[i] === before[i]) i++
        if (i <= s) setFieldText(t, s + text.length, end + text.length)
        else setFieldText(t, s, end)
      }
    }
    const endedElsewhere = (d: DragEvent): void => {
      // dropped into another box or a note: moved there, so it leaves this one
      if (t.value === before && d.dataTransfer?.dropEffect === 'move') setFieldText(t, s, end)
    }
    const done = (): void => {
      t.draggable = false
      box.removeEventListener('dragstart', start)
      box.removeEventListener('dragend', onEnd)
      window.removeEventListener('mouseup', done, true)
    }
    const onEnd = (d: DragEvent): void => {
      if (t.value !== before) ended(d)
      else {
        done()
        endedElsewhere(d)
      }
    }
    box.addEventListener('dragstart', start)
    box.addEventListener('dragend', onEnd)
    window.addEventListener('mouseup', done, true)
  }
  document.addEventListener('mousedown', onDown, true)
  return () => document.removeEventListener('mousedown', onDown, true)
}
