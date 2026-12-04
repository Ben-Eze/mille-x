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
