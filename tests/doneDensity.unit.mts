import assert from 'node:assert/strict'
import type { CalTicket } from '../src/shared/calendar.ts'
import { EDGE_MASS, dailyCounts, dateTicks, doneDensity, doneMarks, kernelDensity, niceMax, normCdf, rangeBounds, samples } from '../src/shared/doneDensity.ts'

// "Now" is Thursday 3 Dec 2026, 10:00 local time.
const now = new Date(2026, 11, 3, 10, 0)
const DAY = 86_400_000
const d = (m: number, day: number, h = 12, y = 2026): Date => new Date(y, m, day, h)
let n = 0
const tk = (slug: string, done: Date | null, status: CalTicket['status'] = 'done'): CalTicket => ({ slug, key: `T-${++n}`, title: 'x', status, done: done?.toISOString() })
const close = (a: number, b: number, eps = 1e-6): void => assert.ok(Math.abs(a - b) <= eps, `${a} ≉ ${b}`)

// ---------------------------------------------------------------- ranges
{
  const w = rangeBounds('week', now)
  assert.equal(w.days, 7)
  assert.equal(w.from.getTime(), d(10, 27, 0).getTime()) // Fri 27 Nov, midnight
  assert.equal(w.to.getTime(), now.getTime())
  // the stretch before is as long as this one (6 days 10 h)
  assert.equal(w.from.getTime() - w.prevFrom.getTime(), now.getTime() - w.from.getTime())
  assert.equal(w.bandwidth, 0.5)
  const m = rangeBounds('month', now)
  assert.equal(m.from.getTime(), d(10, 4, 0).getTime())
  assert.equal(rangeBounds('year', now).from.getTime(), d(11, 4, 0, 2025).getTime())
}

// ---------------------------------------------------------------- marks and days
const tickets: CalTicket[] = [
  tk('a', d(11, 3, 9)),
  tk('a', d(11, 3, 8)),
  tk('b', d(11, 1)),
  tk('', d(11, 2)),
  tk('a', d(10, 21)),
  tk('a', d(10, 25)), // before the week, in the stretch before it
  tk('b', d(10, 24)),
  tk('b', d(10, 10)), // before both weeks
  tk('a', null), // done without a time
  tk('a', d(11, 2), 'doing') // not done
]
{
  const all = doneMarks(tickets)
  assert.equal(all.length, 8)
  assert.ok(all.every((m, i) => i === 0 || all[i - 1].t <= m.t), 'oldest first')
  assert.equal(doneMarks(tickets, new Set(['b'])).length, 3)
  assert.equal(doneMarks(tickets, new Set([''])).length, 1)
  const days = dailyCounts(all, d(10, 27, 0), 7)
  assert.equal(days.length, 7)
  assert.equal(days[0].day, '2026-11-27')
  assert.equal(days[6].day, '2026-12-03')
  assert.deepEqual(days[6].per, { a: 2 })
  assert.equal(days[6].total, 2)
  assert.equal(days.reduce((s, x) => s + x.total, 0), 4)
}

// ---------------------------------------------------------------- the kernel
{
  close(normCdf(0), 0.5)
  close(normCdf(1.96), 0.975, 1e-4)
  close(normCdf(-1), 1 - normCdf(1))
  // a density integrates to the number of things (rate per day × days)
  const t0 = d(5, 15).getTime()
  const times = [t0, t0 + DAY, t0 + 1.3 * DAY]
  const xs = samples(t0 - 10 * DAY, t0 + 12 * DAY, 2201)
  const ys = kernelDensity(times, xs, 1.5)
  const step = (xs[1] - xs[0]) / DAY
  close(ys.reduce((s, y) => s + y * step, 0), 3, 1e-3)
  // its peak for one thing is 1 / (h √2π) per day
  close(kernelDensity([t0], [t0], 0.5)[0], 1 / (0.5 * Math.sqrt(2 * Math.PI)))
  // at the edge (now) the missing future half is made up for
  close(kernelDensity([t0], [t0], 0.5, t0)[0], 1 / EDGE_MASS / (0.5 * Math.sqrt(2 * Math.PI)))
  // …and two days (4 widths) before it, almost not at all
  close(kernelDensity([t0], [t0], 0.5, t0 + 2 * DAY)[0], 1 / (0.5 * Math.sqrt(2 * Math.PI)), 1e-4)
  // far from anything: nothing
  assert.equal(kernelDensity([t0], [t0 + 30 * DAY], 1)[0], 0)
}

// ---------------------------------------------------------------- the graph's numbers
{
  const g = doneDensity(tickets, 'week', now, { n: 120 })
  assert.equal(g.xs.length, 120)
  assert.equal(g.xs[0], g.bounds.from.getTime())
  assert.equal(g.xs[119], now.getTime())
  assert.equal(g.count, 4) // 3 Dec ×2, 1 Dec, 2 Dec
  assert.equal(g.prev, 3) // 21, 24, 25 Nov (from 20 Nov 14:00) (10 Nov is before)
  assert.equal(g.delta, 1)
  // projects, most done first; the total is the sum of the projects
  assert.deepEqual(g.per.map((p) => [p.slug, p.count]), [['a', 2], ['', 1], ['b', 1]])
  for (let i = 0; i < g.xs.length; i++) close(g.total[i], g.per.reduce((s, p) => s + p.ys[i], 0))
  close(g.peak, Math.max(...g.total))
  assert.ok(g.peak > 0)
  assert.equal(g.days.length, 7)
  // a project filter
  const b = doneDensity(tickets, 'week', now, { only: new Set(['b']) })
  assert.equal(b.count, 1)
  assert.equal(b.prev, 1)
  assert.deepEqual(b.per.map((p) => p.slug), ['b'])
  // nothing done: flat
  const none = doneDensity([], 'month', now)
  assert.equal(none.count, 0)
  assert.equal(none.peak, 0)
  assert.ok(none.total.every((y) => y === 0))
  assert.equal(none.days.length, 30)
  // a year
  const y = doneDensity(tickets, 'year', now)
  assert.equal(y.count, 8)
  assert.equal(y.days.length, 365)
}

// ---------------------------------------------------------------- the axis
{
  assert.equal(niceMax(0), 0.5)
  assert.equal(niceMax(0.3), 0.5)
  assert.equal(niceMax(0.9), 1)
  assert.equal(niceMax(1.2), 1.5)
  assert.equal(niceMax(2.2), 2.5)
  assert.equal(niceMax(3.1), 4)
  assert.equal(niceMax(14), 15)
  assert.equal(niceMax(85), 100)
  const w = rangeBounds('week', now)
  // a wide week: a tick each day at midnight
  const wt = dateTicks(w.from, w.to, 1000)
  assert.equal(wt.length, 7)
  assert.ok(wt.every((t) => t.getHours() === 0))
  // a month on a phone: Mondays
  const m = rangeBounds('month', now)
  const mt = dateTicks(m.from, m.to, 320)
  assert.ok(mt.length >= 3 && mt.every((t) => t.getDay() === 1), mt.map(String).join())
  // a year: the 1st of months, spaced out on a phone
  const yr = rangeBounds('year', now)
  const yw = dateTicks(yr.from, yr.to, 1200)
  assert.equal(yw.length, 12)
  assert.ok(yw.every((t) => t.getDate() === 1))
  const yp = dateTicks(yr.from, yr.to, 320)
  assert.ok(yp.length >= 3 && yp.length <= 6, String(yp.length))
  assert.deepEqual(dateTicks(now, now, 500), [])
}

console.log('doneDensity: ok')
