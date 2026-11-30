// T · top bar: project (T.1), search (T.2), trail (T.3), capture (T.4), devices (T.5), settings (T.6).
import { useEffect, useId, useState, type ReactNode } from 'react'
import type { DeviceInfo } from '@shared/types'
import { useStore } from '@/state/store'
import { currentTrail, itemById, shortLabel, useData } from '@/state/data'
import { openItem } from '@/state/open'
import { run, tooltip } from '@/commands/registry'
import { Keys, useWindowSize } from '@/components/ui'
import { getEnv } from '@/state/env'

/** The mille-X mark: a light X on a dark tile with 1 / 0 0 / 0 in its gaps (src/renderer/public/icon.svg).
 *  Below 24 px the digits can't be read, so it draws the X alone (favicon.svg). */
export function Logo({ size = 22 }: { size?: number }): ReactNode {
  const clip = useId()
  const digits = size >= 24
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" role="img" aria-label="mille-X">
      <rect width="512" height="512" rx={digits ? 48 : 72} fill="#111418" />
      {digits ? (
        <>
          <clipPath id={clip}>
            <rect width="512" height="512" rx="48" />
          </clipPath>
          <path clipPath={`url(#${clip})`} d="M0 0L512 512M512 0L0 512" stroke="#F4F4F1" strokeWidth="40" />
          <g fill="none" stroke="#F4F4F1" strokeWidth="24">
            <path d="M226 68L262 46V144M216 156H296" />
            <rect x="70" y="202" width="64" height="108" rx="32" />
            <rect x="378" y="202" width="64" height="108" rx="32" />
            <rect x="224" y="356" width="64" height="108" rx="32" />
          </g>
        </>
      ) : (
        <path d="M128 128L384 384M384 128L128 384" stroke="#F4F4F1" strokeWidth="76" strokeLinecap="square" />
      )}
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
