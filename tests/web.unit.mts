import assert from 'node:assert/strict'
import { buildWeb, centreOn, fitView, labelLevel, linkNames, noteLinks, pushApart, urlKey, zoomAt } from '../src/shared/web.ts'
import type { Item, TrailEvent } from '../src/shared/types.ts'

const item = (id: string, type: Item['type'] = 'paper'): Item => ({ id, type, title: id, authors: [], status: 'unread', added: '2026-12-01T00:00:00Z', tags: [] })
type R = { k: string }
const items = [item('a'), item('b'), item('c'), item('v', 'video'), item('w', 'web')]
const idx = {
  refsOf: { a: [{ k: 'b' }, { k: 'c' }, { k: 'x' }], b: [{ k: 'c' }, { k: 'x' }, { k: 'b' }] } as Record<string, R[]>,
  match: (r: R) => (['a', 'b', 'c'].includes(r.k) ? r.k : undefined),
  key: (r: R) => r.k
}
const trails: TrailEvent[] = [{ t: '2026-12-04T10:00:00Z', item: 'b', from: 'a', how: 'cited', why: { ref: '[2]' } }, { t: '2026-12-04T10:05:00Z', item: 'w', from: 'v', how: 'link' }]
const { nodes, edges } = buildWeb({
  items, idx, trails, links: [['c', 'v', 'related']], notes: [{ id: 'note:n', title: 'n', cites: ['a', 'zzz'] }],
  missing: [{ ref: { k: 'x' }, count: 2, citedIn: 'a' }], label: (i) => i.title, missingLabel: (r) => r.k
})
const e = (a: string, b: string): string | undefined => edges.find((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a))?.kind
assert.equal(e('a', 'b'), 'followed', 'a follow beats the reference-list line between the same two')
assert.equal(e('a', 'c'), 'cites')
assert.equal(e('b', 'c'), 'cites')
assert.equal(e('b', 'b'), undefined, 'no self-citation')
assert.equal(e('c', 'v'), 'yours')
assert.equal(e('v', 'w'), undefined, 'a guessed link (no reason) is not drawn')
assert.equal(e('note:n', 'a'), 'note')
assert.equal(e('a', 'missing:0'), 'missing')
assert.equal(e('b', 'missing:0'), 'missing', 'Missing links to every paper that cites it')
assert.deepEqual(nodes.map((n) => n.kind), ['paper', 'paper', 'paper', 'video', 'web', 'note', 'missing'], 'one web, kinds on the nodes, no sections')
assert.equal(nodes.find((n) => n.id === 'c')!.citedBy, 2)

// A link of yours to a note that's gone (renamed, deleted) or to notes while they're filtered out: no edge, since the
// layout stops on an edge to a node it doesn't have (it blanked the window, 6 Dec 2026).
{
  const gone = buildWeb({
    items, idx, trails, links: [['a', 'note:untitled-note.md', 'related'], ['note:n', 'note:old.md', 'related'], ['c', 'v', 'related']], notes: [{ id: 'note:n', title: 'n', cites: [] }],
    missing: [], label: (i) => i.title, missingLabel: (r) => r.k
  })
  const ids = new Set(gone.nodes.map((n) => n.id))
  assert.ok(gone.edges.every((x) => ids.has(x.a) && ids.has(x.b)), 'every edge has both ends in the web')
  assert.ok(gone.edges.some((x) => x.kind === 'yours' && [x.a, x.b].includes('c')), 'links between shown nodes stay')
  const noNotes = buildWeb({ items, idx, trails, links: [['a', 'note:n', 'related']], notes: [], missing: [], label: (i) => i.title, missingLabel: (r) => r.k })
  assert.ok(!noNotes.edges.some((x) => x.a === 'note:n' || x.b === 'note:n'), 'notes filtered out: no edges to them')
}

// Zoom keeps the point under the cursor still
const v = { x: 100, y: 50, k: 1 }
const z = zoomAt(v, 2, 300, 200)
assert.deepEqual([(300 - v.x) / v.k, (200 - v.y) / v.k], [(300 - z.x) / z.k, (200 - z.y) / z.k])
assert.equal(zoomAt(v, 100, 0, 0).k, 3, 'clamped in')
assert.equal(zoomAt(v, 0.001, 0, 0).k, 0.15, 'clamped out')
const f = fitView([{ x: 0, y: 0 }, { x: 1000, y: 500 }], 1000, 600)
assert.ok(f.k > 0.8 && f.k < 0.9)
assert.equal(f.x + 500 * f.k, 500, 'centred')
assert.equal(fitView([{ x: 5, y: 5 }], 800, 600).k, 1, 'one node: not zoomed in absurdly')
assert.deepEqual(centreOn({ x: 10, y: 10 }, 200, 100, 2), { k: 2, x: 80, y: 30 })
assert.deepEqual([labelLevel(1), labelLevel(0.5), labelLevel(0.2)], ['full', 'short', 'icon'])

console.log('web: all passed')

// P5.1 · notes in the web: what they link to (papers, web pages, other notes) and their sub-notes
{
  const l = noteLinks('See @lam2023 and [it](cite:keisler2022#page=4), not me@mail2023.com.\nhttps://www.youtube.com/watch?v=PD1v5PCJs_o, and (https://x.org/a_(b)).\n[[Sparse obs]] [[l96.py]] [[Plan|the plan]] [[Sparse obs]]')
  assert.deepEqual(l.keys, ['lam2023', 'keisler2022'])
  assert.deepEqual(l.urls, ['https://www.youtube.com/watch?v=PD1v5PCJs_o', 'https://x.org/a_(b)'])
  assert.deepEqual(l.titles, ['Sparse obs', 'Plan'])
  assert.equal(urlKey('https://www.Example.org/page/#top'), urlKey('http://example.org/page'))
  assert.notEqual(urlKey('https://youtube.com/watch?v=1'), urlKey('https://youtube.com/watch?v=2'))
  const w = buildWeb({
    items, idx, trails: [], links: [], missing: [], label: (i) => i.title, missingLabel: (r) => r.k,
    notes: [{ id: 'note:plan.md', title: 'Plan', cites: [], links: ['note:other.md'] }, { id: 'note:plan/step.md', title: 'Step', cites: ['w'], parent: 'note:plan.md', links: ['note:plan.md'] }, { id: 'note:other.md', title: 'Other', cites: [] }]
  })
  const k = (a: string, b: string): string | undefined => w.edges.find((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a))?.kind
  assert.equal(k('note:plan.md', 'note:plan/step.md'), 'page', 'a page and its sub-note (beats the link between them)')
  assert.equal(w.edges.find((x) => x.kind === 'page')!.a, 'note:plan.md', 'from the page')
  assert.equal(k('note:plan.md', 'note:other.md'), 'note', 'a note linking another')
  assert.equal(k('note:plan/step.md', 'w'), 'note')
}
console.log('web notes: ok')
// P1.2 · dragging: only nodes too close are pushed, the dragged one (fx) stays, the far one doesn't move
{
  const held = { x: 0, y: 0, w: 100, fx: 0 }
  const near = { x: 20, y: 10, w: 100 } // overlapping: less overlap up/down (30+12-10 = 32) than sideways (112-20 = 92)
  const below = { x: 0, y: 45, w: 100 } // 3 px closer than the gap, straight below
  const far = { x: 400, y: 0, w: 100 }
  const ns = [held, near, below, far]
  pushApart(ns, 30, 12)
  assert.equal((held as { vx?: number }).vx ?? 0, 0, 'the one you hold stays')
  assert.ok((near as { vy?: number }).vy! > 0 && !(near as { vx?: number }).vx, 'pushed the short way (down)')
  assert.ok((below as { vy?: number }).vy! > 0, 'too close below: pushed down')
  assert.equal((far as { vx?: number; vy?: number }).vx, undefined, 'far away: untouched')
  const loose = [{ x: 0, y: 0, w: 100 }, { x: 0, y: 60, w: 100 }]
  pushApart(loose, 30, 12)
  assert.ok(loose.every((n) => (n as { vy?: number }).vy === undefined), 'not too close: left alone')
  console.log('web push apart: ok')
}

// P5.18 · reference cards ([@key] on a line) link too; pages notes link to that aren't in the library are suggestions
{
  assert.deepEqual(noteLinks('[@anonndlined]\nand [@lam2023, p. 4]').keys.sort(), ['anonndlined', 'lam2023'])
  const names = linkNames('see [GraphCast blog](https://deepmind.google/gc) and https://x.org/raw')
  assert.equal(names.get('https://deepmind.google/gc'), 'GraphCast blog')
  assert.equal(names.has('https://x.org/raw'), false)
  const w = buildWeb({
    items, idx, trails: [], links: [], missing: [], label: (i) => i.title, missingLabel: (r) => r.k,
    notes: [{ id: 'note:a.md', title: 'A', cites: [] }],
    linked: [{ url: 'https://deepmind.google/gc', label: 'GraphCast blog', notes: ['note:a.md', 'note:gone.md'] }]
  })
  const n = w.nodes.find((x) => x.url)!
  assert.equal(n.kind, 'missing')
  assert.equal(n.id, `link:${urlKey('https://deepmind.google/gc')}`)
  assert.deepEqual(w.edges.filter((e) => e.b === n.id).map((e) => [e.a, e.kind]), [['note:a.md', 'missing']], 'from the notes shown only')
}
console.log('web linked pages: ok')
