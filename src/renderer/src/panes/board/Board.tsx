// P11 · Board: Backlog · To do · Doing · Done. Cards drag between columns and reorder (Atlassian's
// pragmatic-drag-and-drop); a shelf card dropped on the board becomes a ticket, dropped on a card it becomes a reference.
// Click a card → detail beside the columns (P11.3); commits that mention the key show up on it (P11.5).
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { draggable, dropTargetForElements, monitorForElements } from '@atlaskit/pragmatic-drag-and-drop/element/adapter'
import { combine } from '@atlaskit/pragmatic-drag-and-drop/combine'
import { attachClosestEdge, extractClosestEdge, type Edge } from '@atlaskit/pragmatic-drag-and-drop-hitbox/closest-edge'
import { STATUSES, STATUS_COLOUR, STATUS_LABEL, checklist, rankBetween, relTime, ticketAlert, type Ticket, type TicketCommit, type TicketStatus } from '@shared/tickets'
import type { Clip } from '@shared/types'
import { PaneHeader, usePaneCtx } from '../PaneFrame'
import { typeOf } from '../registry'
import { shortWhen, whenLabel } from '@shared/when'
import { useStore } from '@/state/store'
import { api, useData } from '@/state/data'
import { TYPE_COLOUR, boardColumns, deleteTicket, draftFromClip, markSeen, promote, toggleStar } from '@/state/tickets'
import { copyTicketKey } from '@/components/SmartChips'
import { onCtx } from '@/components/ContextMenu'
import { addToDeck, ticketDraft } from '@/state/tray'
import { run, tooltip } from '@/commands/registry'
import { Keys } from '@/components/ui'
import { TicketDetail } from './TicketDetail'
import { IconText } from '@/components/icons'
import './board.css'

const COL_COLOUR = STATUS_COLOUR

/** Optimistic local move so the card lands immediately; the file write follows. */
function moveLocally(key: string, status: TicketStatus, rank: number): void {
  useData.setState((s) => (s.data ? { data: { ...s.data, tickets: s.data.tickets.map((t) => (t.key === key ? { ...t, status, rank } : t)) } } : s))
}

export function Board(): ReactNode {
  const st = useStore((s) => s.panes.board)
  const set = (patch: Partial<typeof st>): void => useStore.getState().setPane('board', patch)
  const data = useData((s) => s.data)
  const ctx = usePaneCtx()
  const [commits, setCommits] = useState<Record<string, TicketCommit[]>>({})
  const [prefix, setPrefix] = useState('')
  const all = data?.tickets ?? []
  const cols = boardColumns()
  const detail = all.find((t) => t.key === st.detail) ?? null
  const side = ctx.width >= 980
  const allRef = useRef(all)
  allRef.current = all
  // P11.6: reminders and deadlines change how cards look as time passes.
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const i = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(i)
  }, [])
  // Opening a ringing ticket counts as seeing its reminder.
  useEffect(() => {
    if (detail) void markSeen(detail)
  }, [detail?.key])

  // Commits that mention a key (all branches of the project's code folders), refreshed while the board is open.
  useEffect(() => {
    if (!window.millex) return
    const load = (): void => void api<Record<string, TicketCommit[]>>('board:commits').then(setCommits).catch(() => {})
    load()
    void api<string>('board:prefix').then(setPrefix).catch(() => {})
    const t = setInterval(load, 60_000)
    return () => clearInterval(t)
  }, [data?.project.slug])

  // Drops: onto a card (above/below it) or onto a column's empty space (end of the column).
  useEffect(
    () =>
      monitorForElements({
        canMonitor: ({ source }) => source.data.type === 'ticket',
        onDrop: ({ source, location }) => {
          const target = location.current.dropTargets[0]
          if (!target) return
          const key = String(source.data.key)
          const status = target.data.status as TicketStatus
          const col = boardColumns().find((c) => c.status === status)!.tickets.filter((t) => t.key !== key)
          let rank: number
          if (target.data.type === 'card') {
            const i = col.findIndex((t) => t.key === target.data.key)
            if (i < 0) return
            rank = extractClosestEdge(target.data) === 'top' ? rankBetween(col[i - 1]?.rank, col[i].rank) : rankBetween(col[i].rank, col[i + 1]?.rank)
          } else rank = rankBetween(col[col.length - 1]?.rank)
          const before = allRef.current.find((t) => t.key === key)
          moveLocally(key, status, rank)
          void api('board:move', [{ key, status, rank }])
          if (before && before.status !== status) useStore.getState().toast(`${key} → ${STATUS_LABEL[status]}`, 'ok')
        }
      }),
    []
  )

  // A shelf card dropped on the board (not on a card) → New ticket with it quoted (SH.2 drag).
  useEffect(() => {
    const onDrop = (e: Event): void => {
      const { pane, clip } = (e as CustomEvent<{ pane: string; clip: Clip }>).detail
      if (typeOf(pane) === 'board') useStore.getState().open({ id: 'newTicket', props: { draft: draftFromClip(clip) } })
    }
    window.addEventListener('millex:clip-drop', onDrop)
    return () => window.removeEventListener('millex:clip-drop', onDrop)
  }, [])

  // P5.12 · Ctrl+C on the board (not typing, nothing selected) copies the selected ticket: "MX-12: title"; pasted
  // into a note or a ticket it becomes the ticket's chip.
  useEffect(() => {
    const onCopy = (e: ClipboardEvent): void => {
      const s = useStore.getState()
      if (s.layout.focus.active !== 'board' || s.overlay || window.getSelection()?.toString()) return
      const el = e.target as HTMLElement | null
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return
      const t = useData.getState().data?.tickets.find((x) => x.key === (s.panes.board.detail ?? s.panes.board.sel))
      if (!t) return
      e.preventDefault()
      copyTicketKey(t.key)
    }
    document.addEventListener('copy', onCopy)
    return () => document.removeEventListener('copy', onCopy)
  }, [])

  // Paste (Ctrl+V) on the board when not typing → New ticket from the clipboard.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent): void => {
      if (useStore.getState().layout.focus.active !== 'board' || useStore.getState().overlay) return
      const el = e.target as HTMLElement | null
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return
      const text = e.clipboardData?.getData('text/plain')?.trim()
      if (!text) return
      e.preventDefault()
      useStore.getState().open({ id: 'newTicket', props: { draft: { title: '', body: `${text}\n`, refs: [], from: 'clipboard', fromClipboard: true } } })
    }
    document.addEventListener('paste', onPaste)
    return () => document.removeEventListener('paste', onPaste)
  }, [])

  // Esc closes the detail when nothing else is open.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const s = useStore.getState()
      if (e.key !== 'Escape' || !s.panes.board.detail || s.overlay || s.layout.focus.active !== 'board') return
      const el = e.target as HTMLElement | null
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return el.blur()
      s.setPane('board', { detail: null })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const showBoard = side || !detail

  return (
    <>
      <PaneHeader
        title="Board"
        chip={`${prefix ? prefix + ' · ' : ''}${all.filter((t) => t.status !== 'done').length} open`}
        research={false}
        spec="P11"
        actions={
          <button className="btn pri" title={tooltip('board.new')} onClick={() => run('board.new')}>
            + Ticket {!ctx.narrow && <Keys k="Ctrl+Alt+N" style={{ opacity: 0.7, transform: 'scale(.9)' }} />}
          </button>
        }
      />
      <div className="toolbar" data-spec-id="P11.4" style={{ gap: 8 }}>
        <input className="fld" style={{ padding: '4px 10px', fontSize: 12, width: ctx.narrow ? 140 : 240 }} value={st.filter} onChange={(e) => set({ filter: e.target.value })} placeholder="Filter: words, #label, *star, !high" />
        {st.filter && <button className="btn sm ghost" onClick={() => set({ filter: '' })}>clear</button>}
        <span className="spacer" />
        {!ctx.tiny && <span className="muted" style={{ fontSize: 11 }}>Drag cards · ←→↑↓ select · [ ] move · S star · Enter open · Ctrl+V paste a ticket</span>}
      </div>
      <div className="pane-body board-body" style={{ flexDirection: 'row' }}>
        {showBoard && (
          <div className="board-cols" data-spec-id="P11.1">
            {cols.map((c) => (
              <Column key={c.status} now={now} status={c.status} tickets={c.tickets} folded={c.folded} commits={commits} sel={st.sel} open={st.detail} onShowAll={() => set({ allDone: true })} allDone={st.allDone} onFold={() => set({ allDone: false })} />
            ))}
          </div>
        )}
        {detail && <TicketDetail t={detail} found={commits[detail.key] ?? []} full={!side} onClose={() => set({ detail: null })} />}
        {!all.length && showBoard && (
          <div className="board-empty muted">
            No tickets yet. <strong>Ctrl+Alt+N</strong> anywhere makes one: select text in a paper, a web page, code or a note
            first and it's quoted with a link back. Or paste (Ctrl+V) here, drop a shelf card, or use <em>Ticket</em> on the phone.
          </div>
        )}
      </div>
    </>
  )
}

function Column({ now, status, tickets, folded, commits, sel, open, allDone, onShowAll, onFold }: { now: number; status: TicketStatus; tickets: Ticket[]; folded: number; commits: Record<string, TicketCommit[]>; sel: string | null; open: string | null; allDone: boolean; onShowAll: () => void; onFold: () => void }): ReactNode {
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
        <span className="dot" style={{ background: COL_COLOUR[status] }} />
        <strong>{STATUS_LABEL[status]}</strong>
        <span className="muted">{tickets.length + folded}</span>
        {status === 'backlog' && (
          <button className="btn sm ghost" style={{ marginLeft: 'auto' }} title={tooltip('board.new')} onClick={() => run('board.new')}><IconText icon="plus" label="" size={13} words={false} /></button>
        )}
      </div>
      <div className="board-cards">
        {tickets.map((t) => (
          <Card key={t.key} t={t} now={now} n={(commits[t.key]?.length ?? 0) + t.commits.filter((c) => !commits[t.key]?.some((x) => x.hash === c.hash)).length} sel={sel === t.key} open={open === t.key} />
        ))}
        {status === 'done' && folded > 0 && (
          <button className="btn sm ghost board-fold" onClick={onShowAll}>+{folded} done earlier</button>
        )}
        {status === 'done' && allDone && <button className="btn sm ghost board-fold" title="Fold older than two weeks" onClick={onFold}><IconText icon="fold" label="Fold older than two weeks" size={13} /></button>}
      </div>
    </div>
  )
}

function Card({ t, now, n, sel, open }: { t: Ticket; now: number; n: number; sel: boolean; open: boolean }): ReactNode {
  const ref = useRef<HTMLDivElement>(null)
  const [edge, setEdge] = useState<Edge | null>(null)
  const [dragging, setDragging] = useState(false)
  const [clipOver, setClipOver] = useState(false)
  useEffect(() => {
    const el = ref.current!
    return combine(
      // getInitialDataForExternal: dropped into a note, the card goes in as the ticket's card (P5.12); elsewhere, its key
      draggable({ element: el, getInitialData: () => ({ type: 'ticket', key: t.key }), getInitialDataForExternal: () => ({ 'text/millex-ticket': t.key, 'text/plain': t.key }), onDragStart: () => setDragging(true), onDrop: () => setDragging(false) }),
      dropTargetForElements({
        element: el,
        canDrop: ({ source }) => source.data.type === 'ticket' && source.data.key !== t.key,
        getData: ({ input, element }) => attachClosestEdge({ type: 'card', key: t.key, status: t.status }, { input, element, allowedEdges: ['top', 'bottom'] }),
        onDrag: ({ self }) => setEdge(extractClosestEdge(self.data)),
        onDragLeave: () => setEdge(null),
        onDrop: () => setEdge(null)
      })
    )
  }, [t.key, t.status])
  const cl = checklist(t.body)
  const s = useStore.getState
  const al = ticketAlert(t, now)
  const fullTime = (iso: string): string => whenLabel(iso, new Date(now))
  // Close times read best as a countdown ("in 40 min"), the rest as a day ("Fri 17:00", "Next Mon 9:00", "12th Jan").
  const soon = (iso: string): string => (Math.abs(Date.parse(iso) - now) < 3 * 3600_000 ? relTime(iso, now) : shortWhen(iso, new Date(now)))
  return (
    <div
      ref={ref}
      data-ticket={t.key}
      data-spec-id="P11.2"
      className={`ticket${sel ? ' sel' : ''}${open ? ' open' : ''}${dragging ? ' dragging' : ''}${clipOver ? ' clip-over' : ''}${t.status === 'done' ? ' done' : ''}${al.ringing ? ' ringing' : ''}${al.due || al.overdue ? ' due' : ''}`}
      onClick={() => {
        s().setPane('board', { sel: t.key, detail: t.key })
        void markSeen(t)
      }}
      // D32 · right-click: Copy (pastes into a note as its card) and Delete (to Recently deleted)
      onContextMenu={onCtx(() => [
        { icon: 'copy', label: 'Copy', hint: 'Ctrl+C', run: () => copyTicketKey(t.key) },
        { icon: 'slide', label: 'Add to deckâ€¦', run: () => addToDeck(ticketDraft(t)) },
        { icon: 'bin', label: 'Delete', danger: true, run: () => void deleteTicket(t) }
      ], 'P11.2')}
      // A shelf card dropped on a ticket attaches it as a reference (and quotes it).
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('text/millex-clip')) {
          e.preventDefault()
          e.stopPropagation()
          setClipOver(true)
        }
      }}
      onDragLeave={() => setClipOver(false)}
      onDrop={(e) => {
        const id = e.dataTransfer.getData('text/millex-clip')
        setClipOver(false)
        if (!id) return
        e.preventDefault()
        e.stopPropagation()
        useStore.setState({ dragging: null })
        const c = useData.getState().data?.shelf.find((x) => x.id === id)
        if (!c) return
        const d = draftFromClip(c)
        void api('board:update', t.key, { refs: [...t.refs, ...d.refs.filter((r) => !t.refs.some((x) => x.label === r.label && x.kind === r.kind))], body: `${t.body.trimEnd()}\n\n${d.body}` }, `attached clip “${c.text.slice(0, 30)}”`)
        s().toast(`Clip attached to ${t.key}`, 'ok')
      }}
    >
      {edge && <div className={`drop-line ${edge}`} />}
      <div className="ticket-top">
        <span className="mono ticket-key">{t.key}</span>
        {t.high && <span className="ticket-high" title="High priority">▲</span>}
        <span className="spacer" />
        {t.status !== 'done' && (
          <button className="btn sm ghost ticket-promote" title={`Promote → ${STATUS_LABEL[STATUSES[STATUSES.indexOf(t.status) + 1]]}`} onClick={(e) => { e.stopPropagation(); void promote(t) }}>→</button>
        )}
        <button className={`ticket-star${t.star ? ' on' : ''}`} title={t.star ? 'Working on it · click to unstar' : 'Star: working on it (shows top right)'} onClick={(e) => { e.stopPropagation(); void toggleStar(t) }}>{t.star ? '★' : '☆'}</button>
      </div>
      <div className="ticket-title">{t.title}</div>
      <div className="ticket-foot">
        <span className="tag" style={{ color: TYPE_COLOUR[t.type] }}>{t.type}</span>
        {t.labels.slice(0, 3).map((l) => <span key={l} className="ticket-label">#{l}</span>)}
        <span className="spacer" />
        {cl.total > 0 && <span className={cl.done === cl.total ? 'ok' : ''} title="Checklist">☑ {cl.done}/{cl.total}</span>}
        {n > 0 && <span title="Linked commits">⎇ {n}</span>}
        {t.refs.length > 0 && <span title="References">↗ {t.refs.length}</span>}
        {t.device && t.device !== 'laptop' && <span title={`Created on the ${t.device}`}>📱</span>}
      </div>
      {t.status !== 'done' && ((t.remind && (al.ringing || Date.parse(t.remind) > now)) || t.deadline) && (
        <div className="ticket-when" data-spec-id="P11.6">
          {t.remind && (al.ringing || Date.parse(t.remind) > now) && (
            <span className={al.ringing ? 'ring' : ''} title={`Reminder ${fullTime(t.remind)}${al.ringing ? ' · click the card to dismiss' : ''}`}>⏰ {al.ringing ? 'reminder' : soon(t.remind)}</span>
          )}
          {t.deadline && (
            <span className={al.overdue ? 'late' : al.due ? 'soon' : ''} title={`Due ${fullTime(t.deadline)}`}>⚑ {al.overdue ? `overdue · ${relTime(t.deadline, now)}` : `due ${soon(t.deadline)}`}</span>
          )}
        </div>
      )}
    </div>
  )
}
