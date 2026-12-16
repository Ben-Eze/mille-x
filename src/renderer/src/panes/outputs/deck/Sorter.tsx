// P10.5.11 · the slide sorter: every slide in a grid, under its section's name. Click selects (Shift: a range, Ctrl:
// one more), drag moves the selected slides, double-click (or Enter) opens one. The deck's keys act on the selection
// (Delete, Ctrl+D, Ctrl+C / X / V, hide, arrows); Esc goes back to the slide.
import { memo, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Icon } from '@/components/iconSet'
import { onCtx, type CtxItem } from '@/components/ContextMenu'
import { SlideView } from './SlideView'
import type { Thumb } from './Thumbs'

export const SORT_W = 236

export const Sorter = memo(function Sorter({
  thumbs, css, sel, onSel, onOpen, onMove, menu, onCols, focusRef
}: {
  thumbs: Thumb[]
  css: string
  sel: string[]
  onSel: (ids: string[], anchor?: string) => void
  onOpen: (i: number) => void
  onMove: (ids: string[], before: number) => void
  menu: (i: number) => CtxItem[]
  /** how many slides a row holds (arrows up / down move by a row) */
  onCols: (n: number) => void
  focusRef: (el: HTMLDivElement | null) => void
}): ReactNode {
  const box = useRef<HTMLDivElement | null>(null)
  const [drop, setDrop] = useState<number | null>(null)
  const anchor = useRef<string | null>(null)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(() => onCols(Math.max(1, Math.floor((el.clientWidth - 24) / (SORT_W + 18)))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [onCols])
  const click = (e: React.MouseEvent, t: Thumb, i: number): void => {
    if (e.shiftKey && anchor.current) {
      const a = thumbs.findIndex((x) => x.id === anchor.current)
      const [lo, hi] = a < i ? [a, i] : [i, a]
      return onSel(thumbs.slice(lo, hi + 1).map((x) => x.id), anchor.current)
    }
    anchor.current = t.id
    if (e.ctrlKey || e.metaKey) return onSel(sel.includes(t.id) ? sel.filter((x) => x !== t.id) : [...sel, t.id], t.id)
    onSel([t.id], t.id)
  }
  const scale = SORT_W / 1920
  return (
    <div
      className="deck-sorter"
      tabIndex={0}
      data-spec-id="P10.5.11"
      ref={(el) => {
        box.current = el
        focusRef(el)
      }}
      onClick={(e) => e.target === e.currentTarget && onSel([])}
    >
      {thumbs.map((t, i) => (
        <div key={t.id} className="deck-sort-cell" style={t.section != null ? { gridColumnStart: 1 } : undefined}>
          {t.section != null && <div className="deck-sort-sec"><Icon name="section" size={13} /> {t.section || 'Section'}</div>}
          <div
            className={`deck-sort-slide${sel.includes(t.id) ? ' on' : ''}${t.hidden ? ' hid' : ''}${drop === i ? ' drop-l' : drop === i + 1 ? ' drop-r' : ''}`}
            onClick={(e) => click(e, t, i)}
            onDoubleClick={() => onOpen(i)}
            onContextMenu={(e) => {
              if (!sel.includes(t.id)) onSel([t.id], t.id)
              onCtx(() => menu(i), 'P10.5.11')(e)
            }}
            draggable
            onDragStart={(e) => {
              const ids = sel.includes(t.id) ? sel : [t.id]
              if (!sel.includes(t.id)) onSel([t.id], t.id)
              e.dataTransfer.setData('text/mx-slides', JSON.stringify(ids))
            }}
            onDragOver={(e) => {
              if (!e.dataTransfer.types.includes('text/mx-slides')) return
              e.preventDefault()
              const r = e.currentTarget.getBoundingClientRect()
              setDrop(e.clientX > r.left + r.width / 2 ? i + 1 : i)
            }}
            onDragLeave={() => setDrop(null)}
            onDrop={(e) => {
              const ids = JSON.parse(e.dataTransfer.getData('text/mx-slides') || '[]') as string[]
              const r = e.currentTarget.getBoundingClientRect()
              setDrop(null)
              if (ids.length) onMove(ids, e.clientX > r.left + r.width / 2 ? i + 1 : i)
            }}
          >
            <SlideView html={t.html} css={css} scale={scale} />
            <span className="deck-sort-num">{i + 1}</span>
            {t.hidden && <span className="deck-sort-hid" title="Hidden: skipped when presenting"><Icon name="eyeOff" size={13} /></span>}
          </div>
        </div>
      ))}
    </div>
  )
})
