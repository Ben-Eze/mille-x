// P10.5 · the slide strip: click to go, drag to reorder, ⚠ on a slide whose live image's file was deleted
// (P10.5.10). Focus here makes Ctrl+C / X / V / D and Delete act on slides (P10.5.4). Memoised: editing a slide only
// redraws its own thumbnail.
import { memo, type ReactNode } from 'react'
import { Icon } from '@/components/iconSet'
import { onCtx, type CtxItem } from '@/components/ContextMenu'
import { SlideView } from './SlideView'

export interface Thumb {
  id: string
  html: string
  warn: boolean
}

export const Thumbs = memo(function Thumbs({
  thumbs, cur, css, onGo, onMove, menu, onAdd, focusRef, scale = 0.092
}: {
  thumbs: Thumb[]
  /** the slides' scale (smaller when the tray shares the column's room) */
  scale?: number
  cur: number
  css: string
  onGo: (i: number) => void
  onMove: (from: number, to: number) => void
  menu: (i: number) => CtxItem[]
  onAdd: () => void
  focusRef: (el: HTMLDivElement | null) => void
}): ReactNode {
  return (
    <div className="deck-thumbs" tabIndex={0} ref={focusRef} data-spec-id="P10.5">
      {thumbs.map((t, i) => (
        <div
          key={t.id}
          className={`deck-thumb${i === cur ? ' on' : ''}`}
          onClick={() => onGo(i)}
          onContextMenu={(e) => {
            onGo(i)
            onCtx(() => menu(i), 'P10.5.4')(e)
          }}
          draggable
          onDragStart={(e) => e.dataTransfer.setData('text/mx-slide', String(i))}
          onDragOver={(e) => e.dataTransfer.types.includes('text/mx-slide') && e.preventDefault()}
          onDrop={(e) => {
            const from = Number(e.dataTransfer.getData('text/mx-slide'))
            if (!Number.isNaN(from)) onMove(from, i)
          }}
        >
          <span className="deck-num">{i + 1}</span>
          {t.warn && (
            <span className="deck-thumb-warn" title="A live image's file was deleted: showing its last good copy" data-spec-id="P10.5.10">
              <Icon name="warn" size={12} />
            </span>
          )}
          <SlideView html={t.html} css={css} scale={scale} />
        </div>
      ))}
      <button className="btn sm ghost deck-add-slide" onClick={onAdd} title="New slide (Ctrl+M)">
        <Icon name="plus" size={14} />
      </button>
    </div>
  )
})
