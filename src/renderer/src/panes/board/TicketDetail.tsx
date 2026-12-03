// P11.3 · Ticket detail: title, column, star, type, priority, labels, description (markdown, tick checklists in
// place), references (click → back to the source), commits (P11.5), copy-as, Claude Code, activity.
import { useEffect, useState, type ReactNode } from 'react'
import { STATUSES, STATUS_LABEL, TYPES, minutesLabel, relTime, ticketAlert, type Ticket, type TicketCommit, type TicketType } from '@shared/tickets'
import { useStore } from '@/state/store'
import { api, useData } from '@/state/data'
import { COPY_LABEL, TYPE_COLOUR, copyTicket, fromLocalInput, markSeen, moveTo, openRef, quickTimes, sendToClaude, setDeadline, setRemind, snooze, ticketPath, toLocalInput, toggleStar, updateTicket, type CopyKind } from '@/state/tickets'
import { Markdown } from '@/components/Markdown'
import { IconText } from '@/components/icons'
import { Menu, Seg } from '@/components/ui'

const TYPE_LABEL: Record<TicketType, string> = { task: 'Task', bug: 'Bug', idea: 'Idea' }
const when = (iso: string): string => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const repoName = (p: string): string => p.split(/[\\/]/).filter(Boolean).pop() ?? p
const REF_ICON = { item: '📄', url: '🔗', code: '</>', note: '✎', clip: '▦', commit: '⎇' } as const

export function TicketDetail({ t, found, full, onClose }: { t: Ticket; found: TicketCommit[]; full: boolean; onClose: () => void }): ReactNode {
  const toast = useStore.getState().toast
  const [title, setTitle] = useState(t.title)
  const [body, setBody] = useState(t.body)
  const [editing, setEditing] = useState(false)
  const [labels, setLabels] = useState(t.labels.join(', '))
  const [recent, setRecent] = useState<TicketCommit[] | null>(null)
  const [confirmDel, setConfirmDel] = useState(false)
  const data = useData((s) => s.data)
  useEffect(() => {
    setTitle(t.title)
    setLabels(t.labels.join(', '))
    if (!editing) setBody(t.body)
    setConfirmDel(false)
  }, [t.key, t.updated])
  useEffect(() => setEditing(false), [t.key])

  const commits = [...t.commits, ...found.filter((c) => !t.commits.some((x) => x.hash === c.hash))].sort((a, b) => b.date.localeCompare(a.date))
  const saveTitle = (): void => {
    if (title.trim() && title.trim() !== t.title) void updateTicket(t.key, { title: title.trim() })
  }
  const saveLabels = (): void => {
    const l = labels.split(',').map((x) => x.trim().replace(/^#/, '')).filter(Boolean)
    if (l.join(',') !== t.labels.join(',')) void updateTicket(t.key, { labels: l })
  }
  const saveBody = (): void => {
    setEditing(false)
    if (body !== t.body) void updateTicket(t.key, { body })
  }

  return (
    <div className={`ticket-detail${full ? ' full' : ''}`} data-spec-id="P11.3">
      <div className="td-head">
        {full && <button className="btn sm" title="Back to the board" onClick={onClose}><IconText icon="back" label="Board" size={13} /></button>}
        <span className="mono" style={{ color: 'var(--accent)', fontWeight: 600 }}>{t.key}</span>
        <span className="muted" style={{ fontSize: 11 }}>created {when(t.created)}{t.device && t.device !== 'laptop' ? ` on the ${t.device}` : ''}</span>
        <span className="spacer" />
        <Menu align="right" width={230} trigger={(o) => <button className="btn sm" title="Copy…" onClick={o}><IconText icon="copy" label="Copy" size={13} /> ▾</button>}>
          {(close) => (
            <>
              <div className="grp">Copy to clipboard</div>
              {(Object.keys(COPY_LABEL) as CopyKind[]).map((k) => (
                <div key={k} className="menu-item" onClick={() => { copyTicket(t, k); close() }}>{COPY_LABEL[k]}</div>
              ))}
              <div className="grp">File</div>
              <div className="menu-item" onClick={() => { window.millex?.showInFolder(ticketPath(t)); close() }}>Show the .md file</div>
            </>
          )}
        </Menu>
        <button className="btn sm" title="Paste an instruction pointing at this ticket into Claude Code" onClick={() => sendToClaude(t)}><IconText icon="toclaude" label="Claude" size={15} /></button>
        <button className="btn sm ghost" title="Close (Esc)" onClick={onClose}>×</button>
      </div>
      <div className="td-scroll">
        <input className="td-title" value={title} onChange={(e) => setTitle(e.target.value)} onBlur={saveTitle} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
        <div className="row-flex" style={{ flexWrap: 'wrap', gap: 8 }}>
          <Seg options={STATUSES} value={t.status} onChange={(s) => void moveTo(t, s)} labels={STATUS_LABEL} />
          <button className={`btn sm${t.star ? ' on' : ''}`} onClick={() => void toggleStar(t)} title="Starred tickets show top right while you work">{t.star ? '★ Working on it' : '☆ Star'}</button>
        </div>
        <div className="row-flex" style={{ flexWrap: 'wrap', gap: 8 }}>
          <Seg options={TYPES} value={t.type} onChange={(type) => void updateTicket(t.key, { type })} labels={Object.fromEntries(TYPES.map((x) => [x, <span key={x} style={{ color: x === t.type ? TYPE_COLOUR[x] : undefined }}>{TYPE_LABEL[x]}</span>]))} />
          <button className={`btn sm${t.high ? ' on' : ''}`} onClick={() => void updateTicket(t.key, { high: !t.high })}>▲ High</button>
          <input className="fld grow" style={{ padding: '3px 8px', fontSize: 12, minWidth: 120 }} value={labels} onChange={(e) => setLabels(e.target.value)} onBlur={saveLabels} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} placeholder="labels, comma separated" />
        </div>

        <When t={t} />

        <div className="td-sec">
          <span>Description</span>
          <button className="btn sm ghost" onClick={() => (editing ? saveBody() : setEditing(true))}>{editing ? 'Done' : 'Edit'}</button>
        </div>
        {editing ? (
          <textarea
            className="fld td-body-edit"
            autoFocus
            value={body}
            onChange={(e) => setBody(e.target.value)}
            onBlur={saveBody}
            onKeyDown={(e) => {
              if (e.key === 'Escape' || (e.key === 'Enter' && e.ctrlKey)) {
                e.preventDefault()
                e.stopPropagation()
                saveBody()
              }
            }}
          />
        ) : (
          <div className="td-body" onDoubleClick={() => setEditing(true)}>
            {t.body.trim() ? (
              <Markdown
                src={t.body}
                h={{
                  citeExists: (k) => !!data?.allItems.some((i) => i.key === k),
                  onToggleTask: (line) => {
                    const ls = t.body.split('\n')
                    ls[line] = ls[line].replace(/\[( |x)\]/i, (m) => (m.toLowerCase() === '[x]' ? '[ ]' : '[x]'))
                    void updateTicket(t.key, { body: ls.join('\n') })
                  }
                }}
              />
            ) : (
              <span className="muted" style={{ fontSize: 12 }}>No description · double-click to write one (markdown, - [ ] checklists, $maths$)</span>
            )}
          </div>
        )}

        <div className="td-sec"><span>References</span><span className="muted" style={{ fontSize: 11 }}>drop a shelf card on the ticket to add one</span></div>
        {t.refs.length === 0 && <span className="muted" style={{ fontSize: 12 }}>None</span>}
        {t.refs.map((r, i) => (
          <div key={i} className="td-row" onClick={() => openRef(r)} title="Open at the source">
            <span className="td-ic">{REF_ICON[r.kind]}</span>
            <span className="grow ell">{r.label}</span>
            <button className="btn sm ghost" title="Remove" onClick={(e) => { e.stopPropagation(); void updateTicket(t.key, { refs: t.refs.filter((_, j) => j !== i) }) }}>×</button>
          </div>
        ))}

        <div className="td-sec" data-spec-id="P11.5">
          <span>Commits</span>
          <Menu
            align="right"
            width={420}
            trigger={(o) => (
              <button className="btn sm ghost" onClick={() => { o(); void api<TicketCommit[]>('board:recentCommits').then(setRecent).catch(() => setRecent([])) }}>+ Link commit</button>
            )}
          >
            {(close) => (
              <>
                <div className="grp">Recent commits in this project's code folders</div>
                {recent === null && <div className="muted" style={{ padding: '4px 10px', fontSize: 12 }}>Reading git…</div>}
                {recent?.length === 0 && <div className="muted" style={{ padding: '4px 10px', fontSize: 12 }}>No commits found (link a code folder under the project, with git)</div>}
                {recent?.map((c) => (
                  <div key={c.hash} className="menu-item" onClick={() => { void api('board:linkCommit', t.key, c); close() }}>
                    <span className="mono" style={{ color: 'var(--accent)' }}>{c.short}</span>
                    <span className="ell grow">{c.msg}</span>
                    <span className="muted" style={{ fontSize: 10 }}>{repoName(c.repo)}</span>
                  </div>
                ))}
              </>
            )}
          </Menu>
        </div>
        {commits.length === 0 && (
          <span className="muted" style={{ fontSize: 12, lineHeight: 1.5 }}>
            Commits mentioning <span className="mono">{t.key}</span> appear here. <span className="mono">fixes {t.key}</span> moves it to Done.{' '}
            <button className="btn sm ghost" onClick={() => copyTicket(t, 'commit')}>Copy commit prefix</button>
          </span>
        )}
        {commits.map((c) => (
          <div key={c.hash} className="td-row" title={`${c.hash}\n${c.repo}\nclick: copy hash`} onClick={() => { void api('clipboard:write', c.hash); toast(`Copied ${c.short}`, 'ok') }}>
            <span className="mono td-ic" style={{ color: c.closes ? 'var(--green)' : 'var(--accent)', width: 'auto' }}>{c.short}</span>
            <span className="grow ell">{c.msg}</span>
            <span className="muted" style={{ fontSize: 10, flexShrink: 0 }}>{repoName(c.repo)} · {when(c.date)}</span>
            {c.manual && <button className="btn sm ghost" title="Unlink" onClick={(e) => { e.stopPropagation(); void api('board:unlinkCommit', t.key, c.hash) }}>×</button>}
          </div>
        ))}

        <div className="td-sec"><span>Activity</span></div>
        <div className="td-log">
          {[...t.log].reverse().slice(0, 12).map(([at, what], i) => (
            <span key={i}><span className="muted">{when(at)}</span> · {what}</span>
          ))}
        </div>
        <div className="row-flex" style={{ justifyContent: 'flex-end', marginTop: 8 }}>
          <button className="btn sm ghost" style={{ color: confirmDel ? '#FF8A8A' : undefined }} onClick={async () => {
            if (!confirmDel) return setConfirmDel(true)
            await api('board:delete', t.key)
            onClose()
            toast(`${t.key} deleted · the file is in tickets\\_trash\\`, 'info')
          }}>{confirmDel ? 'Click again to delete' : 'Delete'}</button>
        </div>
      </div>
    </div>
  )
}

/** P11.6 · Remind me at… and Due by…, each with one-click times. R / D on the board jump here. */
function When({ t }: { t: Ticket }): ReactNode {
  const al = ticketAlert(t)
  const done = t.status === 'done'
  const lead = t.deadline && t.deadlineWarn ? Math.round((Date.parse(t.deadline) - Date.parse(t.deadlineWarn)) / 60_000) : null
  const short = (iso: string): string => new Date(iso).toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' })
  return (
    <>
      <div className="td-sec" data-spec-id="P11.6"><span>Reminder and deadline</span>{done && <span className="muted" style={{ fontSize: 11 }}>done · no more reminders</span>}</div>
      <div className="td-when">
        <span title="Remind me at this time (R on the board)">⏰ Remind</span>
        <TimeField id="td-remind" value={t.remind} kind="remind" onSet={(iso) => void setRemind(t, iso)} />
        {t.remind && al.ringing && (
          <span className="note ring">
            Reminder is up ·{' '}
            <button className="btn sm ghost" onClick={() => void markSeen(t)}>Seen</button>
            <button className="btn sm ghost" onClick={() => void snooze(t, 60)}>Snooze 1 h</button>
            <button className="btn sm ghost" onClick={() => void snooze(t, 24 * 60)}>Tomorrow</button>
          </span>
        )}
        {t.remind && !al.ringing && Date.parse(t.remind) > Date.now() && <span className="note">{relTime(t.remind)} · the card turns yellow until you open it</span>}

        <span title="Due by this time (D on the board)">⚑ Deadline</span>
        <TimeField id="td-deadline" value={t.deadline} kind="deadline" onSet={(iso) => void setDeadline(t, iso)} />
        {t.deadline && !done && (
          <span className={`note${al.overdue || al.due ? ' late' : ''}`}>
            {al.overdue
              ? `Overdue by ${relTime(t.deadline).replace(' ago', '')}`
              : `Due ${relTime(t.deadline)}${lead ? ` · reminder ${minutesLabel(lead)} before (${short(t.deadlineWarn!)})` : ''} · red from then until done`}
          </span>
        )}
      </div>
    </>
  )
}

/** A datetime field that saves on Enter / leaving it (not on every keystroke), with quick picks and clear. */
function TimeField({ id, value, kind, onSet }: { id: string; value?: string; kind: 'remind' | 'deadline'; onSet: (iso: string | null) => void }): ReactNode {
  const [v, setV] = useState(toLocalInput(value))
  useEffect(() => setV(toLocalInput(value)), [value])
  const commit = (): void => {
    const iso = fromLocalInput(v)
    if ((iso ?? undefined) !== (value ?? undefined) && toLocalInput(iso ?? undefined) !== toLocalInput(value)) onSet(iso)
  }
  return (
    <div className="chips">
      <input id={id} type="datetime-local" className="fld" value={v} onChange={(e) => setV(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { setV(toLocalInput(value)); e.stopPropagation() } }} />
      {quickTimes(kind).map((q) => (
        <button key={q.label} className="btn sm ghost" title={new Date(q.iso).toLocaleString()} onClick={() => onSet(q.iso)}>{q.label}</button>
      ))}
      {value && <button className="btn sm ghost" title="Clear" onClick={() => onSet(null)}>×</button>}
    </div>
  )
}
