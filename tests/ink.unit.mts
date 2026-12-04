// D1.3 · cleaning the Pencil's samples (shared/penInput.ts) and how strokes are drawn (shared/ink.ts): repeats
// dropped, pixel steps smoothed without lag, the both-ways smoothing pinned to the ends; dashes fitted to the line,
// open arrowheads.
import assert from 'node:assert/strict'
import { PenFilter, settle, squiggle, type RawSample } from '../src/shared/penInput.ts'
import { ARROW_HEAD, arrowArm, arrowHead, centreLine, dashArray, strokeGeometry, trimEnds } from '../src/shared/ink.ts'

// --- repeats: Safari hands over A B A (the sample before, again) and samples out of order
{
  const f = new PenFilter()
  const A: RawSample = { t: 0, x: 100, y: 100, p: 0.08 }
  const B: RawSample = { t: 4, x: 101, y: 101, p: 0.04 }
  assert.ok(f.push(A), 'the first sample is kept')
  f.push(B)
  assert.equal(f.push({ ...A, t: 8 }), null, 'back on a pixel just visited: a repeat')
  assert.equal(f.push({ ...B, t: 2 }), null, 'out of order: dropped')
  assert.equal(f.samples.length, 2)
  assert.equal(f.dropped, 2)
}

// --- times on another clock (a big jump back) aren't taken as repeats, and the line still draws smoothly
{
  const f = new PenFilter()
  f.push({ t: 50_000, x: 0, y: 0, p: 0.05 })
  let kept = 0
  for (let i = 1; i <= 40; i++) if (f.push({ t: i * 4, x: i * 2, y: 0, p: 0.05 })) kept++
  assert.ok(kept >= 35, `samples on another clock still kept (${kept} of 40)`)
  // and a sample without pressure keeps the last pressure (no thin spot)
  const o = f.push({ t: 200, x: 90, y: 0 })
  assert.ok(o && o[2] !== undefined && Math.abs(o[2] - 0.05) < 0.005, 'pressure held')
}

// --- a straight line drawn at 200 px/s in whole pixels with a pixel of zig-zag: the cleaned line is straight
{
  const f = new PenFilter()
  const out: [number, number, number?][] = []
  for (let i = 0; i <= 240; i++) {
    const x = 100 + (200 * i) / 240
    const o = f.push({ t: (i * 1000) / 240, x: Math.round(x), y: 200 + (i % 2), p: i % 2 ? 0.08 : 0.04 })
    if (o) out.push(o)
  }
  const ys = out.slice(10).map((p) => p[1])
  assert.ok(Math.max(...ys) - Math.min(...ys) < 0.6, `zig-zag smoothed (${(Math.max(...ys) - Math.min(...ys)).toFixed(2)} px)`)
  const ps = out.slice(10).map((p) => p[2]!)
  assert.ok(Math.max(...ps) - Math.min(...ps) < 0.02, 'pressure flicker smoothed')
  // the line keeps up with the pen: the last cleaned point is within ~2 px of it
  const last = out[out.length - 1]
  assert.ok(300 - last[0] < 2.5, `little lag (${(300 - last[0]).toFixed(2)} px)`)
  // and the pen lifting carries the line on to where it stopped
  const tail = f.finish()
  const end = tail[tail.length - 1]
  const lastRaw = f.samples[f.samples.length - 1]
  assert.deepEqual([end[0], end[1]], [lastRaw.x, lastRaw.y], 'the line ends where the pen lifted')
}

// --- the both-ways smoothing starts and ends where the pen did, and is close to the live line
{
  const s: RawSample[] = []
  for (let i = 0; i <= 120; i++) {
    const u = (i / 120) * Math.PI
    s.push({ t: (i * 1000) / 240, x: Math.round(100 + 60 * Math.cos(u)), y: Math.round(100 + 60 * Math.sin(u)), p: 0.06 })
  }
  const f = new PenFilter()
  for (const r of s) f.push(r)
  const clean = f.samples
  const st = settle(clean)
  assert.deepEqual(st[0].slice(0, 2), [clean[0].x, clean[0].y], 'starts where the pen landed')
  assert.deepEqual(st[st.length - 1].slice(0, 2), [clean[clean.length - 1].x, clean[clean.length - 1].y], 'ends where it lifted')
  // every point stays on the arc (radius 60) within a pixel
  for (const p of st) assert.ok(Math.abs(Math.hypot(p[0] - 100, p[1] - 100) - 60) < 1, 'follows the arc')
}

// --- dashes fitted to the length: whole dashes at both ends
{
  const w = 2.8
  const d = dashArray(200, w)!.split(' ').map(Number)
  const n = Math.round((200 + d[1]) / (d[0] + d[1]))
  assert.ok(Math.abs(n * d[0] + (n - 1) * d[1] - 200) < 0.05, 'n dashes and n-1 gaps fill the line exactly')
  assert.ok(d[0] + w > 2.5 * w && d[1] - w > 1.5 * w, 'dashes (not dots), with gaps')
  assert.equal(dashArray(8, w), undefined, 'too short for two dashes: solid')
  // pen strokes: the same pattern however long the line gets (drawn dashes don't shift as it grows)
  assert.equal(dashArray(120, w, false), dashArray(400, w, false))
  const g1 = strokeGeometry({ points: [[0.1, 0.1], [0.2, 0.12], [0.3, 0.1]], tool: 'pen', dash: true, v: 2 }, 800, 1040)
  const g2 = strokeGeometry({ points: [[0.1, 0.1], [0.2, 0.12], [0.3, 0.1], [0.4, 0.13], [0.5, 0.1]], tool: 'pen', dash: true, v: 2 }, 800, 1040)
  assert.equal(g1.dash, g2.dash, 'a dashed stroke keeps its dashes as it grows')
  const c = centreLine([[0, 0], [10, 0], [20, 0], [30, 0]])
  assert.ok(Math.abs(c.length - 30) < 0.01, 'the centre line knows its length')
}

// --- open arrowheads: two strokes from the tip, symmetric about the line
{
  const h = arrowHead(0, 0, 100, 0, 2.8)
  const nums = h.match(/-?[\d.]+/g)!.map(Number)
  const [ax, ay, tx, ty, bx, by] = nums
  assert.deepEqual([tx, ty], [100, 0], 'the tip is the end')
  assert.ok(ax < 100 && bx < 100 && Math.abs(ay + by) < 0.01, 'arms go back either side')
  assert.ok(!h.includes('Z'), 'open (not a filled triangle)')
  const g = strokeGeometry({ points: [[0.1, 0.1], [0.5, 0.1]], tool: 'pen', shape: 'line', arrow: 'both', dash: true }, 800, 1040)
  assert.ok(g.dash && g.line?.includes('L400'), 'a dashed straight arrow runs to the tip')
  assert.equal((g.head?.match(/M/g) ?? []).length, 2)
}

// --- cleaned strokes (v: 2) end exactly where the pen is, even while drawing (no trailing)
{
  const pts: [number, number, number][] = []
  for (let i = 0; i <= 60; i++) pts.push([0.1 + i * 0.005, 0.2, 0.06])
  const live = strokeGeometry({ points: pts, tool: 'pen', v: 2 }, 800, 1040, true)
  const xs = live.fill!.match(/-?[\d.]+/g)!.map(Number).filter((_, i) => i % 2 === 0)
  assert.ok(Math.max(...xs) >= 0.4 * 800, `the live line reaches the pen (${Math.max(...xs).toFixed(1)} of 320)`)
}

// --- look-ahead: Safari's rhythm (events at 60 Hz, 4 samples each, whole px and ms) on a line and on a small circle
{
  const feed = (pos: (t: number) => [number, number], ms: number): PenFilter => {
    const f = new PenFilter()
    for (let t = 0; t <= ms; t += 1000 / 240) {
      const [x, y] = pos(t)
      f.push({ t: Math.round(t), x: Math.round(x), y: Math.round(y), p: 0.07 })
    }
    return f
  }
  // a straight line at 300 px/s: the look-ahead runs on along it, about lead × speed, capped
  const line = feed((t) => [100 + 0.3 * t, 200], 300)
  const a = line.predict({ leadMs: 25, fullRadius: 40, maxPx: 14 })
  const tip = a[a.length - 1]
  const end = 100 + 0.3 * 300
  assert.ok(tip[0] > end + 4 && tip[0] <= end + 14.5 && Math.abs(tip[1] - 200) < 0.8, `ahead on the line (${tip[0].toFixed(1)}, ${tip[1].toFixed(1)})`)
  assert.equal(line.predict({ leadMs: 0, fullRadius: 40, maxPx: 14 }).length, 0, 'lead 0: none')
  assert.ok(squiggle(line.samples, 150) < 0.02, `a straight line hardly turns (${squiggle(line.samples, 150).toFixed(3)})`)
  // a small circle (radius 5 px, as small handwriting) at 120 px/s: little look-ahead, and it stays on the circle
  const R = 5
  const w = 0.12 / R
  const circ = feed((t) => [300 + R * Math.cos(w * t), 300 + R * Math.sin(w * t)], 400)
  const b = circ.predict({ leadMs: 25, fullRadius: 40, maxPx: 14 })
  const last = circ.samples[circ.samples.length - 1]
  const reach = b.length ? Math.hypot(b[b.length - 1][0] - last.x, b[b.length - 1][1] - last.y) : 0
  assert.ok(reach < 2.5, `small writing: a short look-ahead (${reach.toFixed(2)} px)`)
  for (const q of b) assert.ok(Math.abs(Math.hypot(q[0] - 300, q[1] - 300) - R) < 1.2, 'it follows the curve')
  // the same circle with fullRadius 0 (always the full lead): it would reach further
  const full = circ.predict({ leadMs: 25, fullRadius: 0, maxPx: 14 })
  assert.ok(Math.hypot(full[full.length - 1][0] - last.x, full[full.length - 1][1] - last.y) > reach + 0.5, 'tight curves shorten it')
}

// --- arrowheads' length: a stroke's own, else 40% of the first heads'; graph edges keep theirs
{
  const arm = (d: string): number => {
    const [ax, ay, tx, ty] = d.match(/-?[\d.]+/g)!.map(Number)
    return Math.hypot(tx - ax, ty - ay)
  }
  const full = arm(arrowHead(0, 0, 100, 0, 2.8))
  assert.ok(Math.abs(full - (3.4 * 2.8 + 6)) < 0.05, 'scale 1: the first heads')
  const def = strokeGeometry({ points: [[0.1, 0.1], [0.5, 0.1]], tool: 'pen', shape: 'line', arrow: 'end' }, 800, 1040)
  assert.ok(Math.abs(arm(def.head!) - ARROW_HEAD * full) < 0.05, `default ${Math.round(ARROW_HEAD * 100)}%`)
  const own = strokeGeometry({ points: [[0.1, 0.1], [0.5, 0.1]], tool: 'pen', shape: 'line', arrow: 'end', head: 0.7 }, 800, 1040)
  assert.ok(Math.abs(arm(own.head!) - 0.7 * full) < 0.05, "a stroke's own length")
  assert.ok(arrowArm(2.8, 0.05) >= 1.6 * 2.8 - 1e-9, 'never shorter than 1.6 widths')
}

// --- smoothing when lifted can be off
{
  const s: RawSample[] = [0, 1, 2, 3, 4].map((i) => ({ t: i * 4, x: i, y: i % 2, p: 0.05 }))
  assert.deepEqual(settle(s, {}, 0).map((p) => [p[0], p[1]]), s.map((r) => [r.x, r.y]), 'k 0: the samples as they are')
}

// --- the end of a line on a small curve is the line, full width, to its tip (perfect-freehand's 3-unit end trim
// once made it a pinched straight bridge with a dot on the end)
{
  const r = 4
  const pts: [number, number, number][] = []
  for (let i = 0; i <= 40; i++) {
    const a = (4.2 * i) / 40
    pts.push([(400 + r * Math.cos(a)) / 800, (400 + r * Math.sin(a)) / 1040, 0.06])
  }
  for (const live of [true, false]) {
    const g = strokeGeometry({ points: pts, tool: 'pen', v: 2 }, 800, 1040, live)
    const nums = g.fill!.match(/-?[\d.]+/g)!.map(Number)
    const half = g.width / 2
    let lo = Infinity
    let hi = 0
    for (let i = 0; i < nums.length; i += 2) {
      const d = Math.hypot(nums[i] - 400, nums[i + 1] - 400)
      lo = Math.min(lo, d)
      hi = Math.max(hi, d)
    }
    assert.ok(lo > r - half * 1.1 - 0.12 && hi < r + half * 1.1 + 0.12, `${live ? 'live' : 'saved'}: the outline follows the curve to its tip (${lo.toFixed(2)}-${hi.toFixed(2)} around ${r})`)
  }
}

// --- a wobble back at either end (the pen landing or lifting) is dropped, not drawn as a dot
{
  const line: [number, number, number][] = Array.from({ length: 10 }, (_, i) => [10 + i, 20, 0.5])
  const hooked: [number, number, number][] = [[10.6, 20.2, 0.5], ...line, [18.6, 20.2, 0.5]]
  const t = trimEnds(hooked, 2.8)
  assert.deepEqual([t[0], t[t.length - 1]], [line[0], line[line.length - 1]], 'both hooks trimmed')
  const zig: [number, number, number][] = [[0, 0, 0.5], [5, 0, 0.5], [0, 0.5, 0.5], [5, 1, 0.5]]
  assert.equal(trimEnds(zig, 2.8).length, 4, 'a long turn back is drawing, not a wobble')
}

console.log('ink: all passed')
