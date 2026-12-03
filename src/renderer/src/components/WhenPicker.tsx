// P11.6 · Picking a reminder or deadline time. The pill says it the way you would ("This Friday (5th Dec), 17:00");
// clicking it opens: a box to type a time ("fri 5pm", "in 2h", "12 jan"), the presets, three weeks of days from this
// week (most tickets land there; ‹ › for later), and the usual times. Keyboard: type → Enter; Esc closes.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { MONTHS, clock, dayDiff, parseWhen, weekGrid, whenLabel, type WhenKind } from '@shared/when'
import { isWorkDay, relTime } from '@shared/tickets'
import { quickTimes, useReminderSettings, workDefaults } from '@/state/tickets'
import './when.css'

const ICON: Record<WhenKind, string> = { remind: '⏰', deadline: '⚑' }
const EMPTY: Record<WhenKind, string> = { remind: 'Add reminder', deadline: 'Add deadline' }
/** Time chips: the working day's start and end plus the usual in-betweens. */
function times(kind: WhenKind): [number, number][] {
  const { remind: s, deadline: e } = workDefaults()
  const list: [number, number][] = kind === 'remind' ? [s, [12, 0], [14, 0], e] : [s, [12, 0], e, [23, 59]]
  return list.filter((x, i) => list.findIndex((y) => y[0] === x[0] && y[1] === x[1]) === i).sort((a, b) => a[0] * 60 + a[1] - (b[0] * 60 + b[1]))
}
const WEEKS = 3

export function WhenPicker({ id, kind, value, onChange, presets = false, max }: { id?: string; kind: WhenKind; value?: string | null; onChange: (iso: string | null) => void; presets?: boolean; /** nothing after this (a reminder's deadline) */ max?: string | null }): ReactNode {
  const maxMs = max ? Date.parse(max) : Infinity
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const set = (iso: string | null): void => {
    onChange(iso)
    setOpen(false)
  }
  return (
    <div className="when" data-spec-id="P11.6">
      <div className="when-row">
        <button id={id} ref={trigger} type="button" className={`when-pill ${kind}${value ? ' set' : ''}`} onClick={() => setOpen(!open)} title={value ? `${new Date(value).toLocaleString()} · click to change` : `${EMPTY[kind]}${id ? (kind === 'remind' ? ' (R)' : ' (D)') : ''}`}>
          <span className="when-ic">{ICON[kind]}</span>
          {value ? whenLabel(value) : EMPTY[kind]}
        </button>
        {value && <span className="when-rel">{relTime(value)}</span>}
        {value && <button type="button" className="when-x" title="Remove" onClick={() => onChange(null)}>×</button>}
      </div>
      {presets && (
        <div className="when-presets">
          {quickTimes(kind).filter((q) => Date.parse(q.iso) <= maxMs).map((q) => (
            <button key={q.label} type="button" className="when-chip" title={whenLabel(q.iso)} onClick={() => onChange(q.iso)}>{q.label}</button>
          ))}
        </div>
      )}
      {open && <Popover anchor={trigger.current!} kind={kind} value={value ?? null} max={max ?? null} onSet={set} onClose={() => setOpen(false)} />}
    </div>
  )
}

function Popover({ anchor, kind, value, max, onSet, onClose }: { anchor: HTMLElement; kind: WhenKind; value: string | null; max: string | null; onSet: (iso: string | null) => void; onClose: () => void }): ReactNode {
  const maxMs = max ? Date.parse(max) : Infinity
  const maxDay = max ? new Date(max) : null
  const now = new Date()
  const [pending, setPending] = useState<Date | null>(value ? new Date(value) : null)
  const [text, setText] = useState('')
  const [from, setFrom] = useState(() => (value ? Math.max(0, Math.floor(weeksFromNow(new Date(value), now) / WEEKS) * WEEKS) : 0))
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const work = useReminderSettings((x) => x.hours) // re-render when working time changes
  const typed = text.trim() ? parseWhen(text, kind, now, workDefaults()) : null

  // Below the pill when it fits, otherwise above; never off screen.
  useLayoutEffect(() => {
    const r = anchor.getBoundingClientRect()
    const h = box.current?.offsetHeight ?? 380
    const w = box.current?.offsetWidth ?? 340
    const below = r.bottom + 6 + h < window.innerHeight - 8
    setPos({ left: Math.max(8, Math.min(window.innerWidth - w - 8, r.left)), top: below ? r.bottom + 6 : Math.max(8, r.top - 6 - h) })
  }, [anchor])

  useEffect(() => {
    const down = (e: MouseEvent): void => {
      const t = e.target as Node
      if (!box.current?.contains(t) && !anchor.contains(t)) onClose()
    }
    const esc = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      e.preventDefault()
      onClose()
    }
    window.addEventListener('mousedown', down)
    window.addEventListener('keydown', esc, true)
    return () => {
      window.removeEventListener('mousedown', down)
      window.removeEventListener('keydown', esc, true)
    }
  }, [anchor, onClose])

  const pickDay = (d: Date): void => {
    const [h, m] = pending ? [pending.getHours(), pending.getMinutes()] : defaultTime(kind, d, now)
    setPending(new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m))
    setText('')
  }
  const pickTime = (h: number, m: number): void => {
    const base = pending ?? now
    let d = new Date(base.getFullYear(), base.getMonth(), base.getDate(), h, m)
    if (!pending && d.getTime() <= now.getTime()) d = new Date(d.getTime() + 86_400_000)
    setPending(d)
    setText('')
  }
  const result = typed ?? pending
  const tooLate = !!result && result.getTime() > maxMs
  const apply = (): void => {
    if (result && !tooLate) onSet(result.toISOString())
  }

  const grid = weekGrid(from, WEEKS, now)
  const first = grid[0][0]
  const last = grid[WEEKS - 1][6]
  const span = first.getMonth() === last.getMonth() ? `${MONTHS[first.getMonth()]} ${first.getFullYear()}` : `${MONTHS[first.getMonth()]} – ${MONTHS[last.getMonth()]}${last.getFullYear() !== now.getFullYear() ? ` ${last.getFullYear()}` : ''}`
  const sel = result
  const pastSel = !!result && result.getTime() < now.getTime()

  return createPortal(
    <div
      ref={box}
      className="popover when-pop fadein"
      style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999 }}
      // Keys stay here: Enter must not submit the form this sits in (New ticket), Esc closes only this.
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter') {
          e.preventDefault()
          apply()
        }
      }}
    >
      <input
        className="fld when-type"
        autoFocus
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={kind === 'remind' ? 'Type: tomorrow 9, fri 2pm, in 2h…' : 'Type: fri 5pm, next mon, 12 jan…'}
      />
      {text.trim() && (
        <div className={`when-preview${typed ? '' : ' bad'}`}>
          {typed ? `→ ${whenLabel(typed.toISOString())}` : 'Not sure when that is: try “fri 5pm”, “in 3 days”, “12 jan”'}
        </div>
      )}

      <div className="when-presets">
        {quickTimes(kind).filter((q) => Date.parse(q.iso) <= maxMs).map((q) => (
          <button key={q.label} type="button" className="when-chip" title={whenLabel(q.iso)} onClick={() => onSet(q.iso)}>{q.label}</button>
        ))}
      </div>

      <div className="when-cal">
        <div className="when-cal-head">
          <button type="button" className="when-nav" disabled={from <= 0} onClick={() => setFrom(Math.max(0, from - WEEKS))} title="Earlier">‹</button>
          <span>{span}</span>
          <button type="button" className="when-nav" onClick={() => setFrom(from + WEEKS)} title="Later">›</button>
        </div>
        <div className="when-grid">
          {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((x, i) => <span key={i} className="when-wd">{x}</span>)}
          {grid.flat().map((d) => {
            const n = dayDiff(d, now)
            const isSel = !!sel && dayDiff(d, sel) === 0
            const after = !!maxDay && dayDiff(d, maxDay) > 0
            const cls = ['when-day', n < 0 || after ? 'past' : '', maxDay && dayDiff(d, maxDay) === 0 ? 'due' : '', n === 0 ? 'today' : '', !isWorkDay(d, work) ? 'wkend' : '', isSel ? 'sel' : ''].filter(Boolean).join(' ')
            return (
              <button key={d.toISOString()} type="button" className={cls} disabled={n < 0 || after} onClick={() => pickDay(d)} onDoubleClick={() => { pickDay(d); setTimeout(() => box.current?.querySelector<HTMLButtonElement>('.when-set')?.click(), 0) }} title={after ? 'After the deadline' : maxDay && dayDiff(d, maxDay) === 0 ? 'The deadline' : d.toDateString()}>
                {d.getDate() === 1 ? <><small>{MONTHS[d.getMonth()]}</small>1</> : n === 0 ? <><small>today</small>{d.getDate()}</> : d.getDate()}
              </button>
            )
          })}
        </div>
      </div>

      <div className="when-times">
        {times(kind).map(([h, m]) => {
          const on = !!sel && sel.getHours() === h && sel.getMinutes() === m
          return <button key={`${h}:${m}`} type="button" className={`when-chip${on ? ' on' : ''}`} onClick={() => pickTime(h, m)}>{clock(new Date(2000, 0, 1, h, m))}</button>
        })}
        <TimeInput value={sel} onTime={pickTime} />
      </div>

      <div className="when-foot">
        <span className={`when-sum${pastSel || tooLate ? ' past' : ''}`} title={tooLate ? `The deadline is ${whenLabel(max!)}` : undefined}>
          {result ? (tooLate ? `After the deadline (${whenLabel(max!)})` : whenLabel(result.toISOString())) : <span className="muted">Pick a day, or type</span>}
        </span>
        {value && <button type="button" className="btn sm ghost" onClick={() => onSet(null)}>Remove</button>}
        <button type="button" className="btn sm pri when-set" disabled={!result || tooLate} onClick={apply}>Set <span className="mono" style={{ fontSize: 10, opacity: 0.7 }}>↵</span></button>
      </div>
    </div>,
    document.body
  )
}

/** A small "17:30" field for times the chips don't have. */
function TimeInput({ value, onTime }: { value: Date | null; onTime: (h: number, m: number) => void }): ReactNode {
  const [v, setV] = useState(value ? clock(value) : '')
  useEffect(() => setV(value ? clock(value) : ''), [value?.getTime()])
  const commit = (): void => {
    const m = v.trim().match(/^(\d{1,2})(?:[:.]?(\d{2}))?$/)
    if (!m) return
    const h = Number(m[1])
    const min = Number(m[2] ?? 0)
    if (h < 24 && min < 60) onTime(h, min)
  }
  return (
    <input
      className="fld when-time"
      value={v}
      placeholder="hh:mm"
      onChange={(e) => setV(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.stopPropagation()
          e.preventDefault()
          commit()
        }
      }}
    />
  )
}

function defaultTime(kind: WhenKind, day: Date, now: Date): [number, number] {
  const [h, m] = workDefaults()[kind]
  // Today and the usual time has gone: the next whole hour.
  if (dayDiff(day, now) === 0 && now.getHours() * 60 + now.getMinutes() >= h * 60 + m) return [Math.min(23, now.getHours() + 1), 0]
  return [h, m]
}

const weeksFromNow = (d: Date, now: Date): number => Math.floor((dayDiff(d, now) + ((now.getDay() + 6) % 7)) / 7)
