// L · launcher rail: click → focus, shift+click → beside, badges, and the developer button (DV.0) at the bottom.
// Order, keys and hidden panes: Settings › Layout (state/rail.ts).
import type { ReactNode } from 'react'
import { railPanes, useRail } from '@/state/rail'
import { useStore } from '@/state/store'
import { isOpen } from '@/state/layout'
import { run, tooltip } from '@/commands/registry'
import { useLogs } from '@/state/logs'
import { Icon, useWords } from '@/components/icons'

export function Rail(): ReactNode {
  const layout = useStore((s) => s.layout)
  const badges = useStore((s) => s.badges)
  const devOpen = useStore((s) => s.devOpen)
  const errors = useLogs((s) => s.unseenErrors)
  const active = layout.focus.active
  const words = useWords()
  const rail = useRail()

  return (
    <div className="rail" data-spec-id="L">
      {railPanes(rail).map((p) => {
        const on = active === p.type
        const opened = isOpen(layout, p.type)
        return (
          <button
            key={p.type}
            className={`rail-item${on ? ' on' : ''}`}
            title={`${tooltip(`pane.open.${p.type}`)} · shift+click: open beside`}
            onClick={(e) => run(e.shiftKey ? `pane.beside.${p.type}` : `pane.open.${p.type}`)}
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData('text/millex-pane', p.type)
              useStore.setState({ dragging: { kind: 'pane', pane: p.type } })
            }}
            onDragEnd={() => useStore.setState({ dragging: null })}
          >
            {opened && <span className="open-dot" />}
            <span className="rail-key">{p.key}</span>
            <span className="ic-pane" style={{ color: p.color }}><Icon name={p.icon} size={20} /></span>
            {words && <span className="nm">{p.short}</span>}
            {!!badges[p.type] && <span className="badge">{badges[p.type]}</span>}
          </button>
        )
      })}
      <button className={`rail-item dv${devOpen ? ' on' : ''}`} data-spec-id="DV.0" title={tooltip('dev.panel')} onClick={() => run('dev.panel')}>
        <Icon name="bug" size={18} />
        {errors > 0 && <span className="badge red">{errors}</span>}
      </button>
    </div>
  )
}
