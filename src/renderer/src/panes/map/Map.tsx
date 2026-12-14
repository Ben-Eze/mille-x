// P1 · The Web: the Library's graph view (P2), in two views. Around (P1.7, Around.tsx): one paper and what's next to
// it. Everything (P1.2, WebGraph.tsx): the whole project as one zoomable graph, every kind of item in it (told apart
// by icon), lines only where there's a reason (reference lists, your follows, your links, notes that cite), Missing
// papers hanging off the papers that cite them. Click for details, Ctrl+click to open, drag to arrange.
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Item, Status } from '@shared/types'
import { missingAll } from '@shared/around'
import { buildWeb, kindOf, linkNames, noteLinks, urlKey, type NodeKind } from '@shared/web'
import { pageOf } from '@shared/noteFiles'
import { usePaneCtx } from '../PaneFrame'
import { useStore } from '@/state/store'
import { api, shortLabel, useData } from '@/state/data'
import { refKey, useRefIndex } from '@/state/cites'
import { Check, Menu, Seg } from '@/components/ui'
import { Icon, IconText } from '@/components/icons'
import { AroundView, refQuery, useAroundFocus, useSuggestions } from './Around'
import { KIND_COLOUR, KIND_ICON, KIND_LABEL, WebGraph } from './WebGraph'

const KINDS: NodeKind[] = ['paper', 'video', 'web', 'code', 'note', 'missing']
const STATUSES: Status[] = ['unread', 'reading', 'read', 'key']
const STATUS_WORD: Record<Status, string> = { unread: 'Unread (saved for later)', reading: 'Reading', read: 'Read', key: 'Key' }
const KINDS_DEFAULT: Record<NodeKind, boolean> = { paper: true, video: true, web: true, code: true, note: false, missing: true }

/** Library › Web: Around (default) or Everything, with their own toolbar. */
export function WebView(): ReactNode {
  const st = useStore((s) => s.panes.library)
  const set = (patch: Partial<typeof st>): void => useStore.getState().setPane('library', patch)
  const data = useData((s) => s.data)
  const ctx = usePaneCtx()
  const [kinds, setKinds] = useState<Record<NodeKind, boolean>>(() => {
    try {
      return { ...KINDS_DEFAULT, ...JSON.parse(localStorage.getItem('millex.web.kinds') ?? '{}') }
    } catch {
      return KINDS_DEFAULT
    }
  })
  const [status, setStatus] = useState<Record<Status, boolean>>({ unread: true, reading: true, read: true, key: true })
  const [q, setQ] = useState('')
  const [go, setGo] = useState(0)
  const [noteText, setNoteText] = useState<{ name: string; title: string; text: string }[]>([])
  const idx = useRefIndex()
  const min = useData((s) => s.research.missingMin)
  const { hidden: hideSugg, toggle: toggleSugg } = useSuggestions()
  const lens = st.lens ?? 'around'
  const focus = useAroundFocus(st.focus)
  useEffect(() => {
    try {
      localStorage.setItem('millex.web.kinds', JSON.stringify(kinds))
    } catch {
      /* private window */
    }
  }, [kinds])

  // read again when a note is added, moved or edited (its links may have changed)
  const notesSig = data?.notes.map((n) => `${n.name}@${n.updated}`).join('|')
  useEffect(() => {
    // (read with notes hidden too: the pages they link to that you don't have are suggestions, P5.18)
    if (!window.millex || !data || lens !== 'everything') return
    api<{ name: string; title: string; kind: string; text: string }[]>('notes:all').then((a) => setNoteText(a.filter((n) => n.kind === 'note'))) // P5.16: notes, not the files beside them
  }, [notesSig, lens])

  const web = useMemo(() => {
    if (!data || lens !== 'everything') return { nodes: [], edges: [] }
    const items = data.items.filter((i) => status[i.status] && kinds[kindOf(i.type)])
    const dismissed = new Set(data.map.dismissed)
    // P5.1: a note links to what it cites, the web pages it links, the notes it [[links]]; a sub-note to its page
    const byKey = new Map(data.allItems.filter((i) => i.key).map((i) => [i.key!.toLowerCase(), i.id]))
    const byUrl = new Map(data.allItems.filter((i) => i.url).map((i) => [urlKey(i.url!), i.id]))
    const byTitle = new Map(noteText.map((n) => [n.title.trim().toLowerCase(), `note:${n.name}`]))
    const names = new Set(noteText.map((n) => n.name))
    const notes = kinds.note
      ? noteText.map((n) => {
          const l = noteLinks(n.text)
          const page = pageOf(n.name, (x) => names.has(x))
          return {
            id: `note:${n.name}`,
            title: n.title.slice(0, 40),
            cites: [...l.keys.map((k) => byKey.get(k.toLowerCase())), ...l.urls.map((u) => byUrl.get(urlKey(u)))].filter((x): x is string => !!x),
            links: l.titles.map((t) => byTitle.get(t.toLowerCase())).filter((x): x is string => !!x && x !== `note:${n.name}`),
            parent: page ? `note:${page}` : undefined
          }
        })
      : []
    // P5.18: web pages your notes link to that aren't in the library: suggestions, hanging off the notes
    const linked = new Map<string, { url: string; label: string; notes: string[] }>()
    if (!hideSugg) {
      for (const n of noteText) {
        const names = linkNames(n.text)
        for (const u of noteLinks(n.text).urls) {
          const k = urlKey(u)
          if (byUrl.has(k) || dismissed.has(`url:${k}`)) continue
          const cur = linked.get(k) ?? { url: u, label: (names.get(u) ?? k).slice(0, 48), notes: [] }
          if (!cur.notes.includes(`note:${n.name}`)) cur.notes.push(`note:${n.name}`)
          linked.set(k, cur)
        }
      }
    }
    return buildWeb({
      items,
      idx,
      trails: data.trails,
      links: data.map.links,
      notes,
      linked: [...linked.values()].slice(0, 25),
      missing: !hideSugg ? missingAll(idx, min).filter((m) => !dismissed.has(refKey(m.ref))).slice(0, 25) : [],
      label: shortLabel,
      missingLabel: (r) => refQuery(r).slice(0, 48)
    })
  }, [data, idx, min, kinds, status, noteText, lens, hideSugg])

  if (!data) return null
  const papers = data.items.filter((i) => i.file || i.type === 'paper' || i.type === 'pdf')
  const filtered = KINDS.some((k) => kinds[k] !== KINDS_DEFAULT[k]) || STATUSES.some((s) => !status[s])

  return (
    <div className="col-flex grow" style={{ gap: 0, minHeight: 0, minWidth: 0 }}>
      <div className="toolbar">
        <Seg spec="P1.2" options={['around', 'everything'] as const} value={lens} onChange={(l) => set({ lens: l })} labels={{ around: 'Around', everything: 'Everything' }} titles={{ around: 'Around one paper · A', everything: 'The whole web · E' }} />
        {lens === 'around' && (
          <Menu
            width={300}
            trigger={(open) => (
              <button className="btn" data-spec-id="P1.7" title="The paper Around is about (follows the one you're reading unless you pick one)" onClick={open} style={{ maxWidth: 260, overflow: 'hidden' }}>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{focus ? shortLabel(focus).split(' · ')[0] : 'Pick a paper'}</span> <span className="muted">▾</span>
              </button>
            )}
          >
            {(close) => (
              <>
                <div className={`menu-item${st.focus === null ? ' sel' : ''}`} onClick={() => { set({ focus: null }); close() }}>The paper you're reading</div>
                <div className="grp">Papers</div>
                <div style={{ maxHeight: 320, overflow: 'auto' }}>
                  {papers.map((it) => <div key={it.id} className={`menu-item${st.focus === it.id ? ' sel' : ''}`} onClick={() => { set({ focus: it.id }); close() }}>{shortLabel(it)}</div>)}
                </div>
              </>
            )}
          </Menu>
        )}
        {lens === 'around' && st.focus && <button className="btn icon" title="Back to the paper you're reading" onClick={() => set({ focus: null })}><Icon name="close" size={13} /></button>}
        {lens === 'everything' && (
          <>
            <div className="web-search" title="Find on the web · Enter goes to it">
              <Icon name="search" size={13} />
              <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') setGo((g) => g + 1); if (e.key === 'Escape') setQ('') }} aria-label="Find on the web" />
            </div>
            <Menu width={250} trigger={(open) => <button className={`btn icon${filtered ? ' on' : ''}`} data-spec-id="P1.3" onClick={open} title="Show"><Icon name="funnel" size={14} /></button>}>
              {() => (
                <div className="col-flex" style={{ padding: 8 }}>
                  <span className="label">Show</span>
                  {KINDS.filter((k) => k !== 'missing').map((k) => (
                    <Check key={k} on={kinds[k]} onChange={(v) => setKinds({ ...kinds, [k]: v })}>
                      <span className="row-flex" style={{ gap: 6 }}>
                        <span style={{ color: KIND_COLOUR[k], display: 'grid' }}><Icon name={KIND_ICON[k]} size={12} /></span>
                        {`${KIND_LABEL[k]}s`}
                      </span>
                    </Check>
                  ))}
                  <span className="label" style={{ marginTop: 6 }}>Status</span>
                  {STATUSES.map((s) => <Check key={s} on={status[s]} onChange={(v) => setStatus({ ...status, [s]: v })}>{STATUS_WORD[s]}</Check>)}
                </div>
              )}
            </Menu>
          </>
        )}
        <span className="grow" />
        {/* D32 · hide (or show) the suggestions: papers several of yours cite that you don't have */}
        <button className={`btn${hideSugg ? '' : ' on'}`} data-spec-id="P1.5" title={hideSugg ? 'Show suggestions: papers cited by several of yours that you don’t have' : 'Hide suggestions (papers cited by several of yours that you don’t have)'} onClick={toggleSugg}>
          <IconText icon="bulb" label={hideSugg ? 'Show suggestions' : 'Hide suggestions'} size={14} />
        </button>
        {lens === 'everything' && !ctx.tbNarrow && (
          <button className="btn" data-spec-id="P1.4" title="Forget where things were and lay the web out afresh (including nodes you placed)" onClick={() => api('map:save', { ...data.map, web: { pins: {}, at: {} } })}>
            Re-arrange
          </button>
        )}
      </div>
      {lens === 'around' ? (
        <AroundView />
      ) : data.items.length === 0 ? (
        <div className="muted" style={{ padding: 30, lineHeight: 1.6, maxWidth: 520 }}>Your papers appear here once you add some (Ctrl+Shift+Space). Lines come from their reference lists, from what you follow and from links you draw.</div>
      ) : (
        <WebGraph nodes={web.nodes} edges={web.edges} query={q} go={go} />
      )}
    </div>
  )
}

export function depthOf(items: Item[], it: Item): number {
  let d = 0
  let cur: Item | undefined = it
  const ids = new Set(items.map((i) => i.id))
  while (cur?.openedFrom && ids.has(cur.openedFrom) && d < 12) {
    const parent: string = cur.openedFrom
    cur = items.find((i) => i.id === parent)
    d++
  }
  return d
}

export function treeOrder(items: Item[]): Item[] {
  const ids = new Set(items.map((i) => i.id))
  const out: Item[] = []
  const walk = (parent: string | undefined): void => {
    for (const it of items.filter((i) => (parent ? i.openedFrom === parent : !i.openedFrom || !ids.has(i.openedFrom))).sort((a, b) => a.added.localeCompare(b.added))) {
      if (out.includes(it)) continue
      out.push(it)
      walk(it.id)
    }
  }
  walk(undefined)
  return out
}
