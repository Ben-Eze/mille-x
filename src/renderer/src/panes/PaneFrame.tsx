// PH · pane header (same everywhere) + the frame every pane renders in.
import { createContext, useContext, type ReactNode } from 'react'
import { META, type PaneType } from './registry'
import { useStore } from '@/state/store'
import { PRESETS } from '@/state/layout'
import { primaryKey, run, tooltip } from '@/commands/registry'
import { Keys, Menu } from '@/components/ui'

export interface PaneCtx {
  type: PaneType
  width: number
  /** < 720px: standard header buttons fold into ⋯ */
  narrow: boolean
  /** < 480px: pane bodies drop secondary columns */
  tiny: boolean
  /** the toolbar under the header is short (narrow pane, or a cutout takes its right end) */
  tbNarrow: boolean
  inCutout: boolean
  /** space a cutout takes from this pane's top-right (native panes lay out around it) */
  reserve: { w: number; h: number; corner: string } | null
}

export const PaneContext = createContext<PaneCtx>({ type: 'map', width: 1000, narrow: false, tiny: false, tbNarrow: false, inCutout: false, reserve: null })
export const usePaneCtx = (): PaneCtx => useContext(PaneContext)


export function LayoutMenu({ type }: { type: PaneType }): ReactNode {
  const s = useStore.getState
  return (
    <Menu
      align="right"
      width={250}
      trigger={(open) => (
        <button className="btn" title={tooltip('layout.picker')} onClick={open}>
          Layout ▾
        </button>
      )}
    >
      {(close) => {
        const item = (label: string, f: () => void, k?: string): ReactNode => (
          <div key={label} className="menu-item" onClick={() => { f(); close() }}>
            {label}
            <Keys k={k} />
          </div>
        )
        return (
          <>
            <div className="grp">Presets</div>
            {PRESETS.map((p) => item(p.name, () => (p.id === 'cutoutCorner' ? run('layout.cutout') : run(`layout.preset.${p.id}`))))}
            <div className="grp">This pane</div>
            {item('Snap left', () => { s().setActive(type); run('layout.snapLeft') }, primaryKey('layout.snapLeft'))}
            {item('Snap right', () => { s().setActive(type); run('layout.snapRight') }, primaryKey('layout.snapRight'))}
            {item('Maximise', () => { s().setActive(type); run('layout.snapUp') }, primaryKey('layout.snapUp'))}
            {item('Open as cutout', () => s().snapTo(type, 'center'))}
            {item('Send to side column', () => s().sendToSide(type), primaryKey('pane.toSide'))}
            <div className="grp">Saved</div>
            {item('Save layout…', () => run('layout.save'), primaryKey('layout.save'))}
            {item('All presets…', () => run('layout.picker'), primaryKey('layout.picker'))}
          </>
        )
      }}
    </Menu>
  )
}

interface HeaderProps {
  title: ReactNode
  chip?: ReactNode
  /** pane-specific buttons, shown before the standard ones */
  actions?: ReactNode
  /** standard research buttons: Add to map, Cite, Clip → shelf */
  research?: boolean
  /** extra items for the ⋯ menu */
  more?: { label: string; run: () => void; keys?: string }[]
  spec?: string
}

export function PaneHeader({ title, chip, actions, research = true, more = [], spec }: HeaderProps): ReactNode {
  const ctx = usePaneCtx()
  const m = META[ctx.type]
  const s = useStore.getState
  const pinned = useStore((st) => st.layout.pinned.includes(ctx.type))
  const std = [
    { label: 'Add to map', id: 'map.add' },
    { label: 'Cite', id: 'cite.copy' },
    { label: 'Clip → shelf', id: 'clip' }
  ]
  const folded = ctx.narrow && research
  return (
    <div className="ph" data-spec-id={spec ?? 'PH'} style={ctx.reserve && ctx.reserve.corner.startsWith('t') ? undefined : undefined}>
      <div
        className="drag"
        draggable
        title="Drag to a side column or a snap zone"
        onDragStart={(e) => {
          e.dataTransfer.setData('text/millex-pane', ctx.type)
          setTimeout(() => useStore.setState({ dragging: { kind: 'pane', pane: ctx.type } }))
        }}
        onDragEnd={() => useStore.setState({ dragging: null })}
      >
        <span className="sq" style={{ background: m.color }} />
        <span className="pane-key" title={`Alt+${m.key} opens ${m.name} · Alt+Shift+${m.key} opens it beside`}>{m.key}</span>
        <strong>{title}</strong>
        {chip && !ctx.tiny && <span className="chip" style={{ minWidth: 0 }}>{chip}</span>}
      </div>
      <div className="ph-actions">
        {actions}
        {research && !folded && std.map((b) => (
          <button key={b.id} className="btn" title={tooltip(b.id)} onClick={() => run(b.id)}>
            {b.label}
          </button>
        ))}
        {!ctx.inCutout && !ctx.tiny && <LayoutMenu type={ctx.type} />}
        {!ctx.narrow && (
          <button className={`btn${pinned ? ' on' : ''}`} title="Pin: keeps a slot at the top of its side column" onClick={() => s().pin(ctx.type)}>
            Pin
          </button>
        )}
        <Menu
          align="right"
          width={240}
          trigger={(open) => (
            <button className="btn icon" title="More" onClick={open}>
              ⋯
            </button>
          )}
        >
          {(close) => (
            <>
              {folded && std.map((b) => (
                <div key={b.id} className="menu-item" onClick={() => { run(b.id); close() }}>
                  {b.label}
                  <Keys k={primaryKey(b.id)} />
                </div>
              ))}
              {ctx.narrow && <div className="menu-item" onClick={() => { s().pin(ctx.type); close() }}>{pinned ? 'Unpin' : 'Pin'}</div>}
              {ctx.inCutout && (
                <>
                  <div className="menu-item" onClick={() => { run('layout.cutout'); close() }}>Move to next corner<Keys k={primaryKey('layout.cutout')} /></div>
                  <div className="menu-item" onClick={() => { run('layout.popOut'); close() }}>Pop out into a split</div>
                </>
              )}
              {more.map((x) => (
                <div key={x.label} className="menu-item" onClick={() => { x.run(); close() }}>
                  {x.label}
                  <Keys k={x.keys} />
                </div>
              ))}
              <div className="menu-item" onClick={() => { s().sendToSide(ctx.type); close() }}>Send to side column<Keys k={primaryKey('pane.toSide')} /></div>
              <div className="menu-item" onClick={() => { useStore.setState({ devOpen: true, picking: true }); close() }}>Report a problem with this pane…</div>
            </>
          )}
        </Menu>
        <button className="btn icon" title={`Close ${m.name} (it stays in the rail)`} onClick={() => s().closePane(ctx.type)}>
          ×
        </button>
      </div>
    </div>
  )
}

/** Shown inside pane bodies where a later phase plugs in the real thing. */
export function Placeholder({ children, style }: { children: ReactNode; style?: React.CSSProperties }): ReactNode {
  return <div className="placeholder-note" style={style}>{children}</div>
}
