// D2 · Notes on the phone and iPad (P5): jot an idea away from the laptop (new note, or add to the end of one), read a
// note (rendered, with maths). Editing the whole note is in ⋯ (rarer, and the laptop may be editing it too).
import { useEffect, useState, type ReactNode } from 'react'
import { Markdown } from '@/components/Markdown'
import { ago, authed, cachedCopy, copyText, fetchCached, send, useCmp, type CNote } from './state'
import { Bar, Empty, I, MoreMenu, Sheet, SyncDot, useWide } from './ui'

interface Full {
  name: string
  title: string
  text: string
  updated: string
}

/** Notes from the laptop, with this device's queued new notes on top. */
function useNotes(): (CNote & { queued?: boolean })[] {
  const notes = useCmp((s) => s.remote?.notes) ?? []
  const outbox = useCmp((s) => s.outbox)
  const queued = outbox.flatMap((o) => (o.kind === 'note.new' ? [{ name: o.id, title: o.title || o.body.split('\n')[0].slice(0, 60) || 'New note', updated: o.at, claude: false, queued: true }] : o.kind === 'claude.save' ? [{ name: o.id, title: o.title || 'Claude chat', updated: o.at, claude: true, queued: true }] : []))
  return [...queued, ...notes]
}

export function Notes({ claudeOnly }: { claudeOnly?: boolean } = {}): ReactNode {
  const all = useNotes()
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [writing, setWriting] = useState(false)
  const [ref, wide] = useWide(860)
  const list = all.filter((n) => (!claudeOnly || n.claude) && (!q || n.title.toLowerCase().includes(q.toLowerCase())))
  const listView = (
    <div className="c-scroll">
      <div className="c-pad">
        <div className="c-search"><I n="search" s={16} /><input placeholder="Find a note" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      </div>
      {list.length === 0 && <Empty>{q ? 'No note matches.' : 'No notes yet. Tap + to write one.'}</Empty>}
      <div className="c-list">
        {list.map((n) => (
          <button key={n.name} className={`c-row${open === n.name ? ' sel' : ''}`} onClick={() => !n.queued && setOpen(n.name)}>
            <div className="col-flex grow" style={{ gap: 2, minWidth: 0 }}>
              <span className="ellipsis">{n.claude && <span className="c-chip" style={{ marginRight: 6 }}>Claude</span>}{n.title}</span>
              <span className="muted" style={{ fontSize: 12 }}>{n.queued ? 'queued' : ago(n.updated)}</span>
            </div>
          </button>
        ))}
      </div>
    </div>
  )
  return (
    <div className="c-view" ref={ref} data-spec-id="D2.7">
      {!(open && !wide) && <Bar pane="notes" title={claudeOnly ? 'Saved Claude chats' : 'Notes'} right={<><SyncDot text={false} /><button className="c-icon" onClick={() => setWriting(true)} aria-label="New note"><I n="plus" /></button></>} />}
      {wide ? (
        <div className="c-split">
          <div className="c-split-list">{listView}</div>
          <div className="c-split-main">{open ? <NoteView key={open} name={open} /> : <Empty>Choose a note.</Empty>}</div>
        </div>
      ) : open ? (
        <NoteView key={open} name={open} onBack={() => setOpen(null)} />
      ) : (
        listView
      )}
      {writing && <QuickNote onClose={() => setWriting(false)} />}
    </div>
  )
}

export function NoteView({ name, onBack }: { name: string; onBack?: () => void }): ReactNode {
  const path = `/api/note/${encodeURIComponent(name)}`
  const meta = useCmp((s) => s.remote?.notes.find((n) => n.name === name))
  const [n, setN] = useState<Full | null>(() => cachedCopy<Full>(path))
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState(false)
  const [more, setMore] = useState(false)
  const say = useCmp((s) => s.say)
  useEffect(() => void fetchCached<Full>(path).then((x) => x && setN(x)), [path, meta?.updated])
  const body = n?.text.replace(/^#\s+.*\n+/, '') ?? ''
  return (
    <div className="c-view">
      <Bar
        title={n?.title ?? meta?.title ?? '…'}
        sub={n ? ago(n.updated) : undefined}
        back={onBack}
        right={
          <>
            <button className="c-icon" onClick={() => setAdding(true)} aria-label="Add to the end"><I n="plus" /></button>
            <button className="c-icon" onClick={() => setMore(true)} aria-label="More"><I n="more" /></button>
          </>
        }
      />
      <div className="c-scroll c-pad">
        {!n ? <Empty>Loading… (opened notes stay readable offline)</Empty> : editing ? <EditNote n={n} onDone={() => setEditing(false)} /> : (
          <div className="c-md" onDoubleClick={() => setEditing(true)}>
            <Markdown src={body} h={{ resolveImg: (p) => authed(`/api/noteimg/${encodeURIComponent(p)}`) }} />
          </div>
        )}
      </div>
      {adding && n && <AddToNote n={n} onClose={() => setAdding(false)} />}
      {more && n && (
        <MoreMenu
          onClose={() => setMore(false)}
          items={[
            { label: 'Edit the whole note', run: () => setEditing(true), hint: 'or double-tap' },
            { label: 'Copy text', run: () => say(copyText(n.text) ? 'Copied' : 'Select and copy instead') }
          ]}
        />
      )}
    </div>
  )
}

/** The everyday case: a thought, now. Title optional (the first line becomes it). */
export function QuickNote({ onClose, text = '' }: { onClose: () => void; text?: string }): ReactNode {
  const [body, setBody] = useState(text)
  const [title, setTitle] = useState('')
  const say = useCmp((s) => s.say)
  const save = (): void => {
    if (!body.trim()) return say('Write something first')
    const first = body.trim().split('\n')[0]
    const t = title.trim() || (first.length <= 70 ? first : '')
    send({ kind: 'note.new', title: t, body: t === first && !title.trim() ? body.trim().split('\n').slice(1).join('\n').trim() : body.trim() })
    say(useCmp.getState().online ? 'Note saved in the project' : 'Note queued · saved when the laptop is reachable')
    onClose()
  }
  return (
    <Sheet title="New note" onClose={onClose}>
      <input className="c-fld" placeholder="Title (optional: the first line otherwise)" value={title} onChange={(e) => setTitle(e.target.value)} />
      <textarea className="c-fld" autoFocus style={{ minHeight: 180 }} placeholder="An idea, a to-check, a quote… (markdown and $maths$ work)" value={body} onChange={(e) => setBody(e.target.value)} />
      <button className="btn big pri" onClick={save}>Save note</button>
    </Sheet>
  )
}

function AddToNote({ n, onClose }: { n: Full; onClose: () => void }): ReactNode {
  const [text, setText] = useState('')
  const say = useCmp((s) => s.say)
  return (
    <Sheet title={`Add to “${n.title}”`} onClose={onClose}>
      <textarea className="c-fld" autoFocus style={{ minHeight: 140 }} placeholder="Goes at the end of the note" value={text} onChange={(e) => setText(e.target.value)} />
      <button className="btn big pri" onClick={() => { if (!text.trim()) return; send({ kind: 'note.append', name: n.name, text }); say('Added'); onClose() }}>Add to the end</button>
    </Sheet>
  )
}

function EditNote({ n, onDone }: { n: Full; onDone: () => void }): ReactNode {
  const [text, setText] = useState(n.text)
  return (
    <div className="col-flex" style={{ gap: 10 }}>
      <textarea className="c-fld mono" style={{ minHeight: '60vh', fontSize: 14 }} value={text} onChange={(e) => setText(e.target.value)} />
      <span className="muted" style={{ fontSize: 12 }}>If the laptop changes this note before your edit arrives, yours is kept as a separate note.</span>
      <div className="row-flex">
        <button className="btn big grow" onClick={onDone}>Cancel</button>
        <button className="btn big pri grow" onClick={() => { if (text !== n.text) send({ kind: 'note.save', name: n.name, text, base: n.updated }); onDone() }}>Save</button>
      </div>
    </div>
  )
}
