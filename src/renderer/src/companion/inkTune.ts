// D1.3 · The feel of the pen, tunable on the iPad while it's being tuned (temporary): look-ahead, the smoothing of
// the Pencil's samples, how the line is drawn. The values live on this iPad; the panel can send them to the laptop
// (ink-samples, beside the raw strokes) so the chosen ones can become the defaults.
import { INK_LOOK } from '@shared/ink'
import { PEN_FILTER, PREDICT, SETTLE_K, type PenFilterOptions, type PredictOptions } from '@shared/penInput'

export interface InkTune {
  leadMs: number
  fullRadius: number
  maxPx: number
  minCutoff: number
  beta: number
  pressureTau: number
  /** smoothing when the pen lifts: 0 off; the both-ways passes are 1 / this lighter than the live one */
  settle: number
  thinning: number
  streamline: number
  smoothing: number
}

const round = (v: number, d: number): number => Math.round(v * 10 ** d) / 10 ** d
export const TUNE_DEFAULT: InkTune = {
  leadMs: PREDICT.leadMs,
  fullRadius: PREDICT.fullRadius,
  maxPx: PREDICT.maxPx,
  minCutoff: PEN_FILTER.minCutoff,
  beta: PEN_FILTER.beta,
  pressureTau: PEN_FILTER.pressureTau,
  settle: round(1 / SETTLE_K, 2),
  thinning: INK_LOOK.thinning,
  streamline: INK_LOOK.streamline,
  smoothing: INK_LOOK.smoothing
}

export interface TuneSlider {
  key: keyof InkTune
  label: string
  hint: string
  min: number
  max: number
  step: number
  /** decimals shown */
  d: number
  unit?: string
}
export const TUNE_GROUPS: { title: string; sliders: TuneSlider[] }[] = [
  {
    title: 'Look-ahead (drawing where the nib is going)',
    sliders: [
      { key: 'leadMs', label: 'Look ahead', hint: '0 = off', min: 0, max: 45, step: 1, d: 0, unit: 'ms' },
      { key: 'fullRadius', label: 'Full look-ahead on curves wider than', hint: 'tighter curves (small, squiggly writing) look ahead less; 0 = always full', min: 0, max: 150, step: 1, d: 0, unit: 'px' },
      { key: 'maxPx', label: 'At most', hint: 'never further ahead than this', min: 0, max: 40, step: 0.5, d: 1, unit: 'px' }
    ]
  },
  {
    title: 'Smoothing the Pencil',
    sliders: [
      { key: 'minCutoff', label: 'Steadiness when slow', hint: 'lower = steadier, a little more lag', min: 0.5, max: 15, step: 0.1, d: 1, unit: 'Hz' },
      { key: 'beta', label: 'Let go when fast', hint: 'higher = less lag on quick strokes, less smoothing', min: 0, max: 0.3, step: 0.005, d: 3 },
      { key: 'pressureTau', label: 'Pressure smoothing', hint: 'evens out the width', min: 0, max: 80, step: 1, d: 0, unit: 'ms' },
      { key: 'settle', label: 'Smoothing when lifted', hint: '0 = off; the finished stroke is smoothed both ways', min: 0, max: 2, step: 0.05, d: 2 }
    ]
  },
  {
    title: 'The line',
    sliders: [
      { key: 'thinning', label: 'Pressure → width', hint: '0 = even width', min: 0, max: 0.9, step: 0.01, d: 2 },
      { key: 'streamline', label: 'Outline trailing', hint: 'smooths the outline, lags behind the nib', min: 0, max: 0.8, step: 0.01, d: 2 },
      { key: 'smoothing', label: 'Outline smoothing', hint: 'rounder outline, less detail', min: 0, max: 1, step: 0.01, d: 2 }
    ]
  }
]

/** The values in use (read by the pen's event handlers; set through setTune). */
export const tune: InkTune = { ...TUNE_DEFAULT }

export function setTune(t: InkTune): void {
  Object.assign(tune, t)
  INK_LOOK.thinning = t.thinning
  INK_LOOK.streamline = t.streamline
  INK_LOOK.smoothing = t.smoothing
}

export const filterOptions = (): Partial<PenFilterOptions> => ({ minCutoff: tune.minCutoff, beta: tune.beta, pressureTau: tune.pressureTau })
export const predictOptions = (): Partial<PredictOptions> => ({ leadMs: tune.leadMs, fullRadius: tune.fullRadius, maxPx: tune.maxPx })
export const settleK = (): number => (tune.settle > 0 ? 1 / tune.settle : 0)

/** A value as shown: rounded to the slider's decimals, with its unit. */
export const shown = (s: TuneSlider, v: number): string => `${v.toFixed(s.d)}${s.unit ? ` ${s.unit}` : ''}`

/** Only what differs from the defaults, as one short line (to read out, or send). */
export function tuneLine(t: InkTune): string {
  const all = TUNE_GROUPS.flatMap((g) => g.sliders)
  const diff = all.filter((s) => Math.abs(t[s.key] - TUNE_DEFAULT[s.key]) > 1e-9)
  return diff.length ? diff.map((s) => `${s.key} ${t[s.key].toFixed(s.d)}`).join(', ') : 'all defaults'
}
