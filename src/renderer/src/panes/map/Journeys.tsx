// P1.8 · Journeys (the Library's second view, replacing Tree): your reading by day, split into sessions wherever you
// were away from mille-X for Settings › Research › session gap, each session a tree of what you followed with the
// reason on every step. Name a session to keep it as a thread (map.json threads); × on a step removes that link.
import { useMemo, useState, type ReactNode } from 'react'
import { dayKey, sessions, type Step } from '@shared/journeys'
import { whyLabel } from '@shared/around'
import { pastWhen } from '@shared/when'
import type { Item, MapState } from '@shared/types'
import { api, itemById, shortLabel, useData } from '@/state/data'
import { openItem } from '@/state/open'
import { useStore } from '@/state/store'
import { STATUS_COLOURS, TYPE_LABEL } from '@/components/colours'
import { Icon, type IconName } from '@/components/icons'
import { onCtx } from '@/components/ContextMenu'
import { copyItemRef, dragItemRef } from '@/components/SmartChips'

const hm = (iso: string): string => new Date(iso).toTimeString().slice(0, 5)
/** "Today", "Yesterday", "Friday 4 Dec" */
const dayTitle = (iso: string): string => {
  const p = pastWhen(iso, new Date())
  if (p.startsWith('Today') || p === 'Yesterday') return p.replace(/ \d+:\d+$/, '')
  return new Date(iso).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short', year: new Date(iso).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' })
}
const iconFor = (it: Item): IconName => (it.type === 'repo' || it.type === 'snippet' ? 'code' : it.file ? 'page' : 'computer')

export function Journeys(): ReactNode {
  const data = useData((s) => s.data)
  const gap = useData((s) => s.research.sessionGap)
  const [shown, setShown] = useState(8)
  const list = useMemo(() => (data ? sessions(data.trails, data.activity ?? [], gap) : []), [data?.trails, data?.activity, gap])
  if (!data) return null
  if (!list.length)
    return (
      <div className="muted" style={{ padding: 30, lineHeight: 1.6, maxWidth: 560 }} data-spec-id="P1.8">
        Nothing yet. Each time you open something it appears here, grouped into sessions; a reference or link you follow from it hangs underneath, with why.
      </div>
    )
  const threads = data.map.threads
  const nameOf = (id: string): string | undefined => threads.find((t) => t.id === `s:${id}`)?.name
  const rename = (id: string, items: string[]): void => {
    const cur = nameOf(id) ?? ''
    const name = prompt('Name this session (kept as a thread)', cur)
    if (name === null) return
    const rest = threads.filter((t) => t.id !== `s:${id}`)
    const next: MapState = { ...data.map, threads: name.trim() ? [...rest, { id: `s:${id}`, name: name.trim(), items }] : rest }
    void api('map:save', next)
  }
  let lastDay = ''
  return (
    <div className="scroll journeys" data-spec-id="P1.8" style={{ flex: 1, padding: '4px 0 16px' }}>
      {list.slice(0, shown).map((s) => {
        const day = dayKey(s.start)
        const head = day !== lastDay ? <div className="jr-day">{dayTitle(s.start)}</div> : null
        lastDay = day
        const name = nameOf(s.id)
        const ids: string[] = []
        const walk = (st: Step): void => (ids.push(st.e.item), st.children.forEach(walk))
        s.roots.forEach(walk)
        return (
          <div key={s.id}>
            {head}
            <div className="jr-sess">
              <div className="jr-head">
                <span style={{ color: name ? 'var(--accent)' : 'var(--muted)', display: 'grid' }}><Icon name="feet" size={14} /></span>
                {name && <strong>{name}</strong>}
                <span className="muted">{hm(s.start)}{s.end !== s.start ? ` – ${hm(s.end)}` : ''} · {s.count}</span>
                <span className="grow" />
                <button className="btn icon ghost sm" title={name ? 'Rename' : 'Name this session (keeps it as a thread)'} onClick={() => rename(s.id, ids)}><Icon name="pencil" size={13} /></button>
              </div>
              {s.roots.map((r) => <Row key={r.e.t + r.e.item} step={r} depth={0} />)}
            </div>
          </div>
        )
      })}
      {list.length > shown && <button className="btn" style={{ margin: '4px 12px' }} onClick={() => setShown(shown + 12)}>Earlier · {list.length - shown} more</button>}
    </div>
  )
}

function Row({ step, depth }: { step: Step; depth: number }): ReactNode {
  const it = itemById(step.e.item)
  const from = itemById(step.e.from)
  if (!it) return null
  const why = depth > 0 || step.continued ? whyLabel(step.e.how, step.e.why) : null
  return (
    <>
      <div className="jr-row" style={{ paddingLeft: 12 + depth * 22 }} onClick={() => openItem(it)} draggable onDragStart={(e) => dragItemRef(e, it)} onContextMenu={onCtx(() => [{ icon: 'copy', label: 'Copy', run: () => void copyItemRef(it) }], 'P1.8')} title={`${it.title}\n${TYPE_LABEL[it.type]}${it.year ? ` · ${it.year}` : ''} · click to open · drag into a note (or right-click › Copy): its card`}>
        {depth > 0 && <span className="jr-elbow">└</span>}
        <span className="dot" style={{ background: STATUS_COLOURS[it.status] }} />
        <span className="jr-ic"><Icon name={iconFor(it)} size={13} /></span>
        <span className="jr-t">{shortLabel(it)}</span>
        {why && <span className={`jr-why${step.e.how === 'search' ? ' s' : ''}`}>{why}</span>}
        {step.continued && from && <span className="muted" style={{ fontSize: 11, whiteSpace: 'nowrap' }}>from {shortLabel(from).split(' · ')[0]}, earlier</span>}
        <span className="grow" />
        {step.e.from && (depth > 0 || step.continued) && (
          <button
            className="btn icon ghost sm jr-x"
            title="Remove this link"
            onClick={(e) => {
              e.stopPropagation()
              void api('trail:unlink', step.e.item, step.e.from).then(() => useStore.getState().toast('Link removed', 'ok'))
            }}
          >
            <Icon name="unlink" size={13} />
          </button>
        )}
      </div>
      {step.children.map((c) => <Row key={c.e.t + c.e.item} step={c} depth={depth + 1} />)}
    </>
  )
}
