// D1.3 · cleaning the Pencil's samples (shared/penInput.ts) and how strokes are drawn (shared/ink.ts): repeats
// dropped, pixel steps smoothed without lag, the both-ways smoothing pinned to the ends; dashes fitted to the line,
// open arrowheads.
import assert from 'node:assert/strict'
import { PenFilter, settle, type RawSample } from '../src/shared/penInput.ts'
import { arrowHead, centreLine, dashArray, strokeGeometry } from '../src/shared/ink.ts'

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

console.log('ink: all passed')
