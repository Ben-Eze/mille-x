// T · top bar: project (T.1), search (T.2), trail (T.3), capture (T.4), devices (T.5), settings (T.6).
import type { ReactNode } from 'react'
import { useStore } from '@/state/store'
import { run, tooltip } from '@/commands/registry'
import { Keys, useWindowSize } from '@/components/ui'
import { DEVICES, PROJECTS } from '@/mock/world'

const DEV_COLOUR = { connected: '#5FD39A', syncing: '#7FB8FF', offline: '#3A424D' }

export function Logo({ size = 22 }: { size?: number }): ReactNode {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-label="mille-X">
      <path d="M5 5l14 14M19 5L5 19" stroke="#F2A541" strokeWidth="3" strokeLinecap="round" />
    </svg>
  )
}

export function TopBar(): ReactNode {
  const project = useStore((s) => s.project)
  const trail = useStore((s) => s.trail)
  const trailPos = useStore((s) => s.trailPos)
  const open = useStore((s) => s.open)
  const jump = useStore((s) => s.trailJump)
  const p = PROJECTS.find((x) => x.id === project)
  const { w } = useWindowSize()

  return (
    <div className="topbar" data-spec-id="T">
      <div className="logo" title="mille-X · About" onClick={() => open('about')}>
        <Logo />
      </div>
      <button className="btn" style={{ fontWeight: 600 }} data-spec-id="T.1" title={tooltip('project.switch')} onClick={() => run('project.switch')}>
        {p?.name ?? 'Project'} <span className="muted">▾</span>
      </button>
      <div className="search-box" data-spec-id="T.2" onClick={() => run('palette')} title={tooltip('palette')}>
        ⌕ <span className="t">Search items, notes, clips, or run a command</span>
        <Keys k="Ctrl+K" />
      </div>
      <div className="trail" data-spec-id="T.3" title="Current trail · click to expand (O3)" onClick={() => open('trail')}>
        <span style={{ color: 'var(--accent)' }}>⟿</span>
        {trail.map((c, i) => (
          <span key={i} style={{ display: 'contents' }}>
            {i > 0 && <span style={{ color: 'var(--faint)' }}>›</span>}
            <span
              className={`crumb${i === trailPos ? ' on' : ''}`}
              onClick={(e) => {
                e.stopPropagation()
                jump(i)
              }}
            >
              {c}
            </span>
          </span>
        ))}
      </div>
      <span className="spacer" />
      <button className="btn pri" data-spec-id="T.4" title={tooltip('capture.quick')} onClick={() => run('capture.quick')}>
        + Capture {w >= 1440 && <Keys k="Ctrl+Shift+Space" style={{ opacity: 0.7, transform: 'scale(.9)' }} />}
      </button>
      <div className="devices" data-spec-id="T.5" onClick={() => open('devices')} title="Devices · sync status">
        {DEVICES.map((d) => (
          <span key={d.id} className="row-flex" style={{ gap: 5 }}>
            <span className="dot" style={{ background: DEV_COLOUR[d.state] }} />
            {d.id === 'ipad' ? 'iPad' : 'Phone'}
            {d.queued > 0 && <span className="q">{d.queued}</span>}
          </span>
        ))}
      </div>
      <button className="btn icon" data-spec-id="T.6" title={tooltip('settings')} onClick={() => run('settings')}>
        ⚙
      </button>
    </div>
  )
}
