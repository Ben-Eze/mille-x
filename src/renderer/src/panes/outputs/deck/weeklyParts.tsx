// P10.5.11 / P10.5.15 · small parts of the deck editor's toolbar: a layout's picture (its placeholders), and the
// snapshot menu (tickets, this week, coming up, a note's section, references).
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Icon } from '@/components/iconSet'
import { api, useData } from '@/state/data'
import { TICKET_SETS, noteHeadings, slotsOf, type LayoutId } from '@shared/deckWeekly'

/** A layout drawn small: its placeholders (titles darker). */
export function LayoutGlyph({ id }: { id: LayoutId }): ReactNode {
  return (
    <svg viewBox="0 0 192 108" width={48} height={27} className="deck-layglyph">
      <rect x="0.5" y="0.5" width="191" height="107" rx="4" className="pg" />
      {slotsOf(id).map((s) => (
        <rect key={s.ph} x={s.r.l / 10 + 2} y={s.r.t / 10 + 2} width={s.r.w / 10 - 4} height={s.r.h / 10 - 4} rx="2" className={s.ph === 'title' ? 'ti' : s.ph === 'pic' ? 'pi' : 'tx'} />
      ))}
    </svg>
  )
}

/** Insert ▸ a snapshot: `onPick(data-snap, asNewSlide)`. Shift+click (or the slide button) puts it on a new slide. */
export function SnapMenu({ close, onPick, onRefs, refsHint }: { close: () => void; onPick: (snap: string, asSlide: boolean) => void; onRefs: () => void; refsHint?: string }): ReactNode {
  const [note, setNote] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const notes = useData((s) => s.data?.notes ?? [])
  const [heads, setHeads] = useState<{ level: number; text: string }[] | null>(null)
  useEffect(() => {
    setHeads(null)
    if (note) void api<string>('notes:read', note).then((t) => setHeads(noteHeadings(t)))
  }, [note])
  const list = useMemo(
    () => notes.filter((n) => n.kind === 'note' || !n.kind).filter((n) => !q || n.title.toLowerCase().includes(q.toLowerCase())).sort((a, b) => (b.updated ?? '').localeCompare(a.updated ?? '')).slice(0, 12),
    [notes, q]
  )
  const row = (icon: Parameters<typeof Icon>[0]['name'], label: string, snap: string): ReactNode => (
    <div key={snap} className="menu-item" onClick={(e) => onPick(snap, e.shiftKey)}>
      <Icon name={icon} size={14} /> {label}
      <button className="btn sm ghost deck-ib deck-snap-slide" title="On a new slide" aria-label="On a new slide" onClick={(e) => { e.stopPropagation(); onPick(snap, true) }}>
        <Icon name="slide" size={13} />
      </button>
    </div>
  )
  if (note)
    return (
      <div className="deck-snapmenu">
        <div className="menu-item" onClick={() => setNote(null)}><Icon name="back" size={13} /> {notes.find((n) => n.name === note)?.title ?? note}</div>
        {row('notepad', 'The whole note', `note:${note}`)}
        {heads === null && <div className="muted" style={{ padding: '4px 10px', fontSize: 12 }}>…</div>}
        {heads?.map((h, i) => (
          <div key={`${h.text}-${i}`} style={{ paddingLeft: (h.level - 1) * 10 }}>{row('heading', h.text, `note:${note}#${h.text}`)}</div>
        ))}
      </div>
    )
  return (
    <div className="deck-snapmenu" onKeyDown={(e) => e.key === 'Escape' && close()}>
      <div className="grp"><Icon name="kanban" size={12} /> Tickets</div>
      {TICKET_SETS.map((t) => row('kanban', t.label, `tickets:${t.id}`))}
      <div className="grp"><Icon name="calendar" size={12} /> Calendar</div>
      {row('calendar', 'This week', 'week')}
      {row('hourglass', 'Coming up (deadlines)', 'deadlines')}
      <div className="menu-item" onClick={onRefs}><Icon name="book" size={14} /> References slide{refsHint && <span className="muted" style={{ marginLeft: 'auto', fontSize: 11 }}>{refsHint}</span>}</div>
      <div className="grp"><Icon name="notepad" size={12} /> A note</div>
      <input className="fld" style={{ margin: '2px 8px 4px', width: 'calc(100% - 16px)' }} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.stopPropagation()} aria-label="Find a note" autoFocus />
      {list.map((n) => (
        <div key={n.name} className="menu-item" onClick={() => setNote(n.name)}>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{n.title}</span>
          <Icon name="forward" size={12} style={{ marginLeft: 'auto' }} />
        </div>
      ))}
    </div>
  )
}
