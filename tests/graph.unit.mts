// D1.3 · graph mode, the lasso and inserted pages (shared/graph.ts), and the Pencil's pressure curve (shared/ink.ts)
import assert from 'node:assert/strict'
import type { AnnObject, InkStroke } from '../src/shared/types.ts'
import { bounds, duplicated, edgeAt, edgeEnds, insertKey, inside, lassoSelect, moved, nodeAt, pageOrder, rectPoly, tidy, type Edge, type Node } from '../src/shared/graph.ts'
import { prepare, pressureCurve, strokeGeometry } from '../src/shared/ink.ts'

const node = (id: string, x: number, y: number, r = 0.02): Node => ({ id, kind: 'node', page: 1, x, y, r, colour: '#000' })
const edge = (id: string, from: string, to: string): Edge => ({ id, kind: 'edge', page: 1, from, to, colour: '#000' })
const stroke = (id: string, pts: [number, number][]): InkStroke => ({ id, page: 1, tool: 'pen', colour: '#000', points: pts, created: '', device: 'ipad' })
const A = 1.3

// hit-testing
const ns = [node('a', 0.2, 0.2), node('b', 0.6, 0.2), node('c', 0.4, 0.6)]
const es = [edge('ab', 'a', 'b'), edge('bc', 'b', 'c')]
assert.equal(nodeAt(ns, [0.205, 0.2], A)?.id, 'a')
assert.equal(nodeAt(ns, [0.9, 0.9], A), null)
assert.equal(edgeAt(es, ns, [0.4, 0.2], A)?.id, 'ab')
const ends = edgeEnds(ns[0], ns[1], 800, 1040)!
assert.ok(Math.abs(ends[0] - (0.2 * 800 + 0.02 * 800)) < 1e-6, 'edge starts at the node border')

// lasso: rectangle around a and b catches them and their edge, not c or bc
const poly = rectPoly([0.1, 0.1], [0.7, 0.3])
assert.ok(inside([0.2, 0.2], poly) && !inside([0.4, 0.6], poly))
const st = [stroke('in', [[0.2, 0.15], [0.3, 0.16], [0.35, 0.17]]), stroke('out', [[0.8, 0.8], [0.9, 0.9]])]
const sel = lassoSelect(poly, st, [...ns, ...es])
assert.deepEqual(sel.strokes, ['in'])
assert.deepEqual(sel.objects.sort(), ['a', 'ab', 'b'])
assert.ok(bounds(sel, st, [...ns, ...es]))
// whole vs touch: a stroke half in the loop is caught only by touch; one crossing it with no point inside, too
const half = [stroke('half', [[0.5, 0.2], [0.65, 0.2], [0.8, 0.2], [0.9, 0.2]]), stroke('across', [[0.4, 0.05], [0.4, 0.5]])]
assert.deepEqual(lassoSelect(poly, half, []).strokes, [])
assert.deepEqual(lassoSelect(poly, half, [], 'touch').strokes.sort(), ['across', 'half'])
// touch: an edge reaching into the loop comes along (bc from b), and c only if the loop reaches it
assert.deepEqual(lassoSelect(poly, [], [...ns, ...es], 'touch').objects.sort(), ['a', 'ab', 'b', 'bc'])

// moving: nodes move, edges follow by id (they aren't moved themselves)
const m = moved(sel, st, [...ns, ...es], 0.1, 0)
assert.equal(m.objects.find((o) => o.id === 'a')!.kind === 'node' && (m.objects.find((o) => o.id === 'a') as Node).x, 0.30000000000000004)
assert.ok(!m.objects.some((o) => o.kind === 'edge'))
assert.ok(Math.abs(m.strokes[0].points[0][0] - 0.3) < 1e-9)

// duplicating: new ids, the copied edge joins the copied nodes
const d = duplicated(sel, st, [...ns, ...es], 0.05, 0.05, 2)
const dn = d.objects.filter((o): o is Node => o.kind === 'node')
const de = d.objects.find((o): o is Edge => o.kind === 'edge')!
assert.equal(dn.length, 2)
assert.ok(dn.every((n) => n.page === 2 && n.id !== 'a' && n.id !== 'b'))
assert.ok(dn.some((n) => n.id === de.from) && dn.some((n) => n.id === de.to), 'copied edge uses the copied nodes')

// tidy: same nodes and connections, one size, inside the original area, overlaps pushed apart
const messy: Node[] = [node('p', 0.3, 0.3, 0.01), node('q', 0.31, 0.3, 0.03), node('r', 0.5, 0.45, 0.02), node('s', 0.32, 0.31, 0.02)]
const t = tidy(messy, [edge('pq', 'p', 'q'), edge('qr', 'q', 'r'), edge('rs', 'r', 's')], A)
assert.deepEqual(t.map((n) => n.id), ['p', 'q', 'r', 's'])
assert.ok(new Set(t.map((n) => n.r)).size === 1, 'one node size')
const minGap = Math.min(...t.flatMap((a, i) => t.slice(i + 1).map((b) => Math.hypot(a.x - b.x, (a.y - b.y) * A))))
assert.ok(minGap > 0.025, `nodes pushed apart (closest ${minGap.toFixed(3)})`)
assert.ok(t.every((n) => n.x >= 0.29 && n.x <= 0.51), 'stays where it was drawn')

// inserted pages: keys between neighbours, reading order
assert.equal(insertKey(3, [1, 2, 3, 4, 5]), 3.5)
assert.equal(insertKey(3, [1, 2, 3, 3.5, 4]), 3.25)
assert.equal(insertKey(5, [1, 2, 3, 4, 5]), 5.5)
const ins = { id: 'x', kind: 'page', page: 3.5, paper: 'grid', aspect: 1.4 } as Extract<AnnObject, { kind: 'page' }>
assert.deepEqual(pageOrder(4, [ins]).map((p) => p.key), [1, 2, 3, 3.5, 4])

// the Pencil: light writing is a normal line; near-duplicate points dropped
assert.ok(pressureCurve(0.05) > 0.5 && pressureCurve(0.05) < 0.6)
assert.equal(pressureCurve(0.5), 1)
const dense = Array.from({ length: 200 }, (_, i) => [0.1 + i * 0.00005, 0.1, 0.04] as [number, number, number])
const prep = prepare(dense, 800, 1040)
assert.ok(prep.pts.length < 30 && prep.pressure, `dense Pencil points thinned (${prep.pts.length})`)
assert.ok(strokeGeometry({ points: [[0.1, 0.1], [0.5, 0.5]], tool: 'pen', shape: 'arrow' }, 800, 1040).head, 'arrows have a head')
assert.ok(strokeGeometry({ points: dense, tool: 'pen', dash: true }, 800, 1040).line, 'dashed strokes are a stroked line')
console.log('graph: all passed')

// clusters and size stops (D1.6)
{
  const { cluster, sizeStop, GRAPH_SIZES } = await import('../src/shared/graph.ts')
  const es2 = [edge('1', 'a', 'b'), edge('2', 'b', 'c'), edge('3', 'x', 'y')]
  assert.deepEqual([...cluster('a', es2)].sort(), ['a', 'b', 'c'])
  assert.deepEqual([...cluster('y', es2)].sort(), ['x', 'y'])
  assert.deepEqual([...cluster('lonely', es2)], ['lonely'])
  assert.equal(sizeStop(GRAPH_SIZES[3].r), 3)
  const g = strokeGeometry({ points: [[0.1, 0.1], [0.2, 0.15], [0.3, 0.1]], tool: 'pen', arrow: 'both' }, 800, 1040)
  assert.equal((g.head?.match(/M/g) ?? []).length, 2, 'two arrowheads')
  console.log('graph clusters: all passed')
}

// D1.3 Transform: scale, turn, mirror a selection
{
  const { scaleAbout, turnAbout, transformed, snap45, growth, IDENTITY } = await import('../src/shared/graph.ts')
  const s = stroke('s', [[0.2, 0.2], [0.4, 0.2]])
  const n = node('n', 0.3, 0.3, 0.01)
  const sel = { strokes: ['s'], objects: ['n'] }
  const near = (a: number, b: number): boolean => Math.abs(a - b) < 1e-4
  // twice the size about (0.2, 0.2·A): thickness along when asked
  const big = transformed(sel, [s], [n], scaleAbout(2, 2, 0.2, 0.2 * A), A, true)
  assert.ok(near(big.strokes[0].points[1][0], 0.6) && near(big.strokes[0].points[1][1], 0.2), 'the far end moves twice as far')
  assert.equal(big.strokes[0].width, 2, 'thicker with it')
  assert.ok(near((big.objects[0] as Node).r, 0.02))
  const thin = transformed(sel, [s], [n], scaleAbout(2, 2, 0.2, 0.2 * A), A, false)
  assert.equal(thin.strokes[0].width, undefined, 'thickness kept')
  // a quarter turn about the stroke's start: (0.4, 0.2) → straight down, the same length on the page
  const t = transformed(sel, [s], [n], turnAbout(Math.PI / 2, 0.2, 0.2 * A), A, true)
  const [x, y] = t.strokes[0].points[1]
  assert.ok(near(x, 0.2) && near((y - 0.2) * A, 0.2), 'turned a true quarter, page aspect allowed for')
  assert.equal(t.strokes[0].width, undefined, 'a turn changes no thickness')
  // mirrored left-right about x = 0.3
  const m = transformed(sel, [s], [n], scaleAbout(-1, 1, 0.3, 0), A, true)
  assert.ok(near(m.strokes[0].points[0][0], 0.4) && near(m.strokes[0].points[1][0], 0.2), 'mirrored')
  assert.equal(growth(scaleAbout(-1, 1, 0, 0)), 1)
  assert.equal(growth(IDENTITY), 1)
  // 45° snapping, only when close
  assert.ok(near(snap45((47 * Math.PI) / 180), Math.PI / 4))
  assert.ok(near(snap45((60 * Math.PI) / 180), (60 * Math.PI) / 180))
  console.log('graph transform: all passed')
}

// D1.3 inserted pages: before / after, strips that split a PDF page
{
  const { pageLayout, newPageKey } = await import('../src/shared/graph.ts')
  type P = Extract<AnnObject, { kind: 'page' }>
  const pg = (page: number, cut?: number): P => ({ id: `p${page}`, kind: 'page', page, paper: 'lined', aspect: cut === undefined ? 1.3 : 0.2, ...(cut === undefined ? {} : { cut }) })
  const keys = (ins: P[]): number[] => [1, 2, 3, ...ins.map((p) => p.page)]
  let ins: P[] = []
  // a page after 2, then a strip into page 2 at 40%: the strip comes before that page in the keys
  ins.push(pg(newPageKey('after', 2, ins, keys(ins))))
  ins.push(pg(newPageKey('split', 2, ins, keys(ins), 0.4), 0.4))
  // a second strip, higher up on page 2: keyed before the first
  ins.push(pg(newPageKey('split', 2, ins, keys(ins), 0.15), 0.15))
  const lay = pageLayout(3, ins).map((x) => (x.clip ? `2[${x.clip.join('-')}]` : x.inserted ? (x.inserted.cut !== undefined ? `strip${x.inserted.cut}` : 'ins') : String(x.key)))
  assert.deepEqual(lay, ['1', '2[0-0.15]', 'strip0.15', '2[0.15-0.4]', 'strip0.4', '2[0.4-1]', 'ins', '3'], 'strips sit inside page 2, in order; the inserted page after it')
  // after page 2 means after its strips (not between its pieces)
  const after = newPageKey('after', 2, ins, keys(ins))
  assert.ok(after > Math.max(...ins.filter((p) => p.cut !== undefined).map((p) => p.page)) && after < 3)
  // before page 1, and before page 3 (after everything inserted after 2)
  assert.ok(newPageKey('before', 1, ins, keys(ins)) < 1)
  const b3 = newPageKey('before', 3, ins, keys(ins))
  assert.ok(b3 > Math.max(...ins.map((p) => p.page)) && b3 < 3)
  console.log('graph pages: all passed')
}
