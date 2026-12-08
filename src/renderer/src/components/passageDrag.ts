// P5.11 · Drag a passage from a paper in the Reader into a note: press on the selected text and drag it onto a note;
// it goes in as its reference card (the quote with its citation), as a paste would. A line shows where it will go;
// Esc cancels; a press that doesn't move is a click as before (the selection goes). Done by hand rather than as a
// native drag so it works the same everywhere (embedded pages aren't drop targets).
import { EditorView } from '@codemirror/view'
import { quoteMarkdown } from '@shared/quote'
import { itemById, useData } from '@/state/data'
import { sourceOf } from '@/state/clips'
import { dropLineAt, dropLines } from './notesLive'

/** The selected passage, if the press at (x, y) is on it and it's text of a paper in the Reader. */
function passageUnder(e: MouseEvent): { md: string; text: string } | null {
  const sel = window.getSelection()
  if (!sel || sel.isCollapsed || !sel.rangeCount) return null
  const t = e.target as HTMLElement | null
  if (!t?.closest?.('.textLayer')) return null
  const on = [...sel.getRangeAt(0).getClientRects()].some((r) => e.clientX >= r.left - 1 && e.clientX <= r.right + 1 && e.clientY >= r.top - 1 && e.clientY <= r.bottom + 1)
  if (!on) return null
  const text = sel.toString()
  const src = sourceOf(sel.anchorNode)
  const key = src.item ? itemById(src.item)?.key : undefined
  if (!key || !text.trim() || text.length > 20_000 || !useData.getState().research.quotePaste) return null
  return { md: quoteMarkdown(text, key, src.page), text }
}

function noteAt(x: number, y: number): EditorView | null {
  const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('.cm-editor')
  const view = el ? EditorView.findFromDOM(el) : null
  return view && view.dom.closest('[data-pane-id]') && view.contentDOM.contentEditable === 'true' ? view : null
}

export function installPassageDrag(): () => void {
  const onDown = (e: MouseEvent): void => {
    if (e.button !== 0 || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || e.detail > 1) return
    const p = passageUnder(e)
    if (!p) return
    // keep the selection (a press would start a new one) and keep the Reader's own press handling out of it
    e.preventDefault()
    e.stopPropagation()
    let ghost: HTMLElement | null = null
    let mark: HTMLElement | null = null
    let target: { view: EditorView; at: number } | null = null
    const place = (x: number, y: number): void => {
      ghost!.style.left = `${x + 12}px`
      ghost!.style.top = `${y + 12}px`
      target = null
      mark!.style.display = 'none'
      const view = noteAt(x, y)
      const at = view?.posAtCoords({ x, y })
      if (!view || at == null) return
      target = { view, at }
      const line = dropLineAt(view, at)
      const c = view.coordsAtPos(line.text.trim() ? line.to : line.from)
      const cr = view.contentDOM.getBoundingClientRect()
      if (c) Object.assign(mark!.style, { display: 'block', left: `${cr.left + 8}px`, top: `${(line.text.trim() ? c.bottom : c.top) - 2}px`, width: `${Math.min(cr.width, 820) - 16}px`, height: '4px' })
    }
    const begin = (): void => {
      ghost = document.createElement('div')
      ghost.className = 'tc-ghost passage'
      ghost.textContent = p.text.length > 180 ? `${p.text.slice(0, 180)}…` : p.text
      mark = document.createElement('div')
      mark.className = 'millex-img-drop'
      document.body.append(ghost, mark)
      document.body.classList.add('tc-dragging')
    }
    const move = (m: MouseEvent): void => {
      if (!ghost) {
        if (Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) < 5) return
        begin()
      }
      place(m.clientX, m.clientY)
    }
    const end = (u: MouseEvent | null): void => {
      window.removeEventListener('mousemove', move, true)
      window.removeEventListener('mouseup', up, true)
      window.removeEventListener('keydown', key, true)
      if (!ghost) {
        // never moved: a click in the selection, which clears it, as a click does
        if (u) window.getSelection()?.removeAllRanges()
        return
      }
      ghost.remove()
      mark!.remove()
      document.body.classList.remove('tc-dragging')
      const t = target as { view: EditorView; at: number } | null
      if (u && t) dropLines(t.view, t.at, p.md)
    }
    const up = (u: MouseEvent): void => {
      if (ghost) u.stopPropagation() // not a click in the Reader
      end(u)
    }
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
  document.addEventListener('mousedown', onDown, true)
  return () => document.removeEventListener('mousedown', onDown, true)
}
