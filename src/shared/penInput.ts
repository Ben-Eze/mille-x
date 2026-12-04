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

// Tuned on synthetic handwriting put through a model of Safari's samples (12–40 px loops, 50–900 px/s): the line
// trails the pen by ~1 px at writing speed (2–3 px when fast, well under the screen's own delay) and stays within
// ~0.2 px of the true path; the turning noise drops ~10×.
export const PEN_FILTER: PenFilterOptions = { minCutoff: 3.5, beta: 0.06, dCutoff: 4, pressureTau: 22, minGap: 0.6 }
/** Each pass of the both-ways smoothing is this much lighter, so the two together smooth about as much as one. */
const SETTLE_K = 1.6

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

/** The finished stroke, smoothed both ways (forward, then backward over that), each pass lighter: centred, so it
 *  doesn't lag and cut the corners of quick loops, and a little smoother than what was drawn live (it moves by
 *  ~0.1 px when the pen lifts: nothing you'd see). Starts and ends where the pen did. */
export function settle(samples: RawSample[], o: Partial<PenFilterOptions> = {}): [number, number, number?][] {
  if (samples.length < 3) return samples.map((r) => (r.p === undefined ? [r.x, r.y] : [r.x, r.y, r.p]))
  const base = { ...PEN_FILTER, ...o }
  const pass = (seq: RawSample[]): RawSample[] => {
    const f = new PenFilter({ ...base, minCutoff: base.minCutoff * SETTLE_K, beta: base.beta * SETTLE_K, minGap: 0 })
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
