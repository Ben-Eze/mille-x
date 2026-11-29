// Panels: O3 trail, T.5 devices + sync (DS), T.6 settings, PR.1 project switcher, PR.2 new project, PR.5 merge,
// PR.6 inbox, and About.
import { useEffect, useState, type ReactNode } from 'react'
import type { AppConfig, EnvInfo } from '@shared/api'
import { useStore } from '@/state/store'
import { run } from '@/commands/registry'
import { Keys, Seg, Toggle } from '@/components/ui'
import { DEVICES, INBOX, PROJECTS, TRAIL } from '@/mock/world'
import { Anchored, Modal, Title } from './Popover'
import { Logo } from '@/shell/TopBar'
import { pretty } from '@/state/env'

export function TrailPanel(): ReactNode {
  const s = useStore()
  const naming = !!s.overlay?.props?.naming
  const [name, setName] = useState(naming ? 'ML weather, sparse obs' : '')
  return (
    <Anchored anchor="T.3" width={460} spec="O3">
      <div className="col-flex" style={{ gap: 6 }}>
        <strong style={{ fontSize: 14 }}>Current trail</strong>
        <span className="muted" style={{ fontSize: 11 }}>Built automatically from “opened from”: every reference, link or search you follow.</span>
        {TRAIL.map((t, i) => (
          <div key={t.label} className={`list-row${i === s.trailPos ? ' sel' : ''}`} style={{ paddingLeft: 10 + i * 18 }} onClick={() => s.trailJump(i)}>
            {i > 0 && <span className="muted">└</span>}
            <span className="dot" style={{ background: 'var(--accent)' }} />
            <span className="grow">{t.title}</span>
            <span className="muted" style={{ fontSize: 11 }}>{t.time} · {t.how}</span>
          </div>
        ))}
        {naming && (
          <div className="row-flex">
            <input className="fld" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Thread name" />
            <button className="btn pri" onClick={() => { s.closeOverlay(); s.toast(`Named thread “${name}” · shown on the map at Threads zoom`, 'ok') }}>Save</button>
          </div>
        )}
        <div className="row-flex" style={{ flexWrap: 'wrap', marginTop: 4 }}>
          <button className="btn" onClick={() => { s.trailJump(Math.max(0, s.trailPos - 1)); s.closeOverlay() }}>Jump back <Keys k="Ctrl+[" /></button>
          <button className="btn" onClick={() => { s.closeOverlay(); s.toast('New trail starts from the current item', 'info') }}>Start new trail here</button>
          {!naming && <button className="btn" onClick={() => s.open({ id: 'trail', props: { naming: true } })}>Name this thread</button>}
          <button className="btn" onClick={() => { s.closeOverlay(); run('trail.map', 'mouse') }}>Show on map</button>
        </div>
      </div>
    </Anchored>
  )
}

const STATE_COLOUR = { connected: '#5FD39A', syncing: '#7FB8FF', offline: '#5A636E' }

export function DevicesPanel(): ReactNode {
  const toast = useStore((s) => s.toast)
  const [pair, setPair] = useState(false)
  return (
    <Anchored anchor="T.5" width={440} align="right" spec="T.5">
      <div className="col-flex" style={{ gap: 10 }}>
        <div className="col-flex" style={{ gap: 2 }}>
          <strong style={{ fontSize: 14 }}>Devices</strong>
          <span className="muted" style={{ fontSize: 11 }}>The laptop is the master copy. iPad and phone work offline and sync when they can reach it.</span>
        </div>
        {DEVICES.map((d) => (
          <div key={d.id} data-spec-id="DS.2" style={{ display: 'flex', gap: 10, alignItems: 'center', padding: 10, border: '1px solid var(--line)', borderRadius: 10, background: 'var(--bg-raised)' }}>
            <span style={{ fontSize: 20 }}>{d.id === 'ipad' ? '▭' : '▯'}</span>
            <div className="col-flex grow" style={{ gap: 2 }}>
              <span style={{ fontSize: 13, fontWeight: 600 }}>{d.name} <span style={{ color: STATE_COLOUR[d.state], fontWeight: 400, fontSize: 11 }}>● {d.state}</span></span>
              <span className="muted" style={{ fontSize: 11 }}>{d.detail}</span>
            </div>
            <button className="btn sm" onClick={() => toast(d.id === 'ipad' ? 'Sent current paper to iPad' : 'Queue: 3 captures waiting on the phone', 'info')}>{d.id === 'ipad' ? 'Send current paper' : 'View queue'}</button>
          </div>
        ))}
        <div data-spec-id="DS.3" style={{ fontSize: 12, color: 'var(--text-2)', lineHeight: 1.5 }}>
          <strong>Connection</strong> · Tailscale · <span className="mono" style={{ fontSize: 11 }}>https://laptop.tail-net.ts.net</span>
          <div className="muted" style={{ fontSize: 11 }}>No certificates to install; works away from home. Fallback: same Wi-Fi with a local certificate.</div>
        </div>
        {pair && (
          <div data-spec-id="DS.4" className="row-flex fadein" style={{ alignItems: 'flex-start', gap: 12 }}>
            <QR />
            <span className="muted" style={{ fontSize: 12, lineHeight: 1.5 }}>Scan with the iPad or phone camera, open in Safari, then Share › Add to Home Screen. It runs full screen and works offline from then on.</span>
          </div>
        )}
        <div className="row-flex">
          <button className="btn pri" onClick={() => toast('Synced · iPad up to date · phone unreachable (3 queued there)', 'info')}>Sync now</button>
          <button className="btn" onClick={() => setPair(!pair)}>Pair new device</button>
          <button className="btn ghost" style={{ marginLeft: 'auto' }} onClick={() => run('dev.companions')}>Preview companions ↗</button>
        </div>
      </div>
    </Anchored>
  )
}

function QR(): ReactNode {
  // Decorative placeholder pattern; Phase 9 renders a real QR with URL + one-time token.
  const cells = Array.from({ length: 21 * 21 }, (_, i) => {
    const x = i % 21
    const y = Math.floor(i / 21)
    const finder = (cx: number, cy: number): boolean => x >= cx && x < cx + 7 && y >= cy && y < cy + 7 && (x === cx || x === cx + 6 || y === cy || y === cy + 6 || (x >= cx + 2 && x <= cx + 4 && y >= cy + 2 && y <= cy + 4))
    if (finder(0, 0) || finder(14, 0) || finder(0, 14)) return true
    if ((x < 8 && y < 8) || (x > 12 && y < 8) || (x < 8 && y > 12)) return false
    return ((x * 7 + y * 13 + x * y) % 5) < 2
  })
  return (
    <svg width="120" height="120" viewBox="0 0 21 21" style={{ background: '#fff', padding: 6, borderRadius: 6, flexShrink: 0 }}>
      {cells.map((on, i) => on && <rect key={i} x={i % 21} y={Math.floor(i / 21)} width="1" height="1" fill="#111" />)}
    </svg>
  )
}

export function Settings(): ReactNode {
  const [tab, setTab] = useState<'Storage' | 'Devices' | 'Claude' | 'Keys' | 'Look'>('Storage')
  const [cfg, setCfg] = useState<AppConfig | null>(null)
  const sideMode = useStore((s) => s.sideMode)
  const setSideMode = useStore((s) => s.setSideMode)
  const [capture, setCapture] = useState<'ask' | 'all'>('ask')
  const [vim, setVim] = useState(false)
  useEffect(() => {
    window.millex?.getConfig().then(setCfg)
  }, [])
  return (
    <Modal width={720} spec="T.6">
      <Title>Settings</Title>
      <Seg options={['Storage', 'Devices', 'Claude', 'Keys', 'Look'] as const} value={tab} onChange={setTab} />
      {tab === 'Storage' && (
        <div className="col-flex" style={{ gap: 10 }}>
          <Row k="Research folder" v={cfg?.roots ? pretty(cfg.roots.researchRoot) : cfg?.skippedRoots ? 'not chosen' : '…'} />
          <Row k="Code folder" v={cfg?.roots ? pretty(cfg.roots.codeRoot) : '—'} />
          <Row k="Search index" v="Local cache on this computer, rebuilt from your files (Phase 4)" />
          <div className="row-flex">
            <button className="btn" onClick={() => useStore.getState().open('firstRun')}>Change folders…</button>
            <button className="btn" disabled>Rebuild index</button>
          </div>
        </div>
      )}
      {tab === 'Devices' && (
        <div className="col-flex" style={{ gap: 10 }}>
          <Row k="Connection" v="Tailscale (default) · fallback: same Wi-Fi + local certificate" />
          <Row k="Paired" v="iPad Pro · iPhone" />
          <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={() => useStore.getState().open('devices')}>Open devices panel</button>
        </div>
      )}
      {tab === 'Claude' && (
        <div className="col-flex" style={{ gap: 10 }}>
          <Row k="Claude Code" v="The claude CLI in an embedded terminal, logged in with your Claude plan. No API keys, ever." />
          <Row k="claude.ai" v="Embedded web view, signed in with your account" />
          <Row k="CONTEXT.md" v="Written into the project's code folder and gitignored" />
        </div>
      )}
      {tab === 'Keys' && (
        <div className="col-flex" style={{ gap: 10 }}>
          <div className="row-flex"><span className="grow">Optional Vim keys in Map, Reader, Notes</span><Toggle on={vim} onChange={setVim} /></div>
          <div className="row-flex"><span className="grow">Learning hints (“Next time: Ctrl+S”)</span><Toggle on={true} onChange={() => useStore.setState({ hiddenHints: [] })} /></div>
          <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={() => useStore.getState().open('keymap')}>Edit keymap…</button>
        </div>
      )}
      {tab === 'Look' && (
        <div className="col-flex" style={{ gap: 12 }}>
          <div className="row-flex">
            <span className="grow">Side columns <span className="muted" style={{ fontSize: 11 }}>(Q2 · auto: live previews ≥1600px, chips below)</span></span>
            <Seg options={['auto', 'full', 'chips', 'strip', 'hidden'] as const} value={sideMode} onChange={setSideMode} />
          </div>
          <div className="row-flex">
            <span className="grow">Shelf catches copies from other apps <span className="muted" style={{ fontSize: 11 }}>(Q7)</span></span>
            <Seg options={['ask', 'all'] as const} value={capture} onChange={setCapture} labels={{ ask: 'Ask', all: 'Always' }} />
          </div>
          <div className="row-flex">
            <span className="grow">Theme <span className="muted" style={{ fontSize: 11 }}>(Q8)</span></span>
            <Seg options={['Dark', 'Light'] as const} value="Dark" onChange={() => useStore.getState().toast('Light theme: open question Q8, not built yet', 'info')} />
          </div>
        </div>
      )}
    </Modal>
  )
}

const Row = ({ k, v }: { k: string; v: string }): ReactNode => (
  <div className="col-flex" style={{ gap: 3 }}>
    <span className="label">{k}</span>
    <span className="mono" style={{ fontSize: 12, color: 'var(--text-2)', background: 'var(--bg)', border: '1px solid var(--line)', borderRadius: 7, padding: '6px 9px' }}>{v}</span>
  </div>
)

export function ProjectSwitcher(): ReactNode {
  const s = useStore()
  return (
    <Anchored anchor="T.1" width={360} spec="PR.1">
      <div className="col-flex" style={{ gap: 2 }}>
        {(['Big', 'Small'] as const).map((size) => (
          <div key={size}>
            <div className="grp">{size}</div>
            {PROJECTS.filter((p) => p.size === size).map((p) => (
              <div key={p.id} className={`list-row${p.id === s.project ? ' sel' : ''}`} onClick={() => s.setProject(p.id)}>
                <span className="grow">{p.name}</span>
                <span className="muted" style={{ fontSize: 11 }}>{p.codeOnly ? 'code only' : `${p.items} items${p.repos ? ` · ${p.repos} repos` : ''}`}</span>
                {p.id === s.project && <span style={{ color: 'var(--accent)' }}>✓</span>}
              </div>
            ))}
          </div>
        ))}
        <div className="row-flex" style={{ borderTop: '1px solid var(--line)', paddingTop: 8, marginTop: 6, flexWrap: 'wrap' }}>
          <button className="btn pri" onClick={() => s.open('newProject')}>+ New project</button>
          <button className="btn" onClick={() => s.open('merge')}>Merge into…</button>
          <button className="btn" onClick={() => { s.closeOverlay(); s.setPane('library', { scope: 'all' }); s.openPane('library') }}>All projects</button>
        </div>
      </div>
    </Anchored>
  )
}

export function NewProject(): ReactNode {
  const s = useStore()
  const [name, setName] = useState('Weekend · Koopman operators')
  const [size, setSize] = useState<'Big' | 'Small'>('Small')
  const [code, setCode] = useState<'new' | 'link' | 'none'>('new')
  const [git, setGit] = useState(true)
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  return (
    <Modal width={560} spec="PR.2">
      <Title sub="Projects are separate in the UI; sources are stored once and can be used by any project.">New project</Title>
      <span className="label">Name</span>
      <input className="fld" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
      <div className="row-flex">
        <span className="label grow">Size</span>
        <Seg options={['Big', 'Small'] as const} value={size} onChange={setSize} />
      </div>
      <span className="label">Research folder (OneDrive)</span>
      <div className="row-flex">
        <span className="fld mono" style={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>…\mille-x\projects\{slug}</span>
        <button className="btn">Change</button>
      </div>
      <span className="label">Code folder (local, git)</span>
      {([['new', `New in D:\\mille-x\\${slug}`], ['link', 'Link an existing repo…'], ['none', 'No code']] as const).map(([k, l]) => (
        <div key={k} className={`list-row${code === k ? ' sel' : ''}`} style={{ border: '1px solid var(--line)' }} onClick={() => setCode(k)}>
          <span style={{ width: 14, height: 14, borderRadius: 7, border: `2px solid ${code === k ? 'var(--accent)' : 'var(--muted)'}`, background: code === k ? 'var(--accent)' : 'transparent' }} />
          <span className="grow mono" style={{ fontSize: 12 }}>{l}</span>
          {k === 'new' && code === 'new' && (
            <span className="row-flex" style={{ fontSize: 11 }} onClick={(e) => e.stopPropagation()}>git init <Toggle on={git} onChange={setGit} /></span>
          )}
        </div>
      ))}
      <div className="row-flex" style={{ justifyContent: 'flex-end' }}>
        <button className="btn ghost" onClick={s.closeOverlay}>Cancel</button>
        <button className="btn pri" onClick={() => { s.closeOverlay(); s.toast(`Created “${name}” (${size}) · placeholder: folders are created in Phase 4`, 'ok') }}>Create</button>
      </div>
    </Modal>
  )
}

export function Merge(): ReactNode {
  const s = useStore()
  const [from, setFrom] = useState('koopman')
  const [into, setInto] = useState('phd')
  return (
    <Modal width={540} spec="PR.5">
      <Title sub="The small project becomes one labelled theme on the big map. Notes and outputs move to <big>\notes\<small>\, trails and code links carry over, and the small project is archived. Undoable.">Merge into…</Title>
      <div className="row-flex">
        <select className="fld" value={from} onChange={(e) => setFrom(e.target.value)}>
          {PROJECTS.filter((p) => p.size === 'Small').map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <span className="muted">→</span>
        <select className="fld" value={into} onChange={(e) => setInto(e.target.value)}>
          {PROJECTS.filter((p) => p.size === 'Big' && !p.codeOnly).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>
      <div className="muted" style={{ fontSize: 12, lineHeight: 1.6 }}>
        9 items join (2 already shared) · 3 notes · 1 trail · appears as theme “Koopman operators”
      </div>
      <div className="row-flex" style={{ justifyContent: 'flex-end' }}>
        <button className="btn ghost" onClick={s.closeOverlay}>Cancel</button>
        <button className="btn pri" onClick={() => { s.closeOverlay(); s.toast('Merged (mock) · [Undo] would restore both projects exactly', 'ok') }}>Merge</button>
      </div>
    </Modal>
  )
}

export function Inbox(): ReactNode {
  const s = useStore()
  return (
    <Anchored anchor="L" width={420} spec="PR.6" style={{ marginLeft: 60, marginTop: 40 }}>
      <strong style={{ fontSize: 14 }}>Inbox · from phone and iPad</strong>
      <div className="col-flex" style={{ gap: 2, marginTop: 8 }}>
        {INBOX.map((r) => (
          <div key={r.text} className="list-row">
            <span className="tag" style={{ color: 'var(--accent)' }}>{r.tag}</span>
            <span className="grow">{r.text}</span>
            <span className="muted" style={{ fontSize: 11 }}>{r.time}</span>
            <button className="btn sm" onClick={() => s.toast('Filed to PhD · ML weather', 'ok')}>File to…</button>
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
      <span className="muted" style={{ fontSize: 13, lineHeight: 1.6 }}>
        UI prototype with mock data (Phases 0–1). {env ? `${env.build} build · v${env.version} · ${env.commit} · ${env.os} · Electron ${env.electron}` : 'Browser preview.'}
      </span>
      <span className="muted" style={{ fontSize: 12 }}>Try <Keys k="Ctrl+K" /> then “scene” to walk through every mock screen, or <Keys k="Ctrl+/" /> for all keys.</span>
    </Modal>
  )
}
