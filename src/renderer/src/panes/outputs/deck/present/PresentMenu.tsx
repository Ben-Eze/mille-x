// P10.9 · The editor's [▶ Present] [Practice] [▾]: both open the same windows (audience + presenter view); only
// Present keeps a copy of what was shown. ▾: from this slide · the slides only (no presenter view) · P10.9.2 Presented:
// the copies kept, each to view, as a PDF, or as a new deck.
import { useEffect, useState, type ReactNode } from 'react'
import { Menu } from '@/components/ui'
import { Icon } from '@/components/iconSet'
import { api, useData } from '@/state/data'
import { useFeedback } from '@/state/present'
import { useStore } from '@/state/store'
import type { DeckAction } from '../control'

interface Presented {
  stamp: string
  at: string
  minutes: number
  reached: number
  slides: number
}

const when = (p: Presented): string => {
  const d = p.at ? new Date(p.at) : null
  if (!d || isNaN(+d)) return p.stamp.replace('_', ' ')
  return d.toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

function PresentedList({ name, close }: { name: string; close: () => void }): ReactNode {
  const [list, setList] = useState<Presented[] | null>(null)
  useEffect(() => void api<Presented[]>('deck:presented', name).then(setList).catch(() => setList([])), [name])
  const toast = useStore.getState().toast
  if (!list) return null
  if (!list.length) return <div className="menu-note muted">Nothing presented yet · Present keeps a copy of what was shown</div>
  return (
    <>
      {list.slice(0, 12).map((p) => (
        <div key={p.stamp} className="menu-item deck-presented" title={`stage\\${name}\\.presented\\${p.stamp}`} onClick={() => { close(); void api('deck:presentedView', name, p.stamp) }}>
          <Icon name="eye" size={13} />
          <span className="grow">{when(p)}</span>
          <span className="muted">{p.minutes ? `${Math.round(p.minutes)} min` : ''}{p.slides ? ` · ${p.reached}/${p.slides}` : ''}</span>
          <button className="btn ghost sm" title="PDF of it" onClick={async (e) => { e.stopPropagation(); close(); toast('Building the PDF…', 'info'); const f = await api<string>('deck:presentedPdf', name, p.stamp); toast(`PDF · ${f.split(/[\\/]/).pop()}`, 'ok') }}>
            <Icon name="export" size={12} />
          </button>
          <button className="btn ghost sm" title="New deck from this" onClick={async (e) => { e.stopPropagation(); close(); const n = await api<string>('deck:presentedNew', name, p.stamp); useStore.getState().setPane('outputs', { sel: n, deck: n }); toast(`New deck from what you presented · ${n.replace(/\.deck$/, '')}`, 'ok') }}>
            <Icon name="plus" size={12} />
          </button>
        </div>
      ))}
    </>
  )
}

interface DeckFeedback {
  note: string
  project: string
  title: string
  at: string
  practice: boolean
}
/** P10.10 · open a feedback note (in its project: the open one, or say where it is). */
export function openFeedback(f: DeckFeedback): void {
  const s = useStore.getState()
  if (useData.getState().data?.project.slug !== f.project) return s.toast(`“${f.title}” is in the project ${f.project}`, 'info')
  s.newCopy('notes', 'beside', { note: f.note })
}
/** The deck's feedback notes, newest last (again when one is written). */
export function useDeckFeedback(name: string): DeckFeedback[] {
  const sig = useFeedback((s) => s.sig)
  const [list, setList] = useState<DeckFeedback[]>([])
  useEffect(() => void api<DeckFeedback[]>('deck:feedback', name).then(setList).catch(() => setList([])), [name, sig])
  return list
}
/** P10.10 · "Feedback 15 Dec": the latest talk's feedback note, to work through before the next one. */
export function FeedbackLink({ name, hint, narrow }: { name: string; hint?: string; narrow: boolean }): ReactNode {
  const list = useDeckFeedback(name)
  const last = list[list.length - 1]
  if (!last) return null
  const day = new Date(last.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
  return (
    <button className="btn sm deck-fb" data-spec-id="P10.10" onClick={() => openFeedback(last)} title={`${last.title}${hint ? `  (${hint})` : ''}`}>
      <Icon name="review" size={13} />
      {!narrow && ` ${last.practice ? 'Practice' : 'Feedback'} ${day}`}
    </button>
  )
}

export function PresentButtons({ name, run, hintOf, narrow }: { name: string; run: (a: DeckAction) => void; hintOf: (a: DeckAction) => string | undefined; narrow: boolean }): ReactNode {
  const tip = (t: string, a: DeckAction): string => `${t}${hintOf(a) ? `  (${hintOf(a)})` : ''}`
  return (
    <span className="deck-present" data-spec-id="P10.9">
      <button className="btn pri sm" onClick={() => run('present')} title={tip('Present from the start: slides on the projector, the presenter view here · keeps a copy of what was shown', 'present')}>
        <Icon name="play" size={12} />
        {!narrow && ' Present'}
      </button>
      <button className="btn sm" onClick={() => run('practice')} title={tip('Practice: the same windows, nothing kept', 'practice')}>
        {narrow ? <Icon name="easel" size={13} /> : 'Practice'}
      </button>
      <Menu align="right" width={300} trigger={(o) => <button className="btn sm" onClick={o} title="More ways to present · what you presented">▾</button>}>
        {(close) => (
          <>
            <div className="menu-item" onClick={() => { close(); run('presentHere') }}>From this slide{hintOf('presentHere') && <span className="keys muted">{hintOf('presentHere')}</span>}</div>
            <div className="menu-item" onClick={() => { close(); run('presentAudience') }}>Slides only (no presenter view)</div>
            <div className="grp" data-spec-id="P10.9.2">Presented</div>
            <PresentedList name={name} close={close} />
          </>
        )}
      </Menu>
    </span>
  )
}
