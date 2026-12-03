// D2 · Library on the phone and iPad (P2, P9): find a paper, see where you are with it, open its PDF or link, copy
// \cite{key} or its BibTeX, mark it read, send it to the iPad. "Recent" is what you were reading and browsing on
// the laptop (the trail), to pick up on the phone; "Bibliography" is every citation key.
import { useEffect, useState, type ReactNode } from 'react'
import type { Status } from '@shared/types'
import { ago, copyText, fetchCached, isIPad, pdfUrl, send, useCmp, type CItem } from './state'
import { Bar, Empty, I, Seg, Sheet, SyncDot } from './ui'

const STATUS_COL: Record<Status, string> = { unread: 'var(--faint)', reading: 'var(--blue)', read: 'var(--green)', key: 'var(--accent)' }

/** Items with this device's queued status changes on top. */
function useLibrary(): CItem[] {
  const lib = useCmp((s) => s.remote?.library) ?? []
  const outbox = useCmp((s) => s.outbox)
  return lib.map((i) => {
    let x = i
    for (const o of outbox) if (o.kind === 'item.update' && o.item === i.id) x = { ...x, ...(o.patch.status ? { status: o.patch.status } : {}), ...(o.patch.ipad !== undefined ? { ipad: o.patch.ipad } : {}) }
    return x
  })
}

export function Library({ onRead }: { onRead?: (id: string, annotated?: boolean) => void }): ReactNode {
  const items = useLibrary()
  const recent = useCmp((s) => s.remote?.recent) ?? []
  const [tab, setTab] = useState<'papers' | 'recent' | 'bib'>('papers')
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<'all' | 'reading' | 'unread' | 'key'>('all')
  const [open, setOpen] = useState<string | null>(null)
  const match = (i: CItem): boolean => !q || `${i.title} ${i.authors} ${i.key ?? ''} ${i.year ?? ''}`.toLowerCase().includes(q.toLowerCase())
  const list = items.filter((i) => match(i) && (filter === 'all' || i.status === filter)).sort((a, b) => b.added.localeCompare(a.added))
  return (
    <div className="c-view" data-spec-id="D2.8">
      <Bar pane="library" title="Library" sub={`${items.length} items`} right={<SyncDot text={false} />} />
      <div className="c-pad col-flex" style={{ gap: 8 }}>
        <Seg options={['papers', 'recent', 'bib'] as const} value={tab} onChange={setTab} labels={{ papers: 'Papers', recent: 'Recent', bib: 'Bibliography' }} />
        {tab !== 'recent' && <div className="c-search"><I n="search" s={16} /><input placeholder={tab === 'bib' ? 'Find a key or title' : 'Title, author, key, year'} value={q} onChange={(e) => setQ(e.target.value)} /></div>}
        {tab === 'papers' && <Seg options={['all', 'reading', 'unread', 'key'] as const} value={filter} onChange={setFilter} labels={{ all: 'All', reading: 'Reading', unread: 'Unread', key: 'Key' }} />}
      </div>
      <div className="c-scroll">
        {tab === 'papers' && (
          <div className="c-list">
            {list.length === 0 && <Empty>{items.length ? 'Nothing matches.' : 'The library is empty.'}</Empty>}
            {list.map((i) => <ItemRow key={i.id} i={i} onOpen={() => setOpen(i.id)} />)}
          </div>
        )}
        {tab === 'recent' && (
          <div className="c-list">
            {recent.length === 0 && <Empty>Nothing opened on the laptop yet.</Empty>}
            {recent.map((r) => (
              <button key={r.id + r.at} className="c-row" onClick={() => setOpen(r.id)}>
                <div className="col-flex grow" style={{ gap: 2, minWidth: 0 }}>
                  <span className="ellipsis">{r.title}</span>
                  <span className="muted" style={{ fontSize: 12 }}>{r.url ? host(r.url) : r.pdf ? 'PDF' : ''} · {ago(r.at)}</span>
                </div>
              </button>
            ))}
          </div>
        )}
        {tab === 'bib' && <Bib items={items.filter((i) => i.key && match(i))} />}
      </div>
      {open && <ItemSheet id={open} onClose={() => setOpen(null)} onRead={onRead} />}
    </div>
  )
}

const host = (u: string): string => {
  try {
    return new URL(u).hostname.replace(/^www\./, '')
  } catch {
    return 'link'
  }
}

function ItemRow({ i, onOpen }: { i: CItem; onOpen: () => void }): ReactNode {
  return (
    <button className="c-row" onClick={onOpen}>
      <span className="dot" style={{ background: STATUS_COL[i.status], flexShrink: 0 }} title={i.status} />
      <div className="col-flex grow" style={{ gap: 2, minWidth: 0 }}>
        <span className="ellipsis">{i.title}</span>
        <span className="muted" style={{ fontSize: 12 }}>
          {[i.authors, i.year].filter(Boolean).join(' · ')}
          {i.pdf && <span className="c-chip" style={{ marginLeft: 6 }}>PDF</span>}
          {i.annotated && <span className="c-chip" style={{ marginLeft: 4 }}>GoodNotes</span>}
          {i.ipad && <span className="c-chip" style={{ marginLeft: 4 }}>iPad</span>}
        </span>
      </div>
    </button>
  )
}

export function ItemSheet({ id, onClose, onRead }: { id: string; onClose: () => void; onRead?: (id: string, annotated?: boolean) => void }): ReactNode {
  const i = useLibrary().find((x) => x.id === id)
  const say = useCmp((s) => s.say)
  const [bib, setBib] = useState<string | null>(null)
  useEffect(() => void (i?.key && fetchCached<{ bibtex: string | null }>(`/api/bib/${id}`).then((r) => setBib(r?.bibtex ?? null))), [id, i?.key])
  if (!i) return <Sheet title="Not in this project" onClose={onClose}><Empty>This item isn't in the current project's library.</Empty></Sheet>
  const read = (annotated = false): void => {
    if (onRead) {
      onRead(i.id, annotated)
      onClose()
    } else open(pdfUrl(i.id, annotated))
  }
  return (
    <Sheet title={i.authors || 'Item'} onClose={onClose}>
      <strong style={{ fontSize: 17, lineHeight: 1.3 }}>{i.title}</strong>
      <span className="muted" style={{ fontSize: 13 }}>{[i.year, i.venue, i.key].filter(Boolean).join(' · ')}</span>
      <Seg options={['unread', 'reading', 'read', 'key'] as const} value={i.status} onChange={(status) => send({ kind: 'item.update', item: i.id, patch: { status } })} labels={{ unread: 'Unread', reading: 'Reading', read: 'Read', key: 'Key' }} />
      <div className="row-flex" style={{ gap: 8, flexWrap: 'wrap' }}>
        {i.pdf && <button className="btn big pri grow" onClick={() => read(false)}><I n="read" s={18} /> Read PDF</button>}
        {i.annotated && <button className="btn big grow" onClick={() => read(true)}>GoodNotes copy</button>}
        {i.url && <button className="btn big grow" onClick={() => open(i.url!)}><I n="link" s={18} /> Open link</button>}
      </div>
      {!i.pdf && !i.url && <span className="muted" style={{ fontSize: 13 }}>No PDF or link yet: add one on the laptop.</span>}
      {i.key && (
        <div className="row-flex" style={{ gap: 8 }}>
          <button className="btn grow" onClick={() => say(copyText(`\\cite{${i.key}}`) ? `Copied \\cite{${i.key}}` : 'Copy failed')}><I n="copy" s={16} /> \cite</button>
          <button className="btn grow" disabled={!bib} onClick={() => bib && say(copyText(bib) ? 'BibTeX copied' : 'Copy failed')}><I n="copy" s={16} /> BibTeX</button>
        </div>
      )}
      {i.pdf && !isIPad() && (
        <label className="c-check">
          <input type="checkbox" checked={i.ipad} onChange={(e) => send({ kind: 'item.update', item: i.id, patch: { ipad: e.target.checked } })} />
          <span>On the iPad's reading list</span>
        </label>
      )}
    </Sheet>
  )
}

function Bib({ items }: { items: CItem[] }): ReactNode {
  const say = useCmp((s) => s.say)
  const [open, setOpen] = useState<string | null>(null)
  return (
    <div className="c-list">
      {items.length === 0 && <Empty>No citation keys match.</Empty>}
      {items.sort((a, b) => (a.key ?? '').localeCompare(b.key ?? '')).map((i) => (
        <div key={i.id} className="c-row">
          <div className="col-flex grow" style={{ gap: 2, minWidth: 0 }} onClick={() => setOpen(i.id)}>
            <span className="mono" style={{ color: 'var(--accent)', fontSize: 13 }}>{i.key}</span>
            <span className="muted ellipsis" style={{ fontSize: 12 }}>{i.title}</span>
          </div>
          <button className="btn" onClick={() => say(copyText(`\\cite{${i.key}}`) ? `Copied \\cite{${i.key}}` : 'Copy failed')}>\cite</button>
        </div>
      ))}
      {open && <ItemSheet id={open} onClose={() => setOpen(null)} />}
    </div>
  )
}
