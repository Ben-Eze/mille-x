// Panels: T.5 devices + sync (DS), T.6 settings, PR.1 project switcher, PR.2 new project, PR.6 inbox, About.
import { PROJECT_COLOURS, chromeFrame, projectColour } from '@shared/projectColours'
import { useTheme } from '@/state/theme'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import QRCode from 'qrcode'
import type { AppConfig, EnvInfo } from '@shared/api'
import type { ResearchSettings } from '@shared/types'
import { DEFAULT_TIERS, DEFAULT_WORK_HOURS, NOW_MINUTES, minutesLabel, parseMinutes, type DeadlineTier } from '@shared/tickets'
import { loadReminderSettings, saveReminderSettings, type ReminderSettings as ReminderSettingsT } from '@/state/tickets'
import { useStore } from '@/state/store'
import { api, useData } from '@/state/data'
import { openItem } from '@/state/open'
import { run } from '@/commands/registry'
import { Keys, Seg, Toggle } from '@/components/ui'
import { Anchored, Modal, Title } from './Popover'
import { Logo, useDevices } from '@/shell/TopBar'
import { pretty } from '@/state/env'
import { MacrosSettings } from './MacrosSettings'
import { LayoutSettings } from './LayoutSettings'
import { LabelsPick, SidePick, Sub, ThemePick, TipSpeedPick, openSub } from './SettingsParts'
import { Icon, type IconName } from '@/components/iconSet'
import { META } from '@/panes/registry'

const ago = (iso: string): string => {
  const s = (Date.now() - Date.parse(iso)) / 1000
  return s < 60 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : new Date(iso).toLocaleDateString()
}

interface ServerInfo {
  url: string
  port: number
  pairUrl: string
  secure: boolean
  recent: { t: string; text: string; bad?: boolean }[]
  byName: string | null
  byNumber: string
  mode: 'name' | 'number'
  build: string
}

type TS = { mode?: 'app' | 'userspace' } & ({ state: 'missing'; go?: boolean; building?: boolean; buildLog?: string } | { state: 'stopped'; detail: string } | { state: 'login'; url: string | null } | { state: 'ready'; host: string; serving: boolean; httpsEnabled: boolean })

interface RootsHealth {
  root: string | null
  synced: boolean
  better: string | null
}

/** PR · The research folder must be one OneDrive syncs, or nothing reaches the other computers. */
export function SyncCheck({ onSwitched }: { onSwitched?: () => void }): ReactNode {
  const [h, setH] = useState<RootsHealth | null>(null)
  useEffect(() => void api<RootsHealth>('roots:health').then(setH).catch(() => undefined), [])
  if (!h || h.synced) return null
  return (
    <div data-spec-id="PR" style={{ padding: 10, borderRadius: 8, background: 'var(--warn-bg)', border: '1px solid var(--warn-line)', fontSize: 12, lineHeight: 1.5 }}>
      <b>This research folder isn't in OneDrive</b>, so nothing in it syncs with your other computers, and nothing from them arrives here.
      {h.better ? (
        <>
          {' '}The synced one, which your other computers use, is <span className="mono">{pretty(h.better)}</span>.
          <div className="row-flex" style={{ marginTop: 8 }}>
            <button className="btn pri" onClick={async () => { setH(await api<RootsHealth>('roots:useSynced')); onSwitched?.(); useStore.getState().toast('Now using the synced research folder', 'ok') }}>Use the synced folder</button>
            <span className="muted">The folder in use now is left as it is: anything added only there stays there.</span>
          </div>
        </>
      ) : (
        <> Choose a folder inside OneDrive with Change folders…</>
      )}
    </div>
  )
}

interface Computer {
  name: string
  os: string
  version: string
  root: string
  lastSeen: string
  items: number
  self?: boolean
}

/** DS.8 · Computers sharing the research folder (through OneDrive), and when each was last seen in it. */
function Computers(): ReactNode {
  const [list, setList] = useState<Computer[]>([])
  useEffect(() => {
    const load = (): void => void api<Computer[]>('computers:list').then(setList).catch(() => setList([]))
    load()
    const t = setInterval(load, 30000)
    return () => clearInterval(t)
  }, [])
  const others = list.filter((c) => !c.self)
  if (!list.length) return null
  return (
    <div data-spec-id="DS.8" className="col-flex" style={{ gap: 4, fontSize: 12 }}>
      <span className="label">Computers sharing the research folder</span>
      {list.map((c) => {
        const stale = !c.self && Date.now() - Date.parse(c.lastSeen) > 30 * 60000
        return (
          <div key={c.name} className="row-flex" style={{ gap: 8 }} title={`${c.root}
${c.items} items · mille-X ${c.version}`}>
            <span className="dot" style={{ background: c.self ? 'var(--green)' : stale ? 'var(--faint)' : 'var(--green)' }} />
            <span className="grow">{c.name}{c.self ? ' (this computer)' : ''} · {c.os}</span>
            <span className="muted">{c.self ? `${c.items} items` : `last here ${ago(c.lastSeen)} · ${c.items} items`}</span>
          </div>
        )
      })}
      {others.length === 0 ? (
        <span className="muted" style={{ fontSize: 11 }}>No other computer has been seen in this folder yet (each one appears once it runs this version of mille-X).</span>
      ) : (
        <span className="muted" style={{ fontSize: 11, lineHeight: 1.45 }}>
          While another computer runs mille-X, it shows here as last seen a few minutes ago. If it's on but shows hours ago, OneDrive isn't syncing it with this one, and its changes (additions, merges, deletions) won't arrive. Check OneDrive on that computer, and that its mille-X uses the same folder (hover for its path).
        </span>
      )}
    </div>
  )
}

function SecureAddress({ onChange }: { onChange: () => void }): ReactNode {
  const [ts, setTs] = useState<TS | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const load = (): void => void api<TS>('tailscale:state').then(setTs).catch(() => setTs({ state: 'missing' }))
  useEffect(load, [])
  // Userspace: keep checking while it builds, starts or waits for you to sign in.
  const waiting = ts?.mode === 'userspace' && ((ts.state === 'missing' && ts.building) || ts.state === 'login' || (ts.state === 'stopped' && ts.detail !== 'not started'))
  useEffect(() => {
    if (!waiting) return
    const t = setInterval(load, 2000)
    return () => clearInterval(t)
  }, [waiting])
  const open = (u: string): void => void api('shell:openExternal', u)
  const us = async (action: string): Promise<void> => {
    setBusy(true)
    setErr(null)
    try {
      setTs(await api<TS>('tailscale:userspace', action))
      onChange()
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  if (!ts) return <span className="muted" style={{ fontSize: 11 }}>Checking Tailscale…</span>
  const userspace = ts.mode === 'userspace'
  const Step = ({ n, children }: { n: number; children: ReactNode }): ReactNode => (
    <div className="row-flex" style={{ alignItems: 'flex-start', fontSize: 12, lineHeight: 1.5 }}>
      <span className="k">{n}</span>
      <span>{children}</span>
    </div>
  )
  return (
    <div className="col-flex" style={{ gap: 6, padding: 10, border: '1px solid var(--line)', borderRadius: 10 }}>
      <strong style={{ fontSize: 12 }}>Secure address (HTTPS) · lets the phone/iPad work offline and use the clipboard</strong>
      {/* DS.3: two ways to have Tailscale; the app (needs admin to install) or mille-X's own, without admin. */}
      <Seg
        spec="DS.3"
        options={['app', 'userspace'] as const}
        value={userspace ? 'userspace' : 'app'}
        onChange={async (m) => { setBusy(true); setErr(null); try { setTs(await api<TS>('tailscale:mode', m)); onChange() } finally { setBusy(false) } }}
        labels={{ app: 'Tailscale app', userspace: 'Without admin' }}
        titles={{ app: 'Use the Tailscale app installed on this computer (installing it needs admin)', userspace: "mille-X runs its own Tailscale as you, in userspace mode: no admin, no driver or network extension. It starts and stops with mille-X." }}
      />
      {userspace && ts.state === 'missing' && (
        <>
          {ts.building ? (
            <span style={{ fontSize: 12 }}>Building Tailscale with Go… (a few minutes the first time) <span className="muted mono" style={{ fontSize: 10.5 }}>{ts.buildLog ?? ''}</span></span>
          ) : ts.go ? (
            <>
              <Step n={1}>mille-X builds its own copy of Tailscale with Go (found on this computer): no admin needed. <button className="btn sm pri" disabled={busy} onClick={() => void us('build')}>Build Tailscale</button></Step>
              <span className="muted" style={{ fontSize: 11 }}>Or <a className="md-link" href="#" onClick={(e) => { e.preventDefault(); void us('folder') }}>choose a folder</a> that already has <code>tailscale</code> and <code>tailscaled</code>.</span>
            </>
          ) : (
            <>
              <Step n={1}>Get Go (no admin: download the archive, not the installer, and unpack it into your home folder as <code>go-sdk</code>). <button className="btn sm" onClick={() => open('https://go.dev/dl/')}>Download Go</button></Step>
              <Step n={2}>Come back and press Check again: mille-X then builds Tailscale itself. <button className="btn sm" onClick={load}>Check again</button></Step>
              <span className="muted" style={{ fontSize: 11 }}>Or <a className="md-link" href="#" onClick={(e) => { e.preventDefault(); void us('folder') }}>choose a folder</a> that already has <code>tailscale</code> and <code>tailscaled</code>.</span>
            </>
          )}
        </>
      )}
      {userspace && ts.state === 'stopped' && (
        <div className="row-flex">
          <span style={{ fontSize: 12 }}>mille-X's Tailscale is {ts.detail === 'not started' ? 'not running' : ts.detail}.</span>
          <span className="grow" />
          {ts.detail === 'not started' && <button className="btn sm pri" disabled={busy} onClick={() => void us('start')}>Start</button>}
        </div>
      )}
      {userspace && ts.state === 'login' && (
        <>
          <span style={{ fontSize: 12 }}>Running. Sign in to Tailscale with the account your phone/iPad uses{ts.url ? '' : ' (press Sign in to get the link)'}.</span>
          <div className="row-flex">
            {ts.url ? <button className="btn sm pri" onClick={() => open(ts.url!)}>Sign in</button> : <button className="btn sm pri" disabled={busy} onClick={() => void us('login')}>Sign in</button>}
            <button className="btn sm" onClick={load}>Check again</button>
          </div>
        </>
      )}
      {!userspace && ts.state === 'missing' && (
        <>
          <Step n={1}>Install Tailscale (free for personal use) on this laptop and on your phone/iPad, signed in with the same account. <button className="btn sm" onClick={() => open('https://tailscale.com/download')}>Download</button></Step>
          <Step n={2}>In the Tailscale admin console › DNS, turn on MagicDNS and HTTPS certificates. <button className="btn sm" onClick={() => open('https://login.tailscale.com/admin/dns')}>Open</button></Step>
          <Step n={3}>Come back here and press Check again.</Step>
          <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={load}>Check again</button>
        </>
      )}
      {!userspace && ts.state === 'stopped' && (
        <>
          <span style={{ fontSize: 12 }}>Tailscale is installed but not connected ({ts.detail}). Open Tailscale and sign in.</span>
          <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={load}>Check again</button>
        </>
      )}
      {ts.state === 'ready' && !ts.httpsEnabled && (
        <>
          <span style={{ fontSize: 12 }}>Connected as {ts.host}. Turn on HTTPS certificates in the admin console › DNS, then check again.</span>
          <div className="row-flex"><button className="btn sm" onClick={() => open('https://login.tailscale.com/admin/dns')}>Open admin console</button><button className="btn sm" onClick={load}>Check again</button></div>
        </>
      )}
      {ts.state === 'ready' && ts.httpsEnabled && (
        <div className="row-flex" style={{ flexWrap: 'wrap' }}>
          <span className="mono" style={{ fontSize: 11, color: ts.serving ? 'var(--green)' : 'var(--text-2)' }}>https://{ts.host}</span>
          <span className="grow" />
          {ts.serving ? (
            <button className="btn sm" disabled={busy} onClick={async () => { setBusy(true); try { setTs(await api<TS>('tailscale:disable')); onChange() } finally { setBusy(false) } }}>Turn off</button>
          ) : (
            <button className="btn sm pri" disabled={busy} onClick={async () => { setBusy(true); setErr(null); try { setTs(await api<TS>('tailscale:enable')); onChange() } catch (e) { setErr((e as Error).message) } finally { setBusy(false) } }}>Turn on secure address</button>
          )}
        </div>
      )}
      {err && <span style={{ color: 'var(--bad)', fontSize: 11 }}>{err}</span>}
    </div>
  )
}

export function DevicesPanel(): ReactNode {
  const toast = useStore((s) => s.toast)
  const devices = useDevices()
  const [pair, setPair] = useState(false)
  const [info, setInfo] = useState<ServerInfo | null>(null)
  const [qr, setQr] = useState('')
  const loadInfo = (): void => {
    if (window.millex) api<ServerInfo | null>('server:info').then(setInfo).catch(() => setInfo(null))
  }
  useEffect(loadInfo, [])
  const [recent, setRecent] = useState<ServerInfo['recent']>([])
  useEffect(() => setRecent(info?.recent ?? []), [info])
  useEffect(() => window.millex?.on<ServerInfo['recent']>('devices:recent', setRecent), [])
  const [help, setHelp] = useState(false)
  // DS.4: a 6-digit code goes with the QR code (for when the camera can't read the screen), valid 10 minutes
  const [code, setCode] = useState<{ code: string; until: number } | null>(null)
  useEffect(() => {
    if (pair && info) QRCode.toDataURL(info.pairUrl, { margin: 2, width: 360, color: { dark: '#111111', light: '#ffffff' } }).then(setQr)
  }, [pair, info])
  useEffect(() => {
    if (pair && window.millex) void api<{ code: string; until: number }>('server:pairCode').then(setCode)
    else setCode(null)
  }, [pair])
  return (
    <Anchored anchor="T.5" width={460} align="right" spec="T.5">
      <div className="col-flex" style={{ gap: 10 }}>
        <div className="col-flex" style={{ gap: 2 }}>
          <strong style={{ fontSize: 14 }}>Devices</strong>
          <span className="muted" style={{ fontSize: 11 }}>The laptop is the master copy. The iPad and phone app is served from this laptop on your Wi-Fi.</span>
        </div>
        {devices.length === 0 && <span className="muted" style={{ fontSize: 12 }}>No devices have connected yet. Pair one below.</span>}
        {/* DS.2: one row per device (the laptop merges a device's several ids), newest first, scrolling past a few */}
        <div className="col-flex" style={{ gap: 6, maxHeight: 230, overflowY: 'auto' }}>
          {[...devices].sort((x, y) => y.lastSeen.localeCompare(x.lastSeen)).map((d) => (
            <div key={d.id} data-spec-id="DS.2" style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '8px 10px', border: '1px solid var(--line)', borderRadius: 10, background: 'var(--bg-raised)', flexShrink: 0 }}>
              <span style={{ fontSize: 18 }}>{d.kind === 'ipad' ? '▭' : '▯'}</span>
              <div className="col-flex grow" style={{ gap: 2 }}>
                <span style={{ fontSize: 13, fontWeight: 600 }}>{d.name}</span>
                <span className="muted" style={{ fontSize: 11 }}>Last seen {ago(d.lastSeen)}{d.queued ? ` · ${d.queued} queued` : ''}</span>
              </div>
              <button className="btn icon ghost" title="Forget this device (it reappears when it next syncs)" onClick={() => void api('devices:forget', d.id)}>×</button>
            </div>
          ))}
        </div>
        <div data-spec-id="DS.3" style={{ fontSize: 12, color: 'var(--text-2)', lineHeight: 1.5 }}>
          <strong>Address</strong> · {info ? <span className="mono" style={{ fontSize: 11 }}>{info.url}</span> : <span className="muted">companion server not running</span>}
          <div className="muted" style={{ fontSize: 11 }}>
            {info?.secure
              ? 'Secure (Tailscale): works from anywhere your devices are signed in to Tailscale, offline mode on.'
              : info?.mode === 'name' && info.byName
                ? "By name: the same address (and the same Home Screen app) on any Wi-Fi this laptop and the iPad share. Set up the secure address below to also work away from that Wi-Fi."
                : 'By number: only for this Wi-Fi; the address changes on another network. Use the name unless this network blocks it.'}
          </div>
          {!info?.secure && info?.byName && (
            <div className="row-flex" data-spec-id="DS.3" style={{ marginTop: 4 }}>
              <Seg options={['name', 'number'] as const} value={info.mode} labels={{ name: 'By name', number: 'By number' }} onChange={(m) => { void api<ServerInfo | null>('server:addressMode', m).then(setInfo); setPair(false) }} />
              <span className="muted mono" style={{ fontSize: 10 }}>{info.mode === 'name' ? info.byNumber : info.byName}</span>
            </div>
          )}
        </div>
        {window.millex && <SecureAddress onChange={() => { loadInfo(); setPair(false) }} />}
        {window.millex && <Computers />}
        {recent.length > 0 && (
          <div data-spec-id="DS.6" className="col-flex" style={{ gap: 3, fontSize: 11 }}>
            <span className="label">Recent</span>
            {recent.map((e, i) => (
              <span key={i} style={{ color: e.bad ? 'var(--warn-text)' : 'var(--text-2)' }}>
                <span className="mono muted">{new Date(e.t).toTimeString().slice(0, 5)}</span> {e.text}
              </span>
            ))}
          </div>
        )}
        <div data-spec-id="DS.6" style={{ fontSize: 12 }}>
          <span style={{ cursor: 'pointer', color: 'var(--accent)' }} onClick={() => setHelp(!help)}>{help ? '▾' : '▸'} Can't connect?</span>
          {help && (
            <ol className="muted" style={{ margin: '6px 0 0', paddingLeft: 18, lineHeight: 1.5, fontSize: 11.5 }}>
              <li><b>Same Wi-Fi.</b> The iPad and this laptop must be on the same network. University and office Wi-Fi (eduroam) usually stops devices reaching each other: use home Wi-Fi or your phone's hotspot, or the secure address above.</li>
              <li><b>Test in Safari.</b> Open <span className="mono">{info?.url ?? '…'}</span> on the iPad. If Safari can't open it, the network is the problem; if it opens, pairing is. <i>Recent</i> above shows whether the iPad reached this laptop.</li>
              <li><b>Home Screen icon.</b> An icon added before 3 Dec 2026 never opens paired (it has its own storage, apart from Safari). Delete it, scan the QR code, then Share › Add to Home Screen again.</li>
              <li><b>The address changes</b> when this laptop joins another network or gets a new address from the router. Scan the QR code again (or use the secure address, which doesn't change).</li>
              <li><b>A university-managed iPad</b> may send web traffic through the university (a filter, proxy or VPN) that can't reach your laptop, and may not allow installing Tailscale. Try the same steps on your own phone: if that works and the iPad doesn't, it's the iPad's management.</li>
              <li>mille-X must be running and the laptop awake.</li>
            </ol>
          )}
        </div>
        {pair && info && (
          <div data-spec-id="DS.4" className="row-flex fadein" style={{ alignItems: 'flex-start', gap: 12 }}>
            {qr && <img src={qr} width={180} height={180} style={{ borderRadius: 6, flexShrink: 0 }} />}
            <span className="muted" style={{ fontSize: 12, lineHeight: 1.5 }}>
              Scan with the iPad or phone camera{info.secure ? '' : ' (same Wi-Fi)'}, then Share › Add to Home Screen.
              {code && (
                <>
                  <br />
                  Already in the app? Scan QR code there, or type
                  <span className="mono" style={{ display: 'block', fontSize: 26, letterSpacing: '.18em', color: 'var(--text)', margin: '6px 0' }}>{code.code.slice(0, 3)} {code.code.slice(3)}</span>
                  valid for 10 minutes.
                </>
              )}
              <br />
              <span className="mono" style={{ fontSize: 11 }}>{info.url}/companion.html</span>
            </span>
          </div>
        )}
        <div className="row-flex">
          <button className="btn pri" onClick={() => toast(devices.length ? 'Devices sync every few seconds while their app is open' : 'No devices yet', 'info')}>Sync now</button>
          <button className="btn" disabled={!info} onClick={() => setPair(!pair)}>Pair new device</button>
          <button className="btn ghost" style={{ marginLeft: 'auto' }} onClick={() => run('dev.companions')}>Preview ↗</button>
        </div>
      </div>
    </Anchored>
  )
}

/** T.6 · Settings: sections on the left (each with its icon), collapsible subsections on the right. */
type SettingsSection = 'Research' | 'Windows' | 'Shortcuts' | 'Look' | 'Tutorial'
const SECTIONS: { id: SettingsSection; icon: IconName }[] = [
  { id: 'Research', icon: 'book' },
  { id: 'Windows', icon: 'layout' },
  { id: 'Shortcuts', icon: 'keyboard' },
  { id: 'Look', icon: 'eye' },
  { id: 'Tutorial', icon: 'cap' }
]
/** Old tab names (deep links such as Notes: LaTeX macros…) → their section and subsection now. */
const OLD_TABS: Record<string, [SettingsSection, string?]> = {
  Storage: ['Research', 'directories'],
  Project: ['Research', 'project'],
  Research: ['Research'],
  Board: ['Windows', 'board'],
  Macros: ['Windows', 'notes'],
  Claude: ['Windows', 'claude'],
  Keys: ['Shortcuts'],
  Layout: ['Look', 'rail'],
  Look: ['Look']
}

export function Settings(): ReactNode {
  const props = useStore((s) => s.overlay?.props) as { tab?: string; sub?: string } | undefined
  const [sec, setSec] = useState<SettingsSection>(() => {
    const [s, sub] = (props?.tab && OLD_TABS[props.tab]) || [(props?.tab as SettingsSection) || 'Research', props?.sub]
    if (sub) openSub(sub)
    return SECTIONS.some((x) => x.id === s) ? s : 'Research'
  })
  useEffect(() => {
    const sub = (props?.tab && OLD_TABS[props.tab]?.[1]) || props?.sub
    if (sub) requestAnimationFrame(() => document.querySelector(`[data-sub="${sub}"]`)?.scrollIntoView({ block: 'start' }))
  }, [])
  return (
    <Modal width={920} spec="T.6" top="7vh" style={{ height: '80vh', overflow: 'hidden' }}>
      <Title>Settings</Title>
      <div className="set-wrap">
        <nav className="set-nav">
          {SECTIONS.map((s) => (
            <button key={s.id} className={sec === s.id ? 'on' : ''} onClick={() => setSec(s.id)}>
              <span className="ic"><Icon name={s.icon} size={17} /></span>
              {s.id}
            </button>
          ))}
        </nav>
        <div className="set-body" key={sec}>
          {sec === 'Research' && <ResearchSection />}
          {sec === 'Windows' && <WindowsSection />}
          {sec === 'Shortcuts' && (
            <Sub id="keys" icon="keyboard" title="Shortcuts" sub="every action has a key" first>
              <div className="row-flex"><span className="grow">Learning hints (“Next time: Ctrl+S”) · reset hidden hints</span><Toggle on={true} onChange={() => useStore.setState({ hiddenHints: [] })} /></div>
              <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={() => useStore.getState().open('keymap')}><Icon name="keyboard" size={14} /> Edit shortcuts…</button>
            </Sub>
          )}
          {sec === 'Look' && (
            <>
              <Sub id="theme" icon="eye" title="Theme" sub="dark or light" first><ThemePick /></Sub>
              <Sub id="labels" icon="heading" title="Button labels" sub="icons, or icons and words"><LabelsPick /></Sub>
              <Sub id="tips" icon="hourglass" title="Tooltips" sub="how soon they show on hover"><TipSpeedPick /></Sub>
              <Sub id="rail" icon="layout" title="Rail" sub="order, keys, which panes show"><LayoutSettings /></Sub>
              <Sub id="side" icon="sidepanel" title="Side columns" sub="what the panes beside the focus area show"><SidePick /></Sub>
            </>
          )}
        </div>
      </div>
    </Modal>
  )
}

/** A number setting of Settings › Research (per computer). */
function ResearchNum({ k, label, unit, min, max }: { k: 'sessionGap' | 'historySize' | 'missingMin' | 'refsMax'; label: ReactNode; unit: string; min: number; max: number }): ReactNode {
  const r = useData((d) => d.research)
  return (
    <div className="row-flex">
      <span className="grow">{label}</span>
      <input
        className="fld"
        type="number"
        min={min}
        max={max}
        style={{ width: 80, padding: '4px 8px', textAlign: 'right' }}
        key={r[k]}
        defaultValue={r[k]}
        onBlur={(e) => {
          const v = Math.round(Number(e.target.value))
          if (Number.isFinite(v) && v >= min && v <= max && v !== r[k]) saveResearch({ [k]: v })
          else e.target.value = String(r[k])
        }}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
      <span className="muted" style={{ width: 56, fontSize: 12 }}>{unit}</span>
    </div>
  )
}
const saveResearch = (patch: Partial<ResearchSettings>): void => void api<ResearchSettings>('research:set', patch).then((research) => useData.setState({ research }))

/** Settings › Research: the current project, the two folders, Journeys (P1.8) and the clipboard (SH, P5.11). */
function ResearchSection(): ReactNode {
  const data = useData((d) => d.data)
  const r = useData((d) => d.research)
  const [cfg, setCfg] = useState<AppConfig | null>(null)
  const reload = (): void => void window.millex?.getConfig().then(setCfg)
  useEffect(reload, [])
  const toast = useStore.getState().toast
  /** PR · change one folder: pick it, then save both (the other as it is). */
  const change = async (which: 'research' | 'code'): Promise<void> => {
    const roots = cfg?.roots
    if (!roots || !window.millex) return useStore.getState().open('firstRun')
    const p = await window.millex.pickFolder(which === 'research' ? roots.researchRoot : roots.codeRoot)
    if (!p) return
    try {
      await window.millex.saveRoots(which === 'research' ? p : roots.researchRoot, which === 'code' ? p : roots.codeRoot)
      reload()
      toast(`${which === 'research' ? 'Research' : 'Code'} folder: ${pretty(p)}`, 'ok')
    } catch (e) {
      toast((e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), 'warn')
    }
  }
  const dir = (k: string, v: string | undefined, which: 'research' | 'code'): ReactNode => (
    <div className="set-dir">
      <span className="set-dir-ic"><Icon name="folder" size={16} /></span>
      <span className="set-dir-k">{k}</span>
      <span className="set-dir-v" title={v}>{v ? pretty(v) : 'not chosen'}</span>
      <button className="btn" disabled={!v} onClick={() => v && api('shell:openPath', v)}>Open</button>
      <button className="btn" onClick={() => void change(which)}>Change…</button>
    </div>
  )
  return (
    <>
      {data && (
        <Sub id="project" icon="folder" colour={projectColour(data.project).accent} title="Current project" sub={data.project.name} first>
          <span className="label">Name</span>
          <input className="fld" defaultValue={data.project.name} key={data.project.slug} onBlur={(e) => e.target.value !== data.project.name && api('project:rename', e.target.value)} />
          <ProjectColourPick slug={data.project.slug} colour={data.project.colour} />
          <span className="label">Code folders</span>
          {data.project.codeFolders.map((f) => (
            <div key={f} className="set-dir">
              <span className="set-dir-ic"><Icon name="code" size={15} /></span>
              <span className="set-dir-v">{pretty(f)}</span>
              <button className="btn" onClick={() => api('shell:openPath', f)}>Open</button>
            </div>
          ))}
          {data.project.codeFolders.length === 0 && <span className="muted" style={{ fontSize: 12 }}>None linked</span>}
          <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={() => api('project:linkCode')}>Link a code folder…</button>
        </Sub>
      )}
      <Sub id="directories" icon="folder" title="Directories" sub="where your research and code live">
        {dir('Research folder', cfg?.roots?.researchRoot, 'research')}
        <SyncCheck onSwitched={reload} />
        {dir('Code folder', cfg?.roots?.codeRoot, 'code')}
        <span className="muted" style={{ fontSize: 12, lineHeight: 1.5 }}>
          Research (OneDrive): items are plain JSON in items\, PDFs in papers\, each project in projects\&lt;name&gt;\ (notes, outputs, trails, shelf, map). Code (never OneDrive): git folders. Everything stays readable without mille-X.
        </span>
      </Sub>
      <Sub id="journeys" icon="feet" title="Journeys" sub={`a new session after ${r.sessionGap} min away`}>
        <ResearchNum k="sessionGap" label={<>New session after being away from mille-X for <span className="muted" style={{ fontSize: 11 }}>(reading counts as being there)</span></>} unit="minutes" min={5} max={600} />
      </Sub>
      <Sub id="clipboard" icon="clipboard" title="Clipboard" sub="history · Ctrl+Shift+V">
        <ResearchNum k="historySize" label="Copies kept (pinned ones are kept as well)" unit="copies" min={5} max={200} />
        <div className="row-flex">
          <span className="grow">Paste a passage copied from a paper into a note as a reference card <span className="muted" style={{ fontSize: 11 }}>(the history pastes plain)</span></span>
          <Toggle on={r.quotePaste} onChange={(v) => saveResearch({ quotePaste: v })} />
        </div>
      </Sub>
    </>
  )
}

/** Settings › Windows: settings of each pane, under its own icon (more panes will come). */
function WindowsSection(): ReactNode {
  const head = (t: 'library' | 'board' | 'claude' | 'notes'): { icon: IconName; colour: string } => ({ icon: META[t].icon as IconName, colour: META[t].color })
  return (
    <>
      <Sub id="library" {...head('library')} title="Library" sub="the Web (map) and its suggestions" first>
        <span className="label">Web · Around and Everything</span>
        <ResearchNum k="missingMin" label="Suggest a paper (Missing) when this many of yours cite it" unit="papers" min={1} max={20} />
        <ResearchNum k="refsMax" label="Read reference lists from up to (in the background, cached on this computer)" unit="PDFs" min={5} max={1000} />
      </Sub>
      <Sub id="board" {...head('board')} title="Board" sub="reminders and deadlines">
        <ReminderSettings />
      </Sub>
      <Sub id="claude" {...head('claude')} title="Claude" sub="your Claude plan, no API keys">
        <Row k="Claude Code" v="The claude CLI in an embedded terminal, logged in with your Claude plan. No API keys. Install: npm install -g @anthropic-ai/claude-code" />
        <Row k="claude.ai" v="Embedded web view, signed in with your account (persistent session)" />
        <Row k="CONTEXT.md" v="Written into the project's code folder" />
      </Sub>
      <Sub id="notes" {...head('notes')} title="Notes" sub="LaTeX macros">
        <MacrosSettings />
      </Sub>
    </>
  )
}

/** P11.6 · How long before a deadline to remind, by how far away the deadline is when it's set. */
function ReminderSettings(): ReactNode {
  const [s, setS] = useState<ReminderSettingsT | null>(null)
  const [text, setText] = useState<{ within: string; lead: string }[]>([])
  const [hours, setHours] = useState({ start: '', end: '' })
  const [days, setDays] = useState<number[]>(DEFAULT_WORK_HOURS.days)
  const [bad, setBad] = useState('')
  const toast = useStore.getState().toast
  const fallback: ReminderSettingsT = { tiers: DEFAULT_TIERS, hours: DEFAULT_WORK_HOURS, defaults: { tiers: DEFAULT_TIERS, hours: DEFAULT_WORK_HOURS } }
  const show = (r: ReminderSettingsT): void => {
    setS(r)
    setText(r.tiers.map((t) => ({ within: Number.isFinite(t.within) ? minutesLabel(t.within) : '', lead: minutesLabel(t.lead) })))
    setHours({ start: hhmm(r.hours.start), end: hhmm(r.hours.end) })
    setDays(r.hours.days)
    setBad('')
  }
  useEffect(() => {
    void loadReminderSettings().then((r) => show(r ?? fallback))
  }, [])
  const parsedTiers = (): DeadlineTier[] | null => {
    const out: DeadlineTier[] = []
    for (let i = 0; i < text.length; i++) {
      const within = i === text.length - 1 ? Infinity : parseMinutes(text[i].within)
      const lead = parseMinutes(text[i].lead)
      if (within === null || lead === null) return null
      out.push({ within, lead })
    }
    return out
  }
  const save = async (): Promise<void> => {
    const tiers = parsedTiers()
    const start = parseHhmm(hours.start)
    const end = parseHhmm(hours.end)
    if (start === null || end === null || start >= end) return setBad('Working hours: write them like 9:00 and 17:30, the start before the end.')
    if (!days.length) return setBad('Pick at least one working day.')
    if (!tiers) return setBad('Write times like 15 min, 1 h, 3 days, 2 weeks, 1 month.')
    show(await saveReminderSettings({ tiers, hours: { start, end, days } }))
    toast('Reminder settings saved · open deadlines retimed', 'ok')
  }
  const reset = async (): Promise<void> => {
    show(await saveReminderSettings({ tiers: null, hours: null }))
    toast('Reminder settings back to the defaults', 'ok')
  }
  const edit = (i: number, f: 'within' | 'lead', v: string): void => {
    setText(text.map((r, j) => (j === i ? { ...r, [f]: v } : r)))
    setBad('')
  }
  if (!s) return <span className="muted">Loading…</span>
  const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)
  const isDefault = same(s.tiers.map((t) => [t.within, t.lead]), s.defaults.tiers.map((t) => [t.within, t.lead])) && same(s.hours, s.defaults.hours)
  const fld = { width: 90, padding: '3px 8px' }
  return (
    <div className="col-flex" style={{ gap: 12 }} data-spec-id="P11.6">
      <span className="muted" style={{ fontSize: 12, lineHeight: 1.5 }}>
        A ticket can have a <strong>reminder</strong> (the card turns yellow until you open it) and a <strong>deadline</strong> (the
        card turns red some time before it and stays red until it's done). Notifications show in Windows when mille-X isn't
        in front. This computer only.
      </span>

      <div className="col-flex" style={{ gap: 6 }}>
        <span className="label">Working time</span>
        <div className="row-flex" style={{ gap: 4 }} role="group" aria-label="Working days">
          {[1, 2, 3, 4, 5, 6, 0].map((d) => {
            const on = days.includes(d)
            return (
              <button
                key={d}
                type="button"
                className={`btn sm${on ? ' on' : ''}`}
                style={{ width: 44, justifyContent: 'center', ...(on ? { background: 'var(--accent)', color: 'var(--accent-ink)', borderColor: 'var(--accent)' } : { color: 'var(--muted)' }) }}
                aria-pressed={on}
                onClick={() => { setDays(on ? days.filter((x) => x !== d) : [...days, d].sort()); setBad('') }}
              >
                {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d]}
              </button>
            )
          })}
        </div>
        <div className="row-flex" style={{ gap: 8, fontSize: 12.5 }}>
          <input className="fld" style={fld} value={hours.start} onChange={(e) => { setHours({ ...hours, start: e.target.value }); setBad('') }} placeholder="9:00" />
          <span className="muted">to</span>
          <input className="fld" style={fld} value={hours.end} onChange={(e) => { setHours({ ...hours, end: e.target.value }); setBad('') }} placeholder="17:00" />
        </div>
        <span className="muted" style={{ fontSize: 11.5, lineHeight: 1.5 }}>
          Deadline reminders that would fall outside working time come earlier instead: at the end of that working day,
          or the working day before (a Saturday reminder comes on Friday afternoon). Picking just a day gives reminders the
          start time and deadlines the end time. Reminders you set to an exact time stay where you put them.
        </span>
      </div>

      <div className="col-flex" style={{ gap: 6 }}>
        <span className="label">How long before a deadline</span>
        <span className="muted" style={{ fontSize: 11.5, lineHeight: 1.5 }}>
          Depends on how far away the deadline is when you set it: about a tenth of the time, rounded. A deadline under{' '}
          {NOW_MINUTES} min away is “now”.
        </span>
        {text.map((r, i) => {
          const last = i === text.length - 1
          return (
            <div key={i} className="row-flex" style={{ gap: 8, fontSize: 12.5 }}>
              <span style={{ width: 150 }}>{last ? (text.length > 1 ? `Further than ${text[i - 1].within || '…'}` : 'Any deadline') : 'Deadline up to'}</span>
              {!last ? <input className="fld" style={fld} value={r.within} onChange={(e) => edit(i, 'within', e.target.value)} /> : <span style={{ width: 90 }} />}
              <span className="muted">away → remind</span>
              <input className="fld" style={fld} value={r.lead} onChange={(e) => edit(i, 'lead', e.target.value)} />
              <span className="muted">before</span>
              {text.length > 1 && <button className="btn sm ghost" title="Remove this row" onClick={() => setText(text.filter((_, j) => j !== i))}>×</button>}
            </div>
          )
        })}
      </div>
      {bad && <span style={{ color: 'var(--bad)', fontSize: 12 }}>{bad}</span>}
      <div className="row-flex">
        <button className="btn" onClick={() => setText([...text.slice(0, -1), { within: '', lead: '' }, text[text.length - 1]])}>+ Row</button>
        <span className="spacer" />
        {!isDefault && <button className="btn ghost" onClick={() => void reset()}>Reset to defaults</button>}
        <button className="btn pri" onClick={() => void save()}>Save</button>
      </div>
    </div>
  )
}

/** 540 → "9:00" */
const hhmm = (m: number): string => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`
/** "9", "9:00", "17.30", "1730", "5pm" → minutes after midnight */
function parseHhmm(s: string): number | null {
  const m = s.trim().toLowerCase().match(/^(\d{1,2})(?:[:.h]?(\d{2}))?\s*(am|pm)?$/)
  if (!m) return null
  let h = Number(m[1])
  const min = Number(m[2] ?? 0)
  if (m[3] === 'pm' && h < 12) h += 12
  if (m[3] === 'am' && h === 12) h = 0
  return h <= 24 && min < 60 && h * 60 + min <= 24 * 60 ? h * 60 + min : null
}

const Row = ({ k, v, open }: { k: string; v: string; open?: string }): ReactNode => (
  <div className="col-flex" style={{ gap: 3 }}>
    <span className="label">{k}</span>
    <div className="row-flex">
      <span className="mono grow" style={{ fontSize: 12, color: 'var(--text-2)', background: 'var(--bg)', border: '1px solid var(--line)', borderRadius: 7, padding: '6px 9px' }}>{v}</span>
      {open && <button className="btn" onClick={() => api('shell:openPath', open)}>Open</button>}
    </div>
  </div>
)

/** PR.7 · the project's colour: a dark tint on the top bar and rail (and the phone's tabs, the iPad's
 *  sidebar); its bright form marks the project's things on the calendar. */
function ProjectColourPick({ slug, colour }: { slug: string; colour?: string }): ReactNode {
  const cur = projectColour({ slug, colour })
  const theme = useTheme((t) => t.theme)
  return (
    <div className="col-flex" style={{ gap: 6 }} data-spec-id="PR.7">
      <span className="label">Colour <span className="muted" style={{ textTransform: 'none', letterSpacing: 0, fontWeight: 400 }}>· tints the top bar and rail so you can see where you are; marks this project on the calendar</span></span>
      <div className="row-flex" style={{ gap: 6, flexWrap: 'wrap' }}>
        {PROJECT_COLOURS.map((c) => (
          <button
            key={c.id}
            className={`btn sm${cur.id === c.id ? ' on' : ''}`}
            style={{ background: chromeFrame(c, theme), display: 'inline-flex', alignItems: 'center', gap: 6, borderColor: cur.id === c.id ? c.accent : undefined, color: cur.id === c.id ? 'var(--text)' : undefined }}
            title={c.id === 'slate' ? 'No tint' : c.name}
            onClick={() => void api('project:colour', slug, c.id)}
          >
            <span className="proj-dot" style={{ background: c.accent, boxShadow: 'none' }} />
            {c.name}
          </button>
        ))}
        {colour && <button className="btn sm ghost" title="Back to the colour picked from its name" onClick={() => void api('project:colour', slug, null)}>Automatic</button>}
      </div>
    </div>
  )
}

export function ProjectSwitcher(): ReactNode {
  const s = useStore()
  const projects = useData((d) => d.projects)
  const current = useData((d) => d.data?.project.slug)
  const [archived, setArchived] = useState<{ slug: string; name: string; into: string; at: string }[]>([])
  useEffect(() => {
    if (window.millex) api<typeof archived>('project:archived').then(setArchived).catch(() => setArchived([]))
  }, [])
  // PR.1 keyboard: ↑ / ↓ move (wrapping), Enter switches. Starts on the current project, so Ctrl+P ↓ Enter is "the
  // next one". Caught before the global keys so the arrows don't also scroll a pane behind.
  const order = (['Big', 'Small'] as const).flatMap((size) => projects.filter((p) => p.size === size))
  const [cursor, setCursor] = useState<string | undefined>(current)
  const at = Math.max(0, order.findIndex((p) => p.slug === (cursor ?? current)))
  const live = useRef({ order, at })
  live.current = { order, at }
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement)?.closest?.('input, textarea, [contenteditable="true"]')) return
      const { order: o, at: i } = live.current
      if (!o.length) return
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') setCursor(o[(i + (e.key === 'ArrowDown' ? 1 : o.length - 1)) % o.length].slug)
      else if (e.key === 'Home' || e.key === 'End') setCursor(o[e.key === 'Home' ? 0 : o.length - 1].slug)
      else if (e.key === 'Enter') {
        if (o[i].slug === current) s.closeOverlay()
        else s.setProject(o[i].slug)
      } else return
      e.preventDefault()
      e.stopPropagation()
    }
    addEventListener('keydown', onKey, true)
    return () => removeEventListener('keydown', onKey, true)
  }, [current, s])
  useEffect(() => {
    document.querySelector('.proj-row.kb')?.scrollIntoView({ block: 'nearest' })
  }, [at])
  return (
    <Anchored anchor="T.1" width={380} spec="PR.1">
      <div className="col-flex" style={{ gap: 2 }}>
        {(['Big', 'Small'] as const).map((size) => {
          const list = projects.filter((p) => p.size === size)
          if (!list.length) return null
          return (
            <div key={size}>
              <div className="grp">{size}</div>
              {list.map((p) => (
                <div key={p.slug} className={`list-row proj-row${p.slug === current ? ' sel' : ''}${p.slug === order[at]?.slug ? ' kb' : ''}`} onClick={() => s.setProject(p.slug)} onMouseMove={() => p.slug !== order[at]?.slug && setCursor(p.slug)}>
                  <span className="proj-dot" style={{ background: projectColour(p).accent, boxShadow: 'none' }} />
                  <span className="grow">{p.name}</span>
                  <span className="muted" style={{ fontSize: 11 }}>{p.members.length} items</span>
                  {p.slug === current && <span style={{ color: 'var(--accent)' }}>✓</span>}
                </div>
              ))}
            </div>
          )
        })}
        {archived.length > 0 && (
          <div>
            <div className="grp">Merged</div>
            {archived.map((a) => (
              <div key={a.slug} className="list-row" style={{ cursor: 'default' }}>
                <span className="grow muted">{a.name} → {projects.find((p) => p.slug === a.into)?.name ?? a.into}</span>
                <button className="btn sm" onClick={async () => { await api('project:undoMerge', a.slug); s.closeOverlay(); s.toast(`Undid the merge · “${a.name}” is back`, 'ok') }}>Undo</button>
              </div>
            ))}
          </div>
        )}
        <div className="muted" style={{ fontSize: 11, padding: '4px 8px 0' }}>↑ ↓ to choose · Enter to switch · Esc to close</div>
        <div className="row-flex" style={{ borderTop: '1px solid var(--line)', paddingTop: 8, marginTop: 6, flexWrap: 'wrap' }}>
          <button className="btn pri" onClick={() => s.open('newProject')}>+ New project</button>
          {projects.some((p) => p.size === 'Small') && projects.some((p) => p.size === 'Big') && <button className="btn" onClick={() => s.open('merge')}>Merge into…</button>}
          <button className="btn" onClick={() => { s.closeOverlay(); s.setPane('library', { scope: 'all' }); s.openPane('library') }}>All items</button>
        </div>
      </div>
    </Anchored>
  )
}

export function NewProject(): ReactNode {
  const s = useStore()
  const data = useData((d) => d.data)
  const [name, setName] = useState('')
  const [size, setSize] = useState<'Big' | 'Small'>('Small')
  const [code, setCode] = useState<'new' | 'none'>('new')
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'project'
  const create = async (): Promise<void> => {
    if (!name.trim()) return
    await api('project:create', name.trim(), size, code)
    s.closeOverlay()
    s.toast(`Created “${name}”`, 'ok')
  }
  return (
    <Modal width={560} spec="PR.2">
      <Title sub="Projects are separate in the UI; sources are stored once and can be used by any project.">New project</Title>
      <span className="label">Name</span>
      <input className="fld" autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && create()} placeholder="e.g. Weekend · Koopman operators" />
      <div className="row-flex">
        <span className="label grow">Size</span>
        <Seg options={['Big', 'Small'] as const} value={size} onChange={setSize} />
      </div>
      <span className="label">Research folder</span>
      <span className="fld mono" style={{ fontSize: 12 }}>{pretty(data?.researchRoot)}\projects\{slug}</span>
      <span className="label">Code folder (local, never OneDrive)</span>
      {([['new', `New: ${pretty(data?.codeRoot)}\\${slug}`], ['none', 'No code (link one later in Settings › Research › Current project)']] as const).map(([k, l]) => (
        <div key={k} className={`list-row${code === k ? ' sel' : ''}`} style={{ border: '1px solid var(--line)' }} onClick={() => setCode(k)}>
          <span style={{ width: 14, height: 14, borderRadius: 7, border: `2px solid ${code === k ? 'var(--accent)' : 'var(--muted)'}`, background: code === k ? 'var(--accent)' : 'transparent' }} />
          <span className="grow mono" style={{ fontSize: 12 }}>{l}</span>
        </div>
      ))}
      <div className="row-flex" style={{ justifyContent: 'flex-end' }}>
        <button className="btn ghost" onClick={s.closeOverlay}>Cancel</button>
        <button className="btn pri" disabled={!name.trim()} onClick={create}>Create</button>
      </div>
    </Modal>
  )
}

export function Merge(): ReactNode {
  const s = useStore()
  const projects = useData((d) => d.projects)
  const current = useData((d) => d.data?.project.slug)
  const smalls = projects.filter((p) => p.size === 'Small')
  const bigs = projects.filter((p) => p.size === 'Big')
  const [small, setSmall] = useState(smalls.find((p) => p.slug === current)?.slug ?? smalls[0]?.slug ?? '')
  const [big, setBig] = useState(bigs.find((p) => p.slug !== small)?.slug ?? '')
  const [preview, setPreview] = useState<{ items: number; shared: number; notes: number; outputs: number; trails: number; clips: number } | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (small && big && small !== big) api<typeof preview>('project:mergePreview', small, big).then(setPreview).catch(() => setPreview(null))
    else setPreview(null)
  }, [small, big])
  const go = async (): Promise<void> => {
    setBusy(true)
    try {
      await api('project:merge', small, big)
      s.closeOverlay()
      const name = projects.find((p) => p.slug === small)?.name
      s.toast(`Merged “${name}” into ${projects.find((p) => p.slug === big)?.name} · undo from the project switcher`, 'ok')
    } catch (e) {
      s.toast((e as Error).message, 'warn')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal width={560} spec="PR.5">
      <Title sub="The small project's items join the big one and show up as one labelled theme on its map. Notes and outputs move across, trails, clips and code folders carry over, and the small project is archived. You can undo it.">Merge into…</Title>
      {smalls.length === 0 || bigs.length === 0 ? (
        <span className="muted" style={{ fontSize: 13 }}>You need at least one Small and one Big project.</span>
      ) : (
        <>
          <div className="row-flex">
            <select className="fld" value={small} onChange={(e) => setSmall(e.target.value)}>{smalls.map((p) => <option key={p.slug} value={p.slug}>{p.name}</option>)}</select>
            <span className="muted">→</span>
            <select className="fld" value={big} onChange={(e) => setBig(e.target.value)}>{bigs.filter((p) => p.slug !== small).map((p) => <option key={p.slug} value={p.slug}>{p.name}</option>)}</select>
          </div>
          {preview && (
            <div className="muted" style={{ fontSize: 12.5, lineHeight: 1.7 }}>
              {preview.items} items ({preview.shared} already shared) · {preview.notes} notes · {preview.outputs} outputs · {preview.trails} trail steps · {preview.clips} clips
            </div>
          )}
          <div className="row-flex" style={{ justifyContent: 'flex-end' }}>
            <button className="btn ghost" onClick={s.closeOverlay}>Cancel</button>
            <button className="btn pri" disabled={busy || !small || !big || small === big} onClick={go}>{busy ? 'Merging…' : 'Merge'}</button>
          </div>
        </>
      )}
    </Modal>
  )
}

export function Inbox(): ReactNode {
  const data = useData((d) => d.data)
  const s = useStore()
  const list = (data?.items ?? []).filter((i) => i.tags.includes('inbox'))
  return (
    <Anchored anchor="L" width={440} spec="PR.6" style={{ marginLeft: 60, marginTop: 40 }}>
      <strong style={{ fontSize: 14 }}>Inbox · from phone and iPad</strong>
      <div className="col-flex" style={{ gap: 2, marginTop: 8 }}>
        {list.length === 0 && <span className="muted" style={{ fontSize: 12 }}>Nothing waiting.</span>}
        {list.map((r) => (
          <div key={r.id} className="list-row" onClick={() => { s.closeOverlay(); openItem(r) }}>
            <span className="tag" style={{ color: 'var(--accent)' }}>PHONE</span>
            <span className="grow">{r.title}</span>
            <button className="btn sm" onClick={(e) => { e.stopPropagation(); void api('item:update', r.id, { tags: r.tags.filter((t) => t !== 'inbox') }) }}>Filed</button>
          </div>
        ))}
      </div>
    </Anchored>
  )
}

export function About(): ReactNode {
  const [env, setEnv] = useState<EnvInfo | null>(null)
  useEffect(() => {
    window.millex?.env().then(setEnv)
  }, [])
  return (
    <Modal width={480}>
      <div className="row-flex">
        <Logo size={30} />
        <strong style={{ fontSize: 20 }}>mille-X</strong>
        <span className="muted">a 1000× researcher</span>
      </div>
      <span className="muted" style={{ fontSize: 13, lineHeight: 1.6 }}>{env ? `${env.build} build · v${env.version} · ${env.commit} · ${env.os} · Electron ${env.electron}` : 'Browser preview.'}</span>
      <span className="muted" style={{ fontSize: 12 }}>MIT licensed · <Keys k="Ctrl+/" /> for all keys</span>
    </Modal>
  )
}
