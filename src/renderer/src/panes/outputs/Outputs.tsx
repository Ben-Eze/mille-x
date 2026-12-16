// P10 · Outputs: every presentation (stage\, shared between projects: P10.7) and the files in the project's outputs\
// folder (P10.1); New from thread / note / blank (P10.2), linked to the projects picked; preview and Present full screen
// (P10.3); Build PDF, open folder (P10.4).
import { themed } from '@/components/colours'
import { useEffect, useState, type ReactNode } from 'react'
import { PaneHeader, usePaneCtx, usePaneState } from '../PaneFrame'
import { useStore } from '@/state/store'
import { api, currentTrail, itemById, shortLabel, useData } from '@/state/data'
import { fileUrl } from '../reader/pdf'
import { Check, Menu } from '@/components/ui'
import { DeckEditor } from './deck/DeckEditor'
import { StageEditor } from './stage/StageEditor'
import { IconText } from '@/components/icons'
import { Icon } from '@/components/iconSet'
import { openCtxMenu } from '@/components/ContextMenu'
import { newDeckFromLast } from '@/state/tray'
import { renameDeck } from '@/components/RenameItem'
import type { OutputMeta, Project, TrashedOutput } from '@shared/types'
import { projectColour } from '@shared/projectColours'

const KIND_COLOUR: Record<string, string> = themed({ Deck: '#F2A541', Web: '#5FD39A', PDF: '#E58B6B', LaTeX: '#7FB8FF', Markdown: '#B59CFF', Code: '#E58B6B', Other: '#9AA3AE' })

export function Outputs(): ReactNode {
  const [st, set] = usePaneState('outputs') // ST.5: this copy's state
  const data = useData((s) => s.data)
  const ctx = usePaneCtx()
  const toast = useStore.getState().toast
  const outputs = data?.outputs ?? []
  const projects = useData((s) => s.projects)
  const cur = data?.project.slug ?? ''
  // P10.7: new presentations are linked to the projects picked in + New (at least one; the current one to start with)
  const forNew = (st.for ?? []).filter((x) => projects.some((p) => p.slug === x))
  const linkNew = forNew.length ? forNew : cur ? [cur] : []
  const forTitle = linkNew.map((x) => projects.find((p) => p.slug === x)?.name ?? x).join(' + ') || 'Talk'
  // every presentation (or one project's), then this project's files
  const only = st.only && projects.some((p) => p.slug === st.only) ? st.only : null
  const decks = outputs.filter((o) => o.kind === 'Deck' && (!only || (o.projects ?? []).includes(only))).sort(st.sort === 'name' ? (a, b) => a.name.localeCompare(b.name) : (a, b) => b.updated.localeCompare(a.updated))
  const files = only && only !== cur ? [] : outputs.filter((o) => o.kind !== 'Deck')
  const shown = [...decks, ...files]
  const sel = shown.find((o) => o.name === st.sel) ?? shown[0]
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
      const n = await api<string>('deck:fromThread', name, ids, linkNew)
      set({ sel: n, deck: n })
      toast(`Deck · ${ids.length + 1} slides from ${name}`, 'ok')
    } finally {
      setBusy(false)
    }
  }
  // P10.6: a new talk (Stage), or one of the example talks.
  const newTalk = async (): Promise<void> => {
    const n = await api<string>('stage:new', `${forTitle} ${new Date().toISOString().slice(0, 10)}`, linkNew)
    set({ sel: n, deck: n })
  }
  // Examples and tutorials come from the Stage library (a branch of the mille-X repo), loaded on demand.
  const loadFromLibrary = async (ids: string[], label: string): Promise<void> => {
    setBusy(true)
    toast(`Loading ${label} from the Stage library…`, 'info')
    try {
      const names = await api<string[]>('stage:libraryLoad', ids, linkNew)
      if (names.length === 1) set({ sel: names[0], deck: names[0] })
      else if (names[0]) set({ sel: names[0] })
      toast(names.length === 1 ? 'Loaded · it’s yours to change' : `Loaded ${names.length} talks`, 'ok')
    } catch (e) {
      toast(`Couldn't load from the Stage library: ${(e as Error).message}`, 'warn')
    } finally {
      setBusy(false)
    }
  }
  // P10.5: a new deck, or one imported from PowerPoint, opens in the editor.
  const newDeck = async (): Promise<void> => {
    const n = await api<string>('deck:new', `${forTitle} ${new Date().toISOString().slice(0, 10)}`, linkNew)
    set({ sel: n, deck: n })
  }
  const importPptx = async (): Promise<void> => {
    setBusy(true)
    try {
      const n = await api<string | null>('deck:importPptx', null, linkNew)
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
  // P10.5.11 · the deck "New deck from last" copies: the one changed last
  const lastDeck = outputs.filter((o) => o.kind === 'Deck' && o.name.endsWith('.deck')).sort((a, b) => b.updated.localeCompare(a.updated))[0]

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
        chip={`${decks.length} presentations${files.length ? ` · ${files.length} files` : ''}`}
        research={false}
        spec="P10"
        actions={
          <Menu align="right" width={340} trigger={(o) => <button className="btn pri" data-spec-id="P10.2" disabled={busy} onClick={o}>{busy ? 'Building…' : '+ New ▾'}</button>}>
            {(close) => (
              <>
                <div className="grp">For</div>
                <ProjectPicks value={linkNew} projects={projects} onChange={(v) => set({ for: v })} />
                <div className="menu-item" onClick={() => { close(); void newTalk() }}><strong>New talk (Stage)</strong><span className="muted" style={{ marginLeft: 'auto', fontSize: 11 }}>world · beats · script</span></div>
                <LibraryMenu onLoad={(ids, label) => { close(); void loadFromLibrary(ids, label) }} />
                <div className="grp">Slides</div>
                <div className="menu-item" onClick={() => { close(); void newDeck() }}>New slide deck (classic)</div>
                {lastDeck && (
                  <div className="menu-item" data-spec-id="P10.5.11" title="A copy of the last deck you changed: its date moved on a week, the tray empty" onClick={() => { close(); void newDeckFromLast(lastDeck.name) }}>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>New deck from “{lastDeck.name.replace(/\.deck$/, '')}”</span>
                    <span className="muted" style={{ marginLeft: 'auto', fontSize: 11, flexShrink: 0 }}>next week</span>
                  </div>
                )}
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
          <ListBar only={only} sort={st.sort ?? 'recent'} projects={projects} onOnly={(v) => set({ only: v })} onSort={(v) => set({ sort: v })} />
          {shown.length === 0 && <div className="muted" style={{ padding: 16, fontSize: 12, lineHeight: 1.6 }}>Nothing yet. + New makes a slide deck (blank, from a thread, or imported from PowerPoint) or a web page from a note.</div>}
          {shown.map((o, i) => (
            <div key={o.name} style={{ display: 'contents' }}>
            {(i === 0 || i === decks.length) && shown.length > 0 && <div className="grp" style={{ padding: '8px 12px 4px' }}>{i < decks.length ? 'Presentations' : 'Files'}</div>}
            <div key={o.name} className="list-row" style={{ borderRadius: 0, borderBottom: '1px solid var(--line-soft)', padding: '10px 12px', ...(o.name === sel?.name ? { background: '#1E2630' } : {}) }} onClick={() => set(o.kind === 'Deck' ? { sel: o.name, deck: o.name } : { sel: o.name })} onDoubleClick={() => o.kind !== 'Deck' && api('outputs:open', o.name)}
              onContextMenu={(e) => {
                if (o.kind !== 'Deck') return
                e.preventDefault()
                const at = (e.currentTarget as HTMLElement).querySelector('.out-name')
                openCtxMenu(e.clientX, e.clientY, [
                  { icon: 'pencil', label: 'Rename', run: () => renameDeck(o.name, at) },
                  ...(o.kind === 'Deck' && o.name.endsWith('.deck') ? [{ icon: 'calendar' as const, label: 'Next week’s deck from this', run: () => void newDeckFromLast(o.name) }] : []),
                  { icon: 'bin', label: 'Delete', danger: true, run: () => void remove(o.name) }
                ], 'P10.7')
              }}>
              <span className="tag" style={{ color: KIND_COLOUR[o.kind] }}>{o.kind === 'Markdown' ? 'MD' : o.kind.toUpperCase().slice(0, 4)}</span>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 }}>
                <span className="out-name" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{o.name}</span>
                <span className="muted row-flex" style={{ fontSize: 11, gap: 6 }}>
                  {o.kind === 'Deck' && <LinkMenu deck={o} projects={projects} small />}
                  {new Date(o.updated).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · {Math.max(1, Math.round(o.size / 1024))} KB
                </span>
              </div>
              <span className="grow" />
              {o.kind === 'Deck' && (
                <button className="btn sm ghost row-del" title="Rename" data-spec-id="P10.7" onClick={(e) => { e.stopPropagation(); renameDeck(o.name, (e.currentTarget.parentElement as HTMLElement).querySelector('.out-name')) }}>
                  <Icon name="pencil" size={12} />
                </button>
              )}
              <button className="btn sm ghost row-del" title="Delete (to Recently deleted, 30 days)" onClick={(e) => { e.stopPropagation(); void remove(o.name) }}>×</button>
            </div>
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
              {sel.kind === 'Deck' && <LinkMenu deck={sel} projects={projects} />}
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

/** P10.7 · the projects a presentation is linked to, as their colour dots (names on hover). */
function ProjectDots({ slugs, projects }: { slugs: string[]; projects: Project[] }): ReactNode {
  return (
    <span className="row-flex" style={{ gap: 3 }} title={slugs.map((x) => projects.find((p) => p.slug === x)?.name ?? x).join(' · ')}>
      {slugs.map((x) => (
        <span key={x} style={{ width: 8, height: 8, borderRadius: 4, background: projectColour(projects.find((p) => p.slug === x) ?? { slug: x }).accent }} />
      ))}
    </span>
  )
}

/** Projects to tick (at least one stays ticked): the open ones, and any already ticked. */
function ProjectPicks({ value, projects, onChange }: { value: string[]; projects: Project[]; onChange: (v: string[]) => void }): ReactNode {
  const toast = useStore.getState().toast
  const list = projects.filter((p) => !p.archived || value.includes(p.slug))
  return (
    <div className="col-flex" style={{ gap: 6, padding: '4px 10px 8px' }} data-spec-id="P10.7">
      {list.map((p) => {
        const on = value.includes(p.slug)
        return (
          <Check key={p.slug} on={on} onChange={() => (on && value.length === 1 ? toast('At least one project', 'info') : onChange(on ? value.filter((x) => x !== p.slug) : [...value, p.slug]))}>
            <span style={{ width: 8, height: 8, borderRadius: 4, background: projectColour(p).accent, flexShrink: 0 }} />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</span>
          </Check>
        )
      })}
    </div>
  )
}

/** A presentation's projects, to change (P10.7). */
function LinkMenu({ deck, projects, small }: { deck: OutputMeta; projects: Project[]; small?: boolean }): ReactNode {
  const linked = deck.projects ?? []
  return (
    <Menu
      width={240}
      trigger={(o) => (
        <button
          className="btn sm ghost"
          style={small ? { height: 16, minWidth: 0, padding: '0 3px' } : undefined}
          title={`${linked.map((x) => projects.find((p) => p.slug === x)?.name ?? x).join(' · ')} · change`}
          onClick={(e) => (e.stopPropagation(), o())}
        >
          <ProjectDots slugs={linked} projects={projects} />
          {!small && ' ▾'}
        </button>
      )}
    >
      {() => (
        // (the menu sits inside the list row: its clicks stay here, so they don't open the presentation)
        <div onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
          <ProjectPicks value={linked} projects={projects} onChange={(v) => void api('deck:setProjects', deck.name, v)} />
        </div>
      )}
    </Menu>
  )
}

/** Above the list: which project's presentations (all of them, or one project's) and in what order. */
function ListBar({ only, sort, projects, onOnly, onSort }: { only: string | null; sort: 'recent' | 'name'; projects: Project[]; onOnly: (v: string | null) => void; onSort: (v: 'recent' | 'name') => void }): ReactNode {
  const p = projects.find((x) => x.slug === only)
  return (
    <div className="row-flex" style={{ gap: 4, padding: '6px 8px', borderBottom: '1px solid var(--line-soft)' }} data-spec-id="P10.7">
      <Menu
        width={220}
        trigger={(o) => (
          <button className="btn sm ghost" style={{ gap: 6 }} onClick={o} title="Show the presentations of…">
            {p ? <span style={{ width: 8, height: 8, borderRadius: 4, background: projectColour(p).accent }} /> : null}
            {p?.name ?? 'All projects'} ▾
          </button>
        )}
      >
        {(close) => (
          <>
            <div className={`menu-item${!only ? ' on' : ''}`} onClick={() => { close(); onOnly(null) }}>All projects</div>
            {projects.filter((x) => !x.archived || x.slug === only).map((x) => (
              <div key={x.slug} className={`menu-item${x.slug === only ? ' on' : ''}`} onClick={() => { close(); onOnly(x.slug) }}>
                <span style={{ width: 8, height: 8, borderRadius: 4, background: projectColour(x).accent, marginRight: 8 }} />
                {x.name}
              </div>
            ))}
          </>
        )}
      </Menu>
      <span className="grow" />
      <button className={`btn sm ghost${sort === 'recent' ? ' on' : ''}`} title="Newest first" onClick={() => onSort('recent')}><IconText icon="clock" label="" size={13} words={false} /></button>
      <button className={`btn sm ghost${sort === 'name' ? ' on' : ''}`} title="By name" onClick={() => onSort('name')}>A–Z</button>
    </div>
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
