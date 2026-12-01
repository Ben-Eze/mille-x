// P10 · Outputs: files in the project's outputs\ folder (P10.1); New from thread / note / blank (P10.2); preview and
// Present full screen (P10.3); Build PDF, open folder (P10.4).
import { useEffect, useState, type ReactNode } from 'react'
import { PaneHeader, usePaneCtx, usePaneState } from '../PaneFrame'
import { useStore } from '@/state/store'
import { api, currentTrail, itemById, shortLabel, useData } from '@/state/data'
import { fileUrl } from '../reader/pdf'
import { Menu } from '@/components/ui'
import { DeckEditor } from './DeckEditor'

const KIND_COLOUR: Record<string, string> = { Deck: '#F2A541', Web: '#5FD39A', PDF: '#E58B6B', LaTeX: '#7FB8FF', Markdown: '#B59CFF', Code: '#E58B6B', Other: '#9AA3AE' }

export function Outputs(): ReactNode {
  const [st, set] = usePaneState('outputs') // ST.5: this copy's state
  const data = useData((s) => s.data)
  const ctx = usePaneCtx()
  const toast = useStore.getState().toast
  const outputs = data?.outputs ?? []
  const sel = outputs.find((o) => o.name === st.sel) ?? outputs[0]
  const [path, setPath] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [stamp] = useState(0)

  useEffect(() => {
    if (sel && window.millex) api<string>('outputs:path', sel.name).then(setPath)
    else setPath(null)
  }, [sel?.name, sel?.updated])

  const fromThread = async (name: string, ids: string[]): Promise<void> => {
    if (!ids.length) return toast('That thread is empty · open a few papers first', 'info')
    setBusy(true)
    try {
      const n = await api<string>('deck:fromThread', name, ids)
      set({ sel: n, deck: n })
      toast(`Deck · ${ids.length + 1} slides from ${name}`, 'ok')
    } finally {
      setBusy(false)
    }
  }
  // P10.5: a new deck, or one imported from PowerPoint, opens in the editor.
  const newDeck = async (): Promise<void> => {
    const n = await api<string>('deck:new', `${data?.project.name ?? 'Slides'} ${new Date().toISOString().slice(0, 10)}`)
    set({ sel: n, deck: n })
  }
  const importPptx = async (): Promise<void> => {
    setBusy(true)
    try {
      const n = await api<string | null>('deck:importPptx')
      if (n) {
        set({ sel: n, deck: n })
        toast('Imported · text boxes, pictures and positions; ask Claude to polish the rest', 'ok')
      }
    } catch (e) {
      toast(`Couldn't import: ${(e as Error).message}`, 'warn')
    } finally {
      setBusy(false)
    }
  }
  const openDeck = outputs.find((o) => o.name === st.deck && o.kind === 'Deck')

  const trail = currentTrail(data?.trails ?? [])
  const threads = [{ id: 'trail', name: trail.length ? `Current trail · ${trail.map((t) => shortLabel(itemById(t) ?? ({ title: '?', authors: [] } as never)).split(' · ')[0]).join(' › ')}` : 'Current trail (empty)', items: trail }, ...(data?.map.threads ?? [])]

  return (
    <>
      <PaneHeader
        title="Outputs"
        chip={`${outputs.length} files`}
        research={false}
        spec="P10"
        actions={
          <Menu align="right" width={340} trigger={(o) => <button className="btn pri" data-spec-id="P10.2" disabled={busy} onClick={o}>{busy ? 'Building…' : '+ New ▾'}</button>}>
            {(close) => (
              <>
                <div className="menu-item" onClick={() => { close(); void newDeck() }}><strong>New slide deck</strong></div>
                <div className="menu-item" onClick={() => { close(); void importPptx() }}>Import PowerPoint (.pptx)…</div>
                <div className="grp">Slide deck from a thread</div>
                {threads.map((t) => (
                  <div key={t.id} className="menu-item" onClick={() => { close(); void fromThread(t.id === 'trail' ? `${data?.project.name ?? 'Research'} · trail` : t.name, t.items) }}>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.name}</span>
                  </div>
                ))}
                <div className="grp">Web page from a note</div>
                {(data?.notes ?? []).slice(0, 8).map((n) => (
                  <div key={n.name} className="menu-item" onClick={async () => { close(); const name = await api<string>('outputs:fromNote', n.name); set({ sel: name }); toast(`Written ${name}`, 'ok') }}>{n.title}</div>
                ))}
                {!data?.notes.length && <div className="muted" style={{ padding: '4px 10px', fontSize: 12 }}>No notes yet</div>}
                <div className="grp">Other</div>
                <div className="menu-item" onClick={async () => { close(); await api('bib:export'); toast('references.bib written', 'ok') }}>references.bib</div>
              </>
            )}
          </Menu>
        }
      />
      {openDeck ? (
        <div className="pane-body" style={{ flexDirection: 'column' }}>
          <DeckEditor key={openDeck.name} name={openDeck.name} onClose={() => set({ deck: null })} />
        </div>
      ) : (
      <div className="pane-body" style={{ flexDirection: ctx.narrow ? 'column' : 'row' }}>
        <div data-spec-id="P10.1" style={{ width: ctx.narrow ? 'auto' : 260, maxHeight: ctx.narrow ? 160 : undefined, borderRight: ctx.narrow ? 0 : '1px solid var(--line)', borderBottom: ctx.narrow ? '1px solid var(--line)' : 0, overflow: 'auto', flexShrink: 0 }}>
          {outputs.length === 0 && <div className="muted" style={{ padding: 16, fontSize: 12, lineHeight: 1.6 }}>Nothing yet. + New makes a slide deck (blank, from a thread, or imported from PowerPoint) or a web page from a note.</div>}
          {outputs.map((o) => (
            <div key={o.name} className="list-row" style={{ borderRadius: 0, borderBottom: '1px solid var(--line-soft)', padding: '10px 12px', ...(o.name === sel?.name ? { background: '#1E2630' } : {}) }} onClick={() => set(o.kind === 'Deck' ? { sel: o.name, deck: o.name } : { sel: o.name })} onDoubleClick={() => o.kind !== 'Deck' && api('outputs:open', o.name)}>
              <span className="tag" style={{ color: KIND_COLOUR[o.kind] }}>{o.kind === 'Markdown' ? 'MD' : o.kind.toUpperCase().slice(0, 4)}</span>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 }}>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{o.name}</span>
                <span className="muted" style={{ fontSize: 11 }}>{new Date(o.updated).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · {Math.max(1, Math.round(o.size / 1024))} KB</span>
              </div>
            </div>
          ))}
        </div>
        <div data-spec-id="P10.3" className="grow" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10, minHeight: 0 }}>
          {sel && (
            <div className="row-flex" style={{ flexWrap: 'wrap' }}>
              <span className="chip">{sel.name}</span>
              <span className="grow" />
              {sel.kind === 'Web' && <button className="btn pri" onClick={() => path && useStore.setState({ presenting: 0, presentUrl: fileUrl(path) } as never)}>Present</button>}
              {sel.kind === 'Web' && <button className="btn" data-spec-id="P10.4" disabled={busy} onClick={async () => { setBusy(true); try { const p = await api<string>('outputs:pdf', sel.name); toast(`PDF written · ${p.split(/[\\/]/).pop()}`, 'ok') } finally { setBusy(false) } }}>Build PDF</button>}
              <button className="btn" onClick={() => api('outputs:open', sel.name)}>Open</button>
              {!ctx.narrow && <button className="btn" onClick={() => api('outputs:folder')}>Open folder</button>}
            </div>
          )}
          {sel && path && (sel.kind === 'Web' || sel.kind === 'PDF') ? (
            <iframe key={`${path}${stamp}${sel.updated}`} src={fileUrl(path)} style={{ flex: 1, border: '1px solid var(--line)', borderRadius: 8, background: '#fff', minHeight: 0 }} />
          ) : sel && path ? (
            <TextPreview path={path} key={sel.name + sel.updated} />
          ) : (
            <div style={{ flex: 1, border: '1px dashed var(--line)', borderRadius: 8 }} />
          )}
        </div>
      </div>
      )}
    </>
  )
}

function TextPreview({ path }: { path: string }): ReactNode {
  const [text, setText] = useState('')
  useEffect(() => {
    fetch(fileUrl(path)).then((r) => r.text()).then(setText).catch(() => setText('(cannot preview)'))
  }, [path])
  return <pre className="mono" style={{ flex: 1, margin: 0, overflow: 'auto', background: '#0F1216', border: '1px solid var(--line)', borderRadius: 8, padding: 12, fontSize: 12, color: 'var(--text-2)', userSelect: 'text' }}>{text}</pre>
}
