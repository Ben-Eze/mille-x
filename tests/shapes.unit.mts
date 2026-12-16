// npm test — P10.5.7–8 shapes and connectors (panes/outputs/deck/shapes.ts): drawings, anchors, routing, boxes.
import assert from 'node:assert/strict'
import {
  anchorPt, endPt, fmtEnd, pinOf, connBox, connPad, connSvg, dashArray, fmtPts, mapPts, nearestAnchor, parseEnd, parsePts, route, shapeD, shapeSvg
} from '../src/renderer/src/panes/outputs/deck/shapes.ts'

const near = (a: number, b: number, eps = 1e-6): void => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`)

// --- shapes: drawn at the box's size, the stroke kept inside
assert.equal(shapeD('rect', 100, 50, 4), 'M2 2H98V48H2Z')
assert.match(shapeD('ellipse', 100, 50, 0), /^M0 25A50 25 0 1 0 100 25/)
assert.equal(shapeD('tri', 100, 80, 2), 'M50 1L99 79L1 79Z')
assert.ok(shapeD('round', 200, 100, 4).includes('A19.6 19.6'), 'rounded corners: a fifth of the short side')
assert.ok(shapeD('callout', 200, 100, 4).includes('L36 98'), 'the callout tail reaches the bottom')
const svg = shapeSvg('rect', 100, 50, 4, 'dash')
assert.ok(svg.startsWith('<svg class="mx-shape" viewBox="0 0 100 50"'))
assert.ok(svg.includes('stroke-dasharray="12 8"') && svg.includes('var(--fill, none)') && svg.endsWith('</path></svg>'))
assert.equal(dashArray('', 4), '')
assert.equal(dashArray('dot', 3), '0 6')

// --- anchors: corners and edge middles, turned with the box
{
  const r = { l: 0, t: 0, w: 100, h: 50 }
  assert.deepEqual(anchorPt(r, 0, 'e'), { p: [100, 25], d: [1, 0] })
  assert.deepEqual(anchorPt(r, 0, 'nw').p, [0, 0])
  const turned = anchorPt(r, 90, 'e')
  near(turned.p[0], 50)
  near(turned.p[1], 75)
  near(turned.d[1], 1)
  assert.equal(nearestAnchor(r, 0, [98, 30]).a, 'e')
  assert.equal(nearestAnchor(r, 0, [52, 60]).a, 's')
}

// --- routing: straight, and elbows leaving each end the way its anchor faces
assert.deepEqual(route([0, 0], [100, 50], 'straight'), [[0, 0], [100, 50]])
assert.deepEqual(route([0, 0], [100, 50], 'elbow', [1, 0], [-1, 0]), [[0, 0], [50, 0], [50, 50], [100, 50]])
assert.deepEqual(route([0, 0], [100, 50], 'elbow', [0, 1], [0, -1]), [[0, 0], [0, 25], [100, 25], [100, 50]])
assert.deepEqual(route([0, 0], [100, 50], 'elbow', [1, 0], [0, -1]), [[0, 0], [100, 0], [100, 50]])
assert.deepEqual(route([0, 0], [100, 50], 'elbow', [0, 1], [1, 0]), [[0, 0], [0, 50], [100, 50]])
// free ends: the longer way first; level ends: no zero-length legs
assert.deepEqual(route([0, 0], [100, 20], 'elbow'), [[0, 0], [50, 0], [50, 20], [100, 20]])
assert.deepEqual(route([0, 10], [100, 10], 'elbow'), [[0, 10], [100, 10]])

// --- a connector's box and drawing
{
  const pts: [number, number][] = [[100, 100], [300, 100]]
  const pad = connPad(6)
  const b = connBox(pts, 6)
  assert.deepEqual(b, { l: 100 - pad, t: 100 - pad, w: 200 + 2 * pad, h: 2 * pad })
  const s = connSvg(pts, b, 6, 'end', '')
  assert.equal((s.match(/<polygon/g) ?? []).length, 1, 'one head')
  assert.ok(s.includes('class="mx-hit"'), 'a wide invisible line to click')
  assert.equal((connSvg(pts, b, 6, 'both', 'dot').match(/<polygon/g) ?? []).length, 2)
  assert.equal((connSvg(pts, b, 6, 'none', '').match(/<polygon/g) ?? []).length, 0)
  // moved: the ends go with the box; scaled: they keep their place in it
  const moved = mapPts(pts, b, { ...b, l: b.l + 40, t: b.t - 10 }, pad)
  assert.deepEqual(moved, [[140, 90], [340, 90]])
  const wider = mapPts(pts, b, { ...b, w: b.w + 200 }, pad)
  assert.deepEqual(wider, [[100, 100], [500, 100]])
}

// --- the attributes
assert.deepEqual(parsePts('10,20 30.5,40'), [[10, 20], [30.5, 40]])
assert.equal(parsePts('10,20'), null)
assert.equal(parsePts('a,b c,d'), null)
assert.equal(fmtPts([[10.4, 20.6], [1, 2]]), '10,21 1,2')
assert.deepEqual(parseEnd('b12:ne'), { id: 'b12', a: 'ne' })
assert.deepEqual(parseEnd('g1:x:w'), { id: 'g1:x', a: 'w' })
assert.equal(parseEnd('b12:middle'), null)

// --- pinned ends (anywhere on an object, kept as fractions of its box)
assert.deepEqual(parseEnd('b12:@0.25,0.75'), { id: 'b12', a: [0.25, 0.75] })
assert.equal(fmtEnd('b12', [0.25, 0.75]), 'b12:@0.25,0.75')
assert.equal(fmtEnd('b12', 'n'), 'b12:n')
{
  const r = { l: 100, t: 100, w: 200, h: 100 }
  assert.deepEqual(pinOf(r, 0, [150, 175]), [0.25, 0.75])
  assert.deepEqual(pinOf(r, 0, [0, 500]), [0, 1], 'clamped to the box')
  const e = endPt(r, 0, [0.25, 0.75])
  assert.deepEqual(e.p, [150, 175])
  assert.deepEqual(e.d, [0, 1], 'leaves by the nearest edge (bottom)')
  // turned 90°: the pin turns with the object, and back again
  const t = endPt(r, 90, [0.25, 0.75])
  const back = pinOf(r, 90, t.p)
  assert.ok(Math.abs(back[0] - 0.25) < 1e-3 && Math.abs(back[1] - 0.75) < 1e-3, `round trip ${back}`)
  assert.ok(Math.abs(t.p[0] - 175) < 1e-6 && Math.abs(t.p[1] - 100) < 1e-6, `turned ${t.p}`)
  // the object grows: the pin keeps its place on it
  assert.deepEqual(endPt({ l: 100, t: 100, w: 400, h: 200 }, 0, [0.25, 0.75]).p, [200, 250])
  // an anchor still works through endPt
  assert.deepEqual(endPt(r, 0, 'e').p, anchorPt(r, 0, 'e').p)
}

console.log('shapes: all passed')
