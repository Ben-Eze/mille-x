// T · top bar: project (T.1), search (T.2), trail (T.3), capture (T.4), devices (T.5), settings (T.6), tickets (T.7).
import { useEffect, useState, type ReactNode } from 'react'
import type { DeviceInfo } from '@shared/types'
import { useStore } from '@/state/store'
import { currentTrail, itemById, shortLabel, useData } from '@/state/data'
import { openItem } from '@/state/open'
import { run, tooltip } from '@/commands/registry'
import { Keys, useWindowSize } from '@/components/ui'
import { getEnv } from '@/state/env'
import { ActiveTickets } from './ActiveTickets'
import { Icon, IconText, useWords } from '@/components/icons'

/** IBM Plex Mono Bold "1", "0", "0", "0" as outlines, placed in the gaps of the 512-unit mark. */
const DIGITS =
  'M300.4 169.6L223.3 169.6L223.3 150.4L253.1 150.4L253.1 76.1L251.7 76.1L229.2 105.6L213.9 93.7L240.4 58.8L277.0 58.8L277.0 150.4L300.4 150.4L300.4 169.6ZM110.1 317.4L110.1 317.4Q87.9 317.4 77.3 302.3Q66.7 287.3 66.7 260.1L66.7 260.1Q66.7 233.0 77.3 217.9Q87.9 202.8 110.1 202.8L110.1 202.8Q132.3 202.8 142.9 217.9Q153.4 233.0 153.4 260.1L153.4 260.1Q153.4 287.3 142.9 302.3Q132.3 317.4 110.1 317.4ZM110.1 298.7L110.1 298.7Q120.7 298.7 124.9 291.2Q129.1 283.8 129.1 270.4L129.1 270.4L129.1 249.8Q129.1 236.5 124.9 229.0Q120.7 221.6 110.1 221.6L110.1 221.6Q99.4 221.6 95.2 229.0Q91.0 236.5 91.0 249.8L91.0 249.8L91.0 270.4Q91.0 283.8 95.2 291.2Q99.4 298.7 110.1 298.7ZM110.1 269.5L110.1 269.5Q104.5 269.5 102.4 267.3Q100.2 265.0 100.2 261.9L100.2 261.9L100.2 258.4Q100.2 255.2 102.4 253.0Q104.5 250.8 110.1 250.8L110.1 250.8Q115.6 250.8 117.8 253.0Q119.9 255.2 119.9 258.4L119.9 258.4L119.9 261.9Q119.9 265.0 117.8 267.3Q115.6 269.5 110.1 269.5ZM401.9 317.4L401.9 317.4Q379.7 317.4 369.1 302.3Q358.6 287.3 358.6 260.1L358.6 260.1Q358.6 233.0 369.1 217.9Q379.7 202.8 401.9 202.8L401.9 202.8Q424.1 202.8 434.7 217.9Q445.3 233.0 445.3 260.1L445.3 260.1Q445.3 287.3 434.7 302.3Q424.1 317.4 401.9 317.4ZM401.9 298.7L401.9 298.7Q412.6 298.7 416.8 291.2Q421.0 283.8 421.0 270.4L421.0 270.4L421.0 249.8Q421.0 236.5 416.8 229.0Q412.6 221.6 401.9 221.6L401.9 221.6Q391.3 221.6 387.1 229.0Q382.9 236.5 382.9 249.8L382.9 249.8L382.9 270.4Q382.9 283.8 387.1 291.2Q391.3 298.7 401.9 298.7ZM401.9 269.5L401.9 269.5Q396.4 269.5 394.2 267.3Q392.1 265.0 392.1 261.9L392.1 261.9L392.1 258.4Q392.1 255.2 394.2 253.0Q396.4 250.8 401.9 250.8L401.9 250.8Q407.5 250.8 409.6 253.0Q411.8 255.2 411.8 258.4L411.8 258.4L411.8 261.9Q411.8 265.0 409.6 267.3Q407.5 269.5 401.9 269.5ZM256 463.3L256 463.3Q233.8 463.3 223.2 448.3Q212.7 433.2 212.7 406.0L212.7 406.0Q212.7 378.9 223.2 363.8Q233.8 348.7 256 348.7L256 348.7Q278.2 348.7 288.8 363.8Q299.3 378.9 299.3 406.0L299.3 406.0Q299.3 433.2 288.8 448.3Q278.2 463.3 256 463.3ZM256 444.6L256 444.6Q266.6 444.6 270.8 437.2Q275.0 429.7 275.0 416.4L275.0 416.4L275.0 395.7Q275.0 382.4 270.8 374.9Q266.6 367.5 256 367.5L256 367.5Q245.4 367.5 241.2 374.9Q237.0 382.4 237.0 395.7L237.0 395.7L237.0 416.4Q237.0 429.7 241.2 437.2Q245.4 444.6 256 444.6ZM256 415.4L256 415.4Q250.4 415.4 248.3 413.2Q246.2 411.0 246.2 407.8L246.2 407.8L246.2 404.3Q246.2 401.1 248.3 398.9Q250.4 396.7 256 396.7L256 396.7Q261.6 396.7 263.7 398.9Q265.8 401.1 265.8 404.3L265.8 404.3L265.8 407.8Q265.8 411.0 263.7 413.2Q261.6 415.4 256 415.4Z'

/** The mille-X mark (logo H): a light X on a dark tile with 1 / 0 0 / 0 in its gaps (src/renderer/public/icon.svg).
 *  Below 24 px the digits can't be read, so it draws the X alone (favicon.svg). */
export function Logo({ size = 22 }: { size?: number }): ReactNode {
  const digits = size >= 24
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" role="img" aria-label="mille-X">
      <rect width="512" height="512" rx={digits ? 51 : 72} fill="#111418" />
      {digits ? (
        <>
          <path d="M71.7 71.7L440.3 440.3M440.3 71.7L71.7 440.3" stroke="#F4F4F1" strokeWidth="30.7" strokeLinecap="square" />
          <path fill="#F4F4F1" d={DIGITS} />
        </>
      ) : (
        <path d="M112 112L400 400M400 112L112 400" stroke="#F4F4F1" strokeWidth="72" strokeLinecap="square" />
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
  const words = useWords()
  const crumbs = chain.slice(-4).map((id) => itemById(id)).filter(Boolean)

  return (
    <div className="topbar" data-spec-id="T">
      <div className="logo" title="mille-X · About" onClick={() => open('about')}>
        <Logo />
      </div>
      <button className="btn" style={{ fontWeight: 600, maxWidth: 240, overflow: 'hidden', textOverflow: 'ellipsis', display: 'inline-flex', alignItems: 'center', gap: 7 }} data-spec-id="T.1" title={tooltip('project.switch')} onClick={() => run('project.switch')}>
        {data && <span className="proj-dot" data-spec-id="PR.7" />}
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{data?.project.name ?? 'mille-X'}</span> <span className="muted">▾</span>
      </button>
      <div className="search-box" data-spec-id="T.2" onClick={() => run('palette')} title={tooltip('palette')}>
        <Icon name="search" size={14} />
        <span className="t">{words ? 'Search items, notes, clips, or run a command' : ''}</span>
        <Keys k="Ctrl+K" />
      </div>
      <div className="trail" data-spec-id="T.3" title="Current trail · click to expand (O3)" onClick={() => open('trail')}>
        <span style={{ color: 'var(--accent)' }}><Icon name="feet" size={15} /></span>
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
      <ActiveTickets />
      {getEnv()?.build === 'Dev' && <span className="chip" title="You're in the Dev build (this repo). Your stable mille-X is installed by npm run promote." style={{ color: 'var(--purple)', borderColor: '#4A3F70' }}>DEV</span>}
      <button className="btn pri" data-spec-id="T.4" title={tooltip('capture.quick')} onClick={() => run('capture.quick')}>
        <IconText icon="capture" label="Capture" /> {words && w >= 1440 && <Keys k="Ctrl+Shift+Space" style={{ opacity: 0.7, transform: 'scale(.9)' }} />}
      </button>
      <div className="devices" data-spec-id="T.5" onClick={() => open('devices')} title="Devices · sync status">
        {/* A tablet-and-phone icon, then a dot per device (green: seen in the last minute) and what's queued for it. */}
        <Icon name="devices" size={15} />
        {devices.length === 0 && (words ? <span>No devices</span> : <span className="dot" style={{ background: 'var(--line-strong)' }} />)}
        {devices.slice(0, 3).map((d) => (
          <span key={d.id} className="row-flex" style={{ gap: 4 }} title={`${d.name} · ${seenRecently(d) ? 'connected' : 'not seen in the last minute'}${d.queued ? ` · ${d.queued} waiting` : ''}`}>
            <span className="dot" style={{ background: seenRecently(d) ? 'var(--green)' : 'var(--line-strong)' }} />
            {words && (d.kind === 'ipad' ? 'iPad' : d.kind === 'phone' ? 'Phone' : d.name)}
            {d.queued > 0 && <span className="q">{d.queued}</span>}
          </span>
        ))}
      </div>
      <button className="btn icon" data-spec-id="T.6" title={tooltip('settings')} onClick={() => run('settings')}>
        <Icon name="gear" size={16} />
      </button>
    </div>
  )
}
