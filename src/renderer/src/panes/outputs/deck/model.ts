// P10.5 · the deck editor's maths, kept free of the DOM so it can be unit tested (tests/deck.unit.mts): rectangles,
// align and distribute (P10.5.2), snapping with guides and equal gaps (P10.5.3, as Figma does it), rotation and
// resizing in a rotated frame (P10.5.1).

export const W = 1920
export const H = 1080

export interface Rect {
  l: number
  t: number
  w: number
  h: number
}
export type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'
export const HANDLES: Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']

export const right = (r: Rect): number => r.l + r.w
export const bottom = (r: Rect): number => r.t + r.h
export const cx = (r: Rect): number => r.l + r.w / 2
export const cy = (r: Rect): number => r.t + r.h / 2
export const round = (r: Rect): Rect => ({ l: Math.round(r.l), t: Math.round(r.t), w: Math.round(r.w), h: Math.round(r.h) })

/** The smallest rectangle around them all. */
export function bounds(rs: Rect[]): Rect {
  if (!rs.length) return { l: 0, t: 0, w: 0, h: 0 }
  const l = Math.min(...rs.map((r) => r.l))
  const t = Math.min(...rs.map((r) => r.t))
  return { l, t, w: Math.max(...rs.map(right)) - l, h: Math.max(...rs.map(bottom)) - t }
}

export const intersects = (a: Rect, b: Rect): boolean => a.l < right(b) && right(a) > b.l && a.t < bottom(b) && bottom(a) > b.t

/** "left:10px;top:20px;width:30px;height:40px;transform:rotate(15deg)" → the rect and angle (null if a size is missing). */
export function parseBox(style: string): { r: Rect | null; rot: number } {
  const px = (k: string): number | null => {
    const m = new RegExp(`(?:^|;)\\s*${k}\\s*:\\s*(-?[\\d.]+)px`, 'i').exec(style)
    return m ? Number(m[1]) : null
  }
  const [l, t, w, h] = ['left', 'top', 'width', 'height'].map(px)
  return { r: l !== null && t !== null && w !== null && h !== null ? { l, t, w, h } : null, rot: rotOf(style) }
}
export function rotOf(style: string): number {
  const m = /rotate\(\s*(-?[\d.]+)deg\s*\)/i.exec(style)
  return m ? Number(m[1]) : 0
}

// ------------------------------------------------------------------------------------------------ rotation

const rad = (d: number): number => (d * Math.PI) / 180
export function rotatePoint(x: number, y: number, ox: number, oy: number, deg: number): [number, number] {
  const c = Math.cos(rad(deg))
  const s = Math.sin(rad(deg))
  const dx = x - ox
  const dy = y - oy
  return [ox + dx * c - dy * s, oy + dx * s + dy * c]
}

/** What a rectangle turned about its centre covers (axis-aligned). */
export function rotatedBounds(r: Rect, deg: number): Rect {
  if (!deg || deg % 360 === 0) return r
  const ox = cx(r)
  const oy = cy(r)
  const pts = [
    [r.l, r.t],
    [right(r), r.t],
    [right(r), bottom(r)],
    [r.l, bottom(r)]
  ].map(([x, y]) => rotatePoint(x, y, ox, oy, deg))
  const xs = pts.map((p) => p[0])
  const ys = pts.map((p) => p[1])
  const l = Math.min(...xs)
  const t = Math.min(...ys)
  return { l, t, w: Math.max(...xs) - l, h: Math.max(...ys) - t }
}

/** The angle of a rotate-handle drag: from the centre to the pointer, 0 = handle straight above. Shift: steps of 15°. */
export function dragAngle(centre: [number, number], p: [number, number], step = 0): number {
  let a = (Math.atan2(p[1] - centre[1], p[0] - centre[0]) * 180) / Math.PI + 90
  if (step) a = Math.round(a / step) * step
  a = ((a % 360) + 360) % 360
  return a > 180 ? a - 360 : a
}

/** Resize with a handle, in the object's own (possibly turned) frame: `d` is the pointer's move on the slide. The side
 *  or corner opposite the handle stays where it is on the slide. `keep`: keep the shape (corner handles). */
export function resizeRect(r0: Rect, deg: number, handle: Handle, d: [number, number], keep: boolean, min = 10): Rect {
  const [lx, ly] = rotatePoint(d[0], d[1], 0, 0, -deg)
  const r = { ...r0 }
  if (handle.includes('e')) r.w = Math.max(min, r0.w + lx)
  if (handle.includes('w')) r.w = Math.max(min, r0.w - lx)
  if (handle.includes('s')) r.h = Math.max(min, r0.h + ly)
  if (handle.includes('n')) r.h = Math.max(min, r0.h - ly)
  if (keep && handle.length === 2) {
    const k = r0.w / r0.h
    if (r.w / r.h > k) r.h = r.w / k
    else r.w = r.h * k
  }
  if (handle.includes('w')) r.l = r0.l + r0.w - r.w
  if (handle.includes('n')) r.t = r0.t + r0.h - r.h
  if (!deg) return r
  // The fixed point (opposite the handle), where it was on the slide before and where it is now: move by the difference
  const fx = handle.includes('w') ? 1 : handle.includes('e') ? 0 : 0.5
  const fy = handle.includes('n') ? 1 : handle.includes('s') ? 0 : 0.5
  const before = rotatePoint(r0.l + fx * r0.w, r0.t + fy * r0.h, cx(r0), cy(r0), deg)
  const after = rotatePoint(r.l + fx * r.w, r.t + fy * r.h, cx(r), cy(r), deg)
  return { ...r, l: r.l + before[0] - after[0], t: r.t + before[1] - after[1] }
}

/** Several objects resized as one: each scaled from the box around them all. */
export function scaleInto(r: Rect, from: Rect, to: Rect): Rect {
  const kx = from.w ? to.w / from.w : 1
  const ky = from.h ? to.h / from.h : 1
  return { l: to.l + (r.l - from.l) * kx, t: to.t + (r.t - from.t) * ky, w: r.w * kx, h: r.h * ky }
}

// ------------------------------------------------------------------------------------------------ align, distribute

export type AlignKind = 'left' | 'centre' | 'right' | 'top' | 'middle' | 'bottom'

/** Align to the box around them all, or to `to` (the slide, when one object is selected). Works on what each covers
 *  (turned ones included), so they line up as they look; the result is the rects to set. */
export function align(rs: Rect[], kind: AlignKind, to?: Rect, rots: number[] = []): Rect[] {
  const vis = rs.map((r, i) => rotatedBounds(r, rots[i] ?? 0))
  const b = to ?? bounds(vis)
  return rs.map((r, i) => {
    const v = vis[i]
    let dx = 0
    let dy = 0
    if (kind === 'left') dx = b.l - v.l
    if (kind === 'centre') dx = cx(b) - cx(v)
    if (kind === 'right') dx = right(b) - right(v)
    if (kind === 'top') dy = b.t - v.t
    if (kind === 'middle') dy = cy(b) - cy(v)
    if (kind === 'bottom') dy = bottom(b) - bottom(v)
    return { ...r, l: r.l + dx, t: r.t + dy }
  })
}

/** Equal gaps between them along one axis; the first and last (by position) stay put. Fewer than three: unchanged. */
export function distribute(rs: Rect[], axis: 'h' | 'v', rots: number[] = []): Rect[] {
  if (rs.length < 3) return rs
  const vis = rs.map((r, i) => rotatedBounds(r, rots[i] ?? 0))
  const pos = (v: Rect): number => (axis === 'h' ? v.l : v.t)
  const size = (v: Rect): number => (axis === 'h' ? v.w : v.h)
  const order = vis.map((_, i) => i).sort((a, b) => pos(vis[a]) - pos(vis[b]))
  const first = vis[order[0]]
  const last = vis[order[order.length - 1]]
  const span = pos(last) + size(last) - pos(first)
  const total = order.reduce((s, i) => s + size(vis[i]), 0)
  const gap = (span - total) / (order.length - 1)
  const out = rs.map((r) => ({ ...r }))
  let at = pos(first)
  for (const i of order) {
    const d = at - pos(vis[i])
    if (axis === 'h') out[i].l += d
    else out[i].t += d
    at += size(vis[i]) + gap
  }
  return out
}

// ------------------------------------------------------------------------------------------------ snapping (P10.5.3)

/** A guide line: x = at (axis x) from y = from to y = to, or y = at (axis y). */
export interface Guide {
  axis: 'x' | 'y'
  at: number
  from: number
  to: number
}
/** A measured gap, drawn along `axis` from a to b at the cross position `at` (Figma's red gap marks). */
export interface Gap {
  axis: 'x' | 'y'
  a: number
  b: number
  at: number
}
export interface Snapped {
  dx: number
  dy: number
  guides: Guide[]
  gaps: Gap[]
}

const overlapsY = (a: Rect, b: Rect): boolean => a.t < bottom(b) && bottom(a) > b.t
const overlapsX = (a: Rect, b: Rect): boolean => a.l < right(b) && right(a) > b.l

interface Cand {
  d: number
  gaps?: Gap[]
}

/** Equal-gap candidates along x for `m` among `others` (those beside it, level with it): centred between its two
 *  neighbours, or the same gap as the neighbour has to its own neighbour (on either side). */
function gapCands(m: Rect, others: Rect[], axis: 'x' | 'y'): Cand[] {
  const lo = (r: Rect): number => (axis === 'x' ? r.l : r.t)
  const hi = (r: Rect): number => (axis === 'x' ? right(r) : bottom(r))
  const size = (r: Rect): number => (axis === 'x' ? r.w : r.h)
  const level = (a: Rect, b: Rect): boolean => (axis === 'x' ? overlapsY(a, b) : overlapsX(a, b))
  const cross = (rs: Rect[]): number => {
    // where to draw the gap marks: the middle of what they share across
    const a = Math.max(...rs.map((r) => (axis === 'x' ? r.t : r.l)))
    const b = Math.min(...rs.map((r) => (axis === 'x' ? bottom(r) : right(r))))
    return a <= b ? (a + b) / 2 : (axis === 'x' ? cy(rs[0]) : cx(rs[0]))
  }
  const row = others.filter((o) => level(o, m))
  const before = row.filter((o) => hi(o) <= lo(m) + size(m) / 2).sort((a, b) => hi(b) - hi(a))
  const after = row.filter((o) => lo(o) >= hi(m) - size(m) / 2).sort((a, b) => lo(a) - lo(b))
  const A = before[0]
  const B = after[0]
  const out: Cand[] = []
  if (A && B && lo(B) - hi(A) > size(m)) {
    const at = (hi(A) + lo(B) - size(m)) / 2
    const g = at - hi(A)
    const c = cross([A, m, B])
    out.push({ d: at - lo(m), gaps: [{ axis, a: hi(A), b: hi(A) + g, at: c }, { axis, a: at + size(m), b: lo(B), at: c }] })
  }
  if (A) {
    const A2 = others.filter((o) => o !== A && level(o, A) && hi(o) <= lo(A)).sort((a, b) => hi(b) - hi(a))[0]
    if (A2) {
      const g = lo(A) - hi(A2)
      const at = hi(A) + g
      out.push({ d: at - lo(m), gaps: [{ axis, a: hi(A2), b: lo(A), at: cross([A2, A]) }, { axis, a: hi(A), b: at, at: cross([A, m]) }] })
    }
  }
  if (B) {
    const B2 = others.filter((o) => o !== B && level(o, B) && lo(o) >= hi(B)).sort((a, b) => lo(a) - lo(b))[0]
    if (B2) {
      const g = lo(B2) - hi(B)
      const at = lo(B) - g - size(m)
      out.push({ d: at - lo(m), gaps: [{ axis, a: at + size(m), b: lo(B), at: cross([m, B]) }, { axis, a: hi(B), b: lo(B2), at: cross([B, B2]) }] })
    }
  }
  return out
}

/** Where the lines are: others' edges and centres, the slide's edges and centre. */
function lines(others: Rect[], axis: 'x' | 'y', slide: Rect): { at: number; r: Rect | null }[] {
  const out: { at: number; r: Rect | null }[] = []
  for (const o of others) {
    if (axis === 'x') out.push({ at: o.l, r: o }, { at: cx(o), r: o }, { at: right(o), r: o })
    else out.push({ at: o.t, r: o }, { at: cy(o), r: o }, { at: bottom(o), r: o })
  }
  if (axis === 'x') out.push({ at: slide.l, r: null }, { at: cx(slide), r: null }, { at: right(slide), r: null })
  else out.push({ at: slide.t, r: null }, { at: cy(slide), r: null }, { at: bottom(slide), r: null })
  return out
}

function best(cands: Cand[], tol: number): Cand | null {
  let b: Cand | null = null
  for (const c of cands) if (Math.abs(c.d) <= tol && (!b || Math.abs(c.d) < Math.abs(b.d) - 0.01 || (Math.abs(c.d - b.d) < 0.01 && !c.gaps))) b = c
  return b
}

/** Guides drawn for `m` where it is now: every line one of its edges or its centre is on (within half a pixel). */
function guidesAt(m: Rect, others: Rect[], slide: Rect): Guide[] {
  const out: Guide[] = []
  for (const axis of ['x', 'y'] as const) {
    const mine = axis === 'x' ? [m.l, cx(m), right(m)] : [m.t, cy(m), bottom(m)]
    for (const ln of lines(others, axis, slide)) {
      if (!mine.some((v) => Math.abs(v - ln.at) < 0.5)) continue
      const span = ln.r ? [m, ln.r] : [m, slide]
      const from = Math.min(...span.map((r) => (axis === 'x' ? r.t : r.l)))
      const to = Math.max(...span.map((r) => (axis === 'x' ? bottom(r) : right(r))))
      const same = out.find((g) => g.axis === axis && Math.abs(g.at - ln.at) < 0.5)
      if (same) {
        same.from = Math.min(same.from, from)
        same.to = Math.max(same.to, to)
      } else out.push({ axis, at: ln.at, from, to })
    }
  }
  return out
}

/** Snap a move: `m` is where the selection would be (what it covers), `others` the rest of the slide. Each axis
 *  snaps on its own to the nearest line or equal gap within `tol` (slide px). */
export function snapMove(m: Rect, others: Rect[], tol: number, slide: Rect = { l: 0, t: 0, w: W, h: H }): Snapped {
  const pick = (axis: 'x' | 'y'): Cand | null => {
    const mine = axis === 'x' ? [m.l, cx(m), right(m)] : [m.t, cy(m), bottom(m)]
    const cands: Cand[] = []
    for (const ln of lines(others, axis, slide)) for (const v of mine) cands.push({ d: ln.at - v })
    return best([...cands, ...gapCands(m, others, axis)], tol)
  }
  const bx = pick('x')
  const by = pick('y')
  const dx = bx?.d ?? 0
  const dy = by?.d ?? 0
  const at = { ...m, l: m.l + dx, t: m.t + dy }
  return { dx, dy, guides: guidesAt(at, others, slide), gaps: [...(bx?.gaps ?? []), ...(by?.gaps ?? [])].map((g) => ({ ...g })) }
}

/** Snap a resize: only the edges the handle moves are snapped (to lines; gaps aren't used for sizes). */
export function snapResize(r: Rect, handle: Handle, others: Rect[], tol: number, slide: Rect = { l: 0, t: 0, w: W, h: H }): { r: Rect; guides: Guide[] } {
  const out = { ...r }
  const near = (v: number, axis: 'x' | 'y'): number | null => {
    let b: number | null = null
    for (const ln of lines(others, axis, slide)) if (Math.abs(ln.at - v) <= tol && (b === null || Math.abs(ln.at - v) < Math.abs(b - v))) b = ln.at
    return b
  }
  if (handle.includes('e')) {
    const s = near(right(r), 'x')
    if (s !== null) out.w = s - r.l
  }
  if (handle.includes('w')) {
    const s = near(r.l, 'x')
    if (s !== null) {
      out.w = right(r) - s
      out.l = s
    }
  }
  if (handle.includes('s')) {
    const s = near(bottom(r), 'y')
    if (s !== null) out.h = s - r.t
  }
  if (handle.includes('n')) {
    const s = near(r.t, 'y')
    if (s !== null) {
      out.h = bottom(r) - s
      out.t = s
    }
  }
  return { r: out, guides: guidesAt(out, others, slide) }
}

/** A corner dragged with the shape kept (a picture, a group; Shift otherwise): the moving edge nearest a line of
 *  another object or the slide snaps to it, and the other side follows, so the shape stays. */
export function snapResizeKeep(r: Rect, handle: Handle, others: Rect[], tol: number, slide: Rect = { l: 0, t: 0, w: W, h: H }): { r: Rect; guides: Guide[] } {
  if (handle.length !== 2 || !r.h) return snapResize(r, handle, others, tol, slide)
  const k = r.w / r.h
  const near = (v: number, axis: 'x' | 'y'): number | null => {
    let b: number | null = null
    for (const ln of lines(others, axis, slide)) if (Math.abs(ln.at - v) <= tol && (b === null || Math.abs(ln.at - v) < Math.abs(b - v))) b = ln.at
    return b
  }
  const east = handle.includes('e')
  const south = handle.includes('s')
  const xe = east ? right(r) : r.l
  const ye = south ? bottom(r) : r.t
  const sx = near(xe, 'x')
  const sy = near(ye, 'y')
  if (sx === null && sy === null) return { r, guides: guidesAt(r, others, slide) }
  let w = r.w
  let h = r.h
  if (sx !== null && (sy === null || Math.abs(sx - xe) <= Math.abs(sy - ye))) {
    w = Math.max(10, east ? sx - r.l : right(r) - sx)
    h = w / k
  } else if (sy !== null) {
    h = Math.max(10, south ? sy - r.t : bottom(r) - sy)
    w = h * k
  }
  const out = { l: east ? r.l : right(r) - w, t: south ? r.t : bottom(r) - h, w, h }
  return { r: out, guides: guidesAt(out, others, slide) }
}

/** Figma's Alt: the distances from `a` to `b` (each side that has a gap; centre lines when one is inside the other). */
export function measure(a: Rect, b: Rect): Gap[] {
  const out: Gap[] = []
  const midY = (Math.max(a.t, b.t) + Math.min(bottom(a), bottom(b))) / 2
  const midX = (Math.max(a.l, b.l) + Math.min(right(a), right(b))) / 2
  const yAt = overlapsY(a, b) ? midY : cy(a)
  const xAt = overlapsX(a, b) ? midX : cx(a)
  if (right(a) <= b.l) out.push({ axis: 'x', a: right(a), b: b.l, at: yAt })
  else if (right(b) <= a.l) out.push({ axis: 'x', a: right(b), b: a.l, at: yAt })
  else {
    // overlapping across: the distances between the matching edges
    if (Math.abs(a.l - b.l) > 0.5) out.push({ axis: 'x', a: Math.min(a.l, b.l), b: Math.max(a.l, b.l), at: yAt })
    if (Math.abs(right(a) - right(b)) > 0.5) out.push({ axis: 'x', a: Math.min(right(a), right(b)), b: Math.max(right(a), right(b)), at: yAt })
  }
  if (bottom(a) <= b.t) out.push({ axis: 'y', a: bottom(a), b: b.t, at: xAt })
  else if (bottom(b) <= a.t) out.push({ axis: 'y', a: bottom(b), b: a.t, at: xAt })
  else {
    if (Math.abs(a.t - b.t) > 0.5) out.push({ axis: 'y', a: Math.min(a.t, b.t), b: Math.max(a.t, b.t), at: xAt })
    if (Math.abs(bottom(a) - bottom(b)) > 0.5) out.push({ axis: 'y', a: Math.min(bottom(a), bottom(b)), b: Math.max(bottom(a), bottom(b)), at: xAt })
  }
  return out
}

// ------------------------------------------------------------------------------------------------ groups

/** Children's rects inside a group (relative to it) from their rects on the slide, and the group's rect. */
export function groupRects(rs: Rect[], rots: number[] = []): { group: Rect; inner: Rect[] } {
  const g = round(bounds(rs.map((r, i) => rotatedBounds(r, rots[i] ?? 0))))
  return { group: g, inner: rs.map((r) => ({ ...r, l: r.l - g.l, t: r.t - g.t })) }
}

/** Back on the slide from inside a group (which may be turned and resized from what its children fill). */
export function ungroupRect(inner: Rect, innerRot: number, group: Rect, groupRot: number, natural?: { w: number; h: number }): { r: Rect; rot: number } {
  const kx = natural?.w ? group.w / natural.w : 1
  const ky = natural?.h ? group.h / natural.h : 1
  const r = { l: group.l + inner.l * kx, t: group.t + inner.t * ky, w: inner.w * kx, h: inner.h * ky }
  if (!groupRot) return { r, rot: innerRot }
  const [x, y] = rotatePoint(cx(r), cy(r), cx(group), cy(group), groupRot)
  return { r: { ...r, l: x - r.w / 2, t: y - r.h / 2 }, rot: innerRot + groupRot }
}

// ------------------------------------------------------------------------------------------------ live images (P10.5.10)

export type LiveState = 'live' | 'missing' | 'frozen'
/** live: the file is there (or not checked yet); missing: checked and gone; frozen: no link. */
export const liveState = (linked: boolean, exists: boolean | undefined): LiveState => (!linked ? 'frozen' : exists === false ? 'missing' : 'live')
