// P2 · Library: add (P2.1), filters (P2.2), table (P2.3), drawer (P2.4), bulk actions, scope (PR.3).
import { useMemo, useState, type ReactNode } from 'react'
import type { Item, Status } from '@shared/types'
import { PaneHeader, usePaneCtx } from '../PaneFrame'
import { useStore } from '@/state/store'
import { api, authorsShort, itemById, shortLabel, useData } from '@/state/data'
import { openItem } from '@/state/open'
import { pretty } from '@/state/env'
import { run } from '@/commands/registry'
import { Menu, Seg } from '@/components/ui'
import { STATUS_COLOURS, TYPE_LABEL } from '@/components/colours'

const FILTERS: [string, (r: Item, notes: Set<string>) => boolean][] = [
  ['All', () => true],
  ['Papers', (r) => r.type === 'paper' || r.type === 'pdf'],
  ['Web', (r) => r.type === 'web'],
  ['Video', (r) => r.type === 'video'],
  ['Repos', (r) => r.type === 'repo'],
  ['Snippets', (r) => r.type === 'snippet'],
  ['Unread', (r) => r.status === 'unread'],
  ['Reading', (r) => r.status === 'reading'],
  ['Key', (r) => r.status === 'key'],
  ['From phone', (r) => r.tags.includes('phone')],
  ['No PDF yet', (r) => (r.type === 'paper' || r.type === 'pdf') && !r.file],
  ['No notes yet', (r, n) => !n.has(r.key ?? '#')]
]

type Sort = 'added' | 'title' | 'year' | 'status'

export function Library(): ReactNode {
  const st = useStore((s) => s.panes.library)
  const set = (patch: Partial<typeof st>): void => useStore.getState().setPane('library', patch)
  const data = useData((s) => s.data)
  const ctx = usePaneCtx()
  const toast = useStore.getState().toast
  const [checked, setChecked] = useState<string[]>([])
  const [sort, setSort] = useState<Sort>('added')
  const [q, setQ] = useState('')
  const [dropOver, setDropOver] = useState(false)

  const pool = st.scope === 'all' ? data?.allItems ?? [] : data?.items ?? []
  const notedKeys = useMemo(() => new Set<string>(), [])
  const f = FILTERS.find(([n]) => n === st.filter)?.[1] ?? (() => true)
  const rows = pool
    .filter((r) => f(r, notedKeys) && (!q || `${r.title} ${r.authors.join(' ')} ${r.key ?? ''} ${r.tags.join(' ')} ${r.year ?? ''}`.toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => (sort === 'title' ? a.title.localeCompare(b.title) : sort === 'year' ? (b.year ?? 0) - (a.year ?? 0) : sort === 'status' ? a.status.localeCompare(b.status) : b.added.localeCompare(a.added)))
  const sel = st.sel ? itemById(st.sel) : undefined
  const members = new Set(data?.project.members ?? [])

  const bulk = async (patch: Partial<Item>): Promise<void> => {
    await Promise.all(checked.map((id) => api('item:update', id, patch)))
    toast(`Updated ${checked.length} items`, 'ok')
  }

  const onDrop = async (e: React.DragEvent): Promise<void> => {
    e.preventDefault()
    setDropOver(false)
    const files = [...e.dataTransfer.files]
    if (files.length && window.millex) {
      for (const file of files) await api('ingest:file', window.millex.pathForFile(file), {})
      toast(`Added ${files.length} file${files.length > 1 ? 's' : ''} · referenced where they are`, 'ok')
      return
    }
    const text = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain')
    if (text) useStore.getState().open({ id: 'capture', props: { value: text } })
  }

  const H = ({ k, children }: { k: Sort; children: ReactNode }): ReactNode => (
    <th style={{ cursor: 'pointer' }} onClick={() => setSort(k)}>{children}{sort === k ? ' ▾' : ''}</th>
  )

  return (
    <>
      <PaneHeader
        title="Library"
        chip={`${data?.items.length ?? 0} items`}
        research={false}
        spec="P2"
        actions={
          <Menu
            align="right"
            width={280}
            trigger={(open) => (
              <button className="btn pri" data-spec-id="P2.1" onClick={open}>+ Add ▾</button>
            )}
          >
            {(close) => (
              <>
                <div className="menu-item" onClick={() => { run('capture.quick'); close() }}>Paste URL / DOI / arXiv id…</div>
                <div className="menu-item" onClick={async () => { close(); const r = await api<Item[]>('ingest:pickFiles'); if (r.length) toast(`Added ${r.length} file(s)`, 'ok') }}>Add local files…</div>
                <div className="menu-item" onClick={async () => { close(); const n = await api<number>('ingest:importBib'); if (n) toast(`Imported ${n} entries`, 'ok') }}>Import .bib (Zotero, Research Rabbit)…</div>
              </>
            )}
          </Menu>
        }
      />
      <div className="toolbar">
        <Seg spec="PR.3" options={['project', 'all'] as const} value={st.scope} onChange={(v) => set({ scope: v })} labels={{ project: `This project · ${data?.items.length ?? 0}`, all: `All projects · ${data?.allItems.length ?? 0}` }} />
        <input className="fld" style={{ maxWidth: 240, padding: '4px 9px' }} placeholder="Filter by title, author, key, tag" value={q} onChange={(e) => setQ(e.target.value)} />
        <span className="grow" />
        {checked.length > 0 && (
          <>
            <span className="muted" style={{ fontSize: 12 }}>{checked.length} selected</span>
            <Menu width={150} trigger={(o) => <button className="btn" onClick={o}>Status ▾</button>}>
              {(close) => (['unread', 'reading', 'read', 'key'] as Status[]).map((s) => <div key={s} className="menu-item" onClick={() => { void bulk({ status: s }); close() }}><span className="dot" style={{ background: STATUS_COLOURS[s] }} />{s}</div>)}
            </Menu>
            <button className="btn" onClick={() => { const t = prompt('Add tag'); if (t) checked.forEach((id) => { const it = itemById(id); if (it) void api('item:update', id, { tags: [...new Set([...it.tags, t])] }) }) }}>Tag</button>
            {st.scope === 'project' && <button className="btn" onClick={() => { checked.forEach((id) => void api('item:removeFromProject', id)); setChecked([]) }}>Remove from project</button>}
            {st.scope === 'all' && <button className="btn" onClick={() => { checked.forEach((id) => void api('item:addToProject', id)); setChecked([]) }}>Add to this project</button>}
          </>
        )}
      </div>
      <div className="pane-body" style={{ flexDirection: 'row', outline: dropOver ? '2px dashed var(--accent)' : undefined, outlineOffset: -4 }} onDragOver={(e) => { if (e.dataTransfer.types.includes('Files') || e.dataTransfer.types.includes('text/uri-list')) { e.preventDefault(); setDropOver(true) } }} onDragLeave={() => setDropOver(false)} onDrop={onDrop}>
        {!ctx.tiny && (
          <div data-spec-id="P2.2" style={{ width: 132, borderRight: '1px solid var(--line)', padding: '8px 6px', display: 'flex', flexDirection: 'column', gap: 1, fontSize: 12, flexShrink: 0, overflow: 'auto' }}>
            {FILTERS.map(([n, fn]) => (
              <div key={n} className={`list-row${st.filter === n ? ' sel' : ''}`} style={{ fontSize: 12, padding: '5px 8px' }} onClick={() => set({ filter: n })}>
                <span className="grow">{n}</span>
                <span className="muted" style={{ fontSize: 10 }}>{pool.filter((r) => fn(r, notedKeys)).length}</span>
              </div>
            ))}
          </div>
        )}
        <div className="grow scroll" data-spec-id="P2.3">
          {pool.length === 0 ? (
            <Empty />
          ) : (
            <table className="grid">
              <thead>
                <tr>
                  <th style={{ width: 24 }} />
                  <th />
                  <H k="title">Title</H>
                  {!ctx.narrow && <th>Authors</th>}
                  <H k="year">Year</H>
                  <th>Type</th>
                  {!ctx.narrow && <th>Location</th>}
                  {ctx.width > 1000 && <th>Opened from</th>}
                  {ctx.width > 1100 && <th>Key</th>}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className={`clickable${st.sel === r.id ? ' sel' : ''}`} onClick={() => set({ sel: st.sel === r.id ? null : r.id })} onDoubleClick={(e) => openItem(r, { newCopy: e.shiftKey })} onAuxClick={(e) => e.button === 1 && openItem(r, { newCopy: true })} title="Double-click: open · Shift+double-click or middle-click: open in a new copy beside">
                    <td onClick={(e) => { e.stopPropagation(); setChecked(checked.includes(r.id) ? checked.filter((x) => x !== r.id) : [...checked, r.id]) }}>
                      <input type="checkbox" readOnly checked={checked.includes(r.id)} style={{ accentColor: '#F2A541' }} />
                    </td>
                    <td><span className="dot" title={r.status} style={{ background: STATUS_COLOURS[r.status] }} /></td>
                    <td style={{ maxWidth: 380 }} title={r.title}>
                      {r.title}
                      {st.scope === 'all' && !members.has(r.id) && <span className="chip" style={{ marginLeft: 6, fontSize: 10 }}>{r.home}</span>}
                    </td>
                    {!ctx.narrow && <td className="muted">{authorsShort(r)}</td>}
                    <td>{r.year ?? '—'}</td>
                    <td>{TYPE_LABEL[r.type]}</td>
                    {!ctx.narrow && <td className="mono" style={{ fontSize: 11, color: 'var(--muted)' }} title={r.file ? pretty(r.file) : r.url}>{r.file ? pretty(r.file) : r.url ? new URL(r.url).hostname.replace(/^www\./, '') : '—'}</td>}
                    {ctx.width > 1000 && <td className="muted">{r.openedFrom ? shortLabel(itemById(r.openedFrom) ?? r).split(' · ')[0] : '—'}</td>}
                    {ctx.width > 1100 && <td className="mono" style={{ fontSize: 11, color: 'var(--accent)' }}>{r.key ?? ''}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        {sel && ctx.width > 700 && <Drawer it={sel} onClose={() => set({ sel: null })} />}
      </div>
    </>
  )
}

function Empty(): ReactNode {
  return (
    <div style={{ padding: 30, display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 520 }}>
      <strong style={{ fontSize: 16 }}>Your library is empty</strong>
      <span className="muted" style={{ lineHeight: 1.6 }}>
        Paste an arXiv link, DOI or any URL with <span className="k">Ctrl ⇧ Space</span>, drop PDFs here, or import a .bib from Zotero. PDFs are saved to your research folder (papers\) and named by citation key.
      </span>
      <div className="row-flex">
        <button className="btn pri" onClick={() => run('capture.quick')}>Capture…</button>
        <button className="btn" onClick={() => run('library.sample')}>Add three sample papers</button>
      </div>
    </div>
  )
}

function Drawer({ it, onClose }: { it: Item; onClose: () => void }): ReactNode {
  const up = (patch: Partial<Item>): void => void api('item:update', it.id, patch)
  const toast = useStore.getState().toast
  const F = ({ k, children }: { k: string; children: ReactNode }): ReactNode => (
    <>
      <span className="label" style={{ marginTop: 6 }}>{k}</span>
      <div style={{ fontSize: 12 }}>{children}</div>
    </>
  )
  const Edit = ({ v, onSave, mono, area }: { v: string; onSave: (s: string) => void; mono?: boolean; area?: boolean }): ReactNode =>
    area ? (
      <textarea className="fld" rows={3} defaultValue={v} onBlur={(e) => e.target.value !== v && onSave(e.target.value)} style={{ fontSize: 12 }} />
    ) : (
      <input className={`fld${mono ? ' mono' : ''}`} defaultValue={v} onBlur={(e) => e.target.value !== v && onSave(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} style={{ fontSize: 12, padding: '5px 8px' }} />
    )
  return (
    <div data-spec-id="P2.4" className="scroll" key={it.id} style={{ width: 280, borderLeft: '1px solid var(--line)', padding: 14, display: 'flex', flexDirection: 'column', gap: 4, flexShrink: 0 }}>
      <div className="row-flex" style={{ alignItems: 'flex-start' }}>
        <span className="label grow">{TYPE_LABEL[it.type]}</span>
        <button className="btn icon ghost" onClick={onClose}>×</button>
      </div>
      <Edit v={it.title} onSave={(title) => up({ title })} area />
      <F k="Authors"><Edit v={it.authors.join('; ')} onSave={(s) => up({ authors: s.split(';').map((a) => a.trim()).filter(Boolean) })} /></F>
      <div className="row-flex">
        <div className="col-flex" style={{ gap: 2, flex: 1 }}><F k="Year"><Edit v={String(it.year ?? '')} onSave={(s) => up({ year: Number(s) || undefined })} /></F></div>
        <div className="col-flex" style={{ gap: 2, flex: 2 }}><F k="Venue"><Edit v={it.venue ?? ''} onSave={(venue) => up({ venue })} /></F></div>
      </div>
      <F k="Status">
        <Seg options={['unread', 'reading', 'read', 'key'] as const} value={it.status} onChange={(status) => up({ status })} />
      </F>
      <F k="Citation key"><Edit v={it.key ?? ''} onSave={(key) => up({ key })} mono /></F>
      <F k="Tags"><Edit v={it.tags.join(', ')} onSave={(s) => up({ tags: s.split(',').map((t) => t.trim()).filter(Boolean) })} /></F>
      {it.file && <F k="File"><span className="mono" style={{ fontSize: 11, wordBreak: 'break-all' }}>{pretty(it.file)}</span></F>}
      {it.url && <F k="URL"><span className="mono" style={{ fontSize: 11, wordBreak: 'break-all', color: 'var(--blue)', cursor: 'pointer' }} onClick={() => api('shell:openExternal', it.url)}>{it.url}</span></F>}
      {(it.doi || it.arxiv) && <F k="Identifiers"><span className="mono" style={{ fontSize: 11 }}>{[it.doi && `doi:${it.doi}`, it.arxiv && `arXiv:${it.arxiv}`].filter(Boolean).join(' · ')}</span></F>}
      {it.openedFrom && <F k="Opened from">{shortLabel(itemById(it.openedFrom) ?? it)}</F>}
      {it.abstract && <F k="Abstract"><div style={{ color: 'var(--text-2)', lineHeight: 1.5, maxHeight: 160, overflow: 'auto', userSelect: 'text' }}>{it.abstract}</div></F>}
      <div className="row-flex" style={{ marginTop: 10, flexWrap: 'wrap' }}>
        <button className="btn pri" onClick={(e) => openItem(it, { newCopy: e.shiftKey })} title="Shift+click: open in a new copy beside">Open</button>
        <button className="btn" onClick={() => api('item:showInFolder', it.id)}>{it.file ? 'Show in folder' : 'Open in browser'}</button>
        {it.key && <button className="btn" onClick={() => { void api('clipboard:write', `\\cite{${it.key}}`); toast(`Copied \\cite{${it.key}}`, 'ok') }}>\cite</button>}
      </div>
    </div>
  )
}
