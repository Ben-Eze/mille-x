// Small live previews of panes for the side columns (D3), from the real project state. D3 · side panes stay live: what
// they show can be scrolled, and each row does the obvious thing (open it there, or copy it) without first swapping the
// card into focus; the card's header and empty space still swap it in.
import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import { create } from 'zustand'
import { copySuffix, typeOf, type PaneId } from './registry'
import { DEFAULT_PANES, useStore, type PaneStates } from '@/state/store'
import { api, authorsShort, itemById, shortLabel, useData } from '@/state/data'
import { openItem } from '@/state/open'
import { host, useTabs } from '@/state/browser'
import { STATUS_COLOURS } from '@/components/colours'
import { useCal, revealEvent, revealTicket } from '@/state/calendar'
import { calEntries, dayKey } from '@shared/calendar'
import { byLastOpened, openedTimes } from '@shared/opened'
import { shortWhen } from '@shared/when'
import type { Annotations, Highlight, Item } from '@shared/types'
import { Icon, type IconName } from '@/components/iconSet'
import { entryIcon, useColours } from '@/components/calendar/CalParts'
import { quickAdd } from './calendar/Calendar'
import { AroundMini } from './map/Around'
import { copyItemRef, dragItemRef } from '@/components/SmartChips'
import { onCtx } from '@/components/ContextMenu'

/** Last snapshot of each web view, taken when it stops being visible (shown in side cards); `reader:<item id>`: the
 *  page you were on in that paper. */
export const useThumbs = create<Record<string, string>>(() => ({}))

/** One line about what a copy shows ("Lam 2023", "arxiv.org"…), for side cards and menus. */
export function paneSubtitle(id: PaneId): string {
  const p = copyStates(useStore.getState().panes, id)
  const d = useData.getState().data
  switch (typeOf(id)) {
    case 'reader': {
      const it = itemById(p.reader.doc)
      return it ? shortLabel(it).split(' · ')[0] : ''
    }
    case 'browser': {
      const tab = useTabs.getState().tabs.find((x) => x.id === (p.browser.tabId ?? useTabs.getState().active))
      return tab ? host(tab.url) : ''
    }
    case 'notes': return d?.notes.find((n) => n.name === p.notes.note)?.title ?? ''
    case 'code': return p.code.file.split(/[\\/]/).pop() ?? ''
    case 'claude': return p.claude.tab === 'code' ? 'Claude Code' : 'claude.ai'
    case 'library': {
      if (p.library.view !== 'web') return `${d?.items.length ?? 0} items`
      const f = itemById(p.library.focus ?? useData.getState().current)
      return p.library.lens === 'everything' ? 'web' : f ? `around ${shortLabel(f).split(' · ')[0]}` : 'around'
    }
    case 'bib': return `${d?.items.filter((i) => i.key).length ?? 0} entries`
    case 'outputs': return `${d?.outputs.length ?? 0} files`
    case 'write': return 'Overleaf'
    case 'board': {
      const t = d?.tickets ?? []
      return `${t.filter((x) => x.status === 'doing').length} doing · ${t.filter((x) => x.status === 'todo').length} to do`
    }
    case 'calendar': {
      const c = useCal.getState().data
      const now = new Date()
      return c ? `${calEntries(c, now, new Date(now.getTime() + 7 * 86_400_000), { now }).length} in the next 7 days` : ''
    }
  }
}

/** Reads a copy's state under its type's key, so `p.reader.doc` is this copy's paper. */
function copyStates(all: PaneStates & Record<PaneId, unknown>, id: PaneId): PaneStates {
  const t = typeOf(id)
  return { ...all, [t]: (all as Record<PaneId, unknown>)[id] ?? (id === t ? all[t] : DEFAULT_PANES[t]) } as PaneStates
}

// ------------------------------------------------------------------------------------------------ live parts

const S = useStore.getState
/** A click inside a side card that does its own thing (the card would otherwise swap into focus). */
const own =
  (f: () => void) =>
  (e: ReactMouseEvent): void => {
    e.stopPropagation()
    f()
  }
/** Open this copy in focus with `patch` (a paper, a note, a ticket…). */
const openHere = (id: PaneId, patch: Record<string, unknown>): void => {
  S().setCopy(id, patch as never)
  S().openPane(id)
}

function Rows({ children }: { children: ReactNode }): ReactNode {
  return <div className="mini-list">{children}</div>
}

/** A row; one that is a reference (`item`) drags into a note as its card and has right-click › Copy (P5.18). */
function Row({ onClick, title, item, children }: { onClick: () => void; title?: string; item?: Item; children: ReactNode }): ReactNode {
  return (
    <div
      className="mini-row"
      title={item ? `${title ?? ''}\ndrag into a note (or right-click › Copy): its card` : title}
      onClick={own(onClick)}
      draggable={!!item}
      onDragStart={item ? (e) => dragItemRef(e, item) : undefined}
      onContextMenu={item ? onCtx(() => [{ icon: 'copy', label: 'Copy', run: () => void copyItemRef(item) }], 'P5.18') : undefined}
    >
      {children}
    </div>
  )
}

const Sec = ({ children }: { children: ReactNode }): ReactNode => <div className="mini-sec">{children}</div>
const Empty = ({ children }: { children: ReactNode }): ReactNode => <span className="muted" style={{ fontSize: 10.5, padding: '2px 6px' }}>{children}</span>

/** Papers by when you last opened them (most recent first). */
function useRecent(): Item[] {
  const data = useData((s) => s.data)
  return useMemo(() => {
    const items = data?.items ?? []
    return [...items].sort(byLastOpened(openedTimes(items, data?.trails ?? [])))
  }, [data?.items, data?.trails])
}

/** Reader: the page you were on, your highlights in it (click: open at that passage), and your recent papers. */
function ReaderMini({ id, doc }: { id: PaneId; doc: string }): ReactNode {
  const data = useData((s) => s.data)
  const it = itemById(doc) ?? data?.items.find((i) => i.file && (i.type === 'paper' || i.type === 'pdf'))
  const thumb = useThumbs((s) => (it ? s[`reader:${it.id}`] : undefined))
  const [hls, setHls] = useState<Highlight[]>([])
  useEffect(() => {
    setHls([])
    if (it && window.millex) void api<Annotations>('ann:get', it.id).then((a) => setHls(a.highlights)).catch(() => {})
  }, [it?.id])
  const recent = useRecent().filter((r) => r.id !== it?.id && r.file).slice(0, 6)
  const page = it?.resume?.page ?? it?.page
  return (
    <Rows>
      {it ? (
        <div className="mini-paper">
          {thumb && <img src={thumb} alt="" />}
          <strong>{it.title}</strong>
          {(it.authors.length > 0 || it.year) && <span className="muted">{[it.authors.length ? authorsShort(it) : '', it.year].filter(Boolean).join(' · ')}</span>}
          {page && it.pages ? (
            <span className="mini-prog" title={`p. ${page} of ${it.pages}`}>
              <i style={{ width: `${Math.min(100, (page / it.pages) * 100)}%` }} />
              <em>p. {page} / {it.pages}</em>
            </span>
          ) : null}
        </div>
      ) : (
        <Empty>Nothing open</Empty>
      )}
      {hls.length > 0 && <Sec>Highlights · {hls.length}</Sec>}
      {[...hls].sort((a, b) => a.page - b.page).slice(0, 20).map((h) => (
        <Row key={h.id} title={`p. ${h.page} · click: open the paper at this passage`} onClick={() => openHere(id, { doc: it!.id, gotoPage: h.page, gotoText: h.text })}>
          <span className="mini-hl" style={{ background: h.colour }} />
          <span className="ell grow">{h.text}</span>
          <span className="muted mini-r">p.{h.page}</span>
        </Row>
      ))}
      {recent.length > 0 && <Sec>Recent</Sec>}
      {recent.map((r) => (
        <Row key={r.id} item={r} title={`${r.title}\nclick: open it`} onClick={() => openItem(r)}>
          <span className="dot" style={{ width: 6, height: 6, background: STATUS_COLOURS[r.status], flexShrink: 0 }} />
          <span className="ell grow">{r.title}</span>
        </Row>
      ))}
    </Rows>
  )
}

/** Claude Code: what its terminal shows now, and a box to send it something (Enter). claude.ai: its last snapshot. */
function ClaudeMini({ id, tab }: { id: PaneId; tab: 'code' | 'web' }): ReactNode {
  const term = `claude-code${copySuffix(id)}`
  const web = useThumbs((s) => s[`claude-web${copySuffix(id)}`])
  const [text, setText] = useState('')
  const [ask, setAsk] = useState('')
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (tab !== 'code' || !window.millex) return
    let timer: ReturnType<typeof setTimeout> | null = null
    const load = (): void => void api<{ text: string } | null>('pty:tail', term, 24).then((t) => setText(t?.text ?? '')).catch(() => {})
    load()
    // what Claude writes comes in as terminal data: refresh at most twice a second
    const off = window.millex.on<{ id: string }>('pty:data', (m) => {
      if (m.id !== term || timer) return
      timer = setTimeout(() => {
        timer = null
        load()
      }, 500)
    })
    return () => {
      off()
      if (timer) clearTimeout(timer)
    }
  }, [tab, term])
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight
  }, [text])
  if (tab === 'web') return web ? <img src={web} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'top' }} /> : <div className="muted" style={{ padding: 10, fontSize: 11 }}>claude.ai</div>
  const send = (): void => {
    const t = ask.trim()
    if (!t) return
    setAsk('')
    void api<string>('claude:ask', term, t).then((r) => S().toast(r === 'started' ? 'Starting Claude Code with that' : 'Sent to Claude Code', 'ok'))
  }
  return (
    <div className="mini-claude">
      <div ref={box} className="mono mini-term">{text || 'Claude Code isn’t running yet: ask it something below.'}</div>
      <input
        className="fld mini-input"
        value={ask}
        placeholder="Ask Claude Code…"
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => setAsk(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Enter') send()
          if (e.key === 'Escape') (e.target as HTMLInputElement).blur()
        }}
      />
    </div>
  )
}

/** Notes: the open note's first lines, then your other notes (click: open it). */
function NotesMini({ id, note }: { id: PaneId; note: string }): ReactNode {
  const notes = useData((s) => s.data?.notes ?? [])
  const n = notes.find((x) => x.name === note) ?? notes[0]
  const [lines, setLines] = useState<string[]>([])
  useEffect(() => {
    setLines([])
    if (!n || !window.millex) return
    void api<string>('notes:read', n.name)
      .then((t) =>
        setLines(
          t
            .split('\n')
            .slice(1)
            .map((l) => l.replace(/\[@([^\],\s]+)(?:,\s*(p\.\s*\d+))?[^\]]*\]/g, (_m, k: string, pg?: string) => `@${k}${pg ? ` ${pg}` : ''}`).replace(/!\[[^\]]*\]\([^)]*\)(\{[^}]*\})?/g, '').replace(/\[([^\]\n]+)\]\([^)\s]+\)/g, '$1').replace(/^[#>\s]+|[*_`]/g, '').trim())
            .filter(Boolean)
            .slice(0, 8)
        )
      )
      .catch(() => {})
  }, [n?.name, n?.updated])
  const others = notes.filter((x) => x.name !== n?.name).slice(0, 12)
  return (
    <Rows>
      {n ? (
        <div className="mini-note">
          <strong>{n.title}</strong>
          {lines.map((l, i) => <span key={i}>{l}</span>)}
        </div>
      ) : (
        <Empty>No notes yet</Empty>
      )}
      {others.length > 0 && <Sec>Notes</Sec>}
      {others.map((x) => (
        <Row key={x.name} title={`${x.title}\nclick: open it`} onClick={() => openHere(id, { note: x.name, trash: false })}>
          <span className="ell grow">{x.title}</span>
          <span className="muted mini-r">{shortWhen(x.updated)}</span>
        </Row>
      ))}
    </Rows>
  )
}

/** Code: the open file, to read (scroll). */
function CodeMini({ file }: { file: string }): ReactNode {
  const [text, setText] = useState('')
  useEffect(() => {
    setText('')
    if (file && window.millex && !/\.(png|jpe?g|gif|svg|webp|bmp)$/i.test(file)) void api<string>('code:read', file).then((t) => setText(t.split('\n').slice(0, 200).join('\n'))).catch(() => {})
  }, [file])
  if (!file) return <div className="mono muted" style={{ padding: 8, fontSize: 10 }}>No file open</div>
  // a picture (P6.2): shown, not read as text
  if (/\.(png|jpe?g|gif|svg|webp|bmp)$/i.test(file)) return <div className="code-img mini"><img src={`millex-file://local/${encodeURIComponent(file)}`} alt="" /></div>
  return (
    <div className="mini-list mono mini-code">
      {text.split('\n').map((l, i) => (
        <div key={i}>
          <span className="mini-ln">{i + 1}</span>
          {l || ' '}
        </div>
      ))}
    </div>
  )
}

/** Calendar: add something in words ("lunch fri 1pm", Enter), and what's coming up (click: show it). */
function CalendarMini(): ReactNode {
  const cal = useCal((s) => s.data)
  const colour = useColours(cal)
  const [text, setText] = useState('')
  const now = new Date()
  const list = cal ? calEntries(cal, new Date(now.getFullYear(), now.getMonth(), now.getDate()), new Date(now.getTime() + 21 * 86_400_000), { now }).filter((e) => !e.cont).slice(0, 14) : []
  return (
    <Rows>
      <input
        className="fld mini-input"
        value={text}
        placeholder="Add… “lunch fri 1pm”"
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Enter' && text.trim()) void quickAdd(text).then(() => setText(''))
          if (e.key === 'Escape') (e.target as HTMLInputElement).blur()
        }}
      />
      {list.map((e) => {
        const ic = entryIcon(e)
        return (
          <Row
            key={e.id}
            title={`${e.title}\nclick: show it in the calendar`}
            onClick={() => (e.kind === 'event' && e.event ? revealEvent(e.event.id, dayKey(e.at)) : e.project && e.key ? void revealTicket(e.project, e.key) : S().openPane('calendar'))}
          >
            <span className="mini-bar" style={{ background: colour(e.project).accent }} />
            <span style={{ color: ic.colour, display: 'grid', flexShrink: 0 }}><Icon name={ic.icon as IconName} size={11} /></span>
            <span style={{ color: e.overdue ? 'var(--bad)' : 'var(--muted)', flexShrink: 0 }}>{e.allDay ? shortWhen(e.at.toISOString(), now).replace(/ \d+:\d+$/, '') : shortWhen(e.at.toISOString(), now)}</span>
            <span className="ell grow">{e.title}</span>
          </Row>
        )
      })}
      {!list.length && <Empty>Nothing in the next three weeks</Empty>}
    </Rows>
  )
}

export function MiniBody({ id }: { id: PaneId }): ReactNode {
  const all = useStore((s) => s.panes)
  const p = copyStates(all, id)
  const type = typeOf(id)
  const data = useData((s) => s.data)
  const tabs = useTabs()
  const thumbs = useThumbs()
  const recent = useRecent()
  switch (type) {
    case 'reader':
      return <ReaderMini id={id} doc={p.reader.doc} />
    case 'browser': {
      const tab = tabs.tabs.find((t) => t.id === (p.browser.tabId ?? tabs.active))
      const img = tab && thumbs[tab.id]
      return (
        <Rows>
          {img ? <img className="mini-shot" src={img} alt="" /> : !tab && <Empty>No tabs</Empty>}
          {tabs.tabs.length > 0 && <Sec>Tabs · {tabs.tabs.length}</Sec>}
          {tabs.tabs.slice(-12).reverse().map((t) => (
            <Row
              key={t.id}
              title={`${t.title || t.url}\nclick: show it`}
              onClick={() => {
                useTabs.getState().activate(t.id)
                openHere(id, id.includes('#') ? { tabId: t.id } : {})
              }}
            >
              <span className={`mini-tabdot${t.id === tab?.id ? ' on' : ''}`} />
              <span className="ell grow">{t.title || host(t.url)}</span>
              <span className="muted mini-r">{host(t.url)}</span>
            </Row>
          ))}
        </Rows>
      )
    }
    case 'claude':
      return <ClaudeMini id={id} tab={p.claude.tab} />
    case 'library': {
      // P1.7: the Web view in a side column is Around the paper you're on (click a paper to open it)
      if (p.library.view === 'web' && p.library.lens !== 'everything') return <AroundMini chosen={p.library.focus ?? null} />
      if (p.library.view === 'web') {
        return (
          <div className="mini-list" style={{ flexDirection: 'row', flexWrap: 'wrap', alignContent: 'flex-start', gap: 4, background: 'var(--bg-canvas)' }}>
            {recent.slice(0, 24).map((i) => (
              <span key={i.id} className="mini-chip" title={`${i.title}\nclick: open it`} onClick={own(() => openItem(i))}>
                <span className="dot" style={{ width: 5, height: 5, background: STATUS_COLOURS[i.status] }} />
                {shortLabel(i).split(' · ')[0]}
              </span>
            ))}
          </div>
        )
      }
      return (
        <Rows>
          {recent.map((r) => (
            <Row key={r.id} item={r} title={`${r.title}\nclick: open it`} onClick={() => openItem(r)}>
              <span className="dot" style={{ width: 6, height: 6, background: STATUS_COLOURS[r.status], flexShrink: 0 }} />
              <span className="ell grow">{r.title}</span>
            </Row>
          ))}
          {!recent.length && <Empty>No papers yet</Empty>}
        </Rows>
      )
    }
    case 'notes':
      return <NotesMini id={id} note={p.notes.note} />
    case 'bib': {
      const keyed = recent.filter((i) => i.key)
      return (
        <Rows>
          {keyed.map((i) => (
            <Row
              key={i.id}
              title={`${i.title}\nclick: copy \\cite{${i.key}}`}
              onClick={() => {
                void api('clipboard:write', `\\cite{${i.key}}`)
                S().toast(`Copied \\cite{${i.key}}`, 'ok')
              }}
            >
              <span className="mono ell" style={{ color: 'var(--accent)', maxWidth: '55%', flexShrink: 0 }}>{i.key}</span>
              <span className="ell grow muted">{shortLabel(i).split(' · ')[0]}</span>
            </Row>
          ))}
          {!keyed.length && <Empty>No entries yet</Empty>}
        </Rows>
      )
    }
    case 'outputs':
      return (
        <Rows>
          {(data?.outputs ?? []).slice(0, 20).map((o) => (
            <Row key={o.name} title={`${o.name}\nclick: open it`} onClick={() => openHere(id, o.kind === 'Deck' ? { sel: o.name, deck: o.name, trash: false } : { sel: o.name, trash: false })}>
              <span className="muted" style={{ flexShrink: 0 }}>{o.kind}</span>
              <span className="ell grow">{o.name.replace(/\.deck$/, '')}</span>
            </Row>
          ))}
          {!data?.outputs.length && <Empty>No outputs yet</Empty>}
        </Rows>
      )
    case 'board': {
      const t = (data?.tickets ?? []).filter((x) => x.status === 'doing' || x.status === 'todo').sort((a, b) => a.rank - b.rank)
      const part = (status: 'doing' | 'todo', label: string): ReactNode => {
        const list = t.filter((x) => x.status === status)
        if (!list.length) return null
        return (
          <>
            <Sec>{label} · {list.length}</Sec>
            {list.map((x) => (
              <Row key={x.key} title={`${x.key}: ${x.title}\nclick: open it`} onClick={() => openHere(id, { sel: x.key, detail: x.key })}>
                <span className="mono" style={{ color: status === 'doing' ? 'var(--accent)' : 'var(--muted)', flexShrink: 0 }}>{x.star ? '★' : ''}{x.key}</span>
                <span className="ell grow">{x.title}</span>
              </Row>
            ))}
          </>
        )
      }
      return (
        <Rows>
          {part('doing', 'Doing')}
          {part('todo', 'To do')}
          {!t.length && <Empty>Nothing in To do or Doing</Empty>}
        </Rows>
      )
    }
    case 'calendar':
      return <CalendarMini />
    case 'code':
      return <CodeMini file={p.code.file} />
    case 'write': {
      const img = thumbs[`overleaf${copySuffix(id)}`]
      return img ? <img src={img} style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'top' }} /> : <div className="muted" style={{ padding: 10, fontSize: 11 }}>Overleaf</div>
    }
  }
}
