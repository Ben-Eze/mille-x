// Small building blocks for the phone and iPad apps (they don't load the desktop app's store or command registry).
import { useEffect, useState, type ReactNode } from 'react'
import { Icon, type IconName } from '@/components/iconSet'
import { META } from '@/panes/registry'
import { sync, useCmp } from './state'

const P: Record<string, string> = {
  board: 'M3 4h5v16H3zM10 4h5v10h-5zM17 4h4v7h-4z',
  notes: 'M5 3h10l4 4v14H5zM14 3v5h5M8 12h8M8 16h6',
  plus: 'M12 5v14M5 12h14',
  claude: 'M12 3l2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2z',
  library: 'M4 4h4v16H4zM10 4h4v16h-4zM16 5l3.5-1 3 15.5-3.5 1z',
  read: 'M3 5c3-1 6-1 9 1 3-2 6-2 9-1v14c-3-1-6-1-9 1-3-2-6-2-9-1z M12 6v14',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  back: 'M15 5l-7 7 7 7',
  close: 'M6 6l12 12M18 6L6 18',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-5-5',
  star: 'M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6-5.3-3-5.3 3 1.2-6L3.4 9.3l6-.7z',
  side: 'M3 4h18v16H3zM9 4v16',
  pen: 'M4 20l4-1 11-11-3-3L5 16zM14 6l3 3',
  marker: 'M4 20h7M14 4l6 6-8 8H6v-6z',
  eraser: 'M8 20h12M5 15l8-8 6 6-6 6H9z',
  undo: 'M9 7L4 12l5 5M4 12h11a5 5 0 0 1 0 10h-2',
  redo: 'M15 7l5 5-5 5M20 12H9a5 5 0 0 0 0 10h2',
  zoomin: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-5-5M8 11h6M11 8v6',
  zoomout: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-5-5M8 11h6',
  share: 'M12 3v12M7 8l5-5 5 5M5 13v7h14v-7',
  copy: 'M8 8h12v12H8zM4 4h12v4M4 4v12h4',
  link: 'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1',
  send: 'M4 12l16-8-6 16-2-7z',
  check: 'M5 12l5 5 9-10',
  follow: 'M3 12h4l3-7 4 14 3-7h4',
  sync: 'M20 12a8 8 0 0 1-14 5M4 12a8 8 0 0 1 14-5M18 3v4h-4M6 21v-4h4',
  camera: 'M4 8h4l2-3h4l2 3h4v11H4zM12 11a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  mic: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM6 11a6 6 0 0 0 12 0M12 17v4',
  shelf: 'M3 6h18M3 12h18M3 18h18',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
  // D1.7 (the laptop's drawings are used; these are stand-ins)
  tolaptop: 'M3 4h11v7H3zM14 12h7v9h-7zM17 8l-2-2 2-2',
  toipad: 'M3 4h11v7H3zM14 12h7v9h-7zM5 15v2a2 2 0 0 0 2 2h4',
  spring: 'M12 2.5v3l-4.5 1.6 9 2.1-9 2.1 9 2.1-9 2.1 9 2.1L12 18.5v3',
  calendar: 'M4 5h16v15H4zM4 10h16M8 3v4M16 3v4'
}
export type CIcon = keyof typeof P

/** The laptop's icon for each (e): one software, one set of icons. Drawn here only where the laptop has none. */
const LAPTOP: Partial<Record<CIcon, IconName>> = {
  board: 'kanban', notes: 'notepad', library: 'graph', read: 'page', claude: 'claude', plus: 'plus', more: 'more', back: 'back',
  close: 'close', search: 'search', side: 'sidepanel', pen: 'pencil', marker: 'marker', eraser: 'eraser', share: 'export',
  copy: 'copy', send: 'send', follow: 'follow', sync: 'sync', camera: 'capture', shelf: 'shelf', edit: 'pencil',
  tolaptop: 'tolaptop', toipad: 'toipad', spring: 'spring', calendar: 'calendar'
}
/** Pane icons drawn large (the detailed version the laptop's rail uses) at tab and sidebar sizes */
const PANE_ICON = new Set<CIcon>(['board', 'notes', 'library', 'read', 'claude'])

export function I({ n, s = 20, fill }: { n: CIcon; s?: number; fill?: boolean }): ReactNode {
  const lap = fill ? undefined : LAPTOP[n]
  if (lap) return <Icon name={lap} size={s} large={PANE_ICON.has(n) && s >= 20} />
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill={fill ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={P[n]} />
    </svg>
  )
}

/** The laptop's pane (name, colour, icon) for a companion section. */
export type Pane = 'board' | 'notes' | 'library' | 'reader' | 'claude' | 'calendar'
export const paneMeta = (p: Pane): { name: string; color: string; icon: IconName } => {
  const m = META[p]
  return { name: m.name, color: m.color, icon: m.icon }
}

/** Online / queued, tap to sync now. */
export function SyncDot({ text = true }: { text?: boolean }): ReactNode {
  const online = useCmp((s) => s.online)
  const queued = useCmp((s) => s.captures.filter((c) => c.status === 'queued').length + s.inkQueue.length + s.outbox.length + s.uploadsPending)
  return (
    <button className="c-sync" onClick={() => void sync()} title="Sync now">
      <span className="dot" style={{ background: online ? 'var(--green)' : 'var(--faint)' }} />
      {text && (online ? (queued ? `Syncing ${queued}` : 'Laptop') : queued ? `${queued} queued` : 'Laptop away')}
    </button>
  )
}

export function Seg<T extends string>({ options, value, onChange, labels }: { options: readonly T[]; value: T; onChange: (v: T) => void; labels?: Partial<Record<T, ReactNode>> }): ReactNode {
  return (
    <div className="c-seg">
      {options.map((o) => (
        <button key={o} className={o === value ? 'on' : ''} onClick={() => onChange(o)}>
          {labels?.[o] ?? o}
        </button>
      ))}
    </div>
  )
}

export function Check({ on, onChange, children }: { on: boolean; onChange: (v: boolean) => void; children: ReactNode }): ReactNode {
  return (
    <label className="c-check">
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} />
      <span>{children}</span>
    </label>
  )
}

/** A panel over the app: from the bottom on the phone, centred on the iPad. Closes on the backdrop. */
export function Sheet({ title, onClose, children, actions, tall }: { title: ReactNode; onClose: () => void; children: ReactNode; actions?: ReactNode; tall?: boolean }): ReactNode {
  useEffect(() => {
    const k = (e: KeyboardEvent): void => void (e.key === 'Escape' && onClose())
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  }, [onClose])
  return (
    <div className="c-sheet-bg" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`c-sheet${tall ? ' tall' : ''}`}>
        <div className="c-sheet-head">
          <strong className="grow">{title}</strong>
          {actions}
          <button className="c-icon" onClick={onClose} aria-label="Close"><I n="close" /></button>
        </div>
        <div className="c-sheet-body">{children}</div>
      </div>
    </div>
  )
}

/** ⋯ menu: a list of actions in a small sheet. */
export function MoreMenu({ items, onClose }: { items: { label: string; run: () => void; danger?: boolean; hint?: string }[]; onClose: () => void }): ReactNode {
  return (
    <Sheet title="More" onClose={onClose}>
      <div className="c-list">
        {items.map((m) => (
          <button key={m.label} className="c-row" style={{ color: m.danger ? 'var(--bad)' : undefined }} onClick={() => { onClose(); m.run() }}>
            <span className="grow">{m.label}</span>
            {m.hint && <span className="muted" style={{ fontSize: 12 }}>{m.hint}</span>}
          </button>
        ))}
      </div>
    </Sheet>
  )
}

export function Empty({ children }: { children: ReactNode }): ReactNode {
  return <div className="c-empty">{children}</div>
}

/** A view's title bar, shaped like the laptop's pane header: the pane's icon in its colour, the title, a chip, then
 *  actions; back first when there's somewhere to go back to. */
export function Bar({ title, sub, back, right, pane }: { title: ReactNode; sub?: ReactNode; back?: () => void; right?: ReactNode; pane?: Pane }): ReactNode {
  const m = pane ? paneMeta(pane) : null
  return (
    <div className="c-bar safe-top">
      {back && <button className="c-icon" onClick={back} aria-label="Back"><I n="back" /></button>}
      {m && !back && <span className="c-bar-ic" style={{ color: m.color }}><Icon name={m.icon} size={22} large /></span>}
      <div className="c-bar-title">
        <strong>{title}</strong>
        {sub && <span className="muted">{sub}</span>}
      </div>
      {right}
    </div>
  )
}

/** Width of an element (for one layout on the phone and another on the iPad). */
export function useWide(min = 820): [(el: HTMLElement | null) => void, boolean] {
  const [el, setEl] = useState<HTMLElement | null>(null)
  const [wide, setWide] = useState(false)
  useEffect(() => {
    if (!el) return
    const ro = new ResizeObserver(([e]) => setWide(e.contentRect.width >= min))
    ro.observe(el)
    return () => ro.disconnect()
  }, [el, min])
  return [setEl, wide]
}
