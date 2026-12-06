// PH · pane header (same everywhere) + the frame every pane renders in.
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { META, canCopy, copyNo, type PaneId, type PaneType } from './registry'
import { DEFAULT_PANES, useStore, type PaneStates } from '@/state/store'
import { afterPaneDrag, isWorkspace, returnToMain, undock, WORKSPACE } from '@/state/windows'
import { api } from '@/state/data'
import { PRESETS } from '@/state/layout'
import { primaryKey, run, tooltip } from '@/commands/registry'
import { Keys, Menu } from '@/components/ui'
import { Icon, IconText, type IconName } from '@/components/icons'

export interface PaneCtx {
  /** this copy ('reader', 'reader#2'); ST.5 */
  id: PaneId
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

export const PaneContext = createContext<PaneCtx>({ id: 'library', type: 'library', width: 1000, narrow: false, tiny: false, tbNarrow: false, inCutout: false, reserve: null })
export const usePaneCtx = (): PaneCtx => useContext(PaneContext)

/** ST.5 · this copy's state and setter. Inside a pane of type `t` it's that pane's own copy; elsewhere it's the
 *  type's current copy (the one in focus, or the one used last). */
export function usePaneState<K extends PaneType>(t: K): [PaneStates[K], (patch: Partial<PaneStates[K]>) => void] {
  const ctx = usePaneCtx()
  const id: PaneId = ctx.type === t ? ctx.id : t
  // A copy without its own state yet starts from the defaults (never from the first copy's state).
  const st = useStore((s) => ((s.panes as Record<PaneId, unknown>)[id] ?? (id === t ? s.panes[t] : DEFAULT_PANES[t])) as PaneStates[K])
  return [st, (patch) => useStore.getState().setCopy(id, patch as Record<string, unknown>)]
}


export function LayoutMenu({ type }: { type: PaneId }): ReactNode {
  const s = useStore.getState
  return (
    <Menu
      align="right"
      width={250}
      trigger={(open) => (
        <button className="btn icon" title={tooltip('layout.picker')} onClick={open}>
          <IconText icon="layout" label="Layout" /> <span className="muted">▾</span>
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
  /** P4.9 · shown after the chip (the "from" chip) */
  extra?: ReactNode
  /** standard research buttons: Add to map, Cite */
  research?: boolean
  /** extra items for the ⋯ menu */
  more?: { label: string; run: () => void; keys?: string }[]
  spec?: string
}

export function PaneHeader({ title, chip, extra, actions, research = true, more = [], spec }: HeaderProps): ReactNode {
  const ctx = usePaneCtx()
  const m = META[ctx.type]
  const s = useStore.getState
  const pinned = useStore((st) => st.layout.pinned.includes(ctx.id))
  const n = copyNo(ctx.id)
  const std = [
    { label: 'Add to map', id: 'map.add', icon: 'addmap' },
    { label: 'Cite', id: 'cite.copy', icon: 'quote' }
  ] satisfies { label: string; id: string; icon: IconName }[]
  const folded = ctx.narrow && research
  return (
    <div className="ph" data-spec-id={spec ?? 'PH'} style={ctx.reserve && ctx.reserve.corner.startsWith('t') ? undefined : undefined}>
      <div
        className="drag"
        draggable
        title="Drag to a side column or a snap zone"
        onDragStart={(e) => {
          e.dataTransfer.setData('text/millex-pane', ctx.id)
          setTimeout(() => useStore.setState({ dragging: { kind: 'pane', pane: ctx.id } }))
        }}
        onDragEnd={() => {
          useStore.setState({ dragging: null })
          void afterPaneDrag(ctx.id) // ST.6: dropped outside every mille-X window → a window of its own
        }}
      >
        <span style={{ color: m.color, display: 'grid' }}><Icon name={m.icon} size={14} /></span>
        {m.key && <span className="pane-key" title={`Alt+${m.key} opens ${m.name} · Alt+Shift+${m.key} opens it beside`}>{m.key}</span>}
        {n > 1 && <span className="copy-no" title={`${m.name} ${n}: another copy of ${m.name} (ST.5)`}>{n}</span>}
        {typeof title === 'string' || typeof title === 'number' ? <strong>{title}</strong> : title}
        {chip && !ctx.tiny && <span className="chip" style={{ minWidth: 0 }}>{chip}</span>}
        {extra}
      </div>
      <div className="ph-actions">
        {actions}
        {research && !folded && std.map((b) => (
          <button key={b.id} className="btn icon" title={tooltip(b.id)} onClick={() => run(b.id)}>
            <IconText icon={b.icon} label={b.label} />
          </button>
        ))}
        {!ctx.inCutout && !ctx.tiny && <LayoutMenu type={ctx.id} />}
        {!ctx.narrow && (
          <button className={`btn icon${pinned ? ' on' : ''}`} title="Pin: keeps a slot at the top of its side column" onClick={() => s().pin(ctx.id)}>
            <IconText icon="pin" label="Pin" />
          </button>
        )}
        <Menu
          align="right"
          width={240}
          trigger={(open) => (
            <button className="btn icon" title="More" onClick={open}>
              <Icon name="more" size={15} />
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
              {ctx.narrow && <div className="menu-item" onClick={() => { s().pin(ctx.id); close() }}>{pinned ? 'Unpin' : 'Pin'}</div>}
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
              {canCopy(ctx.type) && <div className="menu-item" onClick={() => { s().newCopy(ctx.type, 'beside'); close() }}>New {m.name} beside<Keys k={primaryKey('pane.newCopy')} /></div>}
              {isWorkspace ? (
                <div className="menu-item" onClick={() => { returnToMain(ctx.id); close() }}>Back to main window</div>
              ) : (
                <div className="menu-item" onClick={() => { s().sendToSide(ctx.id); close() }}>Send to side column<Keys k={primaryKey('pane.toSide')} /></div>
              )}
              <div className="menu-item" onClick={() => { void undock(ctx.id); close() }}>Move to a new window<Keys k={primaryKey('pane.toNewWindow')} /></div>
              <WindowTargets id={ctx.id} close={close} />
              <div className="menu-item" onClick={() => { useStore.setState({ devOpen: true, picking: true }); close() }}>Report a problem with this pane…</div>
            </>
          )}
        </Menu>
        <button className="btn icon" title={n > 1 ? `Close ${m.name} ${n}` : `Close ${m.name} (it stays in the rail)`} onClick={() => s().closePane(ctx.id)}>
          <Icon name="close" size={14} />
        </button>
      </div>
    </div>
  )
}

/** ST.6 · "Move to window N" for each other extra window (asked when the menu opens). */
function WindowTargets({ id, close }: { id: PaneId; close: () => void }): ReactNode {
  const [list, setList] = useState<{ id: string; n: number }[]>([])
  useEffect(() => {
    if (window.millex) void api<{ id: string; n: number }[]>('win:list').then((l) => setList(l.filter((w) => w.id !== WORKSPACE)))
  }, [])
  return (
    <>
      {list.map((w) => (
        <div key={w.id} className="menu-item" onClick={() => { window.millex?.send('win:moveTo', { id, to: w.id }); close() }}>
          Move to window {w.n}
        </div>
      ))}
    </>
  )
}

/** Shown inside pane bodies where a later phase plugs in the real thing. */
export function Placeholder({ children, style }: { children: ReactNode; style?: React.CSSProperties }): ReactNode {
  return <div className="placeholder-note" style={style}>{children}</div>
}
