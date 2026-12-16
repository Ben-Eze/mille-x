// npm test — P10.5 deck editor maths (panes/outputs/deck/model.ts): parsing boxes, align / distribute (P10.5.2),
// snapping with guides and equal gaps (P10.5.3), resizing turned objects, groups (P10.5.1), live image states (P10.5.10).
import assert from 'node:assert/strict'
import {
  align, bounds, distribute, dragAngle, groupRects, liveState, measure, parseBox, resizeRect, rotatedBounds, scaleInto, snapMove, snapResize, snapResizeKeep, ungroupRect, type Rect
} from '../src/renderer/src/panes/outputs/deck/model.ts'

const near = (a: number, b: number, eps = 1e-6): void => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`)
const nearR = (a: Rect, b: Rect, eps = 1e-6): void => (['l', 't', 'w', 'h'] as const).forEach((k) => near(a[k], b[k], eps))

// --- parsing a box's style
{
  assert.deepEqual(parseBox('left:10px; top: 20px;width:30.5px;height:40px;transform:rotate(-12.5deg)'), { r: { l: 10, t: 20, w: 30.5, h: 40 }, rot: -12.5 })
  assert.equal(parseBox('left:10px;top:20px;width:30px').r, null, 'a size missing: measured instead')
}

// --- align and distribute
{
  const rs: Rect[] = [{ l: 100, t: 100, w: 100, h: 50 }, { l: 300, t: 200, w: 50, h: 100 }, { l: 600, t: 50, w: 80, h: 80 }]
  assert.deepEqual(align(rs, 'left').map((r) => r.l), [100, 100, 100])
  assert.deepEqual(align(rs, 'right').map((r) => r.l + r.w), [680, 680, 680])
  assert.deepEqual(align(rs, 'top').map((r) => r.t), [50, 50, 50])
  assert.deepEqual(align(rs, 'middle').map((r) => r.t + r.h / 2), [175, 175, 175])
  // one object: to the slide
  assert.deepEqual(align([rs[0]], 'centre', { l: 0, t: 0, w: 1920, h: 1080 })[0].l, 910)
  const d = distribute(rs, 'h')
  const gaps = [d[1].l - (d[0].l + d[0].w), d[2].l - (d[1].l + d[1].w)]
  near(gaps[0], gaps[1])
  assert.equal(d[0].l, 100, 'the first stays')
  assert.equal(d[2].l, 600, 'the last stays')
  assert.deepEqual(distribute(rs.slice(0, 2), 'h'), rs.slice(0, 2), 'two: nothing to distribute')
  // a turned object aligns by what it covers
  const turned = align([{ l: 100, t: 100, w: 200, h: 100 }], 'left', { l: 0, t: 0, w: 1920, h: 1080 }, [90])[0]
  near(rotatedBounds(turned, 90).l, 0)
}

// --- snapping: lines
{
  const others: Rect[] = [{ l: 500, t: 100, w: 200, h: 100 }]
  const s = snapMove({ l: 503, t: 400, w: 100, h: 100 }, others, 6)
  assert.equal(s.dx, -3, 'left edge onto the other left edge')
  assert.ok(s.guides.some((g) => g.axis === 'x' && g.at === 500 && g.from === 100 && g.to === 500), 'the guide joins the two')
  const c = snapMove({ l: 905, t: 300, w: 100, h: 100 }, [], 6)
  assert.equal(c.dx, 5, "the slide's centre line")
  assert.equal(snapMove({ l: 520, t: 400, w: 100, h: 100 }, others, 6).dx, 0, 'too far: no snap')
}

// --- snapping: equal gaps (Figma)
{
  const A: Rect = { l: 100, t: 100, w: 100, h: 100 }
  const B: Rect = { l: 500, t: 100, w: 100, h: 100 }
  const s = snapMove({ l: 297, t: 120, w: 100, h: 60 }, [A, B], 6)
  assert.equal(s.dx, 3, 'centred between its neighbours: gaps of 100')
  assert.equal(s.gaps.length, 2)
  assert.deepEqual(s.gaps.map((g) => g.b - g.a), [100, 100])
  // the same gap as the neighbour has to its own neighbour
  const C: Rect = { l: 250, t: 100, w: 100, h: 100 } // A → C gap 50
  const t = snapMove({ l: 404, t: 110, w: 100, h: 80 }, [A, C], 6)
  assert.equal(t.dx, -4, 'C → m gap made 50, like A → C')
  // not level with them: no gaps
  assert.equal(snapMove({ l: 297, t: 600, w: 100, h: 60 }, [A, B], 6).gaps.length, 0)
}

// --- snapping a resize: only the moving edges
{
  const r = snapResize({ l: 100, t: 100, w: 397, h: 100 }, 'e', [{ l: 500, t: 400, w: 50, h: 50 }], 6)
  assert.equal(r.r.w, 400)
  assert.equal(r.r.l, 100)
}

// --- a picture's corner (shape kept): the nearer edge snaps, the other follows; the opposite corner stays
{
  const o = [{ l: 500, t: 400, w: 50, h: 50 }]
  const r = snapResizeKeep({ l: 100, t: 100, w: 398, h: 199 }, 'se', o, 6)
  assert.equal(r.r.w, 400) // right edge to the other's left (500)
  assert.equal(r.r.h, 200)
  assert.equal(r.r.l, 100)
  assert.ok(r.guides.some((g) => g.axis === 'x' && g.at === 500))
  const nw = snapResizeKeep({ l: 302, t: 401, w: 198, h: 99 }, 'nw', o, 6)
  assert.equal(nw.r.l + nw.r.w, 500) // the bottom-right corner stays
  assert.equal(Math.round((nw.r.w / nw.r.h) * 100), 200)
}

// --- Alt: distances to another object
{
  const g = measure({ l: 0, t: 0, w: 100, h: 100 }, { l: 150, t: 20, w: 50, h: 50 })
  assert.deepEqual(g.map((x) => [x.axis, x.b - x.a]), [['x', 50], ['y', 20], ['y', 30]])
}

// --- resizing a turned object: the opposite corner stays where it was on the slide
{
  const r0: Rect = { l: 100, t: 100, w: 200, h: 100 }
  const corner = (r: Rect, deg: number): [number, number] => {
    const c = [r.l + r.w / 2, r.t + r.h / 2]
    const a = (deg * Math.PI) / 180
    const [x, y] = [r.l - c[0], r.t - c[1]]
    return [c[0] + x * Math.cos(a) - y * Math.sin(a), c[1] + x * Math.sin(a) + y * Math.cos(a)]
  }
  const before = corner(r0, 30)
  const r = resizeRect(r0, 30, 'se', [40, 25], false)
  const after = corner(r, 30)
  near(before[0], after[0], 1e-9)
  near(before[1], after[1], 1e-9)
  assert.ok(r.w > 200 && r.h > 100)
  // keep the shape on a corner
  const k = resizeRect(r0, 0, 'se', [100, 0], true)
  near(k.w / k.h, 2)
  assert.equal(dragAngle([0, 0], [10, 0]), 90)
  assert.equal(dragAngle([0, 0], [10, -1], 15), 90, 'Shift: 15° steps')
}

// --- several resized as one
{
  nearR(scaleInto({ l: 150, t: 150, w: 50, h: 50 }, { l: 100, t: 100, w: 200, h: 200 }, { l: 100, t: 100, w: 400, h: 200 }), { l: 200, t: 150, w: 100, h: 50 })
}

// --- groups: in and out again
{
  const rs: Rect[] = [{ l: 100, t: 200, w: 100, h: 50 }, { l: 300, t: 100, w: 50, h: 50 }]
  const { group, inner } = groupRects(rs)
  assert.deepEqual(group, { l: 100, t: 100, w: 250, h: 150 })
  assert.deepEqual(inner[0], { l: 0, t: 100, w: 100, h: 50 })
  nearR(ungroupRect(inner[0], 0, group, 0).r, rs[0])
  // the group made twice as wide: children twice as wide, from its left
  nearR(ungroupRect(inner[1], 0, { ...group, w: 500 }, 0, { w: 250, h: 150 }).r, { l: 500, t: 100, w: 100, h: 50 })
  // a turned group: the child turns with it about the group's centre
  const u = ungroupRect({ l: 0, t: 0, w: 10, h: 10 }, 0, { l: 0, t: 0, w: 100, h: 100 }, 180)
  nearR(u.r, { l: 90, t: 90, w: 10, h: 10 }, 1e-9)
  assert.equal(u.rot, 180)
}

// --- live image states
{
  assert.equal(liveState(true, undefined), 'live', 'not checked yet: shown as live (no warning before the answer)')
  assert.equal(liveState(true, false), 'missing')
  assert.equal(liveState(false, false), 'frozen')
}
assert.deepEqual(bounds([]), { l: 0, t: 0, w: 0, h: 0 })

console.log('deck: all passed')
