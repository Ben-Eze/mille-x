// P10.5 · the slide strip: click to go, drag to reorder, ⚠ on a slide whose live image's file was deleted
// (P10.5.10). Focus here makes Ctrl+C / X / V / D and Delete act on slides (P10.5.4). Memoised: editing a slide only
// redraws its own thumbnail.
import { Fragment, memo, type ReactNode } from 'react'
import { Icon } from '@/components/iconSet'
import { onCtx, type CtxItem } from '@/components/ContextMenu'
import { SlideView } from './SlideView'

export interface Thumb {
  id: string
  html: string
  warn: boolean
  /** P10.5.11 · skipped when presenting */
  hidden?: boolean
  /** P10.5.11 · a section starts at this slide: its name */
  section?: string | null
}

export const Thumbs = memo(function Thumbs({
  thumbs, cur, css, onGo, onMove, menu, onAdd, focusRef, scale = 0.092, secEdit, onSection, onSecEdit
}: {
  /** P10.5.11 · the slide whose section is being named, and naming / removing (null) one */
  secEdit?: string | null
  onSection?: (i: number, label: string | null) => void
  onSecEdit?: (id: string | null) => void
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
        <Fragment key={t.id}>
        {t.section != null && (
          <div
            className="deck-sec"
            data-spec-id="P10.5.11"
            title="Section: double-click to rename, right-click to remove"
            onDoubleClick={() => onSecEdit?.(t.id)}
            onContextMenu={onCtx(() => [
              { icon: 'pencil', label: 'Rename section', run: () => onSecEdit?.(t.id) },
              { icon: 'bin', label: 'Remove section', run: () => onSection?.(i, null) }
            ], 'P10.5.11')}
          >
            {secEdit === t.id ? (
              <input
                className="fld"
                autoFocus
                defaultValue={t.section}
                aria-label="Section name"
                onFocus={(e) => e.currentTarget.select()}
                onKeyDown={(e) => {
                  e.stopPropagation()
                  if (e.key === 'Enter') onSection?.(i, e.currentTarget.value)
                  if (e.key === 'Escape') onSecEdit?.(null)
                }}
                onBlur={(e) => onSection?.(i, e.currentTarget.value)}
              />
            ) : (
              <span>{t.section || 'Section'}</span>
            )}
          </div>
        )}
        <div
          className={`deck-thumb${i === cur ? ' on' : ''}${t.hidden ? ' hid' : ''}`}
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
          {t.hidden && (
            <span className="deck-thumb-hid" title="Hidden: skipped when presenting" data-spec-id="P10.5.11">
              <Icon name="eyeOff" size={12} />
            </span>
          )}
          <SlideView html={t.html} css={css} scale={scale} />
        </div>
        </Fragment>
      ))}
      <button className="btn sm ghost deck-add-slide" onClick={onAdd} title="New slide (Ctrl+M)">
        <Icon name="plus" size={14} />
      </button>
    </div>
  )
})
