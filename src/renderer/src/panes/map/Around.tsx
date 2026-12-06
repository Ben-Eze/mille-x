// P1.7 · Around: one paper and what's next to it. Left: what it cites that you have (and what's Missing: cited by
// several of your papers, not in the library). Right: your papers that cite it. Above: what you followed to get here;
// below: what you followed from it; your own links in purple. Every line has a reason (reference lists, your follows,
// your links), never a guess. Full size in the Library's Map; small in a side column (it follows the paper you're on).
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { around, whyLabel, type Around as AroundT, type Missing } from '@shared/around'
import type { Item } from '@shared/types'
import type { Ref } from '../reader/refs'
import { itemById, saveCapture, shortLabel, useData } from '@/state/data'
import { openItem, openUrl } from '@/state/open'
import { useStore } from '@/state/store'
import { useRefIndex, useRefs } from '@/state/cites'
import { STATUS_COLOURS } from '@/components/colours'
import { create } from 'zustand'

/** D32 · Hide suggestions: the Missing papers (cited by several of yours, not in the library), in Around and
 *  Everything alike; remembered on this computer. */
const readHide = (): boolean => {
  try {
    return localStorage.getItem('millex.web.hideSuggestions') === '1'
  } catch {
    return false
  }
}
export const useSuggestions = create<{ hidden: boolean; toggle: () => void }>((set, get) => ({
  hidden: readHide(),
  toggle: () => {
    const hidden = !get().hidden
    try {
      localStorage.setItem('millex.web.hideSuggestions', hidden ? '1' : '0')
    } catch {
      /* private window */
    }
    set({ hidden })
  }
}))
import { Icon } from '@/components/icons'

type Kind = 'focus' | 'cites' | 'citedBy' | 'cameFrom' | 'wentTo' | 'linked' | 'missing'
interface N {
  key: string
  kind: Kind
  x: number
  y: number
  item?: Item
  miss?: Missing<Ref>
  why?: string
}

const EDGE: Record<Kind, string> = { focus: '', cites: 'var(--line-strong)', citedBy: 'var(--line-strong)', cameFrom: 'var(--accent)', wentTo: 'var(--accent)', linked: 'var(--purple)', missing: 'var(--faint)' }

/** The paper Around is about: the one chosen, else the one you're on, else the latest PDF. */
export function useAroundFocus(chosen: string | null | undefined): Item | undefined {
  const current = useData((s) => s.current)
  const items = useData((s) => s.data?.items)
  return itemById(chosen ?? current) ?? items?.find((i) => i.file)
}

export function useAround(focus: Item | undefined): AroundT<Ref> | null {
  const idx = useRefIndex()
  const trails = useData((s) => s.data?.trails)
  const links = useData((s) => s.data?.map.links)
  const min = useData((s) => s.research.missingMin)
  const hide = useSuggestions((s) => s.hidden)
  return useMemo(() => {
    const a = focus ? around(focus.id, idx, trails ?? [], links ?? [], min) : null
    return a && hide ? { ...a, missing: [] } : a
  }, [focus?.id, idx, trails, links, min, hide])
}

/** Positions in a w × h box: columns at the sides, follows above and below the focus. `max` per column. */
function layout(a: AroundT<Ref>, focus: Item, w: number, h: number, max: number, nodeW: number): N[] {
  const out: N[] = [{ key: focus.id, kind: 'focus', x: w / 2, y: h / 2, item: focus }]
  const used = new Set([focus.id])
  // In a narrow box the side columns are close to the focus: keep them out of its band (above and below it).
  const band = w < nodeW * 3.2 ? 24 : 0
  const col = (x: number, list: Omit<N, 'x' | 'y'>[], top: number, bottom: number): void => {
    const shown = list.slice(0, max)
    if (!band) {
      const step = (bottom - top) / Math.max(1, shown.length)
      shown.forEach((n, i) => out.push({ ...n, x, y: top + step * (i + 0.5) }))
      return
    }
    const half = Math.ceil(shown.length / 2)
    const step = (h / 2 - band - top) / Math.max(1, half)
    shown.forEach((n, i) => out.push({ ...n, x, y: h / 2 + (i % 2 ? 1 : -1) * (band + step * (Math.floor(i / 2) + 0.5)) }))
  }
  const it = (id: string): Item | undefined => (used.has(id) ? undefined : (used.add(id), itemById(id)))
  const pick = (ids: { id: string; why?: string }[], kind: Kind): Omit<N, 'x' | 'y'>[] =>
    ids.flatMap(({ id, why }) => {
      const item = it(id)
      return item ? [{ key: `${kind}:${id}`, kind, item, why }] : []
    })
  const came = pick(a.cameFrom.map((c) => ({ id: c.id, why: whyLabel(c.how, c.why) })), 'cameFrom')
  const went = pick(a.wentTo.map((c) => ({ id: c.id, why: whyLabel(c.how, c.why) })), 'wentTo')
  const left = [...pick(a.cites.map((id) => ({ id })), 'cites'), ...a.missing.slice(0, 3).map((m) => ({ key: `missing:${m.ref.n}:${m.ref.text.slice(0, 20)}`, kind: 'missing' as const, miss: m }))]
  const right = [...pick(a.citedBy.map((id) => ({ id })), 'citedBy'), ...pick(a.linked.map((id) => ({ id })), 'linked')]
  const pad = Math.min(60, h * 0.12)
  const sideX = Math.max(nodeW / 2 + 8, w * 0.17)
  col(sideX, left, pad, h - 8)
  col(w - sideX, right, pad, h - 8)
  const row = (list: Omit<N, 'x' | 'y'>[], y: number): void => {
    const shown = list.slice(0, 2)
    shown.forEach((n, i) => out.push({ ...n, x: w / 2 + (i - (shown.length - 1) / 2) * (nodeW + 12), y }))
  }
  row(came, Math.max(22, h * 0.16))
  row(went, Math.min(h - 22, h * 0.84))
  return out
}

function useBox(): [React.RefObject<HTMLDivElement | null>, { w: number; h: number }] {
  const ref = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState({ w: 0, h: 0 })
  useEffect(() => {
    if (!ref.current) return
    const ro = new ResizeObserver(([e]) => setBox({ w: e.contentRect.width, h: e.contentRect.height }))
    ro.observe(ref.current)
    return () => ro.disconnect()
  }, [])
  return [ref, box]
}

/** The words to search for a reference: its title if it was found, else the citation without its number. */
export const refQuery = (r: Ref): string => (r.title && r.title.length > 12 ? r.title : r.text.replace(/^\s*(\[\d+\]|\d+\.)\s*/, '')).slice(0, 220)

/** P1.5 · add a Missing reference: fetched by its arXiv id or DOI (linked as cited from a paper that cites it). When
 *  it has neither, or the fetch fails, Google Scholar opens in the Browser with the reference already searched. */
/** Google Scholar in the Browser with the reference searched (a result you save is linked as found from `from`). */
export const searchScholar = (r: Ref, from?: string): void => openUrl(`https://scholar.google.com/scholar?q=${encodeURIComponent(refQuery(r))}`, { from })

export async function addMissing(m: Missing<Ref>): Promise<void> {
  const scholar = (): void => searchScholar(m.ref, m.citedIn)
  const id = m.ref.arxiv ? `arXiv:${m.ref.arxiv}` : m.ref.doi ? `doi:${m.ref.doi}` : null
  if (!id) return scholar()
  const toast = useStore.getState().toast
  toast('Fetching…', 'info')
  try {
    const it = await saveCapture(id, { openedFrom: m.citedIn, how: 'cited', why: { ref: `[${m.ref.n}]` } })
    toast(`Added ${shortLabel(it)}`, 'ok')
  } catch (e) {
    toast(`Couldn't fetch it (${(e as Error).message}) · searching Google Scholar instead`, 'warn')
    scholar()
  }
}

const label = (n: N, short: boolean): string => (n.item ? (short ? shortLabel(n.item).split(' · ')[0] : shortLabel(n.item)) : (n.miss?.ref.title ?? n.miss?.ref.text ?? '').slice(0, short ? 22 : 46))

function Graph({ a, focus, w, h, mini, onPick }: { a: AroundT<Ref>; focus: Item; w: number; h: number; mini: boolean; onPick: (n: N, open: boolean) => void }): ReactNode {
  const nodeW = mini ? 96 : 200
  const nodes = layout(a, focus, w, h, mini ? 4 : 9, nodeW)
  const c = nodes[0]
  return (
    <>
      <svg width={w} height={h} style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
        {nodes.slice(1).map((n) => {
          const mx = (n.x + c.x) / 2
          const d = n.kind === 'cameFrom' || n.kind === 'wentTo' ? `M${c.x} ${c.y}C${c.x} ${(n.y + c.y) / 2} ${n.x} ${(n.y + c.y) / 2} ${n.x} ${n.y}` : `M${c.x} ${c.y}C${mx} ${c.y} ${mx} ${n.y} ${n.x} ${n.y}`
          return <path key={n.key} d={d} fill="none" stroke={EDGE[n.kind]} strokeWidth={n.kind === 'cameFrom' || n.kind === 'wentTo' ? 2 : 1.3} strokeDasharray={n.kind === 'missing' ? '4 4' : undefined} />
        })}
        {!mini &&
          nodes.filter((n) => n.why).map((n) => (
            <text key={`w${n.key}`} x={(n.x + c.x) / 2 + 8} y={(n.y + c.y) / 2} fontSize={10.5} fill="var(--accent)" fontFamily="var(--mono)" style={{ paintOrder: 'stroke', stroke: 'var(--bg-canvas)', strokeWidth: 4 }}>{n.why}</text>
          ))}
      </svg>
      {!mini && a.cites.length + a.missing.length > 0 && <span className="ar-col" style={{ left: Math.max(8, c.x * 0.34 - 60), top: 8 }}>it cites</span>}
      {!mini && a.citedBy.length + a.linked.length > 0 && <span className="ar-col" style={{ right: Math.max(8, c.x * 0.34 - 60), top: 8 }}>cites it</span>}
      {nodes.map((n) => (
        <div
          key={n.key}
          className={`ar-node${n.kind === 'focus' ? ' focus' : ''}${n.kind === 'missing' ? ' ghost' : ''}`}
          style={{ left: n.x, top: n.y, transform: 'translate(-50%, -50%)', maxWidth: nodeW + (n.kind === 'focus' ? 40 : 0) }}
          title={n.item ? `${n.item.title}${n.why ? `\n${n.why}` : ''}\n${mini ? 'click: open' : 'click: centre on it · double-click: open'}` : `${n.miss!.ref.text}\n${n.miss!.count} of your papers cite it`}
          onClick={(e) => {
            e.stopPropagation()
            onPick(n, mini)
          }}
          onDoubleClick={(e) => {
            e.stopPropagation()
            onPick(n, true)
          }}
        >
          {n.item ? <span className="dot" style={{ background: n.item.status === 'unread' ? 'transparent' : STATUS_COLOURS[n.item.status], border: `1.5px solid ${STATUS_COLOURS[n.item.status]}` }} /> : null}
          <span className="t">{label(n, mini && n.kind !== 'focus')}</span>
          {n.miss && (
            <>
              {!mini && <span style={{ fontSize: 10 }}>{n.miss.count} of yours</span>}
              <button className="btn sm" title={n.miss.ref.arxiv || n.miss.ref.doi ? 'Add to the library' : 'Search Google Scholar for it'} onClick={(e) => { e.stopPropagation(); void addMissing(n.miss!) }} style={{ padding: '0 4px' }}>
                <Icon name="plus" size={11} />
              </button>
            </>
          )}
        </div>
      ))}
    </>
  )
}

function Status({ a, mini }: { a: AroundT<Ref> | null; mini?: boolean }): ReactNode {
  const reading = useRefs((s) => s.reading)
  const nothing = a && !a.cites.length && !a.citedBy.length && !a.cameFrom.length && !a.wentTo.length && !a.linked.length && !a.missing.length
  if (!reading && !nothing) return null
  return (
    <div className="muted" style={{ position: 'absolute', left: mini ? 8 : 14, ...(mini ? { bottom: 6 } : { top: 12 }), fontSize: mini ? 10 : 11.5, maxWidth: mini ? '90%' : 460, lineHeight: 1.4, pointerEvents: 'none' }}>
      {reading ? `Reading reference lists… ${shortLabel(itemById(reading) ?? ({ title: '', authors: [] } as unknown as Item)).split(' · ')[0]}` : mini ? 'Nothing linked yet' : 'Nothing around it yet: no PDF reference list mentions it, and you haven’t followed anything to or from it.'}
    </div>
  )
}

/** The full view (Library › Map › Around). */
export function AroundView(): ReactNode {
  const st = useStore((s) => s.panes.library)
  const focus = useAroundFocus(st.focus)
  const a = useAround(focus)
  const [ref, box] = useBox()
  const pick = (n: N, open: boolean): void => {
    if (!n.item) return
    if (open) openItem(n.item)
    else useStore.getState().setPane('library', { focus: n.item.id })
  }
  return (
    <div ref={ref} className="around" data-spec-id="P1.7">
      {!focus && <div className="muted" style={{ padding: 30 }}>Open a paper to see what's around it.</div>}
      {focus && a && box.w > 0 && <Graph a={a} focus={focus} w={box.w} h={Math.max(320, box.h - 30)} mini={false} onPick={pick} />}
      <Legend />
      <Status a={a} />
    </div>
  )
}

/** The side-column card: follows the paper you're on; click a paper to open it, + adds a Missing one. */
export function AroundMini({ chosen }: { chosen: string | null }): ReactNode {
  const focus = useAroundFocus(chosen)
  const a = useAround(focus)
  const [ref, box] = useBox()
  return (
    <div ref={ref} className="ar-mini" data-spec-id="P1.7">
      {!focus && <div className="muted" style={{ padding: 10, fontSize: 11 }}>Open a paper</div>}
      {focus && a && box.w > 0 && <Graph a={a} focus={focus} w={box.w} h={box.h} mini onPick={(n) => n.item && n.kind !== 'focus' && openItem(n.item)} />}
      <Status a={a} mini />
    </div>
  )
}

function Legend(): ReactNode {
  const line = (c: string, dash?: boolean): ReactNode => <span style={{ display: 'inline-block', width: 18, borderTop: `${dash ? '1.5px dashed' : '2px solid'} ${c}`, verticalAlign: 3, marginRight: 4 }} />
  return (
    <div className="row-flex muted" style={{ position: 'absolute', right: 14, bottom: 10, gap: 14, fontSize: 11, pointerEvents: 'none', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
      <span>{line('var(--line-strong)')}cites (reference lists)</span>
      <span>{line('var(--accent)')}you followed</span>
      <span>{line('var(--purple)')}your links</span>
      <span>{line('var(--faint)', true)}missing · cited by several of yours</span>
    </div>
  )
}
