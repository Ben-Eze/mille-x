// P3 · Browser: real Chromium tabs (persistent sign-ins), tab groups (TG), address bar (P3.2), mille-X bar with page
// detection, Save and Clip (P3.3), opened-from row, download catch (P3.4) and video moments (P3.5).
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type { DownloadEvent, Item, ViewState } from '@shared/types'
import { PaneHeader, usePaneCtx, usePaneState } from '../PaneFrame'
import { resolveCopy, useStore } from '@/state/store'
import { focusPanes } from '@/state/layout'
import { paneLabel } from '../registry'
import { api, itemById, shortLabel, useData } from '@/state/data'
import { openItem } from '@/state/open'
import { host, rootOf, searchQuery, useTabs, type Tab } from '@/state/browser'
import { WebView, viewSend } from '@/components/WebView'
import { run, tooltip } from '@/commands/registry'
import { Menu } from '@/components/ui'
import { Icon, IconText } from '@/components/icons'
import { Transcript } from './Transcript'

const GROUP_COLOURS = ['#7FB8FF', '#F2A541', '#B59CFF', '#5FD39A', '#E58B6B', '#FF7AC6']
// Default search: plain Google web search. Google Scholar stays one click away on the start page.
const START = 'https://www.google.com'

function toUrl(s: string): string {
  const t = s.trim()
  if (/^https?:\/\//i.test(t)) return t
  if (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(t)) return `https://${t}`
  return `https://www.google.com/search?q=${encodeURIComponent(t)}`
}

/** Library item matching a page (saved before, or same arXiv id / DOI). */
function itemForUrl(items: Item[], t: Tab): Item | undefined {
  if (t.itemId) return items.find((i) => i.id === t.itemId)
  const ax = t.url.match(/arxiv\.org\/(?:abs|pdf|html)\/(\d{4}\.\d{4,5})/)?.[1] ?? t.detected?.arxiv
  const doi = t.detected?.doi?.toLowerCase()
  return items.find((i) => i.url === t.url || (ax && i.arxiv === ax) || (doi && i.doi?.toLowerCase() === doi))
}

export function Browser(): ReactNode {
  const [st, set] = usePaneState('browser') // ST.5: this copy's state
  const ctx = usePaneCtx()
  const me = ctx.id
  const { tabs, active, open: openTab, close, activate: activateGlobal, update, shownBy } = useTabs()
  // ST.5: copies share one set of tabs; each copy shows its own (st.tabId). The first copy starts on the last active
  // tab, extra copies on the start page.
  const activate = (tid: string): void => {
    activateGlobal(tid)
    useTabs.getState().show(tid, me)
    set({ tabId: tid })
  }
  const open = (url: string, o?: Parameters<typeof openTab>[1]): string => {
    const tid = openTab(url, o)
    activate(tid)
    return tid
  }
  const data = useData((s) => s.data)
  const toast = useStore.getState().toast
  const [addr, setAddr] = useState('')
  const [editing, setEditing] = useState(false)
  const [dl, setDl] = useState<DownloadEvent | null>(null)
  const [busy, setBusy] = useState(false)
  const [transcript, setTranscript] = useState(true)

  const mine = st.tabId && tabs.some((t) => t.id === st.tabId) ? st.tabId : me === 'browser' ? active : null
  const tab = tabs.find((t) => t.id === mine) ?? (me === 'browser' ? tabs[0] : undefined)
  // The same page can't show in two places: if another visible copy has this tab, offer to move it here.
  const inFocus = useStore((s) => focusPanes(s.layout.focus).join('|')).split('|') // a string: a new array each time would re-render forever
  const elsewhere = tab && shownBy[tab.id] && shownBy[tab.id] !== me && inFocus.includes(shownBy[tab.id]) ? shownBy[tab.id] : null
  useEffect(() => {
    if (me === 'browser' && !st.tabId && active) set({ tabId: active })
    if (tab && !elsewhere) useTabs.getState().show(tab.id, me)
  }, [tab?.id, elsewhere])
  const item = tab && data ? itemForUrl(data.allItems, tab) : undefined

  // Groups: by trail (root of the opener chain), site or detected type (TG.3).
  const groups = useMemo(() => {
    const key = (t: Tab): string => (st.groupBy === 'Site' ? host(t.url) : st.groupBy === 'Type' ? t.detected?.kind ?? 'web' : rootOf(tabs, t).id)
    const m = new Map<string, Tab[]>()
    for (const t of tabs) m.set(key(t), [...(m.get(key(t)) ?? []), t])
    return [...m.entries()].map(([k, list], i) => ({
      key: k,
      name: st.groupBy === 'Trail' ? (list[0].title || host(list[0].url)).slice(0, 22) : st.groupBy === 'Type' ? ({ paper: 'Papers', video: 'Videos', repo: 'Repos', web: 'Web' } as Record<string, string>)[k] ?? k : k,
      colour: GROUP_COLOURS[i % GROUP_COLOURS.length],
      tabs: list
    }))
  }, [tabs, st.groupBy])
  const group = groups.find((g) => g.tabs.some((t) => t.id === tab?.id)) ?? groups[0]

  // Events from main: new-window links become tabs opened from this tab; downloads. (Other panes open pages with
  // openUrl, state/open.ts.)
  useEffect(() => {
    const offOpen = window.millex?.on<{ from: string; url: string }>('view:open', ({ from, url }) => {
      // Links that open a new window: the copy showing the source tab handles it.
      if ((useTabs.getState().shownBy[from] ?? resolveCopy('browser')) !== me) return
      const src = useTabs.getState().tabs.find((t) => t.id === from)
      const srcItem = src ? itemForUrl(useData.getState().data?.allItems ?? [], src) : undefined
      // a link followed from this page: linked to its item (or what the page was followed from), and its search
      open(url, { opener: from, from: srcItem?.id ?? src?.from, fromUrl: src?.url, search: src?.search })
    })
    const offDl = window.millex?.on<DownloadEvent>('download:done', (e) => resolveCopy('browser') === me && setDl(e))
    return () => {
      offOpen?.()
      offDl?.()
    }
  }, [])

  const save = async (): Promise<Item | undefined> => {
    if (!tab || busy) return
    if (item) {
      toast(`Already in library · ${shortLabel(item)}`, 'info')
      return item
    }
    setBusy(true)
    try {
      const page = (await window.millex?.invoke<{ meta: Record<string, string[]> } | undefined>('view:meta', tab.id))?.meta
      // links-v2: linked only when the page was followed from something (P4.9 why), or came from a search
      const it = await api<Item>('ingest:save', tab.url, tab.from ? { openedFrom: tab.from, meta: page, how: 'link', why: tab.fromUrl ? { url: tab.fromUrl } : {} } : { meta: page, how: tab.search ? 'search' : 'open', why: tab.search ? { query: tab.search } : undefined })
      update(tab.id, { itemId: it.id })
      useData.getState().setCurrent(it.id)
      toast(`Saved · ${shortLabel(it)}${it.file ? ' · PDF in papers\\' : ''}`, 'ok')
      return it
    } catch (e) {
      toast(`Couldn't save: ${(e as Error).message}`, 'warn')
    } finally {
      setBusy(false)
    }
  }

  const clip = async (): Promise<void> => {
    if (!tab) return
    if (tab.detected?.kind === 'video') {
      const t = Math.floor(Number(await window.millex?.invoke('view:exec', tab.id, 'document.querySelector("video")?.currentTime ?? 0')) || 0)
      const u = new URL(tab.url)
      u.searchParams.set('t', `${t}s`)
      useStore.getState().addClip({ tag: 'VIDEO', text: `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')} · ${tab.title}`, src: host(tab.url), url: u.toString(), locator: String(t), srcPane: 'browser', srcItem: item?.id })
      return toast('Moment pinned to the clipboard history (timestamped link)', 'ok')
    }
    const sel = String((await window.millex?.invoke('view:exec', tab.id, 'window.getSelection().toString()')) ?? '').trim()
    if (!sel) return toast('Select some text on the page first', 'info')
    useStore.getState().addClip({ tag: 'TEXT', text: sel.slice(0, 4000), src: item ? shortLabel(item) : host(tab.url), url: tab.url, srcPane: 'browser', srcItem: item?.id })
    toast('Pinned to the clipboard history', 'ok')
  }

  // Commands routed here (Ctrl+S, Ctrl+Shift+C, Ctrl+T, Ctrl+Shift+G).
  useEffect(() => {
    const onCmd = (e: Event): void => {
      if (resolveCopy('browser') !== me) return
      const c = (e as CustomEvent<string>).detail
      if (c === 'save') void save()
      if (c === 'clip') void clip()
      if (c === 'newTab') {
        open(START)
        setEditing(true)
        setAddr('')
      }
      // P3.2: zoom (Ctrl+= / Ctrl+- / Ctrl+0 while mille-X itself has the keys; the page handles them when it has focus)
      if (c === 'zoomIn' || c === 'zoomOut' || c === 'zoomReset') if (tab) viewSend('view:zoom', tab.id, c === 'zoomIn' ? 'in' : c === 'zoomOut' ? 'out' : 'reset')
      if (c === 'nextGroup' && groups.length > 1) {
        const i = groups.findIndex((g) => g.key === group?.key)
        activate(groups[(i + 1) % groups.length].tabs[0].id)
      }
    }
    window.addEventListener('millex:browser-cmd', onCmd)
    return () => window.removeEventListener('millex:browser-cmd', onCmd)
  })

  // The page you're looking at is the current item (Around follows it).
  useEffect(() => {
    if (item && useData.getState().current !== item.id) useData.getState().setCurrent(item.id)
  }, [item?.id, active])

  const onState = (s: ViewState): void => {
    const t = useTabs.getState().tabs.find((x) => x.id === s.id)
    if (!t) return
    const urlChanged = !!s.url && s.url !== t.url
    // a search page sets the tab's search; the result you click next keeps it
    const q = urlChanged ? searchQuery(s.url) : undefined
    update(s.id, { url: s.url || t.url, title: s.title || t.title, loading: s.loading, canBack: s.canBack, canForward: s.canForward, zoom: s.zoom, ...(s.detected ? { detected: s.detected } : {}), ...(urlChanged ? { itemId: undefined } : {}), ...(q ? { search: q } : {}) })
  }

  const maxTabs = ctx.width < 700 ? 3 : 7
  const gTabs = group?.tabs ?? []
  const shownTabs = gTabs.length > maxTabs ? [...gTabs.slice(0, 1), ...gTabs.slice(-(maxTabs - 1))] : gTabs
  const folded = gTabs.length - shownTabs.length
  const status = !tab ? null : item ? { text: `In library · ${item.status}`, ok: true } : tab.detected?.kind === 'paper' ? { text: `Paper detected${tab.detected.arxiv ? ' (arXiv)' : tab.detected.doi ? ' (DOI)' : ''}`, ok: false } : tab.detected?.kind === 'video' ? { text: 'Video detected', ok: false } : tab.detected?.kind === 'repo' ? { text: 'Repository detected', ok: false } : { text: 'Not saved', ok: false }
  const fromItem = itemById(tab?.from)

  return (
    <>
      <PaneHeader title="Browser" chip={tab ? host(tab.url) : undefined} research={false} spec="P3" />
      {groups.length > 0 && (
        <div className="toolbar fm-top" data-spec-id="TG.1" style={{ background: 'var(--bg-canvas)', borderBottom: '1px solid var(--line-soft)' }}>
          {groups.slice(0, ctx.narrow ? 3 : 6).map((g) => (
            <button key={g.key} className={`btn${g.key === group?.key ? ' on' : ''}`} style={g.key === group?.key ? undefined : { color: 'var(--text-2)' }} onClick={() => activate(g.tabs[g.tabs.length - 1].id)} title={`${g.name} · ${tooltip('group.next')}`}>
              <span className="dot" style={{ background: g.colour }} />
              <span style={{ maxWidth: 140, overflow: 'hidden', textOverflow: 'ellipsis' }}>{g.name}</span> · {g.tabs.length}
            </button>
          ))}
          {groups.length > (ctx.narrow ? 3 : 6) && <span className="muted">+{groups.length - (ctx.narrow ? 3 : 6)}</span>}
          <span className="grow" />
          {!ctx.narrow && <span className="muted" style={{ fontSize: 11 }}>Group by</span>}
          <Menu align="right" width={160} trigger={(o) => <button className="btn" data-spec-id="TG.3" onClick={o}>{st.groupBy} ▾</button>}>
            {(close2) => (['Trail', 'Site', 'Type'] as const).map((g) => <div key={g} className={`menu-item${g === st.groupBy ? ' sel' : ''}`} onClick={() => { set({ groupBy: g }); close2() }}>{g}</div>)}
          </Menu>
          <button className={`btn${st.tree ? ' on' : ''}`} data-spec-id="TG.4" title="Tab tree" onClick={() => run('group.tree')}><IconText icon="tree" label="Tree" /></button>
        </div>
      )}
      <div className="fm-top" data-spec-id="TG.2" style={{ display: 'flex', gap: 3, padding: '5px 8px 0', background: 'var(--bg-canvas)', flexShrink: 0, overflow: 'hidden' }}>
        {shownTabs.map((t, i) => (
          <div key={t.id} onClick={() => activate(t.id)} onAuxClick={(e) => e.button === 1 && close(t.id)} title={`${t.title}\n${t.url}`}
            style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12, padding: '5px 6px 5px 10px', borderRadius: '8px 8px 0 0', flex: '0 1 220px', minWidth: 90, whiteSpace: 'nowrap', overflow: 'hidden', cursor: 'pointer', ...(t.id === tab?.id ? { background: 'var(--bg-pane)', color: 'var(--text)' } : { color: 'var(--muted)' }) }}>
            {i === 1 && folded > 0 && <span className="muted" title="Older tabs fold into +N">+{folded}</span>}
            <span className="dot" style={{ background: t.loading ? 'var(--accent)' : t.detected?.kind === 'video' ? '#FF5C5C' : itemForUrl(data?.allItems ?? [], t) ? '#5FD39A' : '#7D8794' }} />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', flex: 1 }}>{t.title || host(t.url)}</span>
            <span className="muted" style={{ padding: '0 3px', borderRadius: 4 }} onClick={(e) => { e.stopPropagation(); close(t.id) }}>×</span>
          </div>
        ))}
        <div className="muted" style={{ padding: '5px 10px', cursor: 'pointer' }} title={tooltip('tab.new')} onClick={() => run('tab.new')}>+</div>
      </div>
      <div className="toolbar" data-spec-id="P3.2">
        <button className="btn icon" title="Back" disabled={!tab?.canBack} onClick={() => tab && viewSend('view:back', tab.id)}><Icon name="back" size={15} /></button>
        <button className="btn icon" title="Forward" disabled={!tab?.canForward} onClick={() => tab && viewSend('view:forward', tab.id)}><Icon name="forward" size={15} /></button>
        <button className="btn icon" title={tab?.loading ? 'Stop' : 'Reload'} onClick={() => tab && viewSend('view:reload', tab.id)}><Icon name={tab?.loading ? 'close' : 'reload'} size={15} /></button>
        <input
          className="fld grow"
          style={{ padding: '4px 10px', fontSize: 12.5 }}
          value={editing ? addr : tab?.url ?? ''}
          placeholder="Search or enter address"
          onFocus={(e) => { setEditing(true); setAddr(tab?.url ?? ''); const el = e.target; requestAnimationFrame(() => el.select()) }}
          onBlur={() => setEditing(false)}
          onChange={(e) => setAddr(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              const url = toUrl(addr)
              // an address you type starts afresh: not linked to what this tab was followed from (links-v2)
              if (tab) {
                update(tab.id, { url, itemId: undefined, from: undefined, fromUrl: undefined, search: searchQuery(url) })
                viewSend('view:navigate', tab.id, url)
              } else open(url)
              ;(e.target as HTMLInputElement).blur()
            }
            if (e.key === 'Escape') (e.target as HTMLInputElement).blur()
          }}
        />
        {tab && tab.zoom && Math.abs(tab.zoom - 1) > 0.001 && (
          <button className="btn sm" data-spec-id="P3.2" title="Zoom · Ctrl+= in · Ctrl+- out · Ctrl+wheel · click: back to 100% (Ctrl+0)" onClick={() => viewSend('view:zoom', tab.id, 'reset')}>
            {Math.round(tab.zoom * 100)}%
          </button>
        )}
        {tab && (
          <div className="row-flex" data-spec-id="P3.3" style={{ gap: 6, paddingLeft: 8, borderLeft: '1px solid var(--line)' }}>
            {!ctx.tiny && status && <span className="chip" style={{ color: status.ok ? 'var(--green)' : 'var(--accent)', borderColor: status.ok ? 'var(--ok-line)' : 'var(--warn-line)', maxWidth: 170 }}>● {status.text}</span>}
            <button className="btn pri" disabled={busy} title={tooltip('item.save')} onClick={() => (item ? openItem(item) : save())}>{busy ? 'Saving…' : item ? (item.file ? 'Read PDF' : '✓ Saved') : 'Save'}</button>
            <button className="btn icon" title={tooltip('clip')} onClick={clip}><IconText icon="scissors" label={tab.detected?.kind === 'video' ? 'Clip moment' : ctx.narrow ? 'Clip' : 'Clip selection'} /></button>
            {tab.detected?.kind === 'video' && /youtube\.com\/watch|youtu\.be\//.test(tab.url) && <button className={`btn icon${transcript ? ' on' : ''}`} title="Transcript" onClick={() => setTranscript(!transcript)}><IconText icon="captions" label="Transcript" /></button>}
          </div>
        )}
      </div>
      {tab && (fromItem || tab.search) && !item && (
        <div className="row-flex" data-spec-id="P4.9" style={{ padding: '4px 12px', borderBottom: '1px solid var(--line)', flexShrink: 0 }}>
          {/* P4.9 · what saving this page will link it to */}
          <span className="from-chip" title={fromItem ? `Followed from ${fromItem.title} · saving links it` : `From your search · saving records it`} onClick={() => fromItem && openItem(fromItem)}>
            <Icon name="back" size={11} />
            <span className="t">{fromItem ? `${shortLabel(fromItem).split(' · ')[0]} · link` : `search “${tab.search}”`}</span>
            <span className="x" title="Don't link this page" onClick={(e) => { e.stopPropagation(); update(tab.id, { from: undefined, fromUrl: undefined, search: undefined }) }}><Icon name="close" size={10} /></span>
          </span>
        </div>
      )}
      {dl && (
        <div data-spec-id="P3.4" className="row-flex fadein" style={{ padding: '7px 12px', borderBottom: '1px solid var(--line)', background: 'var(--bg-raised)', fontSize: 12.5, flexShrink: 0 }}>
          <span className="tag" style={{ color: 'var(--coral)' }}>{dl.pdf ? 'PDF' : 'FILE'}</span>
          <span className="grow" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{dl.name} downloaded</span>
          {dl.pdf && (item && !item.file ? (
            // P2.5 one work, one item: the PDF of the page you saved joins that item (link + PDF)
            <>
              <button className="btn" title="A separate item, opened from this one" onClick={async () => { const it = await api<Item>('ingest:file', dl.path, { move: true, openedFrom: item.id, how: 'link', why: { url: dl.url }, separate: true }); setDl(null); toast(`Added · ${shortLabel(it)}`, 'ok') }}>Add as a new item</button>
              <button className="btn pri" title="One item with both: read online, or the PDF offline with highlights" onClick={async () => { const it = await api<Item>('ingest:file', dl.path, { move: true, attachTo: item.id }); setDl(null); toast(`PDF saved to ${shortLabel(it)} · offline and highlights`, 'ok'); openItem(it) }}>Save as this item's PDF</button>
            </>
          ) : (
            <button className="btn pri" onClick={async () => { const it = await api<Item>('ingest:file', dl.path, { move: true, openedFrom: item?.id ?? tab?.from }); setDl(null); toast('Moved to papers/ and added', 'ok'); openItem(it) }}>Move to papers &amp; add</button>
          ))}
          <button className="btn icon ghost" onClick={() => setDl(null)}>×</button>
        </div>
      )}
      <div className="pane-body" style={{ flexDirection: 'row' }}>
        {st.tree && <TabTree tabs={tabs} active={tab?.id} onPick={activate} />}
        {tab && elsewhere ? (
          <div className="col-flex" style={{ margin: 'auto', alignItems: 'center', gap: 10, color: 'var(--text-2)', fontSize: 13 }}>
            <span>This tab is showing in {paneLabel(elsewhere)}.</span>
            <button className="btn" onClick={() => activate(tab.id)}>Show it here instead</button>
            <span className="muted" style={{ fontSize: 12 }}>or pick another tab above</span>
          </div>
        ) : tab ? (
          <WebView key={tab.id} id={tab.id} url={tab.url} onState={onState} />
        ) : (
          <Start onGo={(u) => open(toUrl(u), { from: useData.getState().current ?? undefined })} />
        )}
        {tab && transcript && !ctx.narrow && tab.detected?.kind === 'video' && /youtube\.com\/watch|youtu\.be\//.test(tab.url) && !tab.loading && (
          <Transcript key={tab.url} tabId={tab.id} url={tab.url} title={tab.title} itemId={item?.id} onClose={() => setTranscript(false)} />
        )}
      </div>
    </>
  )
}

function TabTree({ tabs, active, onPick }: { tabs: Tab[]; active?: string; onPick: (id: string) => void }): ReactNode {
  const depth = (t: Tab): number => {
    let d = 0
    let cur = t
    while (cur.opener && d < 8) {
      const p = tabs.find((x) => x.id === cur.opener)
      if (!p) break
      cur = p
      d++
    }
    return d
  }
  const ordered: Tab[] = []
  const walk = (parent?: string): void => tabs.filter((t) => t.opener === parent && !ordered.includes(t)).forEach((t) => { ordered.push(t); walk(t.id) })
  walk(undefined)
  tabs.forEach((t) => !ordered.includes(t) && ordered.push(t))
  return (
    <div data-spec-id="TG.4" style={{ width: 230, borderRight: '1px solid var(--line)', padding: 10, fontSize: 12, overflow: 'auto', flexShrink: 0 }}>
      <div className="label" style={{ marginBottom: 8 }}>Opened-from tree</div>
      {ordered.map((t) => (
        <div key={t.id} className={`list-row${t.id === active ? ' sel' : ''}`} style={{ fontSize: 12, padding: `4px 6px 4px ${6 + depth(t) * 14}px` }} onClick={() => onPick(t.id)}>
          {depth(t) > 0 && <span className="muted">└</span>}
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.title || host(t.url)}</span>
        </div>
      ))}
    </div>
  )
}

function Start({ onGo }: { onGo: (u: string) => void }): ReactNode {
  const [q, setQ] = useState('')
  const sites = [
    ['Google Scholar', 'https://scholar.google.com'],
    ['arXiv', 'https://arxiv.org'],
    ['Semantic Scholar', 'https://www.semanticscholar.org'],
    ['Connected Papers', 'https://www.connectedpapers.com'],
    ['YouTube', 'https://www.youtube.com'],
    ['GitHub', 'https://github.com']
  ]
  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 16, padding: 30 }}>
      <input className="fld" autoFocus style={{ maxWidth: 520, fontSize: 15, padding: '10px 14px' }} placeholder="Search Google or enter an address" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && q.trim() && onGo(q)} />
      <div className="row-flex" style={{ flexWrap: 'wrap', justifyContent: 'center' }}>
        {sites.map(([n, u]) => <button key={u} className="btn" onClick={() => onGo(u)}>{n}</button>)}
      </div>
      <span className="muted" style={{ fontSize: 12, maxWidth: 480, textAlign: 'center', lineHeight: 1.5 }}>Sign in once (university SSO, Overleaf, LinkedIn): the session is kept. Links you open become tabs grouped by the page they came from.</span>
    </div>
  )
}
