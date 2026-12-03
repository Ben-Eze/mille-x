// D2 · phone companion: Capture (D2.1–D2.5), Shelf (DS.5 shared shelf), Read.
import { useState, type ReactNode } from 'react'
import { TAG_COLOURS } from '@/components/colours'
import { copyText, pdfUrl, standalone, sync, useCmp } from './state'
import { canRecord, preparePhoto, queueUpload, VoiceRecorder } from './media'

type Tab = 'Capture' | 'Shelf' | 'Read'

export function Phone(): ReactNode {
  const [tab, setTab] = useState<Tab>('Capture')
  const toast = useCmp((s) => s.toast)
  const paired = useCmp((s) => s.paired)
  return (
    <div className="cmp" data-spec-id="D2" style={{ position: 'relative' }}>
      {!paired ? <Unpaired /> : tab === 'Capture' ? <CaptureTab /> : tab === 'Shelf' ? <ShelfTab /> : <ReadTab />}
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

export function Unpaired(): ReactNode {
  return (
    <div className="ph-body safe-top" style={{ justifyContent: 'center', textAlign: 'center', gap: 14, maxWidth: 560, margin: '0 auto' }}>
      <strong style={{ fontSize: 22 }}>Pair with your laptop</strong>
      {standalone() ? (
        // DS.4: a Home Screen app has its own storage, so Safari's pairing doesn't reach it
        <span className="muted" style={{ lineHeight: 1.5 }}>
          This Home Screen app isn't paired: it keeps its own storage, separate from Safari. Delete this icon, then in mille-X open Devices › Pair new device, scan the QR code, and in Safari use Share › Add to Home Screen. The new icon opens paired.
        </span>
      ) : (
        <span className="muted" style={{ lineHeight: 1.5 }}>In mille-X on the laptop open Devices (top bar) › Pair new device, then scan the QR code with this device's camera. Both must be on the same Wi-Fi.</span>
      )}
    </div>
  )
}

function Status(): ReactNode {
  const online = useCmp((s) => s.online)
  const queued = useCmp((s) => s.captures.filter((c) => c.status === 'queued').length + s.inkQueue.length)
  return (
    <span className="status-pill" onClick={() => void sync()} title="Tap to sync now">
      <span className="dot" style={{ background: online ? 'var(--green)' : 'var(--faint)' }} />
      {online ? `Laptop connected${queued ? ` · syncing ${queued}` : ''}` : `Laptop away${queued ? ` · ${queued} queued` : ''}`}
    </span>
  )
}

function CaptureTab(): ReactNode {
  const [text, setText] = useState('')
  const [attach, setAttach] = useState<'Inbox' | 'Current trail' | 'Pick item' | 'Ticket'>('Inbox')
  const [item, setItem] = useState('')
  const [saved, setSaved] = useState(false)
  const { captures, capture, online, say, remote } = useCmp()
  const save = (): void => {
    if (!text.trim()) return say('Paste or type something first')
    capture(text.trim(), attach, attach === 'Pick item' ? item : undefined)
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
        <span className="muted" style={{ fontSize: 13 }}>Paste a link, text or a Claude reply</span>
        <textarea data-spec-id="D2.1" className="capture-box" value={text} onChange={(e) => setText(e.target.value)} placeholder="https://arxiv.org/abs/… or any text" />
        <div className="row-flex" style={{ gap: 10 }}>
          <button className="btn big grow" onClick={async () => { try { const t = await navigator.clipboard.readText(); if (t) setText(t) } catch { say('Long-press the box and choose Paste') } }}>📋 Paste</button>
          <Voice />
          <Photo caption={text} onDone={() => setText('')} />
        </div>
        <span className="muted" style={{ fontSize: 13 }}>Attach to</span>
        <div className="seg" data-spec-id="D2.4">
          {(['Inbox', 'Current trail', 'Pick item', 'Ticket'] as const).map((a) => (
            <button key={a} className={a === attach ? 'on' : ''} onClick={() => setAttach(a)}>{a}</button>
          ))}
        </div>
        {attach === 'Ticket' && <span style={{ fontSize: 13, color: 'var(--text-2)' }}>New Backlog ticket on the laptop's board · first line is the title</span>}
        {attach === 'Current trail' && <span style={{ fontSize: 13, color: 'var(--text-2)' }}>{remote?.trail ? `After: ${remote.trail}` : 'The laptop’s current trail'}</span>}
        {attach === 'Pick item' && (
          <select className="fld" value={item} onChange={(e) => setItem(e.target.value)}>
            <option value="">Choose an item…</option>
            {(remote?.items ?? []).map((i) => <option key={i.id} value={i.id}>{i.title.slice(0, 60)}</option>)}
          </select>
        )}
        <button className="btn pri big" onClick={save} style={{ fontSize: 16 }}>{saved ? (online ? '✓ Saved · on laptop' : '✓ Saved · will sync') : 'Save'}</button>
        <span className="muted" style={{ fontSize: 13 }}>Recent</span>
        <div data-spec-id="D2.5">
          {captures.length === 0 && <span className="muted" style={{ fontSize: 12 }}>Nothing captured from this phone yet.</span>}
          {captures.map((c) => (
            <div key={c.id} className="recent">
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.text}</span>
              <span style={{ fontSize: 11, color: c.status === 'queued' ? 'var(--accent)' : 'var(--green)' }}>{c.status === 'queued' ? 'queued' : 'on laptop ✓'} · {c.attach} · {c.time}</span>
            </div>
          ))}
        </div>
      </div>
    </>
  )
}

function ShelfTab(): ReactNode {
  const { remote, say, online, capture } = useCmp()
  const [manual, setManual] = useState('')
  return (
    <>
      <div className="ph-head safe-top">
        <strong style={{ fontSize: 24 }}>Shelf</strong>
        <Status />
      </div>
      <div className="ph-body" data-spec-id="DS.5">
        {!online && <span style={{ fontSize: 12, color: 'var(--muted)' }}>● Showing the last synced shelf · new items sync when the laptop is reachable</span>}
        <div className="row-flex">
          <input className="fld" placeholder="Paste here to send to the laptop shelf" value={manual} onChange={(e) => setManual(e.target.value)} />
          <button className="btn pri" onClick={() => { if (manual.trim()) { capture(manual.trim(), 'Inbox'); setManual(''); say('Sent to the laptop shelf') } }}>Send</button>
        </div>
        <span className="label">From the laptop · tap a card to copy it</span>
        {(remote?.shelf ?? []).length === 0 && <span className="muted" style={{ fontSize: 12 }}>The laptop's shelf is empty.</span>}
        {(remote?.shelf ?? []).map((c) => (
          <div key={c.id} className="m-card" onClick={() => say(copyText(c.url ?? c.text) ? 'Copied' : 'Select and copy manually')}>
            <span className="tag" style={{ color: TAG_COLOURS[c.tag] }}>{c.tag}</span>
            <div className="txt">
              <span>{c.text}</span>
              <span className="muted" style={{ fontSize: 12 }}>{c.src}</span>
            </div>
          </div>
        ))}
      </div>
    </>
  )
}

function ReadTab(): ReactNode {
  const remote = useCmp((s) => s.remote)
  return (
    <>
      <div className="ph-head safe-top">
        <strong style={{ fontSize: 24 }}>Read</strong>
        <Status />
      </div>
      <div className="ph-body">
        <span className="label">Reading list from the laptop</span>
        {(remote?.reading ?? []).length === 0 && <span className="muted" style={{ fontSize: 12 }}>Send papers with Ctrl+I on the laptop.</span>}
        {(remote?.reading ?? []).map((r) => (
          <a key={r.id} className="m-card" href={pdfUrl(r.id)} target="_blank" rel="noreferrer" style={{ color: 'inherit', textDecoration: 'none' }}>
            <span className="tag" style={{ color: '#E58B6B' }}>PDF</span>
            <div className="txt">
              <span>{r.title}</span>
              <span className="muted" style={{ fontSize: 12 }}>{r.short}{r.page && r.pages ? ` · p.${r.page}/${r.pages}` : ''}</span>
            </div>
          </a>
        ))}
      </div>
    </>
  )
}

function Photo({ caption, onDone }: { caption: string; onDone: () => void }): ReactNode {
  const { say } = useCmp()
  return (
    <label className="btn big grow" data-spec-id="D2.3" style={{ cursor: 'pointer' }}>
      📷 Photo
      <input type="file" accept="image/*" capture="environment" style={{ display: 'none' }} onChange={async (e) => {
        const f = e.target.files?.[0]
        e.target.value = ''
        if (!f) return
        const { data, thumb } = await preparePhoto(f)
        await queueUpload({ id: `ph-${Date.now()}`, kind: 'photo', mime: 'image/jpeg', data, thumb, caption: caption.trim() || undefined, time: new Date().toTimeString().slice(0, 5) })
        useCmp.setState((s) => ({ uploadsPending: s.uploadsPending + 1 }))
        onDone()
        say('Photo saved · goes to the laptop inbox')
        void sync()
      }} />
    </label>
  )
}

function Voice(): ReactNode {
  const { say } = useCmp()
  const [rec, setRec] = useState<VoiceRecorder | null>(null)
  const [secs, setSecs] = useState(0)
  const [live, setLive] = useState('')
  const start = async (): Promise<void> => {
    if (!canRecord()) return say('Voice needs the secure address (Devices › Secure address on the laptop)')
    const r = new VoiceRecorder()
    r.onTranscript = setLive
    try {
      await r.start()
    } catch {
      return say('Microphone access was blocked')
    }
    setRec(r)
    setSecs(0)
    setLive('')
    const t0 = Date.now()
    const t = setInterval(() => (r ? setSecs(Math.round((Date.now() - t0) / 1000)) : clearInterval(t)), 500)
    ;(r as unknown as { _t: ReturnType<typeof setInterval> })._t = t
  }
  const stop = async (): Promise<void> => {
    if (!rec) return
    clearInterval((rec as unknown as { _t: ReturnType<typeof setInterval> })._t)
    const out = await rec.stop()
    setRec(null)
    await queueUpload({ id: `vo-${Date.now()}`, kind: 'voice', mime: out.mime, data: out.data, transcript: out.transcript || undefined, seconds: out.seconds, time: new Date().toTimeString().slice(0, 5) })
    useCmp.setState((s) => ({ uploadsPending: s.uploadsPending + 1 }))
    say(out.transcript ? 'Voice note + transcript saved' : 'Voice note saved')
    void sync()
  }
  return rec ? (
    <button className="btn big grow" data-spec-id="D2.2" onClick={stop} style={{ borderColor: '#FF5C5C', color: '#FF8A8A', flexDirection: 'column', gap: 2 }}>
      ■ Stop · {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}
      {live && <span style={{ fontSize: 11, color: 'var(--muted)', maxWidth: 140, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{live}</span>}
    </button>
  ) : (
    <button className="btn big grow" data-spec-id="D2.2" onClick={start} title={canRecord() ? 'Record a voice note' : 'Needs the secure address (HTTPS)'}>🎙 Voice</button>
  )
}
