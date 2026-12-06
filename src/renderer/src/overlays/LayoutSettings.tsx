// T.6 · Settings › Layout: the rail's order and which panes it shows (state/rail.ts), with the rail as it will look
// beside the list, and the side columns. Keys follow the order: the first shown pane is Alt+0, then 1 … 9, then -.
// Drag a row (or Alt+↑ / Alt+↓ on it) to move it; the eye hides or shows it (Space on a row).
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { PaneType } from '@/panes/registry'
import { META } from '@/panes/registry'
import { useStore } from '@/state/store'
import { RAIL_KEYS, isDefaultRail, resetRail, setRail, useRail, type RailPrefs } from '@/state/rail'
import { Seg } from '@/components/ui'
import { Icon } from '@/components/icons'

export function LayoutSettings(): ReactNode {
  const saved = useRail()
  // while dragging, the order lives here and is saved on drop (so the keys aren't re-registered on every hover)
  const [draft, setDraft] = useState<PaneType[] | null>(null)
  const [drag, setDrag] = useState<PaneType | null>(null)
  const [moved, setMoved] = useState<PaneType | null>(null)
  const rows = useRef<HTMLDivElement>(null)
  const sideMode = useStore((s) => s.sideMode)
  const setSideMode = useStore((s) => s.setSideMode)
  const order = draft ?? saved.order
  const view: RailPrefs = { order, hidden: saved.hidden }
  const shown = order.filter((t) => !saved.hidden.includes(t))
  const keyOf = (t: PaneType): string => RAIL_KEYS[shown.indexOf(t)] ?? ''

  useEffect(() => {
    if (!moved) return
    const t = setTimeout(() => setMoved(null), 700)
    return () => clearTimeout(t)
  }, [moved])

  const move = (t: PaneType, by: number): void => {
    const i = order.indexOf(t)
    const j = Math.max(0, Math.min(order.length - 1, i + by))
    if (i === j) return
    const next = [...order]
    next.splice(j, 0, ...next.splice(i, 1))
    setRail({ order: next })
    setMoved(t)
    requestAnimationFrame(() => rows.current?.querySelector<HTMLElement>(`[data-pane="${t}"]`)?.focus())
  }
  const toggle = (t: PaneType): void => setRail({ hidden: saved.hidden.includes(t) ? saved.hidden.filter((x) => x !== t) : [...saved.hidden, t] })

  return (
    <div className="lay-set" data-spec-id="T.6">
      <div className="lay-main">
        <div className="lay-head">
          <span className="label">Rail</span>
          <span className="muted" style={{ fontSize: 12 }}>drag to reorder · the keys follow</span>
          {!isDefaultRail(view) && (
            <button className="btn sm ghost" style={{ marginLeft: 'auto' }} title="Back to the default order, all shown" onClick={() => { setDraft(null); resetRail() }}>
              <Icon name="reload" size={13} /> Reset
            </button>
          )}
        </div>
        <div className="lay-rows" ref={rows} onDragOver={(e) => drag && e.preventDefault()}>
          {order.map((t) => {
            const m = META[t]
            const off = saved.hidden.includes(t)
            const k = keyOf(t)
            return (
              <div
                key={t}
                data-pane={t}
                tabIndex={0}
                className={`lay-row${off ? ' off' : ''}${drag === t ? ' dragging' : ''}${moved === t ? ' moved' : ''}`}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = 'move'
                  e.dataTransfer.setData('text/plain', t)
                  setDrag(t)
                  setDraft(saved.order)
                }}
                onDragEnter={() => {
                  if (!drag || drag === t) return
                  const next = [...order]
                  next.splice(next.indexOf(t), 0, ...next.splice(next.indexOf(drag), 1))
                  setDraft(next)
                }}
                onDragEnd={() => {
                  if (draft) setRail({ order: draft })
                  if (drag) setMoved(drag)
                  setDraft(null)
                  setDrag(null)
                }}
                onKeyDown={(e) => {
                  if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
                    e.preventDefault()
                    move(t, e.key === 'ArrowUp' ? -1 : 1)
                  } else if (e.key === ' ') {
                    e.preventDefault()
                    toggle(t)
                  } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                    e.preventDefault()
                    const el = e.currentTarget[e.key === 'ArrowUp' ? 'previousElementSibling' : 'nextElementSibling'] as HTMLElement | null
                    el?.focus()
                  }
                }}
              >
                <span className="lay-grip"><Icon name="grip" size={14} /></span>
                <kbd className="lay-key" title={k ? `Alt+${k} opens it · Alt+Shift+${k} beside` : 'Hidden: no key (the palette still opens it)'}>{k || '·'}</kbd>
                <span className="lay-ic" style={{ color: m.color }}><Icon name={m.icon} size={18} /></span>
                <span className="lay-name">{m.name}</span>
                <span className="lay-move">
                  <button className="btn icon sm ghost" tabIndex={-1} title="Move up (Alt+↑)" onClick={() => move(t, -1)}><Icon name="up" size={13} /></button>
                  <button className="btn icon sm ghost" tabIndex={-1} title="Move down (Alt+↓)" onClick={() => move(t, 1)}><Icon name="down" size={13} /></button>
                </span>
                <button className={`btn icon sm ghost lay-eye${off ? ' off' : ''}`} tabIndex={-1} title={off ? 'Hidden · show it in the rail (Space)' : 'Shown · hide it from the rail and side columns (Space)'} aria-label={off ? `Show ${m.name}` : `Hide ${m.name}`} onClick={() => toggle(t)}>
                  <Icon name={off ? 'eyeOff' : 'eye'} size={15} />
                </button>
              </div>
            )
          })}
        </div>
        <div className="lay-head" style={{ marginTop: 14 }}>
          <span className="label">Side columns</span>
          <span className="muted" style={{ fontSize: 12 }}>auto: live previews ≥1600px, chips below</span>
        </div>
        <Seg options={['auto', 'full', 'chips', 'strip', 'hidden'] as const} value={sideMode} onChange={setSideMode} />
      </div>
      {/* the rail as it will look (also what holding Alt shows in focus mode) */}
      <div className="lay-preview" aria-hidden="true">
        {shown.map((t) => (
          <div key={t} className={`lay-pv${moved === t ? ' moved' : ''}${drag === t ? ' dragging' : ''}`} title={META[t].name}>
            <span className="lay-pv-key">{keyOf(t)}</span>
            <span style={{ color: META[t].color, display: 'grid' }}><Icon name={META[t].icon} size={18} /></span>
          </div>
        ))}
      </div>
    </div>
  )
}
