// P2 · Library: add menu (P2.1), filters (P2.2), table (P2.3), drawer (P2.4), download catch, scope (PR.3).
import { useState, type ReactNode } from 'react'
import { PaneHeader, usePaneCtx } from '../PaneFrame'
import { useStore } from '@/state/store'
import { run } from '@/commands/registry'
import { Menu, Seg, STATUS_COLOUR } from '@/components/ui'
import { LIB_ROWS, type LibRow } from '@/mock/world'

const FILTERS: [string, (r: LibRow) => boolean][] = [
  ['All', () => true],
  ['Papers', (r) => r.type === 'Paper' || r.type === 'Local PDF'],
  ['Web', (r) => r.type === 'Web'],
  ['Video', (r) => r.type === 'Video'],
  ['Repos', (r) => r.type === 'Repo'],
  ['Unread', (r) => r.s === 'unread'],
  ['Key', (r) => r.s === 'key'],
  ['From phone', (r) => !!r.fromPhone],
  ['No notes yet', (r) => r.notes === 0],
  ['Missing file', (r) => !!r.missing]
]

export function Library(): ReactNode {
  const st = useStore((s) => s.panes.library)
  const set = (patch: Partial<typeof st>): void => useStore.getState().setPane('library', patch)
  const ctx = usePaneCtx()
  const [checked, setChecked] = useState<string[]>([])
  const scoped = LIB_ROWS.filter((r) => st.scope === 'all' || r.usedIn.includes('PhD thesis'))
  const f = FILTERS.find(([n]) => n === st.filter)?.[1] ?? (() => true)
  const rows = scoped.filter(f)
  const sel = LIB_ROWS.find((r) => r.id === st.sel)
  const showDrawer = sel && ctx.width > 760

  return (
    <>
      <PaneHeader
        title="Library"
        chip={`${scoped.length} items`}
        research={false}
        spec="P2"
        actions={
          <Menu
            align="right"
            width={260}
            trigger={(open) => (
              <button className="btn pri" data-spec-id="P2.1" onClick={open}>
                + Add ▾
              </button>
            )}
          >
            {(close) => (
              <>
                {[
                  ['Paste URL / DOI / arXiv id…', () => run('capture.quick')],
                  ['Add local file…', () => useStore.getState().toast('File picker · the file stays where it is (by path)', 'info')],
                  ['Import .bib / RIS (Zotero, Research Rabbit)…', () => useStore.getState().toast('Import · placeholder (Phase 4)', 'info')],
                  ['Watch a folder…', () => useStore.getState().toast('Watch folder · placeholder (Phase 4)', 'info')]
                ].map(([l, f]) => (
                  <div key={l as string} className="menu-item" onClick={() => { (f as () => void)(); close() }}>
                    {l as string}
                  </div>
                ))}
              </>
            )}
          </Menu>
        }
      />
      <div className="toolbar">
        <Seg spec="PR.3" options={['project', 'all'] as const} value={st.scope} onChange={(v) => set({ scope: v })} labels={{ project: `This project · ${LIB_ROWS.filter((r) => r.usedIn.includes('PhD thesis')).length}`, all: `All projects · ${LIB_ROWS.length}` }} />
        <span className="grow" />
        {checked.length > 0 && (
          <>
            <span className="muted" style={{ fontSize: 12 }}>{checked.length} selected</span>
            <button className="btn">Tag</button>
            <button className="btn">Status ▾</button>
            <button className="btn">Add to group</button>
            <button className="btn">Export</button>
          </>
        )}
        {checked.length === 0 && !ctx.narrow && <span className="muted" style={{ fontSize: 11 }}>Only papers this project uses. One pool on disk, never one long list.</span>}
      </div>
      <div className="pane-body" style={{ flexDirection: 'row' }}>
        {!ctx.tiny && (
          <div data-spec-id="P2.2" style={{ width: 132, borderRight: '1px solid var(--line)', padding: '8px 6px', display: 'flex', flexDirection: 'column', gap: 1, fontSize: 12, flexShrink: 0, overflow: 'auto' }}>
            {FILTERS.map(([n, fn]) => (
              <div key={n} className={`list-row${st.filter === n ? ' sel' : ''}`} style={{ fontSize: 12, padding: '5px 8px' }} onClick={() => set({ filter: n })}>
                <span className="grow">{n}</span>
                <span className="muted" style={{ fontSize: 10 }}>{scoped.filter(fn).length}</span>
              </div>
            ))}
          </div>
        )}
        <div className="grow scroll" data-spec-id="P2.3">
          <table className="grid">
            <thead>
              <tr>
                <th style={{ width: 24 }} />
                <th />
                <th>Title</th>
                {!ctx.narrow && <th>Authors</th>}
                <th>Year</th>
                <th>Type</th>
                {!ctx.narrow && <th>Location</th>}
                {ctx.width > 1000 && <th>Opened from</th>}
                {ctx.width > 1100 && <th>Used in</th>}
                {ctx.width > 1200 && <th>Notes</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className={`clickable${st.sel === r.id ? ' sel' : ''}${r.fromPhone ? ' new' : ''}`} onClick={() => set({ sel: st.sel === r.id ? null : r.id })} onDoubleClick={() => useStore.getState().openPane(r.type === 'Web' || r.type === 'Video' || r.type === 'Repo' ? 'browser' : 'reader')}>
                  <td onClick={(e) => { e.stopPropagation(); setChecked(checked.includes(r.id) ? checked.filter((x) => x !== r.id) : [...checked, r.id]) }}>
                    <input type="checkbox" readOnly checked={checked.includes(r.id)} style={{ accentColor: '#F2A541' }} />
                  </td>
                  <td><span className="dot" style={{ background: STATUS_COLOUR[r.s] }} /></td>
                  <td style={{ maxWidth: 360 }}>
                    {r.t}
                    {r.home && st.scope === 'all' && <span className="chip" style={{ marginLeft: 6, fontSize: 10 }}>{r.home}</span>}
                  </td>
                  {!ctx.narrow && <td className="muted">{r.authors}</td>}
                  <td>{r.y ?? '—'}</td>
                  <td>{r.type}</td>
                  {!ctx.narrow && <td className="mono" style={{ fontSize: 11, color: r.missing ? '#FF8A8A' : 'var(--muted)' }} title={r.missing ? 'File moved or missing · click to relink' : r.loc}>{r.loc}</td>}
                  {ctx.width > 1000 && <td className="muted">{r.from ?? '—'}</td>}
                  {ctx.width > 1100 && <td className="muted">{r.usedIn.join(', ')}</td>}
                  {ctx.width > 1200 && <td className="muted">{r.notes || '—'}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {showDrawer && sel && <Drawer r={sel} onClose={() => set({ sel: null })} />}
      </div>
      {st.downloadToast && (
        <div data-spec-id="P2" style={{ margin: 10, display: 'flex', alignItems: 'center', gap: 10, background: 'var(--bg-raised)', border: '1px solid var(--line-strong)', borderRadius: 10, padding: '9px 12px', fontSize: 13, flexShrink: 0 }}>
          <span className="tag" style={{ color: '#E58B6B' }}>PDF</span>
          <span className="grow" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>hersbach2020era5.pdf appeared in Downloads</span>
          {!ctx.narrow && <button className="btn" onClick={() => set({ downloadToast: false })}>Add from Downloads</button>}
          <button className="btn pri" onClick={() => { set({ downloadToast: false, sel: 'era' }); useStore.getState().toast('Moved to …\\papers\\hersbach2020era5.pdf and added · metadata from DOI', 'ok') }}>Move to papers &amp; add</button>
          <button className="btn icon ghost" onClick={() => set({ downloadToast: false })}>×</button>
        </div>
      )}
    </>
  )
}

function Drawer({ r, onClose }: { r: LibRow; onClose: () => void }): ReactNode {
  const F = ({ k, children }: { k: string; children: ReactNode }): ReactNode => (
    <>
      <span className="label" style={{ marginTop: 4 }}>{k}</span>
      <div style={{ fontSize: 12 }}>{children}</div>
    </>
  )
  return (
    <div data-spec-id="P2.4" className="scroll" style={{ width: 260, borderLeft: '1px solid var(--line)', padding: 14, display: 'flex', flexDirection: 'column', gap: 6, flexShrink: 0 }}>
      <div className="row-flex" style={{ alignItems: 'flex-start' }}>
        <strong style={{ fontSize: 14, lineHeight: 1.35, flex: 1 }} contentEditable suppressContentEditableWarning>{r.t}</strong>
        <button className="btn icon ghost" onClick={onClose}>×</button>
      </div>
      <span className="muted" style={{ fontSize: 12 }}>{r.authors} · {r.y ?? 'n.d.'}</span>
      {r.key && (
        <F k="Citation key">
          <span className="mono" style={{ color: 'var(--accent)' }}>{r.key}</span>
        </F>
      )}
      <F k="File">
        <span className="mono" style={{ fontSize: 11, wordBreak: 'break-all', color: r.missing ? '#FF8A8A' : undefined }}>{r.loc}{r.missing && ' (missing · relink)'}</span>
      </F>
      <F k="Links">{r.from ? `Opened from ${r.from}` : 'Added directly'}</F>
      <F k="Used in">{r.usedIn.join(' · ')}</F>
      <F k="Notes">{r.notes ? `${r.notes} note${r.notes > 1 ? 's' : ''}` : 'No notes yet'}</F>
      <div className="row-flex" style={{ marginTop: 8 }}>
        <button className="btn pri" onClick={() => useStore.getState().openPane(r.type === 'Web' || r.type === 'Video' ? 'browser' : 'reader')}>Open</button>
        <button className="btn" onClick={() => window.millex?.showInFolder(r.loc)}>Show in folder</button>
      </div>
    </div>
  )
}
