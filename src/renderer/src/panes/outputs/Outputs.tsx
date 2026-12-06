// P10 · Outputs: files in the project's outputs\ folder (P10.1); New from thread / note / blank (P10.2); preview and
// Present full screen (P10.3); Build PDF, open folder (P10.4).
import { themed } from '@/components/colours'
import { useEffect, useState, type ReactNode } from 'react'
import { PaneHeader, usePaneCtx, usePaneState } from '../PaneFrame'
import { useStore } from '@/state/store'
import { api, currentTrail, itemById, shortLabel, useData } from '@/state/data'
import { fileUrl } from '../reader/pdf'
import { Menu } from '@/components/ui'
import { DeckEditor } from './DeckEditor'
import { StageEditor } from './stage/StageEditor'
import { IconText } from '@/components/icons'
import type { TrashedOutput } from '@shared/types'

const KIND_COLOUR: Record<string, string> = themed({ Deck: '#F2A541', Web: '#5FD39A', PDF: '#E58B6B', LaTeX: '#7FB8FF', Markdown: '#B59CFF', Code: '#E58B6B', Other: '#9AA3AE' })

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
  // P10.6: a new talk (Stage), or one of the example talks.
  const newTalk = async (): Promise<void> => {
    const n = await api<string>('stage:new', `${data?.project.name ?? 'Talk'} ${new Date().toISOString().slice(0, 10)}`)
    set({ sel: n, deck: n })
  }
  // Examples and tutorials come from the Stage library (a branch of the mille-X repo), loaded on demand.
  const loadFromLibrary = async (ids: string[], label: string): Promise<void> => {
    setBusy(true)
    toast(`Loading ${label} from the Stage library…`, 'info')
    try {
      const names = await api<string[]>('stage:libraryLoad', ids)
      if (names.length === 1) set({ sel: names[0], deck: names[0] })
      else if (names[0]) set({ sel: names[0] })
      toast(names.length === 1 ? 'Loaded into this project’s outputs · it’s yours to change' : `Loaded ${names.length} talks into this project’s outputs`, 'ok')
    } catch (e) {
      toast(`Couldn't load from the Stage library: ${(e as Error).message}`, 'warn')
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

  // Recently deleted (30 days), as in Notes.
  const [trash, setTrash] = useState<TrashedOutput[]>([])
  const loadTrash = (): void => void (window.millex && api<TrashedOutput[]>('outputs:trash').then(setTrash))
  useEffect(loadTrash, [outputs.length, data?.project.slug])
  const remove = async (name: string): Promise<void> => {
    await api('outputs:delete', name)
    if (st.deck === name) set({ deck: null })
    loadTrash()
    // D32: every delete says so, with a link to where it went
    toast(`Deleted “${name.replace(/\.deck$/, '')}”`, 'ok', { label: 'Recently deleted', run: () => set({ trash: true }) })
  }
  const restore = async (t: TrashedOutput): Promise<void> => {
    const n = await api<string>('outputs:restore', t.id)
    loadTrash()
    set({ trash: false, sel: n })
    toast(`Restored ${n}`, 'ok')
  }
  const purge = async (t: TrashedOutput): Promise<void> => {
    if (!confirm(`Delete ${t.name} for good? This can't be undone.`)) return
    await api('outputs:purge', t.id)
    loadTrash()
  }
  const purgeAll = async (): Promise<void> => {
    if (!confirm(`Delete all ${trash.length} items in Recently deleted for good? This can't be undone.`)) return
    for (const t of trash) await api('outputs:purge', t.id)
    loadTrash()
  }
  const day = (iso: string): string => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
  const daysLeft = (iso: string): number => Math.max(0, Math.ceil((Date.parse(iso) - Date.now()) / 86400000))

  const trail = currentTrail(data?.trails ?? [])
  const threads = [{ id: 'trail', name: trail.length > 1 ? `How you got here · ${trail.map((t) => shortLabel(itemById(t) ?? ({ title: '?', authors: [] } as never)).split(' · ')[0]).join(' › ')}` : 'How you got here (nothing followed yet)', items: trail }, ...(data?.map.threads ?? [])]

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
                <div className="menu-item" onClick={() => { close(); void newTalk() }}><strong>New talk (Stage)</strong><span className="muted" style={{ marginLeft: 'auto', fontSize: 11 }}>world · beats · script</span></div>
                <LibraryMenu onLoad={(ids, label) => { close(); void loadFromLibrary(ids, label) }} />
                <div className="grp">Slides</div>
                <div className="menu-item" onClick={() => { close(); void newDeck() }}>New slide deck (classic)</div>
                <div className="menu-item" onClick={() => { close(); void importPptx() }}>Import PowerPoint (.pptx)…</div>
                <div className="grp">Slide deck from a thread</div>
                {threads.map((t) => (
                  <div key={t.id} className="menu-item" onClick={() => { close(); void fromThread(t.id === 'trail' ? `${data?.project.name ?? 'Research'} · journey` : t.name, t.items) }}>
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
          <DeckOrStage key={openDeck.name} name={openDeck.name} onClose={() => set({ deck: null })} />
        </div>
      ) : (
      <div className="pane-body" style={{ flexDirection: ctx.narrow ? 'column' : 'row' }}>
        <div data-spec-id="P10.1" style={{ width: ctx.narrow ? 'auto' : 260, maxHeight: ctx.narrow ? 160 : undefined, borderRight: ctx.narrow ? 0 : '1px solid var(--line)', borderBottom: ctx.narrow ? '1px solid var(--line)' : 0, overflow: 'auto', flexShrink: 0 }}>
          {st.trash ? (
            <div className="col-flex" style={{ gap: 2, padding: 8 }} data-spec-id="P10.1">
              <button className="btn sm ghost" style={{ alignSelf: 'flex-start' }} onClick={() => set({ trash: false })} title="Back to the Outputs list"><IconText icon="back" label="Outputs" size={14} /></button>
              <strong style={{ fontSize: 13, padding: '4px 4px 0' }}>Recently deleted</strong>
              <span className="muted" style={{ fontSize: 11, padding: '0 4px 6px', lineHeight: 1.4 }}>Kept for 30 days, then removed for good.</span>
              {trash.length === 0 && <span className="muted" style={{ fontSize: 12, padding: '6px 4px' }}>Nothing here.</span>}
              {trash.map((t) => (
                <div key={t.id} className="list-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 4, padding: '8px 9px', borderBottom: '1px solid var(--line-soft)', borderRadius: 0 }}>
                  <div className="row-flex" style={{ gap: 6, minWidth: 0 }}>
                    <span className="tag" style={{ color: KIND_COLOUR[t.kind] }}>{t.kind === 'Markdown' ? 'MD' : t.kind.toUpperCase().slice(0, 4)}</span>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 12.5 }}>{t.name}</span>
                  </div>
                  <div className="row-flex" style={{ gap: 6 }}>
                    <span className="muted grow" style={{ fontSize: 10.5 }}>deleted {day(t.deleted)} · {daysLeft(t.expires)} days left</span>
                    <button className="btn sm" onClick={() => void restore(t)}>Restore</button>
                    <button className="btn sm ghost" style={{ color: 'var(--bad)' }} onClick={() => void purge(t)} title="Delete for good">✕</button>
                  </div>
                </div>
              ))}
              {trash.length > 1 && <button className="btn sm ghost" style={{ alignSelf: 'flex-start', marginTop: 6, color: 'var(--bad)' }} onClick={() => void purgeAll()}>Empty Recently deleted…</button>}
            </div>
          ) : (
          <>
          {outputs.length === 0 && <div className="muted" style={{ padding: 16, fontSize: 12, lineHeight: 1.6 }}>Nothing yet. + New makes a slide deck (blank, from a thread, or imported from PowerPoint) or a web page from a note.</div>}
          {outputs.map((o) => (
            <div key={o.name} className="list-row" style={{ borderRadius: 0, borderBottom: '1px solid var(--line-soft)', padding: '10px 12px', ...(o.name === sel?.name ? { background: '#1E2630' } : {}) }} onClick={() => set(o.kind === 'Deck' ? { sel: o.name, deck: o.name } : { sel: o.name })} onDoubleClick={() => o.kind !== 'Deck' && api('outputs:open', o.name)}>
              <span className="tag" style={{ color: KIND_COLOUR[o.kind] }}>{o.kind === 'Markdown' ? 'MD' : o.kind.toUpperCase().slice(0, 4)}</span>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 }}>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{o.name}</span>
                <span className="muted" style={{ fontSize: 11 }}>{new Date(o.updated).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · {Math.max(1, Math.round(o.size / 1024))} KB</span>
              </div>
              <span className="grow" />
              <button className="btn sm ghost row-del" title="Delete (to Recently deleted, 30 days)" onClick={(e) => { e.stopPropagation(); void remove(o.name) }}>×</button>
            </div>
          ))}
          <div className="list-row" style={{ padding: '9px 12px', gap: 7, fontSize: 12, color: 'var(--text-2)', borderRadius: 0 }} title="Deleted outputs, kept for 30 days: restore or delete for good" onClick={() => set({ trash: true })}>
            <span aria-hidden>🗑</span>
            <span className="grow">Recently deleted</span>
            {trash.length > 0 && <span className="muted" style={{ fontSize: 11 }}>{trash.length}</span>}
          </div>
          </>
          )}
        </div>
        <div data-spec-id="P10.3" className="grow" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10, minHeight: 0 }}>
          {sel && (
            <div className="row-flex" style={{ flexWrap: 'wrap' }}>
              <span className="chip">{sel.name}</span>
              <span className="grow" />
              {sel.kind === 'Deck' && <button className="btn pri" onClick={() => set({ deck: sel.name })}>Edit</button>}
              {sel.kind === 'Deck' && <button className="btn" onClick={async () => (await api<string>('stage:kind', sel.name)) === 'stage' ? api('stage:present', sel.name, { presenter: true }) : api('deck:present', sel.name)}>Present ▸</button>}
              {sel.kind === 'Web' && <button className="btn pri" onClick={() => path && useStore.setState({ presenting: 0, presentUrl: fileUrl(path) } as never)}>Present</button>}
              {sel.kind === 'Web' && <button className="btn" data-spec-id="P10.4" disabled={busy} onClick={async () => { setBusy(true); try { const p = await api<string>('outputs:pdf', sel.name); toast(`PDF written · ${p.split(/[\\/]/).pop()}`, 'ok') } finally { setBusy(false) } }}>Build PDF</button>}
              <button className="btn" onClick={() => api('outputs:open', sel.name)}>Open</button>
              {!ctx.narrow && <button className="btn icon" title="Open the outputs folder" onClick={() => api('outputs:folder')}><IconText icon="folder" label="Open folder" /></button>}
              <button className="btn" style={{ color: 'var(--bad)' }} title="Move to Recently deleted (30 days)" onClick={() => void remove(sel.name)}>Delete</button>
            </div>
          )}
          {sel?.kind === 'Deck' ? (
            <DeckPreview name={sel.name} stamp={sel.updated} />
          ) : sel && path && (sel.kind === 'Web' || sel.kind === 'PDF') ? (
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

interface LibraryItem {
  id: string
  title: string
  subtitle: string
  kind: 'example' | 'tutorial'
  beats: number
  bytes: number
}
/** P10.6 · tutorials and example talks from the Stage library, listed when the menu opens (cached for 10 minutes). */
function LibraryMenu({ onLoad }: { onLoad: (ids: string[], label: string) => void }): ReactNode {
  const [items, setItems] = useState<LibraryItem[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    if (!window.millex) return
    api<LibraryItem[]>('stage:library').then(setItems).catch((e) => setErr((e as Error).message))
  }, [])
  const kb = (b: number): string => (b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`)
  const row = (x: LibraryItem): ReactNode => (
    <div key={x.id} className="menu-item" onClick={() => onLoad([x.id], x.title)} title={x.subtitle}>
      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{x.title}</span>
      <span className="muted" style={{ marginLeft: 'auto', fontSize: 11, flexShrink: 0 }}>{x.beats} beats · {kb(x.bytes)}</span>
    </div>
  )
  if (err) return <><div className="grp">Examples &amp; tutorials</div><div className="muted" style={{ padding: '4px 10px', fontSize: 11.5, whiteSpace: 'normal' }}>Couldn't reach the Stage library ({err.slice(0, 120)})</div></>
  if (!items) return <><div className="grp">Examples &amp; tutorials</div><div className="muted" style={{ padding: '4px 10px', fontSize: 12 }}>Loading the library…</div></>
  const tut = items.filter((i) => i.kind === 'tutorial')
  const ex = items.filter((i) => i.kind !== 'tutorial')
  return (
    <>
      {tut.length > 0 && <div className="grp">Tutorials</div>}
      {tut.map(row)}
      {ex.length > 0 && <div className="grp">Example talks</div>}
      {ex.map(row)}
      {items.length > 1 && (
        <div className="menu-item" onClick={() => onLoad([], `all ${items.length} talks`)}>
          <strong>Load all ({items.length})</strong>
          <span className="muted" style={{ marginLeft: 'auto', fontSize: 11 }}>{kb(items.reduce((a, i) => a + i.bytes, 0))}</span>
        </div>
      )}
    </>
  )
}

/** A .deck folder opens in the Stage editor (P10.6) when it's a talk, else in the slide editor (P10.5). */
function DeckOrStage({ name, onClose }: { name: string; onClose: () => void }): ReactNode {
  const [kind, setKind] = useState<'stage' | 'slides' | null>(null)
  useEffect(() => void api<'stage' | 'slides'>('stage:kind', name).then(setKind), [name])
  if (!kind) return <div className="muted" style={{ padding: 20 }}>Opening…</div>
  return kind === 'stage' ? <StageEditor name={name} onClose={onClose} /> : <DeckEditor name={name} onClose={onClose} />
}

/** A deck, shown as it presents (from the local server), for the list view. */
function DeckPreview({ name, stamp }: { name: string; stamp: string }): ReactNode {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (window.millex) void api<string>('deck:url', name).then(setUrl)
  }, [name])
  return url ? <iframe key={`${url}${stamp}`} src={url} style={{ flex: 1, border: '1px solid var(--line)', borderRadius: 8, background: '#111', minHeight: 0 }} /> : <div style={{ flex: 1 }} />
}

function TextPreview({ path }: { path: string }): ReactNode {
  const [text, setText] = useState('')
  useEffect(() => {
    fetch(fileUrl(path)).then((r) => r.text()).then(setText).catch(() => setText('(cannot preview)'))
  }, [path])
  return <pre className="mono" style={{ flex: 1, margin: 0, overflow: 'auto', background: 'var(--code-bg)', border: '1px solid var(--line)', borderRadius: 8, padding: 12, fontSize: 12, color: 'var(--text-2)', userSelect: 'text' }}>{text}</pre>
}
