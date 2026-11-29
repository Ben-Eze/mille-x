// D2 · phone companion: Capture (D2.1–D2.5), Shelf (DS.5 shared shelf), Read.
import { useState, type ReactNode } from 'react'
import { TAG_COLOURS, SRC } from '@/mock/world'
import { Lines } from '@/components/ui'
import { SENT, useCmp } from './state'

type Tab = 'Capture' | 'Shelf' | 'Read'

export function Phone(): ReactNode {
  const [tab, setTab] = useState<Tab>('Capture')
  const toast = useCmp((s) => s.toast)
  return (
    <div className="cmp" data-spec-id="D2" style={{ position: 'relative' }}>
      {tab === 'Capture' && <CaptureTab />}
      {tab === 'Shelf' && <ShelfTab />}
      {tab === 'Read' && <ReadTab />}
      {toast && <div className="m-toast fadein">{toast}</div>}
      <div className="ph-tabs safe-bottom">
        {(['Capture', 'Shelf', 'Read'] as const).map((t) => (
          <button key={t} className={t === tab ? 'on' : ''} onClick={() => setTab(t)}>
            <span className="ic" />
            {t}
          </button>
        ))}
      </div>
    </div>
  )
}

function Status(): ReactNode {
  const online = useCmp((s) => s.online)
  const queued = useCmp((s) => s.captures.filter((c) => c.status === 'queued').length)
  const setOnline = useCmp((s) => s.setOnline)
  return (
    <span className="status-pill" onClick={() => setOnline(!online)} title="Tap to simulate the laptop coming in/out of reach">
      <span className="dot" style={{ background: online ? 'var(--green)' : 'var(--faint)' }} />
      {online ? 'Laptop connected' : `Laptop away${queued ? ` · ${queued} queued` : ''}`}
    </span>
  )
}

function CaptureTab(): ReactNode {
  const [text, setText] = useState('')
  const [attach, setAttach] = useState<'Inbox' | 'Current trail' | 'Pick item'>('Current trail')
  const [saved, setSaved] = useState(false)
  const { captures, capture, online, say } = useCmp()
  const save = (): void => {
    if (!text.trim()) return say('Paste or type something first')
    capture(text, attach)
    setText('')
    setSaved(true)
    setTimeout(() => setSaved(false), 1600)
  }
  return (
    <>
      <div className="ph-head safe-top">
        <strong style={{ fontSize: 24 }}>Capture</strong>
        <Status />
      </div>
      <div className="ph-body">
        <span className="muted" style={{ fontSize: 13 }}>Paste a link, text or Claude summary</span>
        <textarea data-spec-id="D2.1" className="capture-box" value={text} onChange={(e) => setText(e.target.value)} placeholder="Most global ML models (GraphCast, Pangu-Weather) are trained on ERA5…" />
        <div className="row-flex" style={{ gap: 10 }}>
          <button className="btn big grow" data-spec-id="D2.2" onClick={async () => { const t = await navigator.clipboard?.readText?.().catch(() => ''); if (t) setText(t); else say('Clipboard is empty or blocked') }}>📋 Paste</button>
          <button className="btn big grow" onClick={() => say('Voice notes: transcript arrives later')}>🎙 Voice</button>
          <button className="btn big grow" data-spec-id="D2.3" onClick={() => say('Photo capture: placeholder')}>📷 Photo</button>
        </div>
        <span className="muted" style={{ fontSize: 13 }}>Attach to</span>
        <div className="seg" data-spec-id="D2.4">
          {(['Inbox', 'Current trail', 'Pick item'] as const).map((a) => (
            <button key={a} className={a === attach ? 'on' : ''} onClick={() => setAttach(a)}>{a}</button>
          ))}
        </div>
        <span style={{ fontSize: 13, color: 'var(--text-2)' }}>{attach === 'Current trail' ? 'Lam 2023 › Rasp 2024 › Allen 2025' : attach === 'Inbox' ? 'Filed on the laptop later' : 'Allen 2025 · Aardvark Weather ▾'}</span>
        <button className="btn pri big" onClick={save} style={{ fontSize: 16 }}>
          {saved ? (online ? '✓ Saved · on laptop' : '✓ Saved · will sync') : 'Save'}
        </button>
        <span className="muted" style={{ fontSize: 13 }}>Recent</span>
        <div data-spec-id="D2.5">
          {captures.map((c) => (
            <div key={c.id} className="recent">
              <span>{c.text}</span>
              <span style={{ fontSize: 11, color: c.status === 'queued' ? 'var(--accent)' : 'var(--green)' }}>
                {c.status === 'queued' ? 'queued' : 'on laptop ✓'} · {c.attach} · {c.time}
              </span>
            </div>
          ))}
        </div>
      </div>
    </>
  )
}

function ShelfTab(): ReactNode {
  const { shelf, captures, say, online } = useCmp()
  const queued = captures.filter((c) => c.status === 'queued')
  const copy = (t: string): void => {
    navigator.clipboard?.writeText(t).catch(() => undefined)
    say('Copied to iPhone clipboard')
  }
  return (
    <>
      <div className="ph-head safe-top">
        <strong style={{ fontSize: 24 }}>Shelf</strong>
        <Status />
      </div>
      <div className="ph-body" data-spec-id="DS.5">
        {!online && <span style={{ fontSize: 12, color: 'var(--muted)' }}>● Offline · {queued.length} queued · syncs when the laptop is reachable</span>}
        <button className="btn big" onClick={async () => { const t = await navigator.clipboard?.readText?.().catch(() => ''); if (t) { useCmp.getState().capture(t, 'Inbox'); say('Sent to the laptop shelf') } else say('iOS asks “Allow Paste” here') }}>
          Paste from clipboard → shelf
        </button>
        <span className="label">From the laptop · tap a card to copy it</span>
        {shelf.map((c) => (
          <div key={c.id} className="m-card" onClick={() => copy(c.text)}>
            <span className="tag" style={{ color: TAG_COLOURS[c.tag] }}>{c.tag}</span>
            <div className="txt">
              <span>{c.text}</span>
              <span className="muted" style={{ fontSize: 12 }}>{c.src}</span>
            </div>
          </div>
        ))}
        {queued.length > 0 && <span className="label">From this phone · queued</span>}
        {queued.map((c) => (
          <div key={c.id} className="m-card">
            <span className="tag" style={{ color: 'var(--accent)' }}>PHONE</span>
            <div className="txt">
              <span>{c.text}</span>
              <span style={{ fontSize: 12, color: 'var(--accent)' }}>queued · {c.time}</span>
            </div>
          </div>
        ))}
        <div className="muted" style={{ fontSize: 12, lineHeight: 1.5, marginTop: 6 }}>
          From other apps: the optional “Send to mille-X” Shortcut in the share sheet or on Back Tap files anything you copy (web apps can't be iOS share targets).
        </div>
      </div>
    </>
  )
}

function ReadTab(): ReactNode {
  const [open, setOpen] = useState<string | null>(null)
  if (open) {
    const s = SRC[open]
    return (
      <>
        <div className="ph-head safe-top">
          <button className="btn" onClick={() => setOpen(null)}>‹ Back</button>
          <span className="muted" style={{ fontSize: 12 }}>p.1 / 21</span>
        </div>
        <div className="ph-body" style={{ background: '#2A2F36' }}>
          <div className="paper" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ font: '600 17px/1.3 var(--serif)' }}>{s.t}</div>
            <div style={{ font: '12px var(--serif)', color: '#55524B' }}>{s.authors}</div>
            <Lines n={8} paper />
            <div className="hl" style={{ height: 18 }} />
            <Lines n={10} paper />
          </div>
        </div>
      </>
    )
  }
  return (
    <>
      <div className="ph-head safe-top">
        <strong style={{ fontSize: 24 }}>Read</strong>
        <Status />
      </div>
      <div className="ph-body">
        <span className="label">Stored on this phone</span>
        {[SRC.aardvark, ...SENT].map((s) => (
          <div key={s.id} className="m-card" onClick={() => setOpen(s.id)}>
            <span className="tag" style={{ color: '#E58B6B' }}>PDF</span>
            <div className="txt">
              <span>{s.short}</span>
              <span className="muted" style={{ fontSize: 12 }}>{s.venue} · {s.year}</span>
            </div>
          </div>
        ))}
      </div>
    </>
  )
}
