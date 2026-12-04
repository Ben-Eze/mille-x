// D1.3 diagnostics · Pencil dropouts: when the Pencil touches a page but no stroke starts (no pointerdown came, or
// iOS cancelled it), send the last few seconds of touch and pointer events to the laptop (ink-samples/, and a line
// in its log). Listens on the window in the capture phase, so it sees every event whatever the reader does with it.
import { headers } from './state'

type Row = [t: number, what: string, info: string]
const rows: Row[] = []
const t0 = performance.now()
const now = (): number => Math.round(performance.now() - t0)
const add = (what: string, info: string): void => {
  rows.push([now(), what, info])
  if (rows.length > 160) rows.splice(0, rows.length - 160)
}
const sent: number[] = []

/** what the reader was doing: a tool in hand (touch-action none), a stroke in progress */
const stage = (): string => {
  const s = document.querySelector<HTMLElement>('.r-stage')
  return s ? `tool=${s.dataset.tool} drawing=${s.dataset.drawing} top=${Math.round(s.scrollTop)}` : 'no stage'
}
const where = (e: Event): string => {
  const el = e.target as Element | null
  return el?.closest?.('.r-page') ? 'page' : el?.closest?.('.r-stage') ? 'stage' : (el?.tagName?.toLowerCase() ?? '?')
}
const kind = (t: Touch): string => ((t as Touch & { touchType?: string }).touchType === 'stylus' ? 'pen' : 'finger')
const touches = (l: TouchList): string => [...l].map((t) => `${kind(t)}#${t.identifier}${t.force ? `@${t.force.toFixed(2)}` : ''}`).join(',')

// a Pencil touch on the reader that hasn't had its pointerdown (on iPad the pointerdown usually comes just BEFORE the
// touchstart, with the same id: both are remembered, and a touch is a dropout only if its id never had one)
let waiting: { id: number; at: number } | null = null
const penDowns: number[] = []

function report(why: string): void {
  // at most one report every 5 s, 12 a session
  const t = now()
  if (sent.length >= 12 || (sent.length && t - sent[sent.length - 1] < 5000)) return
  sent.push(t)
  void fetch('/api/inklog', {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({ kind: 'miss', why, at: t, stage: stage(), ua: navigator.userAgent, rows: rows.slice() })
  }).catch(() => undefined)
}

export function startPenTrace(): void {
  const opts = { capture: true, passive: true }
  addEventListener('touchstart', (e) => {
    add('touchstart', `${where(e)} changed=${touches(e.changedTouches)} all=${touches(e.touches)} late=${Math.round(performance.now() - e.timeStamp)} ${stage()}`)
    const pen = [...e.changedTouches].find((t) => kind(t) === 'pen')
    if (pen && !penDowns.includes(pen.identifier) && (e.target as Element | null)?.closest?.('.r-page')) waiting = { id: pen.identifier, at: now() }
  }, opts)
  addEventListener('touchend', (e) => {
    add('touchend', `changed=${touches(e.changedTouches)} all=${touches(e.touches)}`)
    if (waiting && [...e.changedTouches].some((t) => t.identifier === waiting!.id)) {
      const w = waiting
      waiting = null
      report(`Pencil touched the page for ${now() - w.at} ms but no pointerdown came`)
    }
  }, opts)
  addEventListener('touchcancel', (e) => {
    add('touchcancel', `changed=${touches(e.changedTouches)} all=${touches(e.touches)}`)
    if (waiting && [...e.changedTouches].some((t) => t.identifier === waiting!.id)) {
      waiting = null
      report('iOS cancelled the Pencil touch before any pointerdown')
    }
  }, opts)
  addEventListener('pointerdown', (e) => {
    add('pointerdown', `${e.pointerType}#${e.pointerId} ${where(e)} p=${e.pressure.toFixed(2)} late=${Math.round(performance.now() - e.timeStamp)}`)
    if (e.pointerType === 'pen') {
      if (waiting?.id === e.pointerId) waiting = null
      penDowns.push(e.pointerId)
      if (penDowns.length > 20) penDowns.shift()
    }
  }, opts)
  addEventListener('pointerup', (e) => add('pointerup', `${e.pointerType}#${e.pointerId}`), opts)
  addEventListener('pointercancel', (e) => {
    add('pointercancel', `${e.pointerType}#${e.pointerId} ${stage()}`)
    if (e.pointerType === 'pen') report('iOS cancelled the Pencil stroke (pointercancel)')
  }, opts)
  // what else was going on: the page busy (long tasks), hidden, scrolled
  addEventListener('visibilitychange', () => add('visibility', document.visibilityState), opts)
  let last = performance.now()
  const beat = (): void => {
    const t = performance.now()
    if (t - last > 120) add('stall', `main thread busy ${Math.round(t - last)} ms`)
    last = t
    requestAnimationFrame(beat)
  }
  requestAnimationFrame(beat)
}
