// D1.3 · Cleaning the Pencil's samples as they arrive, before they become a stroke. What iPad Safari hands over is
// rough (seen in real strokes): positions in whole CSS pixels, samples handed over twice (a point, the one before it
// with a corrected pressure, the point again: A B A), and pressure flicking between two values (0.08, 0.037, 0.08…).
// Drawn as they come, a slow line zig-zags by a pixel and its edge wobbles; a fast line hides it. So:
//
//  1. samples out of order, or back on a pixel just visited, are dropped (they're repeats, not movement);
//  2. the position is smoothed with a 1€ filter (Casiez, Roussel & Vogel, CHI 2012): strong smoothing when the pen
//     moves slowly (where pixel steps show), almost none when it moves fast (where smoothing would lag);
//  3. the pressure is smoothed over ~20 ms;
//  4. when the pen lifts, the line is drawn on to where it really stopped (the filter lags a pixel or two).
//
// Works in screen pixels (where the noise is), so it is the same at every zoom.

export interface RawSample {
  /** ms (the event's timeStamp) */
  t: number
  x: number
  y: number
  /** 0–1, or undefined when the input has no pressure */
  p?: number
}

export interface PenFilterOptions {
  /** Hz: the smoothing at rest (lower = smoother, laggier when slow) */
  minCutoff: number
  /** how fast the smoothing lets go as the pen speeds up (per px/s) */
  beta: number
  /** Hz: smoothing of the speed estimate */
  dCutoff: number
  /** ms: pressure smoothing */
  pressureTau: number
  /** px: filtered points closer than this to the last one are merged */
  minGap: number
}

// Chosen by feel on the iPad (Dec 2026, with sliders): smoothing kept light, so the line keeps up with the nib at
// every speed. Whole-pixel steps are evened out by the look-ahead's fitted curve and the both-ways smoothing at
// pen-up; the 1€ filter mostly evens out single-sample jumps.
export const PEN_FILTER: PenFilterOptions = { minCutoff: 15, beta: 0.3, dCutoff: 4, pressureTau: 22, minGap: 0.6 }
/** Each pass of the both-ways smoothing is this much lighter than the live one (chosen on the iPad: 1 / 0.65). */
export const SETTLE_K = 1 / 0.65

const alpha = (cutoff: number, dtS: number): number => {
  const tau = 1 / (2 * Math.PI * cutoff)
  return 1 / (1 + tau / dtS)
}

interface State {
  t: number
  x: number
  y: number
  dx: number
  dy: number
  p?: number
}

/** One stroke's filter: push raw samples, get smoothed points (x, y, pressure?) back. */
export class PenFilter {
  private o: PenFilterOptions
  private s: State | null = null
  private recent: RawSample[] = []
  private kept: RawSample[] = []
  private lastRaw: RawSample | null = null
  private lastOut: [number, number, number?] | null = null
  /** the smoothed positions, one per kept sample (to see how the line turns) */
  private trail: RawSample[] = []
  /** samples dropped as repeats (for diagnostics) */
  dropped = 0

  constructor(o: Partial<PenFilterOptions> = {}) {
    this.o = { ...PEN_FILTER, ...o }
  }

  /** Is this sample a repeat (a little out of order, or back on one of the last few pixels)? A big jump back in time
   *  isn't taken as a repeat: it means the times aren't on one clock (then they're not trusted, see step). */
  private repeat(r: RawSample): boolean {
    const last = this.lastRaw
    if (last && r.t < last.t - 0.01 && last.t - r.t < 100) return true
    return this.recent.some((q) => q.x === r.x && q.y === r.y)
  }

  private step(r: RawSample, commit: boolean): State {
    const s = this.s
    if (!s) return { t: r.t, x: r.x, y: r.y, dx: 0, dy: 0, p: r.p }
    // ms since the last sample; untrustworthy times (none, the same, backwards, a jump) count as one Pencil sample
    let dt = r.t - s.t
    if (!(dt > 0.5) || dt > 250) dt = 1000 / 240
    if (dt > 50) dt = 50
    const dtS = dt / 1000
    const ad = alpha(this.o.dCutoff, dtS)
    const dx = ad * ((r.x - s.x) / dtS) + (1 - ad) * s.dx
    const dy = ad * ((r.y - s.y) / dtS) + (1 - ad) * s.dy
    const cutoff = this.o.minCutoff + this.o.beta * Math.hypot(dx, dy)
    const a = alpha(cutoff, dtS)
    const ap = 1 - Math.exp(-dt / this.o.pressureTau)
    // a sample without pressure (when the others have it) keeps the last pressure, rather than thinning the line
    const p = r.p === undefined ? s.p : s.p === undefined ? r.p : s.p + ap * (r.p - s.p)
    const n: State = { t: commit ? (r.t > s.t && r.t - s.t <= 250 ? r.t : s.t + dt) : r.t, x: s.x + a * (r.x - s.x), y: s.y + a * (r.y - s.y), dx, dy, p }
    return n
  }

  private out(n: State): [number, number, number?] {
    return n.p === undefined ? [n.x, n.y] : [n.x, n.y, n.p]
  }

  /** A raw sample in; the smoothed point out, or null (a repeat, or too close to the last point to keep). */
  push(r: RawSample): [number, number, number?] | null {
    if (this.repeat(r)) {
      this.dropped++
      return null
    }
    this.recent.push(r)
    if (this.recent.length > 4) this.recent.shift()
    this.kept.push(r)
    this.lastRaw = r
    this.s = this.step(r, true)
    this.trail.push({ t: this.s.t, x: this.s.x, y: this.s.y })
    if (this.trail.length > 400) this.trail.splice(0, 200)
    const o = this.out(this.s)
    const l = this.lastOut
    if (l && Math.hypot(o[0] - l[0], o[1] - l[1]) < this.o.minGap) {
      // merged: the kept point takes the newer pressure (so the width follows), not a new point
      if (o[2] !== undefined) l[2] = o[2]
      return null
    }
    this.lastOut = o
    return o
  }

  /** One step of the smoothing with no repeat check (a second pass over samples already cleaned). */
  follow(r: RawSample): RawSample {
    this.s = this.step(r, true)
    return { t: r.t, x: this.s.x, y: this.s.y, p: this.s.p }
  }

  /** Where a predicted sample would be drawn (nothing is kept). */
  peek(r: RawSample): [number, number, number?] | null {
    if (!this.s) return null
    return this.out(this.step(r, false))
  }

  /** Every sample kept so far (repeats dropped), raw. */
  get samples(): RawSample[] {
    return this.kept
  }

  /** Where the line is heading: points carrying it on from where it's drawn to where the pen will be `leadMs` after
   *  its last sample (drawn, not kept; see predictAhead). */
  predict(o: Partial<PredictOptions> = {}): [number, number, number?][] {
    if (!this.s || !this.lastOut) return []
    return predictAhead(this.kept, this.trail, [this.lastOut[0], this.lastOut[1]], this.s.p, { ...PREDICT, ...o })
  }

  /** The pen lifted: points that carry the line on to where it stopped (the filter trails a little). */
  finish(): [number, number, number?][] {
    const r = this.lastRaw
    if (!r || !this.s) return []
    const pts: [number, number, number?][] = []
    let t = this.s.t
    for (let i = 0; i < 12; i++) {
      t += 1000 / 240
      this.s = this.step({ ...r, t }, true)
      const o = this.out(this.s)
      const l = this.lastOut
      if (l && Math.hypot(o[0] - l[0], o[1] - l[1]) < this.o.minGap * 0.5) continue
      pts.push(o)
      this.lastOut = o
    }
    const end: [number, number, number?] = r.p === undefined ? [r.x, r.y] : [r.x, r.y, this.s.p]
    const l = this.lastOut
    if (!l || Math.hypot(end[0] - l[0], end[1] - l[1]) > 0.05) pts.push(end)
    return pts
  }
}

export interface PredictOptions {
  /** ms: how far ahead of the last sample to draw (0: no prediction) */
  leadMs: number
  /** px: a curve this wide or wider gets the full lead; tighter curves (small or squiggly writing) get less, in
   *  proportion (0: always the full lead) */
  fullRadius: number
  /** px: never more than this far ahead */
  maxPx: number
  /** ms of the pen's recent movement the curve is fitted to */
  windowMs?: number
  /** ms of movement over which the turning is averaged (how squiggly the writing is) */
  squiggleMs?: number
}

/** How much the line has turned per px over the last `ms` (all turns counted, either way): 1 / the size of the
 *  writing. Measured on the smoothed line between points ≥ 2 px apart, so the whole-pixel steps don't count. */
export function squiggle(kept: RawSample[], ms: number): number {
  const n = kept.length
  if (n < 3 || !(ms > 0)) return 0
  const t1 = kept[n - 1].t
  const pts: [number, number][] = [[kept[n - 1].x, kept[n - 1].y]]
  for (let i = n - 2; i >= 0 && n - 1 - i < 200; i--) {
    const r = kept[i]
    if (r.t > t1 || t1 - r.t > ms) break
    const l = pts[pts.length - 1]
    if (Math.hypot(r.x - l[0], r.y - l[1]) >= 2) pts.push([r.x, r.y])
  }
  if (pts.length < 3) return 0
  let turn = 0
  let len = 0
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = [pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]]
    len += Math.hypot(ax, ay)
    if (i < 2) continue
    const [bx, by] = [pts[i - 1][0] - pts[i - 2][0], pts[i - 1][1] - pts[i - 2][1]]
    turn += Math.abs(Math.atan2(ax * by - ay * bx, ax * bx + ay * by))
  }
  return len > 0 ? turn / len : 0
}

// Tuned on handwriting with 3–60 px loops through a model of iPad Safari's input (events at 60 Hz carrying 4 samples
// each, whole pixels and milliseconds, as in real strokes) and on real strokes: with 30 ms from the last sample to the
// screen, the drawn tip trails the nib about half as far on big curves, and on small writing the predicted bit stays
// within ~0.8 px of where the pen really goes (a full lead strays 2–3 px there: the old jank). Safari's own prediction
// isn't used: it comes for some events and not others (the line's end jumped back and forth), as a straight line.
export const PREDICT: PredictOptions = { leadMs: 25, fullRadius: 40, maxPx: 14, windowMs: 40, squiggleMs: 150 }

/** A curve through the pen's last ~40 ms (a least-squares parabola in time, which steadies the whole-pixel steps): its
 *  position, velocity (px/ms) and acceleration (px/ms²) at the last sample. Null when there's too little to go on. */
export function motion(kept: RawSample[], windowMs = 40): { p: [number, number]; v: [number, number]; a: [number, number] } | null {
  const n0 = kept.length
  if (n0 < 4) return null
  const last = kept[n0 - 1]
  // samples in the window (at least 5); times that go backwards or repeat (another clock) count one Pencil step
  const win: RawSample[] = []
  for (let i = n0 - 1; i >= 0 && (win.length < 5 || last.t - kept[i].t <= windowMs) && win.length < 24; i--) win.push(kept[i])
  win.reverse()
  let ok = true
  for (let i = 1; i < win.length; i++) if (!(win[i].t > win[i - 1].t) || win[i].t - win[i - 1].t > 60) ok = false
  const ts = win.map((r, i) => (ok ? r.t - last.t : (i - (win.length - 1)) * (1000 / 240)))
  if (ts[0] > -8) return null
  // normal equations for x(τ) = c0 + c1 τ + c2 τ² (τ in ms, ≤ 0)
  let s0 = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0
  const bx = [0, 0, 0]
  const by = [0, 0, 0]
  for (let i = 0; i < win.length; i++) {
    const t = ts[i]
    const t2 = t * t
    s0 += 1
    s1 += t
    s2 += t2
    s3 += t2 * t
    s4 += t2 * t2
    bx[0] += win[i].x
    bx[1] += win[i].x * t
    bx[2] += win[i].x * t2
    by[0] += win[i].y
    by[1] += win[i].y * t
    by[2] += win[i].y * t2
  }
  const det = s0 * (s2 * s4 - s3 * s3) - s1 * (s1 * s4 - s3 * s2) + s2 * (s1 * s3 - s2 * s2)
  if (Math.abs(det) < 1e-9) return null
  const solve = (b: number[]): [number, number, number] => {
    const c0 = (b[0] * (s2 * s4 - s3 * s3) - s1 * (b[1] * s4 - s3 * b[2]) + s2 * (b[1] * s3 - s2 * b[2])) / det
    const c1 = (s0 * (b[1] * s4 - s3 * b[2]) - b[0] * (s1 * s4 - s3 * s2) + s2 * (s1 * b[2] - b[1] * s2)) / det
    const c2 = (s0 * (s2 * b[2] - b[1] * s3) - s1 * (s1 * b[2] - b[1] * s2) + b[0] * (s1 * s3 - s2 * s2)) / det
    return [c0, c1, c2]
  }
  const [x0, vx, ax2] = solve(bx)
  const [y0, vy, ay2] = solve(by)
  return { p: [x0, y0], v: [vx, vy], a: [2 * ax2, 2 * ay2] }
}

/** The prediction: from the pen's recent motion, the arc it's on (its turning kept, so a loop is followed round
 *  rather than overshot along a straight line), `leadMs` long, shortened on tight curves (a curve of radius r gets
 *  r / fullRadius of it) and never more than maxPx. Points ~2 px apart, from where the pen is now (the curve's own
 *  position, when it's away from `from`, where the line is drawn to). */
export function predictAhead(kept: RawSample[], trail: RawSample[], from: [number, number], p: number | undefined, o: PredictOptions): [number, number, number?][] {
  if (!(o.leadMs > 0) || !(o.maxPx > 0)) return []
  const m = motion(kept, o.windowMs ?? 40)
  if (!m) return []
  const sp = Math.hypot(m.v[0], m.v[1]) // px/ms
  if (sp < 0.02) return [] // slower than 20 px/s: nearly still, nothing to predict
  const [ux, uy] = [m.v[0] / sp, m.v[1] / sp]
  // the turning (1/radius, signed) and the speeding up along the line
  let k = (m.v[0] * m.a[1] - m.v[1] * m.a[0]) / (sp * sp * sp)
  const at = m.v[0] * m.a[0] + m.v[1] * m.a[1]
  const L = o.leadMs
  let len = Math.max(0, sp * L + 0.5 * (at / sp) * L * L)
  // how tightly the line turns: now (from the curve), or over the last ~150 ms if it has been squiggling (small
  // writing turns one way then the other; between, it's briefly straight, and a full lead there would overshoot)
  const r = 1 / Math.max(Math.abs(k), squiggle(trail, o.squiggleMs ?? 150), 1e-6)
  if (o.fullRadius > 0) len *= Math.min(1, r / o.fullRadius)
  len = Math.min(len, o.maxPx)
  // a turn of more than ~100° in the prediction is a guess too far: keep within it
  if (Math.abs(k) * len > 1.75) k = Math.sign(k) * (1.75 / len)
  if (len < 0.3) return Math.hypot(m.p[0] - from[0], m.p[1] - from[1]) > 0.3 ? [p === undefined ? [m.p[0], m.p[1]] : [m.p[0], m.p[1], p]] : []
  const n = Math.min(6, Math.max(1, Math.ceil(len / 2)))
  const out: [number, number, number?][] = []
  // first, up to where the pen is now (the curve's own position: the drawn line trails it by a pixel or so)
  const [x0, y0] = m.p
  if (Math.hypot(x0 - from[0], y0 - from[1]) > 0.3) out.push(p === undefined ? [x0, y0] : [x0, y0, p])
  for (let i = 1; i <= n; i++) {
    const u = (len * i) / n
    let dx: number
    let dy: number
    if (Math.abs(k * u) < 1e-4) {
      dx = ux * u
      dy = uy * u
    } else {
      // along a circle: heading turns by k·u
      const th = Math.atan2(uy, ux)
      dx = (Math.sin(th + k * u) - Math.sin(th)) / k
      dy = -(Math.cos(th + k * u) - Math.cos(th)) / k
    }
    out.push(p === undefined ? [x0 + dx, y0 + dy] : [x0 + dx, y0 + dy, p])
  }
  return out
}

/** The finished stroke, smoothed both ways (forward, then backward over that), each pass lighter: centred, so it
 *  doesn't lag and cut the corners of quick loops, and a little smoother than what was drawn live (it moves by
 *  ~0.1 px when the pen lifts: nothing you'd see). Starts and ends where the pen did. */
export function settle(samples: RawSample[], o: Partial<PenFilterOptions> = {}, k = SETTLE_K): [number, number, number?][] {
  if (samples.length < 3 || !(k > 0)) return samples.map((r) => (r.p === undefined ? [r.x, r.y] : [r.x, r.y, r.p]))
  const base = { ...PEN_FILTER, ...o }
  const pass = (seq: RawSample[]): RawSample[] => {
    const f = new PenFilter({ ...base, minCutoff: base.minCutoff * k, beta: base.beta * k, minGap: 0 })
    const out: RawSample[] = []
    // repeats were dropped already: every sample is followed
    for (const r of seq) out.push(f.follow(r))
    return out
  }
  const T = samples[samples.length - 1].t
  const fwd = pass(samples)
  const back = pass(fwd.map((r) => ({ ...r, t: T - r.t })).reverse()).reverse()
  const gap = base.minGap
  const out: [number, number, number?][] = []
  const first = samples[0]
  const lastS = samples[samples.length - 1]
  // the ends are pinned where the pen landed and lifted; in between, the centred smoothing
  const all = [{ ...back[0], x: first.x, y: first.y }, ...back.slice(1, -1), { ...back[back.length - 1], x: lastS.x, y: lastS.y }]
  for (const r of all) {
    const q: [number, number, number?] = r.p === undefined ? [r.x, r.y] : [r.x, r.y, r.p]
    const l = out[out.length - 1]
    if (l && Math.hypot(q[0] - l[0], q[1] - l[1]) < gap) {
      if (q[2] !== undefined) l[2] = q[2]
      continue
    }
    out.push(q)
  }
  const e = all[all.length - 1]
  const l = out[out.length - 1]
  if (l[0] !== e.x || l[1] !== e.y) out.push(e.p === undefined ? [e.x, e.y] : [e.x, e.y, e.p])
  return out
}
