// D2.1–D2.5 · ＋ on the phone: whatever you have, wherever it goes. A thought → a note; a task → a ticket; a link or
// text → the inbox (the laptop fetches papers from links); a photo or voice note → the inbox. And the shared shelf
// (DS.5): what the laptop clipped, to copy here.
import { useState, type ReactNode } from 'react'
import { TAG_COLOURS } from '@/components/colours'
import { copyText, send, sync, useCmp } from './state'
import { canRecord, preparePhoto, queueUpload, VoiceRecorder } from './media'
import { I, Seg, Sheet, Empty } from './ui'

type Dest = 'note' | 'ticket' | 'inbox'

export function CaptureSheet({ onClose }: { onClose: () => void }): ReactNode {
  const [text, setText] = useState('')
  const looksLink = /^\s*(https?:\/\/|10\.\d{4,}\/|arxiv:|\d{4}\.\d{4,5})/i.test(text)
  const [dest, setDest] = useState<Dest | null>(null)
  const to: Dest = dest ?? (looksLink ? 'inbox' : 'note')
  const { capture, say } = useCmp()
  const save = (): void => {
    const t = text.trim()
    if (!t) return say('Type or paste something first')
    const first = t.split('\n')[0]
    if (to === 'note') send({ kind: 'note.new', title: first.length <= 70 ? first : '', body: first.length <= 70 ? t.split('\n').slice(1).join('\n').trim() : t })
    else if (to === 'ticket') send({ kind: 'ticket.new', title: first.slice(0, 140), body: t.split('\n').slice(1).join('\n').trim() || undefined })
    else capture(t, 'Inbox')
    say(`${to === 'note' ? 'Note' : to === 'ticket' ? 'Ticket' : 'Sent to the inbox'}${useCmp.getState().online ? '' : ' · queued'}`)
    onClose()
  }
  return (
    <Sheet title="Capture" onClose={onClose}>
      <textarea className="c-fld" autoFocus style={{ minHeight: 150 }} placeholder="A thought, a task, a link…" value={text} onChange={(e) => setText(e.target.value)} />
      <Seg options={['note', 'ticket', 'inbox'] as const} value={to} onChange={setDest} labels={{ note: 'Note', ticket: 'Ticket', inbox: 'Inbox' }} />
      <span className="muted" style={{ fontSize: 12 }}>{to === 'note' ? 'A new note in the project (first line = title).' : to === 'ticket' ? 'A Backlog ticket (first line = title).' : 'The laptop’s inbox and shelf; a paper link is fetched and added to the library.'}</span>
      <button className="btn big pri" onClick={save}>Save</button>
      <div className="row-flex" style={{ gap: 8 }}>
        <Photo caption={text} onDone={onClose} />
        <Voice />
      </div>
    </Sheet>
  )
}

function Photo({ caption, onDone }: { caption: string; onDone: () => void }): ReactNode {
  const { say } = useCmp()
  return (
    <label className="btn big grow" data-spec-id="D2.3" style={{ cursor: 'pointer', justifyContent: 'center' }}>
      <I n="camera" s={18} /> Photo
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
  const [timer, setTimer] = useState<ReturnType<typeof setInterval> | null>(null)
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
    setTimer(setInterval(() => setSecs(Math.round((Date.now() - t0) / 1000)), 500))
  }
  const stop = async (): Promise<void> => {
    if (!rec) return
    if (timer) clearInterval(timer)
    const out = await rec.stop()
    setRec(null)
    await queueUpload({ id: `vo-${Date.now()}`, kind: 'voice', mime: out.mime, data: out.data, transcript: out.transcript || undefined, seconds: out.seconds, time: new Date().toTimeString().slice(0, 5) })
    useCmp.setState((s) => ({ uploadsPending: s.uploadsPending + 1 }))
    say(out.transcript ? 'Voice note + transcript saved' : 'Voice note saved')
    void sync()
  }
  return rec ? (
    <button className="btn big grow" data-spec-id="D2.2" onClick={stop} style={{ borderColor: '#FF5C5C', color: 'var(--bad)', flexDirection: 'column', gap: 2 }}>
      ■ Stop · {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}
      {live && <span style={{ fontSize: 11, color: 'var(--muted)', maxWidth: 140, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{live}</span>}
    </button>
  ) : (
    <button className="btn big grow" data-spec-id="D2.2" onClick={start} title={canRecord() ? 'Record a voice note' : 'Needs the secure address (HTTPS)'}><I n="mic" s={18} /> Voice</button>
  )
}

export function ShelfSheet({ onClose }: { onClose: () => void }): ReactNode {
  const { remote, say, online } = useCmp()
  return (
    <Sheet title="Shelf" onClose={onClose} tall>
      <span className="muted" style={{ fontSize: 13 }}>What you clipped on the laptop{online ? '' : ' (last synced)'} · tap to copy</span>
      {(remote?.shelf ?? []).length === 0 && <Empty>The laptop's shelf is empty.</Empty>}
      {(remote?.shelf ?? []).map((c) => (
        <button key={c.id} className="c-row" style={{ alignItems: 'flex-start' }} onClick={() => say(copyText(c.url ?? c.text) ? 'Copied' : 'Select and copy manually')}>
          <span className="c-chip" style={{ color: TAG_COLOURS[c.tag] }}>{c.tag}</span>
          <div className="col-flex grow" style={{ gap: 2, minWidth: 0, textAlign: 'left' }}>
            <span className="clamp2">{c.text}</span>
            <span className="muted" style={{ fontSize: 12 }}>{c.src}</span>
          </div>
        </button>
      ))}
    </Sheet>
  )
}
