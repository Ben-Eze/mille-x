// P7 · Write: embedded Overleaf (P7.1, signed in through the persistent session) under the mille-X strip (P7.2):
// Insert cite types \cite{key} into the editor; Sync .bib writes references.bib and copies it for Overleaf.
import { useState, type ReactNode } from 'react'
import { PaneHeader, usePaneCtx, usePaneState } from '../PaneFrame'
import { copySuffix } from '../registry'
import { useStore } from '@/state/store'
import { api, authorsShort, useData } from '@/state/data'
import { IconText } from '@/components/icons'
import { WebView, viewSend } from '@/components/WebView'


export function Write(): ReactNode {
  const [st, set] = usePaneState('write') // ST.5: this copy's state
  const VIEW = `overleaf${copySuffix(usePaneCtx().id)}` // each copy has its own Overleaf view
  const data = useData((s) => s.data)
  const ctx = usePaneCtx()
  const toast = useStore.getState().toast
  const [q, setQ] = useState('')
  const [url, setUrl] = useState('')
  const entries = (data?.items ?? []).filter((i) => i.key)
  const hits = entries.filter((b) => !q || `${b.key} ${b.title} ${b.authors.join(' ')} ${b.year ?? ''}`.toLowerCase().includes(q.toLowerCase())).slice(0, 8)

  const insert = async (key: string): Promise<void> => {
    set({ citeMenu: false, cited: [...new Set([...st.cited, key])] })
    setQ('')
    // Native view hides while the menu is open; give it a moment to come back before typing into it.
    setTimeout(async () => {
      const ok = await window.millex?.invoke<boolean>('view:insertText', VIEW, `\\cite{${key}}`)
      await api('clipboard:write', `\\cite{${key}}`)
      toast(ok ? `Inserted \\cite{${key}} · keep references.bib in sync with Sync .bib` : `Copied \\cite{${key}}`, 'ok')
    }, 120)
  }

  const syncBib = async (): Promise<void> => {
    const path = await api<string>('bib:export')
    await api('clipboard:write', await api<string>('bib:text'))
    set({ synced: `synced ${new Date().toTimeString().slice(0, 5)}` })
    toast(`references.bib written (${path.split(/[\\/]/).slice(-3).join('\\')}) and copied · in Overleaf: open references.bib, select all, paste`, 'ok')
  }

  return (
    <>
      <PaneHeader title="Write" chip={url ? url.replace(/^https:\/\/(www\.)?/, '').slice(0, 50) : 'Overleaf'} research={false} spec="P7" more={[{ label: 'Overleaf projects', run: () => viewSend('view:navigate', VIEW, 'https://www.overleaf.com/project') }, { label: 'Reload', run: () => viewSend('view:reload', VIEW) }]} />
      <div className="toolbar" data-spec-id="P7.2" style={{ background: 'var(--toolbar-bg)', position: 'relative', overflow: 'visible' }}>
        <button className="btn icon" onClick={syncBib} title="Sync .bib: write references.bib from this project's items and copy it"><IconText icon="sync" label="Sync .bib" /></button>
        {!ctx.tiny && <span style={{ fontSize: 11, color: 'var(--green)' }}>{st.synced}</span>}
        <button className="btn pri" onClick={() => set({ citeMenu: !st.citeMenu })}>Insert cite ▾</button>
        {!ctx.narrow && (
          <button className="btn" title="Paste your latest copy as a LaTeX quote" onClick={async () => {
            const c = data?.shelf[0]
            if (!c) return toast('Nothing copied yet', 'info')
            const tex = `\\begin{quote}\n${c.text.replace(/([&%$#_{}])/g, '\\$1')}\n\\end{quote}${c.srcItem ? `~\\cite{${data?.allItems.find((i) => i.id === c.srcItem)?.key ?? ''}}` : ''}\n`
            await window.millex?.invoke('view:insertText', VIEW, tex)
          }}>Drop clip as LaTeX</button>
        )}
        <span className="grow" />
        {!ctx.narrow && <span className="muted" style={{ fontSize: 11 }}>Overleaf below · sign in once, it stays signed in</span>}
        {st.citeMenu && (
          <div className="popover fadein" style={{ position: 'absolute', top: 40, left: 110, width: 460 }}>
            <input className="fld" autoFocus placeholder="Search your library…" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && hits[0]?.key) void insert(hits[0].key); if (e.key === 'Escape') set({ citeMenu: false }) }} />
            <div style={{ marginTop: 4, maxHeight: 300, overflow: 'auto' }}>
              {hits.length === 0 && <div className="muted" style={{ padding: 10, fontSize: 12 }}>No matches in this project.</div>}
              {hits.map((b, i) => (
                <div key={b.id} className={`menu-item${i === 0 ? ' sel' : ''}`} onClick={() => insert(b.key!)}>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{authorsShort(b)} {b.year} · {b.title}</span>
                  <span className="mono" style={{ fontSize: 11, color: 'var(--accent)', marginLeft: 'auto', paddingLeft: 8 }}>{b.key}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
      <div className="pane-body" data-spec-id="P7.1">
        <WebView id={VIEW} url="https://www.overleaf.com/project" onState={(s) => setUrl(s.url)} />
      </div>
    </>
  )
}
