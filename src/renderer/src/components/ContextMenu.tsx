// D32 · Right-click menus: one small menu at the pointer, for tickets, calendar events, papers and notes. Only what
// matters there (copy, delete, and the odd extra); deleting always says so, with a link to Recently deleted
// (state/trash.ts). Mounted once in the app; anything opens it with onCtx / openCtxMenu.
import { useEffect, useRef, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import { create } from 'zustand'
import { Icon, type IconName } from './iconSet'

export interface CtxItem {
  icon: IconName
  label: string
  run: () => void
  /** delete and the like: red */
  danger?: boolean
  /** a key or a gesture that does the same, shown faintly on the right */
  hint?: string
}

interface At {
  x: number
  y: number
  items: CtxItem[]
  spec?: string
}

export const useCtxMenu = create<{ at: At | null }>(() => ({ at: null }))

export const openCtxMenu = (x: number, y: number, items: CtxItem[], spec?: string): void => useCtxMenu.setState({ at: items.length ? { x, y, items, spec } : null })

/** An onContextMenu handler: the items are worked out when it opens. */
export const onCtx =
  (items: () => CtxItem[], spec?: string) =>
  (e: ReactMouseEvent): void => {
    e.preventDefault()
    e.stopPropagation()
    openCtxMenu(e.clientX, e.clientY, items(), spec)
  }

export function CtxMenu(): ReactNode {
  const at = useCtxMenu((s) => s.at)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!at) return
    const close = (): void => useCtxMenu.setState({ at: null })
    const off = (e: MouseEvent): void => void (!box.current?.contains(e.target as Node) && close())
    const key = (e: KeyboardEvent): void => void (e.key === 'Escape' && close())
    window.addEventListener('mousedown', off, true)
    window.addEventListener('keydown', key, true)
    window.addEventListener('wheel', close, { capture: true, passive: true })
    window.addEventListener('blur', close)
    return () => {
      window.removeEventListener('mousedown', off, true)
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('wheel', close, true)
      window.removeEventListener('blur', close)
    }
  }, [at])
  if (!at) return null
  const h = at.items.length * 31 + 12
  return (
    <div
      ref={box}
      className="popover fadein note-ctx ctx-menu"
      data-spec-id={at.spec ?? 'D32'}
      style={{ position: 'fixed', zIndex: 96, left: Math.max(4, Math.min(at.x, window.innerWidth - 210)), top: Math.max(4, Math.min(at.y, window.innerHeight - h - 4)), minWidth: 170 }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {at.items.map((it) => (
        <div
          key={it.label}
          className={`menu-item row-flex${it.danger ? ' danger' : ''}`}
          style={{ gap: 8 }}
          onClick={() => {
            useCtxMenu.setState({ at: null })
            it.run()
          }}
        >
          <Icon name={it.icon} size={14} />
          {it.label}
          {it.hint && <span className="ctx-hint">{it.hint}</span>}
        </div>
      ))}
    </div>
  )
}
