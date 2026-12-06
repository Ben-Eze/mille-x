// Small live previews of panes for the side columns (D3), from the real project state.
import type { ReactNode } from 'react'
import { create } from 'zustand'
import { copySuffix, typeOf, type PaneId } from './registry'
import { DEFAULT_PANES, useStore, type PaneStates } from '@/state/store'
import { authorsShort, itemById, shortLabel, useData } from '@/state/data'
import { host, useTabs } from '@/state/browser'
import { STATUS_COLOURS } from '@/components/colours'
import { Lines } from '@/components/ui'
import { useCal } from '@/state/calendar'
import { calEntries } from '@shared/calendar'
import { shortWhen } from '@shared/when'
import { Icon, type IconName } from '@/components/iconSet'
import { entryIcon, useColours } from '@/components/calendar/CalParts'
import { AroundMini } from './map/Around'

/** Last snapshot of each web view, taken when it stops being visible (shown in side cards). */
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
      return p.library.lens === 'everything' ? 'map' : f ? `around ${shortLabel(f).split(' · ')[0]}` : 'around'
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

export function MiniBody({ id }: { id: PaneId }): ReactNode {
  const all = useStore((s) => s.panes)
  const p = copyStates(all, id)
  const type = typeOf(id)
  const data = useData((s) => s.data)
  const tabs = useTabs()
  const thumbs = useThumbs()
  const cal = useCal((s) => s.data)
  const colour = useColours(cal)
  switch (type) {
    case 'reader': {
      const it = itemById(p.reader.doc)
      return (
        <div className="paper" style={{ position: 'absolute', inset: 8, padding: 10, display: 'flex', flexDirection: 'column', gap: 6, overflow: 'hidden' }}>
          <div style={{ font: '600 11px/1.3 var(--serif)' }}>{it?.title ?? 'Nothing open'}</div>
          {it && <div style={{ font: '10px var(--serif)', color: '#666' }}>{authorsShort(it)} · {it.year}</div>}
          <Lines n={10} paper gap={5} />
          {it?.page && it.pages && <div style={{ font: '10px var(--font)', color: '#888', marginTop: 'auto' }}>p.{it.page} / {it.pages}</div>}
        </div>
      )
    }
    case 'browser': {
      const tab = tabs.tabs.find((t) => t.id === (p.browser.tabId ?? tabs.active))
      const img = tab && thumbs[tab.id]
      return (
        <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column' }}>
          <span className="chip" style={{ fontSize: 10, margin: 6 }}>{tab ? host(tab.url) : 'no tabs'}</span>
          {img ? <img src={img} style={{ width: '100%', objectFit: 'cover', objectPosition: 'top', flex: 1, minHeight: 0 }} /> : <div style={{ padding: 8 }}><Lines n={6} w={[100, 60, 90, 80]} gap={6} /></div>}
        </div>
      )
    }
    case 'claude':
      return (
        <div className="mono" style={{ background: '#0B0D10', position: 'absolute', inset: 0, padding: 8, fontSize: 9.5, lineHeight: '14px', color: 'var(--text-2)', whiteSpace: 'pre-wrap' }}>
          {p.claude.tab === 'code' ? '> claude\n\nClaude Code · your Claude plan\n\n> _' : 'claude.ai'}
        </div>
      )
    case 'library': {
      // P1.7: the Map view in a side column is Around the paper you're on (click a paper to open it)
      if (p.library.view === 'web' && p.library.lens !== 'everything') return <AroundMini chosen={p.library.focus ?? null} />
      if (p.library.view === 'web') {
        const items = (data?.items ?? []).slice(0, 14)
        return (
          <div style={{ position: 'absolute', inset: 0, background: 'var(--bg-canvas)', padding: 8, display: 'flex', flexWrap: 'wrap', gap: 4, alignContent: 'flex-start' }}>
            {items.map((i) => (
              <span key={i.id} style={{ fontSize: 9, border: '1px solid var(--line)', borderRadius: 4, padding: '2px 5px', display: 'flex', gap: 3, alignItems: 'center', background: 'var(--bg-raised)' }}>
                <span className="dot" style={{ width: 5, height: 5, background: STATUS_COLOURS[i.status] }} />
                {shortLabel(i).split(' · ')[0]}
              </span>
            ))}
          </div>
        )
      }
      return (
        <div style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 7 }}>
          {(data?.items ?? []).slice(0, 10).map((r) => (
            <div key={r.id} className="row-flex" style={{ gap: 6, fontSize: 10, color: 'var(--text-2)', whiteSpace: 'nowrap', overflow: 'hidden' }}>
              <span className="dot" style={{ width: 6, height: 6, background: STATUS_COLOURS[r.status] }} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.title}</span>
            </div>
          ))}
        </div>
      )
    }
    case 'notes': {
      const n = data?.notes.find((x) => x.name === p.notes.note) ?? data?.notes[0]
      return (
        <div style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ fontSize: 12, fontWeight: 600 }}>{n?.title ?? 'No notes yet'}</div>
          {(data?.notes ?? []).slice(0, 6).map((x) => <span key={x.name} className="muted" style={{ fontSize: 10, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{x.title}</span>)}
        </div>
      )
    }
    case 'bib':
      return (
        <div style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 7 }} className="mono">
          {(data?.items ?? []).filter((i) => i.key).slice(0, 10).map((i) => <span key={i.id} style={{ fontSize: 10, color: 'var(--accent)' }}>{i.key}</span>)}
        </div>
      )
    case 'outputs':
      return (
        <div style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
          {(data?.outputs ?? []).slice(0, 8).map((o) => <span key={o.name} style={{ fontSize: 10, color: 'var(--text-2)' }}>{o.kind} · {o.name}</span>)}
          {!data?.outputs.length && <span className="muted" style={{ fontSize: 10 }}>No outputs yet</span>}
        </div>
      )
    case 'board': {
      const t = (data?.tickets ?? []).filter((x) => x.status === 'doing' || x.status === 'todo').sort((a, b) => (a.status === b.status ? a.rank - b.rank : a.status === 'doing' ? -1 : 1)).slice(0, 9)
      return (
        <div style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
          {t.map((x) => (
            <div key={x.key} className="row-flex" style={{ gap: 6, fontSize: 10, whiteSpace: 'nowrap', overflow: 'hidden' }}>
              <span className="mono" style={{ color: x.status === 'doing' ? 'var(--accent)' : 'var(--muted)' }}>{x.star ? '★' : ''}{x.key}</span>
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', color: 'var(--text-2)' }}>{x.title}</span>
            </div>
          ))}
          {!t.length && <span className="muted" style={{ fontSize: 10 }}>Nothing in To do or Doing</span>}
        </div>
      )
    }
    case 'calendar': {
      // P12: what's coming up, soonest first
      const now = new Date()
      const list = cal ? calEntries(cal, new Date(now.getFullYear(), now.getMonth(), now.getDate()), new Date(now.getTime() + 21 * 86_400_000), { now }).filter((e) => !e.cont).slice(0, 9) : []
      return (
        <div style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 5 }}>
          {list.map((e) => {
            const ic = entryIcon(e)
            return (
              <div key={e.id} className="row-flex" style={{ gap: 6, fontSize: 10, whiteSpace: 'nowrap', overflow: 'hidden', borderLeft: `2px solid ${colour(e.project).accent}`, paddingLeft: 5 }}>
                <span style={{ color: ic.colour, display: 'grid' }}><Icon name={ic.icon as IconName} size={11} /></span>
                <span style={{ color: e.overdue ? '#FF8A8A' : 'var(--muted)', flexShrink: 0 }}>{e.allDay ? shortWhen(e.at.toISOString(), now).replace(/ \d+:\d+$/, '') : shortWhen(e.at.toISOString(), now)}</span>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', color: 'var(--text-2)' }}>{e.title}</span>
              </div>
            )
          })}
          {!list.length && <span className="muted" style={{ fontSize: 10 }}>Nothing in the next three weeks</span>}
        </div>
      )
    }
    case 'code':
      return <div className="mono" style={{ padding: 8, fontSize: 10, color: 'var(--muted)' }}>{p.code.file || 'No file open'}</div>
    case 'write': {
      const img = thumbs[`overleaf${copySuffix(id)}`]
      return img ? <img src={img} style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'top' }} /> : <div className="muted" style={{ padding: 10, fontSize: 11 }}>Overleaf</div>
    }
  }
}
