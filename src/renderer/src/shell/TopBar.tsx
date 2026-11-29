// T · top bar: project (T.1), search (T.2), trail (T.3), capture (T.4), devices (T.5), settings (T.6).
import { useEffect, useState, type ReactNode } from 'react'
import type { DeviceInfo } from '@shared/types'
import { useStore } from '@/state/store'
import { currentTrail, itemById, shortLabel, useData } from '@/state/data'
import { openItem } from '@/state/open'
import { run, tooltip } from '@/commands/registry'
import { Keys, useWindowSize } from '@/components/ui'
import { getEnv } from '@/state/env'

export function Logo({ size = 22 }: { size?: number }): ReactNode {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-label="mille-X">
      <path d="M5 5l14 14M19 5L5 19" stroke="#F2A541" strokeWidth="3" strokeLinecap="round" />
    </svg>
  )
}

export function useDevices(): DeviceInfo[] {
  const [list, setList] = useState<DeviceInfo[]>([])
  useEffect(() => {
    if (!window.millex) return
    const load = (): void => void window.millex!.invoke<DeviceInfo[]>('devices:list').then(setList).catch(() => setList([]))
    load()
    const off = window.millex.on<DeviceInfo[]>('devices:changed', setList)
    const t = setInterval(load, 15000)
    return () => {
      off()
      clearInterval(t)
    }
  }, [])
  return list
}

const seenRecently = (d: DeviceInfo): boolean => Date.now() - Date.parse(d.lastSeen) < 60_000

export function TopBar(): ReactNode {
  const data = useData((s) => s.data)
  const open = useStore((s) => s.open)
  const { w } = useWindowSize()
  const devices = useDevices()
  const chain = currentTrail(data?.trails ?? [])
  const crumbs = chain.slice(-4).map((id) => itemById(id)).filter(Boolean)

  return (
    <div className="topbar" data-spec-id="T">
      <div className="logo" title="mille-X · About" onClick={() => open('about')}>
        <Logo />
      </div>
      <button className="btn" style={{ fontWeight: 600, maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis' }} data-spec-id="T.1" title={tooltip('project.switch')} onClick={() => run('project.switch')}>
        {data?.project.name ?? 'mille-X'} <span className="muted">▾</span>
      </button>
      <div className="search-box" data-spec-id="T.2" onClick={() => run('palette')} title={tooltip('palette')}>
        ⌕ <span className="t">Search items, notes, clips, or run a command</span>
        <Keys k="Ctrl+K" />
      </div>
      <div className="trail" data-spec-id="T.3" title="Current trail · click to expand (O3)" onClick={() => open('trail')}>
        <span style={{ color: 'var(--accent)' }}>⟿</span>
        {crumbs.length === 0 && <span className="muted">No trail yet · open something</span>}
        {crumbs.map((it, i) => (
          <span key={it!.id} style={{ display: 'contents' }}>
            {i > 0 && <span style={{ color: 'var(--faint)' }}>›</span>}
            <span
              className={`crumb${i === crumbs.length - 1 ? ' on' : ''}`}
              title={it!.title}
              onClick={(e) => {
                e.stopPropagation()
                openItem(it!)
              }}
            >
              {shortLabel(it!).split(' · ')[0]}
            </span>
          </span>
        ))}
      </div>
      <span className="spacer" />
      {getEnv()?.build === 'Dev' && <span className="chip" title="You're in the Dev build (this repo). Your stable mille-X is installed by npm run promote." style={{ color: 'var(--purple)', borderColor: '#4A3F70' }}>DEV</span>}
      <button className="btn pri" data-spec-id="T.4" title={tooltip('capture.quick')} onClick={() => run('capture.quick')}>
        + Capture {w >= 1440 && <Keys k="Ctrl+Shift+Space" style={{ opacity: 0.7, transform: 'scale(.9)' }} />}
      </button>
      <div className="devices" data-spec-id="T.5" onClick={() => open('devices')} title="Devices · sync status">
        {devices.length === 0 && <span className="row-flex" style={{ gap: 5 }}><span className="dot" style={{ background: 'var(--line-strong)' }} />No devices</span>}
        {devices.slice(0, 3).map((d) => (
          <span key={d.id} className="row-flex" style={{ gap: 5 }}>
            <span className="dot" style={{ background: seenRecently(d) ? 'var(--green)' : 'var(--line-strong)' }} />
            {d.kind === 'ipad' ? 'iPad' : d.kind === 'phone' ? 'Phone' : d.name}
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
