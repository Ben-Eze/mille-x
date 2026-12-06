// O9 · New ticket (Ctrl+Alt+N from anywhere, leader b n; "to ticket" on a Reader selection): selected text arrives as a
// quote with a reference back to its source (paper + page, web page, note, code line). With nothing selected the ticket
// starts empty: where you were is only added with the context button, as a ticket is often about something else. From
// another app, what you copied there is quoted. Title is the only thing you type. Enter → Backlog.
// Drafts: closing without adding (Esc, Cancel, clicking outside) keeps what you wrote as the draft; New ticket opens
// it again, with [Clear draft]. One draft per project at most (localStorage, this computer).
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { STATUS_LABEL, TYPES, isNow, nowJoke, remindAfterDeadline, type Ticket, type TicketStatus, type TicketType } from '@shared/tickets'
import { whenLabel } from '@shared/when'
import { WhenPicker } from '@/components/WhenPicker'
import { useStore } from '@/state/store'
import { api, useData } from '@/state/data'
import type { TicketDraft } from '@/state/tickets'
import { Check, Seg } from '@/components/ui'
import { smartPaste } from '@/components/smartPaste'
import { Icon } from '@/components/iconSet'

const COLS: TicketStatus[] = ['backlog', 'todo', 'doing']
const TYPE_LABEL: Record<TicketType, string> = { task: 'Task', bug: 'Bug', idea: 'Idea' }

/** The one saved draft (per project). */
interface SavedDraft {
  title: string
  body: string
  refs: TicketDraft['refs']
  from: string
  type: TicketType
  status: TicketStatus
  star: boolean
  labels: string
  /** P11.6 */
  remind?: string | null
  deadline?: string | null
  saved: string
}
const draftKey = (): string => `millex.ticketDraft.${useData.getState().data?.project.slug ?? 'default'}`
function loadDraft(): SavedDraft | null {
  try {
    return JSON.parse(localStorage.getItem(draftKey()) ?? 'null') as SavedDraft | null
  } catch {
    return null
  }
}
function storeDraft(d: SavedDraft | null): void {
  try {
    if (d) localStorage.setItem(draftKey(), JSON.stringify(d))
    else localStorage.removeItem(draftKey())
  } catch {
    /* no storage: the draft just isn't kept */
  }
}
const hasContent = (d: { title: string; body: string; refs: unknown[] }): boolean => !!(d.title.trim() || d.body.trim() || d.refs.length)

export function NewTicket(): ReactNode {
  const s = useStore()
  const incoming = (s.overlay?.props?.draft as TicketDraft | undefined) ?? { title: '', body: '', refs: [], from: '' }
  // A saved draft wins: New ticket always goes back to it (until you clear it or add the ticket).
  const [saved] = useState(loadDraft)
  const draft = saved ?? incoming
  const [title, setTitle] = useState(draft.title)
  const [body, setBody] = useState(draft.body)
  const [refs, setRefs] = useState(draft.refs)
  const [from, setFrom] = useState(draft.from)
  const [type, setType] = useState<TicketType>(saved?.type ?? 'task')
  const [status, setStatus] = useState<TicketStatus>(saved?.status ?? (s.overlay?.props?.status as TicketStatus) ?? 'backlog')
  const [star, setStar] = useState(saved?.star ?? false)
  const [labels, setLabels] = useState(saved?.labels ?? '')
  const [remind, setRemind] = useState<string | null>(saved?.remind ?? null)
  const [deadline, setDeadline] = useState<string | null>(saved?.deadline ?? null)
  const [busy, setBusy] = useState(false)
  const [isDraft, setIsDraft] = useState(!!saved)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => input.current?.focus(), [])

  // Closing without adding keeps what you wrote as the draft (an empty form leaves no draft).
  const latest = useRef({ title, body, refs, from, type, status, star, labels, remind, deadline })
  latest.current = { title, body, refs, from, type, status, star, labels, remind, deadline }
  const done = useRef(false)
  useEffect(
    () => () => {
      if (done.current) return
      const d = latest.current
      storeDraft(hasContent(d) ? { ...d, saved: new Date().toISOString() } : null)
      if (hasContent(d)) useStore.getState().toast('Kept as a draft · New ticket opens it again', 'info')
    },
    []
  )
  const fill = (d: TicketDraft): void => {
    setTitle(d.title)
    setBody(d.body)
    setRefs(d.refs)
    setFrom(d.from)
  }
  const clearDraft = (): void => {
    storeDraft(null)
    setIsDraft(false)
    fill(saved && hasContent(incoming) ? incoming : { title: '', body: '', refs: [], from: '' })
    setType('task')
    setStar(false)
    setLabels('')
    setRemind(null)
    setDeadline(null)
    input.current?.focus()
  }
  // where you were when you opened it (not added unless you ask)
  const ctx = incoming.context
  const ctxAdded = !!ctx && ctx.refs.every((c) => refs.some((r) => r.label === c.label && r.kind === c.kind))
  const addContext = (): void => {
    if (!ctx) return
    setRefs([...refs, ...ctx.refs.filter((c) => !refs.some((r) => r.label === c.label && r.kind === c.kind))])
    setFrom(ctx.from)
    input.current?.focus()
  }
  const newOneWaiting = isDraft && hasContent(incoming) && (incoming.body !== body || incoming.title !== title)

  const save = async (starIt = star): Promise<void> => {
    if (busy) return
    const firstWords = body.replace(/^>\s?/gm, '').split('\n').find((l) => l.trim() && !l.startsWith('—'))?.trim().split(/\s+/).slice(0, 8).join(' ')
    const t = title.trim() || (firstWords ? `About: ${firstWords}${firstWords.length > 40 ? '…' : ''}` : '')
    if (!t) return input.current?.focus()
    setBusy(true)
    try {
      const made = await api<Ticket>('board:create', { title: t, body, refs, type, status, star: starIt || undefined, labels: labels.split(',').map((x) => x.trim()).filter(Boolean), remind: remind ?? undefined, deadline: deadline ?? undefined })
      done.current = true
      storeDraft(null)
      s.closeOverlay()
      if (deadline && isNow(deadline)) s.toast(nowJoke(), 'warn')
      else s.toast(`${made.key} added to ${STATUS_LABEL[status]}${starIt ? ' · starred' : ''}${deadline ? ` · due ${whenLabel(deadline)}` : remind ? ` · reminder ${whenLabel(remind)}` : ''}`, 'ok')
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
          {from && <span className="chip" style={{ fontSize: 11 }}>from {from}</span>}
          {ctx && !ctxAdded && (
            <button className="btn sm icon" data-spec-id="O9" title={`Add context: ${ctx.from}`} aria-label={`Add context: ${ctx.from}`} onClick={addContext}>
              <Icon name="link" size={14} />
            </button>
          )}
          <span className="mono muted" style={{ fontSize: 11, marginLeft: 'auto' }}>Ctrl Alt N · anywhere · Esc keeps a draft</span>
        </div>
        {isDraft && saved && (
          <div className="row-flex" style={{ gap: 8, fontSize: 12, padding: '6px 10px', borderRadius: 8, background: 'var(--bg-hover)', border: '1px solid var(--line)', flexWrap: 'wrap' }} data-spec-id="O9">
            <span className="grow">Your draft from {new Date(saved.saved).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
            {newOneWaiting && (
              <button className="btn sm" title={`Replace the draft with what you just selected${incoming.from ? ` (${incoming.from})` : ''}`} onClick={() => { fill(incoming); setIsDraft(false); storeDraft(null) }}>
                Use the new selection instead
              </button>
            )}
            <button className="btn sm" style={{ color: 'var(--bad)' }} onClick={clearDraft}>Clear draft</button>
          </div>
        )}
        <input ref={input} className="fld" style={{ fontSize: 15, padding: '9px 12px', borderColor: 'var(--accent)' }} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Implement this…" />
        <div className="col-flex" style={{ gap: 4 }}>
          <span className="muted row-flex" style={{ fontSize: 11 }}>
            Description · markdown, checklists with - [ ]
            {!isDraft && incoming.fromClipboard && body && (
              <>
                <span style={{ color: 'var(--accent)' }}>· from the clipboard</span>
                <button className="btn sm ghost" onClick={() => setBody('')}>clear</button>
              </>
            )}
          </span>
          <textarea className="fld" style={{ minHeight: 110, maxHeight: '32vh', resize: 'vertical', fontSize: 12.5, lineHeight: 1.5, padding: '8px 10px', fontFamily: 'var(--font)' }} value={body} onChange={(e) => setBody(e.target.value)} onPaste={(e) => smartPaste(e, setBody)} placeholder="What needs doing? Select text before Ctrl+Alt+N to quote it here." />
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
        <div className="row-flex" style={{ flexWrap: 'wrap', gap: 10, alignItems: 'flex-start' }} data-spec-id="P11.6">
          <WhenPicker
            kind="remind"
            value={remind}
            max={deadline}
            onChange={(iso) => (remindAfterDeadline(iso, deadline) ? s.toast(`A reminder can't be after the deadline (${whenLabel(deadline!)})`, 'warn') : setRemind(iso))}
          />
          <WhenPicker
            kind="deadline"
            value={deadline}
            onChange={(iso) => {
              if (remindAfterDeadline(remind, iso)) {
                s.toast(`Reminder (${whenLabel(remind!)}) deleted: it was after the new deadline`, 'warn')
                setRemind(null)
              }
              setDeadline(iso)
            }}
          />
        </div>
        <input className="fld" style={{ padding: '5px 10px', fontSize: 12 }} value={labels} onChange={(e) => setLabels(e.target.value)} placeholder="Labels, comma separated (optional)" />
        <div className="row-flex" style={{ justifyContent: 'flex-end' }}>
          <button className="btn ghost" onClick={s.closeOverlay} title="Close; what you wrote is kept as the draft (Esc does the same)">Close · keep draft</button>
          <button className="btn" disabled={busy} onClick={() => save()}>Add <span className="mono" style={{ fontSize: 10, opacity: 0.7 }}>↵</span></button>
          <button className="btn pri" disabled={busy} onClick={() => save(true)}>Add &amp; star <span className="mono" style={{ fontSize: 10, opacity: 0.7 }}>Ctrl ↵</span></button>
        </div>
      </div>
    </>
  )
}
