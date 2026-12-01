// O9 · New ticket (Ctrl+Alt+N from anywhere, leader b n): the selection or clipboard arrives as a quote with a reference
// back to its source (paper + page, web page, note, code line). Title is the only thing you type. Enter → Backlog.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { STATUS_LABEL, TYPES, type Ticket, type TicketStatus, type TicketType } from '@shared/tickets'
import { useStore } from '@/state/store'
import { api } from '@/state/data'
import type { TicketDraft } from '@/state/tickets'
import { Check, Seg } from '@/components/ui'

const COLS: TicketStatus[] = ['backlog', 'todo', 'doing']
const TYPE_LABEL: Record<TicketType, string> = { task: 'Task', bug: 'Bug', idea: 'Idea' }

export function NewTicket(): ReactNode {
  const s = useStore()
  const draft = (s.overlay?.props?.draft as TicketDraft | undefined) ?? { title: '', body: '', refs: [], from: '' }
  const [title, setTitle] = useState(draft.title)
  const [body, setBody] = useState(draft.body)
  const [refs, setRefs] = useState(draft.refs)
  const [type, setType] = useState<TicketType>('task')
  const [status, setStatus] = useState<TicketStatus>((s.overlay?.props?.status as TicketStatus) ?? 'backlog')
  const [star, setStar] = useState(false)
  const [labels, setLabels] = useState('')
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => input.current?.focus(), [])

  const save = async (starIt = star): Promise<void> => {
    if (busy) return
    const firstWords = body.replace(/^>\s?/gm, '').split('\n').find((l) => l.trim() && !l.startsWith('—'))?.trim().split(/\s+/).slice(0, 8).join(' ')
    const t = title.trim() || (firstWords ? `About: ${firstWords}${firstWords.length > 40 ? '…' : ''}` : '')
    if (!t) return input.current?.focus()
    setBusy(true)
    try {
      const made = await api<Ticket>('board:create', { title: t, body, refs, type, status, star: starIt || undefined, labels: labels.split(',').map((x) => x.trim()).filter(Boolean) })
      s.closeOverlay()
      s.toast(`${made.key} added to ${STATUS_LABEL[status]}${starIt ? ' · starred' : ''}`, 'ok')
    } catch (e) {
      s.toast(`Couldn't create the ticket: ${(e as Error).message}`, 'warn')
      setBusy(false)
    }
  }

  return (
    <>
      <div className="scrim" onMouseDown={s.closeOverlay} />
      <div
        className="overlay fadein"
        data-spec-id="O9"
        style={{ position: 'fixed', left: '50%', top: '10vh', transform: 'translateX(-50%)', width: 'min(640px, 92vw)', maxHeight: '80vh', padding: 18, display: 'flex', flexDirection: 'column', gap: 10 }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault()
            void save(true)
          } else if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') {
            e.preventDefault()
            void save()
          }
        }}
      >
        <div className="row-flex">
          <strong style={{ fontSize: 16 }}>New ticket</strong>
          {draft.from && <span className="chip" style={{ fontSize: 11 }}>from {draft.from}</span>}
          <span className="mono muted" style={{ fontSize: 11, marginLeft: 'auto' }}>Ctrl Alt N · anywhere</span>
        </div>
        <input ref={input} className="fld" style={{ fontSize: 15, padding: '9px 12px', borderColor: 'var(--accent)' }} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Implement this…" />
        <div className="col-flex" style={{ gap: 4 }}>
          <span className="muted row-flex" style={{ fontSize: 11 }}>
            Description · markdown, checklists with - [ ]
            {draft.fromClipboard && body && (
              <>
                <span style={{ color: 'var(--accent)' }}>· from the clipboard</span>
                <button className="btn sm ghost" onClick={() => setBody('')}>clear</button>
              </>
            )}
          </span>
          <textarea className="fld" style={{ minHeight: 110, maxHeight: '32vh', resize: 'vertical', fontSize: 12.5, lineHeight: 1.5, padding: '8px 10px', fontFamily: 'var(--font)' }} value={body} onChange={(e) => setBody(e.target.value)} placeholder="What needs doing? Select text anywhere (or copy it) before Ctrl+Alt+N to quote it here." />
        </div>
        {refs.length > 0 && (
          <div className="row-flex" style={{ flexWrap: 'wrap', gap: 6 }} data-spec-id="P11.3">
            <span className="muted" style={{ fontSize: 11 }}>References</span>
            {refs.map((r, i) => (
              <span key={i} className="chip" style={{ fontSize: 11, gap: 6, display: 'inline-flex', alignItems: 'center' }}>
                {r.kind === 'item' ? '📄' : r.kind === 'url' ? '🔗' : r.kind === 'code' ? '</>' : r.kind === 'note' ? '✎' : '▦'} {r.label}
                <span style={{ cursor: 'pointer', color: 'var(--muted)' }} title="Remove" onClick={() => setRefs(refs.filter((_, j) => j !== i))}>×</span>
              </span>
            ))}
          </div>
        )}
        <div className="row-flex" style={{ flexWrap: 'wrap', gap: 10 }}>
          <Seg options={COLS} value={status} onChange={setStatus} labels={STATUS_LABEL} />
          <Seg options={TYPES} value={type} onChange={setType} labels={TYPE_LABEL} />
          <Check on={star} onChange={setStar}>★ Working on it</Check>
        </div>
        <input className="fld" style={{ padding: '5px 10px', fontSize: 12 }} value={labels} onChange={(e) => setLabels(e.target.value)} placeholder="Labels, comma separated (optional)" />
        <div className="row-flex" style={{ justifyContent: 'flex-end' }}>
          <button className="btn ghost" onClick={s.closeOverlay}>Cancel</button>
          <button className="btn" disabled={busy} onClick={() => save()}>Add <span className="mono" style={{ fontSize: 10, opacity: 0.7 }}>↵</span></button>
          <button className="btn pri" disabled={busy} onClick={() => save(true)}>Add &amp; star <span className="mono" style={{ fontSize: 10, opacity: 0.7 }}>Ctrl ↵</span></button>
        </div>
      </div>
    </>
  )
}
