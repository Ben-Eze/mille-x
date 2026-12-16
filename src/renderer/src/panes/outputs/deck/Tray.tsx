// P10.8 · The deck's tray: what was gathered for it with Add to deck ▸, newest last, each with its note. Drag a row
// onto the slide (dropped where released; its note goes into the slide's speaker notes), ▸ makes a slide of it, ×
// removes it (Ctrl+Z puts it back). Used ones stay, faded, until removed or Clear used.
import { useEffect, useState, type ReactNode } from 'react'
import { api } from '@/state/data'
import { openFrom } from '@/state/tray'
import { trayLabel, type TrayItem } from '@shared/tray'
import { Icon, type IconName } from '@/components/iconSet'

export const TRAY_DRAG = 'text/millex-tray'

const KIND_ICON: Record<TrayItem['kind'], IconName> = { image: 'image', table: 'table', csv: 'table', text: 'textbox', quote: 'quote', ticket: 'toTicket' }

const ago = (iso: string): string => {
  const m = (Date.now() - Date.parse(iso)) / 60000
  if (m < 60) return `${Math.max(1, Math.round(m))} min`
  if (m < 60 * 24) return `${Math.round(m / 60)} h`
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

/** The tray's items, kept up to date (tray:changed), and how many there are (for the toolbar's badge). */
export function useTray(name: string): TrayItem[] {
  const [items, setItems] = useState<TrayItem[]>([])
  useEffect(() => {
    let live = true
    const load = (): void => void api<TrayItem[]>('tray:list', name).then((x) => live && setItems(x))
    load()
    const off = window.millex?.on<string>('tray:changed', (d) => d === name && load())
    return () => {
      live = false
      off?.()
    }
  }, [name])
  return items
}

/** The picture a row shows: the image itself (live or the tray's copy), else the kind's icon. */
function thumbUrl(name: string, origin: string, it: TrayItem): string | null {
  if (it.kind !== 'image' || !it.src) return null
  if ('live' in it.src) {
    const [k, ...rest] = it.src.live.split(':')
    return `${origin}/@live/${k}/${rest.join(':').split('/').map(encodeURIComponent).join('/')}`
  }
  return `${origin}/d/${encodeURIComponent(name)}/${it.src.file}`
}

export function Tray({ name, origin, items, onMakeSlide, onRemove, onClearUsed }: {
  name: string
  origin: string
  items: TrayItem[]
  onMakeSlide: (it: TrayItem) => void
  onRemove: (it: TrayItem) => void
  onClearUsed: () => void
}): ReactNode {
  const used = items.filter((x) => x.used).length
  return (
    <div className="deck-tray" data-spec-id="P10.8">
      <div className="deck-tray-head">
        <Icon name="tray" size={14} />
        <span className="grow" />
        {used > 0 && (
          <button className="btn ghost sm" title={`Clear used: take the ${used} item${used > 1 ? 's' : ''} already on slides out of the tray`} onClick={onClearUsed}>
            <Icon name="bin" size={13} /> {used}
          </button>
        )}
      </div>
      <div className="deck-tray-list">
        {items.length === 0 && (
          <div className="deck-tray-empty" title="Right-click a picture, table, text, passage or ticket anywhere › Add to deck… (leader o a)">
            <Icon name="tray" size={22} />
          </div>
        )}
        {items.map((it) => {
          const url = thumbUrl(name, origin, it)
          return (
            <div
              key={it.id}
              className={`deck-tray-row${it.used ? ' used' : ''}`}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData(TRAY_DRAG, it.id)
                e.dataTransfer.effectAllowed = 'copy'
              }}
              title={`${it.note ? it.note + '\n' : ''}Drag onto the slide · ▸ makes a slide of it`}
            >
              <div className="deck-tray-thumb">{url ? <img src={url} alt="" draggable={false} /> : <Icon name={KIND_ICON[it.kind]} size={18} />}</div>
              <div className="deck-tray-text">
                <div className={it.note ? 'deck-tray-note' : 'deck-tray-label'}>{trayLabel(it)}</div>
                <div className="deck-tray-meta">
                  {it.from && (
                    <span className={it.from.open ? 'deck-tray-from' : ''} onClick={() => it.from?.open && openFrom(it.from.open)} title={it.from.open ? 'Go there' : undefined}>
                      {it.from.label}
                    </span>
                  )}
                  <span>{ago(it.added)}</span>
                </div>
              </div>
              <div className="deck-tray-acts">
                <button className="btn ghost sm" title="Make a slide of it (after this one)" onClick={() => onMakeSlide(it)}>
                  <Icon name="slide" size={13} />
                </button>
                <button className="btn ghost sm" title="Remove from the tray (Ctrl+Z puts it back)" onClick={() => onRemove(it)}>
                  <Icon name="close" size={12} />
                </button>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
