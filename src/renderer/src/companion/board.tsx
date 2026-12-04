// D2.6 · Board on the phone and iPad (P11), the laptop's board on a touch screen: the same columns in the same order
// (Backlog · To do · Doing · Done), the same cards (laptop's board.css), drag to move (long-press on iPad and
// iPhone; pragmatic-drag-and-drop, as on the laptop). The iPad shows all four columns; the phone shows one at a time,
// swiped sideways (each snaps into place), with a sliver of the next ones to drag a card onto. Tap a card: its
// detail, and a row of the four columns to move it anywhere. Changes queue (DS.2) and show at once.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { draggable, dropTargetForElements, monitorForElements } from '@atlaskit/pragmatic-drag-and-drop/element/adapter'
import { combine } from '@atlaskit/pragmatic-drag-and-drop/combine'
import { attachClosestEdge, extractClosestEdge, type Edge } from '@atlaskit/pragmatic-drag-and-drop-hitbox/closest-edge'
import { Markdown } from '@/components/Markdown'
import type { Op } from '@shared/companion'
import { DONE_FOLD_DAYS, STATUS_COLOUR, STATUS_LABEL, STATUSES, TYPE_COLOUR, rankBetween, type Ticket, type TicketStatus } from '@shared/tickets'
import { fetchCached, send, useCmp, type CTicket } from './state'
import { Bar, Empty, I, MoreMenu, Seg, Sheet, SyncDot, useWide } from './ui'
import '../panes/board/board.css'

type Card = CTicket & { queued?: boolean }

/** The laptop's tickets with this device's queued changes on top. */
export function useTickets(): Card[] {
  const remote = useCmp((s) => s.remote)
  const outbox = useCmp((s) => s.outbox)
  let list: Card[] = [...(remote?.tickets ?? [])]
  for (const op of outbox) {
    if (op.kind === 'ticket.new') list.unshift({ key: '…', title: op.title, status: op.status ?? 'backlog', type: op.type ?? 'task', rank: -1e9, star: op.star, labels: [], updated: op.at, body: !!op.body, queued: true })
    if (op.kind === 'ticket.update') list = list.map((t) => (t.key === op.key ? { ...t, ...op.patch, body: op.patch.body !== undefined ? !!op.patch.body : t.body, updated: op.at } : t))
  }
  const cutoff = Date.now() - DONE_FOLD_DAYS * 86400000
  return list.filter((t) => t.status !== 'done' || !t.done || Date.parse(t.done) > cutoff)
}

const column = (all: Card[], s: TicketStatus): Card[] => all.filter((t) => t.status === s).sort((a, b) => a.rank - b.rank)
type Patch = Extract<Op, { kind: 'ticket.update' }>['patch']
const update = (key: string, patch: Patch): void => void send({ kind: 'ticket.update', key, patch })

export function Board(): ReactNode {
  const tickets = useTickets()
  const prefix = useCmp((s) => s.remote?.prefix)
  const say = useCmp((s) => s.say)
  const [ref, wide] = useWide(860)
  // DS.9: a tap on a Home Screen widget row opens that ticket
  const [open, setOpen] = useState<string | null>(() => new URLSearchParams(location.search).get('ticket'))
  const [adding, setAdding] = useState<TicketStatus | null>(null)
  const cols = useRef<HTMLDivElement>(null)
  const latest = useRef(tickets)
  latest.current = tickets

  // Drops, as on the laptop: onto a card (above/below it) or onto a column's empty space (end of the column)
  useEffect(
    () =>
      monitorForElements({
        canMonitor: ({ source }) => source.data.type === 'ticket',
        onDrop: ({ source, location }) => {
          const target = location.current.dropTargets[0]
          if (!target) return
          const key = String(source.data.key)
          const status = target.data.status as TicketStatus
          const col = column(latest.current, status).filter((t) => t.key !== key)
          let rank: number
          if (target.data.type === 'card') {
            const i = col.findIndex((t) => t.key === target.data.key)
            if (i < 0) return
            rank = extractClosestEdge(target.data) === 'top' ? rankBetween(col[i - 1]?.rank, col[i].rank) : rankBetween(col[i].rank, col[i + 1]?.rank)
          } else rank = rankBetween(col[col.length - 1]?.rank)
          const before = latest.current.find((t) => t.key === key)
          update(key, { status, rank })
          if (before && before.status !== status) say(`${key} → ${STATUS_LABEL[status]}`)
        }
      }),
    []
  )

  // Phone: open on the column in progress (Doing if it has cards, else To do)
  useEffect(() => {
    if (wide || !cols.current) return
    const start = tickets.some((t) => t.status === 'doing') ? 'doing' : 'todo'
    const el = cols.current.querySelector<HTMLElement>(`[data-status="${start}"]`)
    if (el) cols.current.scrollLeft = el.offsetLeft - (cols.current.clientWidth - el.clientWidth) / 2
  }, [wide])

  return (
    <div className="c-view" ref={ref} data-spec-id="D2.6">
      <Bar pane="board" title="Board" sub={prefix} right={<><SyncDot text={false} /><button className="c-icon" onClick={() => setAdding('backlog')} aria-label="New ticket"><I n="plus" /></button></>} />
      <div ref={cols} className={`board-cols${wide ? '' : ' c-board-snap'}`}>
        {STATUSES.map((s) => <Column key={s} status={s} tickets={column(tickets, s)} onOpen={setOpen} onAdd={() => setAdding(s)} />)}
      </div>
      {open && <TicketSheet k={open} onClose={() => setOpen(null)} />}
      {adding && <NewTicket status={adding} onClose={() => setAdding(null)} />}
    </div>
  )
}

function Column({ status, tickets, onOpen, onAdd }: { status: TicketStatus; tickets: Card[]; onOpen: (k: string) => void; onAdd: () => void }): ReactNode {
  const ref = useRef<HTMLDivElement>(null)
  const [over, setOver] = useState(false)
  useEffect(
    () =>
      dropTargetForElements({
        element: ref.current!,
        canDrop: ({ source }) => source.data.type === 'ticket',
        getData: () => ({ type: 'column', status }),
        onDragEnter: () => setOver(true),
        onDragLeave: () => setOver(false),
        onDrop: () => setOver(false)
      }),
    [status]
  )
  return (
    <div ref={ref} className={`board-col${over ? ' over' : ''}`} data-status={status}>
      <div className="board-col-head">
        <span className="dot" style={{ background: STATUS_COLOUR[status] }} />
        <strong>{STATUS_LABEL[status]}</strong>
        <span className="muted">{tickets.length}</span>
        <button className="btn sm ghost" style={{ marginLeft: 'auto' }} onClick={onAdd} aria-label="New ticket here"><I n="plus" s={15} /></button>
      </div>
      <div className="board-cards">
        {tickets.map((t) => <CardView key={t.key + t.title} t={t} onOpen={() => t.key !== '…' && onOpen(t.key)} />)}
        {!tickets.length && <Empty>{status === 'doing' ? 'Nothing in progress' : 'Empty'}</Empty>}
      </div>
    </div>
  )
}

/** The laptop's ticket card (board.css .ticket), minus what needs a mouse */
function CardView({ t, onOpen }: { t: Card; onOpen: () => void }): ReactNode {
  const ref = useRef<HTMLDivElement>(null)
  const [edge, setEdge] = useState<Edge | null>(null)
  const [dragging, setDragging] = useState(false)
  useEffect(() => {
    const el = ref.current!
    if (t.queued) return
    return combine(
      draggable({ element: el, getInitialData: () => ({ type: 'ticket', key: t.key }), onDragStart: () => setDragging(true), onDrop: () => setDragging(false) }),
      dropTargetForElements({
        element: el,
        canDrop: ({ source }) => source.data.type === 'ticket' && source.data.key !== t.key,
        getData: ({ input, element }) => attachClosestEdge({ type: 'card', key: t.key, status: t.status }, { input, element, allowedEdges: ['top', 'bottom'] }),
        onDrag: ({ self }) => setEdge(extractClosestEdge(self.data)),
        onDragLeave: () => setEdge(null),
        onDrop: () => setEdge(null)
      })
    )
  }, [t.key, t.status, t.queued])
  return (
    <div ref={ref} data-ticket={t.key} data-spec-id="P11.2" className={`ticket${dragging ? ' dragging' : ''}${t.status === 'done' ? ' done' : ''}`} onClick={onOpen}>
      {edge && <div className={`drop-line ${edge}`} />}
      <div className="ticket-top">
        <span className="mono ticket-key">{t.queued ? 'queued' : t.key}</span>
        {t.high && <span className="ticket-high" title="High priority">▲</span>}
        <span className="spacer" />
        <button className={`ticket-star${t.star ? ' on' : ''}`} onClick={(e) => { e.stopPropagation(); if (!t.queued) update(t.key, { star: !t.star }) }} aria-label="Star">{t.star ? '★' : '☆'}</button>
      </div>
      <div className="ticket-title">{t.title}</div>
      <div className="ticket-foot">
        <span className="tag" style={{ color: TYPE_COLOUR[t.type] }}>{t.type}</span>
        {t.labels.slice(0, 3).map((l) => <span key={l} className="ticket-label">#{l}</span>)}
        <span className="spacer" />
        {t.check && <span className={t.check.done === t.check.total ? 'ok' : ''}>☑ {t.check.done}/{t.check.total}</span>}
      </div>
    </div>
  )
}

function TicketSheet({ k, onClose }: { k: string; onClose: () => void }): ReactNode {
  const all = useTickets()
  const c = all.find((t) => t.key === k)
  const [full, setFull] = useState<Ticket | null>(null)
  const [more, setMore] = useState(false)
  const [editing, setEditing] = useState(false)
  useEffect(() => void fetchCached<Ticket>(`/api/ticket/${encodeURIComponent(k)}`).then(setFull), [k, c?.updated])
  if (!c) return null
  const up = (patch: Patch): void => update(k, patch)
  return (
    <Sheet
      tall
      title={<span className="mono" style={{ fontSize: 13 }}>{k}</span>}
      onClose={onClose}
      actions={
        <>
          <button className={`ticket-star${c.star ? ' on' : ''}`} style={{ fontSize: 20, padding: '0 8px' }} onClick={() => up({ star: !c.star })} aria-label="Star">{c.star ? '★' : '☆'}</button>
          <button className="c-icon" onClick={() => setMore(true)} aria-label="More"><I n="more" /></button>
        </>
      }
    >
      {editing ? (
        <EditTicket t={full ?? { ...c, body: '' }} onDone={() => setEditing(false)} />
      ) : (
        <>
          <strong style={{ fontSize: 18, lineHeight: 1.3 }}>{c.title}</strong>
          <div className="row-flex" style={{ gap: 8 }}>
            <span className="tag" style={{ color: TYPE_COLOUR[c.type] }}>{c.type}</span>
            {c.high && <span className="ticket-high">▲ high</span>}
            {c.labels.map((l) => <span key={l} className="ticket-label">#{l}</span>)}
          </div>
          {/* Move to any column, in the board's order */}
          <Seg options={STATUSES} value={c.status} onChange={(s) => up({ status: s, rank: rankBetween(column(all, s).filter((t) => t.key !== k).at(-1)?.rank) })} labels={Object.fromEntries(STATUSES.map((s) => [s, <span key={s} className="row-flex" style={{ gap: 5, justifyContent: 'center' }}><span className="dot" style={{ background: STATUS_COLOUR[s] }} />{STATUS_LABEL[s]}</span>]))} />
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
            ...(['task', 'bug', 'idea'] as const).filter((t) => t !== c.type).map((t) => ({ label: `Make it ${t === 'idea' ? 'an' : 'a'} ${t}`, run: () => up({ type: t }) }))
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
        <button className="btn big pri grow" onClick={() => { update(t.key, { title: title.trim() || t.title, body }); onDone() }}>Save</button>
      </div>
    </>
  )
}

export function NewTicket({ status, onClose, text = '' }: { status: TicketStatus; onClose: () => void; text?: string }): ReactNode {
  const [title, setTitle] = useState(text.split('\n')[0])
  const [body, setBody] = useState(text.split('\n').slice(1).join('\n').trim())
  const [s, setS] = useState<TicketStatus>(status)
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
      <Seg options={STATUSES} value={s} onChange={setS} labels={STATUS_LABEL} />
      <label className="c-check"><input type="checkbox" checked={star} onChange={(e) => setStar(e.target.checked)} /><span>Star it (the one I'm on)</span></label>
      <button className="btn big pri" onClick={save}>Add ticket</button>
    </Sheet>
  )
}
