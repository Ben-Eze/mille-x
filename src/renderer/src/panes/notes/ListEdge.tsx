// P5.1 · The notes list's corner button and its edge.
// The button sits in the pane's top-left corner whether the list is shown or not (faint until you point at it), so it
// never jumps. The edge on the list's right side drags to make the list wider or narrower; dragged thinner than
// HIDE_BELOW it hides. With the list hidden, the same edge waits at the pane's left side: drag it out to show the list.
import { useRef, useState, type ReactNode, type RefObject } from 'react'
import { tooltip } from '@/commands/registry'

export const LIST_DEFAULT = 210
const LIST_MIN = 160
const LIST_MAX = 560
/** let go thinner than this: the list hides */
export const HIDE_BELOW = 120

export const listWidth = (w: number | undefined, room: number): number => Math.max(LIST_MIN, Math.min(w ?? LIST_DEFAULT, LIST_MAX, Math.max(LIST_MIN, room * 0.5)))

/** The list's width while its edge is being dragged (null: not dragging), and the edge and button to draw. */
export function useListEdge(o: { shown: boolean; width: number; room: number; body: RefObject<HTMLElement | null>; set: (p: { list?: boolean; listW?: number }) => void }): { dragW: number | null; edge: ReactNode; corner: ReactNode } {
  const [dragW, setDragW] = useState<number | null>(null)
  const grab = useRef(0)
  const left = (): number => o.body.current?.getBoundingClientRect().left ?? 0
  const at = dragW ?? (o.shown ? o.width : 0)
  const edge = (
    <div
      className={`notes-edge${o.shown ? '' : ' closed'}${dragW !== null ? ' dragging' : ''}`}
      data-spec-id="P5.1"
      title={o.shown ? 'Drag to resize the notes list (thinner hides it)' : 'Drag to show the notes list'}
      style={{ left: at - 3 }}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.preventDefault()
        ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
        grab.current = e.clientX - left() - at
        setDragW(at)
      }}
      onPointerMove={(e) => {
        if (dragW === null) return
        setDragW(Math.max(0, Math.min(e.clientX - left() - grab.current, LIST_MAX, o.room * 0.6)))
      }}
      onPointerUp={() => {
        if (dragW === null) return
        if (dragW < HIDE_BELOW) o.set({ list: false })
        else o.set({ list: true, listW: listWidth(dragW, o.room) })
        setDragW(null)
      }}
      onPointerCancel={() => setDragW(null)}
      onDoubleClick={() => o.shown && o.set({ listW: LIST_DEFAULT })}
    />
  )
  const corner = (
    <button className={`btn sm ghost notes-corner${o.shown ? ' on' : ''}`} data-spec-id="P5.1" title={tooltip('notes.list')} onClick={() => o.set({ list: !o.shown })}>
      ☰
    </button>
  )
  return { dragW, edge, corner }
}
