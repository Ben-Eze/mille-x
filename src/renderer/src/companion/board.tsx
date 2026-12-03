// D2 · Board on the phone and iPad (P11): see To do and Doing, move a card when something starts or gets done, add a
// ticket the moment it occurs to you, star the one you're on. Changes queue (DS.2) and show at once.
import { useEffect, useState, type ReactNode } from 'react'
import { Markdown } from '@/components/Markdown'
import type { Op } from '@shared/companion'
import { DONE_FOLD_DAYS, STATUS_LABEL, STATUSES, type Ticket, type TicketStatus } from '@shared/tickets'
import { fetchCached, send, useCmp, type CTicket } from './state'
import { Bar, Empty, I, MoreMenu, Seg, Sheet, SyncDot, useWide } from './ui'

/** The laptop's tickets with this device's queued changes on top. */
export function useTickets(): CTicket[] {
  const remote = useCmp((s) => s.remote)
  const outbox = useCmp((s) => s.outbox)
  let list = [...(remote?.tickets ?? [])]
  for (const op of outbox) {
    if (op.kind === 'ticket.new') list.unshift({ key: '…', title: op.title, status: op.status ?? 'backlog', type: op.type ?? 'task', rank: -1e9, star: op.star, labels: [], updated: op.at, body: !!op.body, queued: true } as CTicket & { queued: boolean })
    if (op.kind === 'ticket.update') list = list.map((t) => (t.key === op.key ? { ...t, ...op.patch, body: op.patch.body !== undefined ? !!op.patch.body : t.body, updated: op.at } : t))
  }
  const cutoff = Date.now() - DONE_FOLD_DAYS * 86400000
  return list.filter((t) => t.status !== 'done' || !t.done || Date.parse(t.done) > cutoff)
}

const order = (a: CTicket, b: CTicket): number => Number(!!b.star) - Number(!!a.star) || a.rank - b.rank

export function Board(): ReactNode {
  const tickets = useTickets()
  const prefix = useCmp((s) => s.remote?.prefix)
  const [ref, wide] = useWide(860)
  const [col, setCol] = useState<TicketStatus>(() => (tickets.some((t) => t.status === 'doing') ? 'doing' : 'todo'))
  const [open, setOpen] = useState<string | null>(null)
  const [adding, setAdding] = useState<TicketStatus | null>(null)
  const count = (s: TicketStatus): number => tickets.filter((t) => t.status === s).length
  const Col = ({ s }: { s: TicketStatus }): ReactNode => (
    <div className="c-col">
      {wide && (
        <div className="c-col-head">
          <span className="label grow">{STATUS_LABEL[s]} · {count(s)}</span>
          <button className="c-icon sm" onClick={() => setAdding(s)} aria-label="Add"><I n="plus" s={16} /></button>
        </div>
      )}
      {tickets.filter((t) => t.status === s).sort(order).map((t) => <Card key={t.key + t.title} t={t} onOpen={() => t.key !== '…' && setOpen(t.key)} />)}
      {!count(s) && <Empty>{s === 'doing' ? 'Nothing in progress. Start a card from To do.' : s === 'todo' ? 'Nothing to do yet.' : 'Empty'}</Empty>}
    </div>
  )
  return (
    <div className="c-view" ref={ref} data-spec-id="D2.6">
      <Bar title="Board" sub={prefix} right={<><SyncDot text={false} /><button className="c-icon" onClick={() => setAdding(wide ? 'backlog' : col === 'done' ? 'todo' : col)} aria-label="New ticket"><I n="plus" /></button></>} />
      {!wide && (
        <div className="c-pad">
          <Seg options={['todo', 'doing', 'done', 'backlog'] as const} value={col} onChange={setCol} labels={Object.fromEntries(STATUSES.map((s) => [s, `${STATUS_LABEL[s]} ${count(s) || ''}`]))} />
        </div>
      )}
      <div className={wide ? 'c-cols' : 'c-scroll'}>{wide ? STATUSES.map((s) => <Col key={s} s={s} />) : <Col s={col} />}</div>
      {open && <TicketSheet k={open} onClose={() => setOpen(null)} />}
      {adding && <NewTicket status={adding} onClose={() => setAdding(null)} />}
    </div>
  )
}

function Card({ t, onOpen }: { t: CTicket & { queued?: boolean }; onOpen: () => void }): ReactNode {
  return (
    <button className={`c-card${t.star ? ' star' : ''}`} onClick={onOpen}>
      <div className="row-flex" style={{ gap: 6 }}>
        <span className="mono muted" style={{ fontSize: 11 }}>{t.queued ? 'queued' : t.key}</span>
        {t.type !== 'task' && <span className="c-chip">{t.type}</span>}
        {t.high && <span className="c-chip" style={{ color: '#FF8A8A' }}>high</span>}
        <span className="grow" />
        {t.check && <span className="muted" style={{ fontSize: 11 }}>☑ {t.check.done}/{t.check.total}</span>}
        {t.star && <span style={{ color: 'var(--accent)' }}><I n="star" s={14} fill /></span>}
      </div>
      <span className="c-card-title">{t.title}</span>
    </button>
  )
}

/** The moves people actually make, as big buttons: start it, finish it, put it back. */
const MOVES: Record<TicketStatus, [TicketStatus, string][]> = {
  backlog: [['todo', 'To do'], ['doing', 'Start']],
  todo: [['doing', 'Start'], ['backlog', 'Backlog']],
  doing: [['done', 'Done ✓'], ['todo', 'Back to To do']],
  done: [['doing', 'Reopen']]
}

function TicketSheet({ k, onClose }: { k: string; onClose: () => void }): ReactNode {
  const c = useTickets().find((t) => t.key === k)
  const [full, setFull] = useState<Ticket | null>(null)
  const [more, setMore] = useState(false)
  const [editing, setEditing] = useState(false)
  useEffect(() => void fetchCached<Ticket>(`/api/ticket/${encodeURIComponent(k)}`).then(setFull), [k, c?.updated])
  if (!c) return null
  const up = (patch: Extract<Op, { kind: 'ticket.update' }>['patch']): void => void send({ kind: 'ticket.update', key: k, patch })
  return (
    <Sheet
      tall
      title={<span className="mono" style={{ fontSize: 13 }}>{k}</span>}
      onClose={onClose}
      actions={
        <>
          <button className="c-icon" style={{ color: c.star ? 'var(--accent)' : undefined }} onClick={() => up({ star: !c.star })} aria-label="Star"><I n="star" fill={c.star} /></button>
          <button className="c-icon" onClick={() => setMore(true)} aria-label="More"><I n="more" /></button>
        </>
      }
    >
      {editing ? (
        <EditTicket t={full ?? { ...c, body: '' }} onDone={() => setEditing(false)} />
      ) : (
        <>
          <strong style={{ fontSize: 18, lineHeight: 1.3 }}>{c.title}</strong>
          <span className="muted" style={{ fontSize: 13 }}>{STATUS_LABEL[c.status]}{c.labels.length ? ` · ${c.labels.join(', ')}` : ''}</span>
          <div className="row-flex" style={{ gap: 8 }}>
            {MOVES[c.status].map(([s, label], i) => (
              <button key={s} className={`btn big grow${i === 0 ? ' pri' : ''}`} onClick={() => { up({ status: s }); if (s === 'done') onClose() }}>{label}</button>
            ))}
          </div>
          {full?.body ? <div className="c-md"><Markdown src={full.body} /></div> : <span className="muted" style={{ fontSize: 13 }}>{full ? 'No description.' : 'Loading…'}</span>}
          {full && full.refs.length > 0 && (
            <div className="col-flex" style={{ gap: 4 }}>
              <span className="label">References</span>
              {full.refs.map((r, i) => <span key={i} className="muted" style={{ fontSize: 13 }}>{r.url ? <a href={r.url} target="_blank" rel="noreferrer">{r.label}</a> : r.label}</span>)}
            </div>
          )}
        </>
      )}
      {more && (
        <MoreMenu
          onClose={() => setMore(false)}
          items={[
            { label: 'Edit title and description', run: () => setEditing(true) },
            { label: c.high ? 'Not high priority' : 'Mark high priority', run: () => up({ high: !c.high }) },
            ...(['task', 'bug', 'idea'] as const).filter((t) => t !== c.type).map((t) => ({ label: `Make it ${t === 'idea' ? 'an' : 'a'} ${t}`, run: () => up({ type: t }) })),
            ...STATUSES.filter((s) => s !== c.status).map((s) => ({ label: `Move to ${STATUS_LABEL[s]}`, run: () => up({ status: s }) }))
          ]}
        />
      )}
    </Sheet>
  )
}

function EditTicket({ t, onDone }: { t: { key: string; title: string; body: string }; onDone: () => void }): ReactNode {
  const [title, setTitle] = useState(t.title)
  const [body, setBody] = useState(t.body)
  return (
    <>
      <input className="c-fld" value={title} onChange={(e) => setTitle(e.target.value)} />
      <textarea className="c-fld" style={{ minHeight: 200 }} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Description (markdown, - [ ] for a checklist)" />
      <div className="row-flex">
        <button className="btn big grow" onClick={onDone}>Cancel</button>
        <button className="btn big pri grow" onClick={() => { send({ kind: 'ticket.update', key: t.key, patch: { title: title.trim() || t.title, body } }); onDone() }}>Save</button>
      </div>
    </>
  )
}

export function NewTicket({ status, onClose, text = '' }: { status: TicketStatus; onClose: () => void; text?: string }): ReactNode {
  const [title, setTitle] = useState(text.split('\n')[0])
  const [body, setBody] = useState(text.split('\n').slice(1).join('\n').trim())
  const [s, setS] = useState<TicketStatus>(status === 'done' ? 'todo' : status)
  const [star, setStar] = useState(false)
  const say = useCmp((x) => x.say)
  const save = (): void => {
    if (!title.trim()) return say('Give it a title')
    send({ kind: 'ticket.new', title: title.trim(), body: body.trim() || undefined, status: s, star: star || undefined })
    say(useCmp.getState().online ? 'Ticket added' : 'Ticket queued · goes to the laptop when it’s reachable')
    onClose()
  }
  return (
    <Sheet title="New ticket" onClose={onClose}>
      <input className="c-fld" autoFocus placeholder="What needs doing?" value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} />
      <textarea className="c-fld" style={{ minHeight: 90 }} placeholder="Details (optional)" value={body} onChange={(e) => setBody(e.target.value)} />
      <Seg options={['backlog', 'todo', 'doing'] as const} value={s === 'done' ? 'todo' : s} onChange={setS} labels={{ backlog: 'Backlog', todo: 'To do', doing: 'Doing' }} />
      <label className="c-check"><input type="checkbox" checked={star} onChange={(e) => setStar(e.target.checked)} /><span>Star it (the one I'm on)</span></label>
      <button className="btn big pri" onClick={save}>Add ticket</button>
    </Sheet>
  )
}
