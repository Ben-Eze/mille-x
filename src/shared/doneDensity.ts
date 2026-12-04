// P12.5 · The done graph's numbers: how many tickets got done over the last week / month / year, as a smoothed rate
// ("per day") for all projects together and for each project, plus the day-by-day counts and a comparison with the
// range before. Pure (data in, numbers out), shared by the laptop pane and the phone / iPad apps.
import { dayKey, startOfDay, type CalTicket, type DoneDay } from './calendar'

const DAY = 86_400_000

export type DoneRange = 'week' | 'month' | 'year'
export const DONE_RANGES: readonly DoneRange[] = ['week', 'month', 'year']
/** calendar days a range covers, today included */
export const RANGE_DAYS: Record<DoneRange, number> = { week: 7, month: 30, year: 365 }
/** the smoothing kernel's width (standard deviation, in days): wide enough to read as a curve, narrow enough to keep
 *  the shape of a week / month / year */
export const RANGE_BANDWIDTH: Record<DoneRange, number> = { week: 0.5, month: 1.5, year: 7 }

const addDays = (d: Date, n: number): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)

export interface RangeBounds {
  range: DoneRange
  /** midnight starting the first day */
  from: Date
  /** now: the graph's right edge */
  to: Date
  /** calendar days shown, today included */
  days: number
  /** the range before, of the same length: [prevFrom, from) */
  prevFrom: Date
  /** kernel width, days */
  bandwidth: number
}

/** The last `RANGE_DAYS[range]` calendar days up to now, and the stretch of the same length before them. */
export function rangeBounds(range: DoneRange, now: Date): RangeBounds {
  const days = RANGE_DAYS[range]
  const from = addDays(startOfDay(now), -(days - 1))
  const prevFrom = new Date(from.getTime() - (now.getTime() - from.getTime()))
  return { range, from, to: now, days, prevFrom, bandwidth: RANGE_BANDWIDTH[range] }
}

/** One done ticket: when, and which project ('' = none). */
export interface DoneMark {
  t: number
  slug: string
}

/** Done tickets with a valid done time, in project filter `only` ('' = no project), oldest first. */
export function doneMarks(tickets: CalTicket[], only?: Set<string> | null): DoneMark[] {
  const out: DoneMark[] = []
  for (const tk of tickets) {
    if (tk.status !== 'done' || !tk.done) continue
    const slug = tk.slug ?? ''
    if (only && !only.has(slug)) continue
    const t = Date.parse(tk.done)
    if (Number.isFinite(t)) out.push({ t, slug })
  }
  return out.sort((a, b) => a.t - b.t)
}

/** What got done on each of `days` local days from `from` (per project and in total). */
export function dailyCounts(marks: DoneMark[], from: Date, days: number): DoneDay[] {
  const out: DoneDay[] = []
  const at = new Map<string, DoneDay>()
  for (let i = 0; i < days; i++) {
    const d: DoneDay = { day: dayKey(addDays(from, i)), per: {}, total: 0 }
    out.push(d)
    at.set(d.day, d)
  }
  for (const m of marks) {
    const d = at.get(dayKey(new Date(m.t)))
    if (!d) continue
    d.per[m.slug] = (d.per[m.slug] ?? 0) + 1
    d.total++
  }
  return out
}

/** The standard normal CDF (Abramowitz–Stegun 7.1.26 erf, |error| < 1.5e-7). */
export function normCdf(z: number): number {
  const x = Math.abs(z) / Math.SQRT2
  const t = 1 / (1 + 0.3275911 * x)
  const erf = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x)
  return z >= 0 ? 0.5 * (1 + erf) : 0.5 * (1 - erf)
}

/** the least share of the kernel counted at the edge (½ would be full renormalisation) */
export const EDGE_MASS = 0.65

/**
 * A Gaussian kernel density of `times` (ms, sorted), as a rate per day, at each of `xs`. Integrates to the number of
 * times. Nothing can have been done after `edge` (now), so near it the kernel's missing future half is made up for
 * (renormalised by the share of the kernel before `edge`): today's rate isn't dragged down by tomorrow being empty.
 * Only partly (at most ×1/EDGE_MASS), so one ticket done this morning doesn't read as a sudden spurt.
 */
export function kernelDensity(times: number[], xs: number[], bandwidthDays: number, edge = Infinity): number[] {
  const h = bandwidthDays * DAY
  const reach = 4 * h
  const norm = 1 / (bandwidthDays * Math.sqrt(2 * Math.PI))
  const out: number[] = []
  let lo = 0
  for (const x of xs) {
    while (lo < times.length && times[lo] < x - reach) lo++
    let s = 0
    for (let i = lo; i < times.length && times[i] <= x + reach; i++) {
      const u = (x - times[i]) / h
      s += Math.exp(-0.5 * u * u)
    }
    const mass = edge === Infinity ? 1 : Math.max(EDGE_MASS, normCdf((edge - x) / h))
    out.push((s * norm) / mass)
  }
  return out
}

/** `n` evenly spaced times from `from` to `to` (both included). */
export function samples(from: number, to: number, n: number): number[] {
  const k = Math.max(2, Math.round(n))
  return Array.from({ length: k }, (_, i) => from + ((to - from) * i) / (k - 1))
}

/** A round number at or above `v` for the y axis: 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8 × 10ⁿ (at least 0.5). */
export function niceMax(v: number): number {
  if (!(v > 0.5)) return 0.5
  const p = 10 ** Math.floor(Math.log10(v))
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= v - 1e-9) return m * p
  return 10 * p
}

export interface ProjectSeries {
  /** '' = no project */
  slug: string
  /** done in the range */
  count: number
  /** rate per day at each sample */
  ys: number[]
}

export interface DoneDensity {
  bounds: RangeBounds
  /** sample times (ms), from `bounds.from` to now */
  xs: number[]
  /** the total rate per day at each sample: the sum of the projects' */
  total: number[]
  /** per project, most done first */
  per: ProjectSeries[]
  /** the highest total rate */
  peak: number
  /** done in the range */
  count: number
  /** done in the range before, of the same length */
  prev: number
  /** count − prev */
  delta: number
  /** each day of the range */
  days: DoneDay[]
}

/** Everything the done graph draws, for one range. `n`: how many samples along the curve (about one per 3 px). */
export function doneDensity(tickets: CalTicket[], range: DoneRange, now: Date, opt: { only?: Set<string> | null; n?: number } = {}): DoneDensity {
  const bounds = rangeBounds(range, now)
  const marks = doneMarks(tickets, opt.only)
  const from = bounds.from.getTime()
  const to = now.getTime()
  const xs = samples(from, to, opt.n ?? 200)
  const inRange = marks.filter((m) => m.t >= from && m.t <= to)
  const prev = marks.filter((m) => m.t >= bounds.prevFrom.getTime() && m.t < from).length
  // every project with something done in the range, or whose curve reaches into it from just before
  const reach = 4 * bounds.bandwidth * DAY
  const bySlug = new Map<string, number[]>()
  for (const m of marks) {
    if (m.t < from - reach || m.t > to) continue
    const list = bySlug.get(m.slug)
    if (list) list.push(m.t)
    else bySlug.set(m.slug, [m.t])
  }
  const counts = new Map<string, number>()
  for (const m of inRange) counts.set(m.slug, (counts.get(m.slug) ?? 0) + 1)
  const per: ProjectSeries[] = [...bySlug.entries()]
    .map(([slug, times]) => ({ slug, count: counts.get(slug) ?? 0, ys: kernelDensity(times, xs, bounds.bandwidth, to) }))
    .sort((a, b) => b.count - a.count || a.slug.localeCompare(b.slug))
  const total = xs.map((_, i) => per.reduce((s, p) => s + p.ys[i], 0))
  return {
    bounds,
    xs,
    total,
    per,
    peak: Math.max(0, ...total),
    count: inRange.length,
    prev,
    delta: inRange.length - prev,
    days: dailyCounts(inRange, bounds.from, bounds.days)
  }
}

/** Where to put date ticks along [from, to] so they're at least `minGap` px apart on a `width` px axis: each day,
 *  every 2 days, each Monday, each month's 1st, every 2 / 3 / 6 months. */
export function dateTicks(from: Date, to: Date, width: number, minGap = 56): Date[] {
  const span = to.getTime() - from.getTime()
  if (span <= 0 || width <= 0) return []
  const perDay = (width * DAY) / span
  const out: Date[] = []
  const push = (d: Date): void => {
    if (d.getTime() >= from.getTime() && d.getTime() <= to.getTime()) out.push(d)
  }
  const start = startOfDay(from)
  if (perDay >= minGap || perDay * 2 >= minGap) {
    const step = perDay >= minGap ? 1 : 2
    for (let d = start; d <= to; d = addDays(d, step)) push(d)
  } else if (perDay * 7 >= minGap) {
    let d = start
    while (d.getDay() !== 1) d = addDays(d, 1)
    for (; d <= to; d = addDays(d, 7)) push(d)
  } else {
    const step = [1, 2, 3, 6, 12].find((m) => perDay * 30.4 * m >= minGap) ?? 12
    let d = new Date(from.getFullYear(), from.getMonth() + 1, 1)
    while (d.getMonth() % step !== 0) d = new Date(d.getFullYear(), d.getMonth() + 1, 1)
    for (; d <= to; d = new Date(d.getFullYear(), d.getMonth() + step, 1)) push(d)
  }
  return out
}
