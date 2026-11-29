// P7 · Write: embedded Overleaf (P7.1) under a mille-X strip (P7.2). Phase 8 embeds the real Overleaf web view.
import { useState, type ReactNode } from 'react'
import { PaneHeader, Placeholder, usePaneCtx } from '../PaneFrame'
import { useStore } from '@/state/store'
import { BIB, TEX } from '@/mock/world'
import { Lines } from '@/components/ui'

export function Write(): ReactNode {
  const st = useStore((s) => s.panes.write)
  const set = (patch: Partial<typeof st>): void => useStore.getState().setPane('write', patch)
  const ctx = usePaneCtx()
  const [q, setQ] = useState('')
  const [tex, setTex] = useState(TEX)
  const hits = BIB.filter((b) => !q || `${b.key} ${b.title} ${b.authors}`.toLowerCase().includes(q.toLowerCase()))
  const insert = (key: string): void => {
    setTex(tex.replace('\\bibliography', `As shown by~\\cite{${key}}.\n\n\\bibliography`))
    set({ citeMenu: false, cited: st.cited.includes(key) ? st.cited : [...st.cited, key], synced: 'synced just now' })
    useStore.getState().toast(`Inserted \\cite{${key}} · added to references.bib`, 'ok')
  }
  return (
    <>
      <PaneHeader title="Write" chip="Overleaf · lab-report" research={false} spec="P7" />
      <div className="toolbar" data-spec-id="P7.2" style={{ background: '#1A1F25', position: 'relative', overflow: 'visible' }}>
        <button className="btn" onClick={() => { set({ synced: 'synced just now' }); useStore.getState().toast('references.bib synced (git / Dropbox / upload · placeholder)', 'ok') }}>Sync .bib</button>
        {!ctx.tiny && <span style={{ fontSize: 11, color: 'var(--green)' }}>{st.synced}</span>}
        <button className="btn pri" onClick={() => set({ citeMenu: !st.citeMenu })}>Insert cite ▾</button>
        {!ctx.narrow && <button className="btn">Drop clip as LaTeX</button>}
        <span className="grow" />
        {!ctx.narrow && <span className="muted" style={{ fontSize: 11 }}>mille-X strip · Overleaf below</span>}
        {st.citeMenu && (
          <div className="popover fadein" style={{ position: 'absolute', top: 40, left: 120, width: 440 }}>
            <input className="fld" autoFocus placeholder="Search your library…" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && hits[0]) insert(hits[0].key); if (e.key === 'Escape') set({ citeMenu: false }) }} />
            <div style={{ marginTop: 4 }}>
              {hits.slice(0, 6).map((b, i) => (
                <div key={b.key} className={`menu-item${i === 0 ? ' sel' : ''}`} onClick={() => insert(b.key)}>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{b.authors.split(',')[0]} {b.year} · {b.title}</span>
                  <span className="mono" style={{ fontSize: 11, color: 'var(--accent)', marginLeft: 'auto' }}>{b.key}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
      <div className="pane-body" data-spec-id="P7.1" style={{ flexDirection: 'row' }}>
        <textarea
          className="mono"
          value={tex}
          onChange={(e) => setTex(e.target.value)}
          spellCheck={false}
          style={{ flex: 1, background: '#0F1216', padding: 16, fontSize: 13, lineHeight: '22px', color: '#C9CED4', border: 0, outline: 'none', resize: 'none', minWidth: 0 }}
        />
        {!ctx.tiny && (
          <div style={{ width: '40%', background: '#2A2F36', padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ flex: 1, background: '#fff', borderRadius: 3, padding: '24px 22px', display: 'flex', flexDirection: 'column', gap: 9, color: '#111', overflow: 'hidden' }}>
              <div style={{ font: '700 15px var(--serif)' }}>1 Related work</div>
              <Lines n={5} paper w={[100, 96, 100, 80, 92]} />
              <div style={{ font: '12px var(--serif)', color: '#333' }}>… such as GraphCast [1] … from raw observations [2].</div>
              <Lines n={4} paper w={[100, 80, 100, 60]} />
              <div style={{ font: '600 12px var(--serif)', marginTop: 10 }}>References</div>
              {st.cited.map((k, i) => (
                <div key={k} style={{ font: '11px var(--serif)', color: '#333' }}>[{i + 1}] {BIB.find((b) => b.key === k)?.title}</div>
              ))}
            </div>
            <Placeholder>Phase 8: the real Overleaf editor (signed in) replaces this mock.</Placeholder>
          </div>
        )}
      </div>
    </>
  )
}
