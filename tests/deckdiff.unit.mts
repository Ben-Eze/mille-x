// npm test — P10.5.14 comparing deck versions (panes/outputs/deck/history/diff.ts): statuses of slides and objects,
// moves found by order, rows for the side-by-side view, word diffs.
import assert from 'node:assert/strict'
import { describe, diffDeck, diffEl, lcsKept, wordCount, wordDiff, type ElInfo, type SlideInfo } from '../src/renderer/src/panes/outputs/deck/history/diff.ts'

const el = (id: string, o: Partial<ElInfo> = {}): ElInfo => ({ id, kind: 'text', label: id, r: { l: 0, t: 0, w: 100, h: 50 }, rot: 0, look: '', content: 'x', text: 'x', src: '', good: '', ...o })
const sl = (id: string, els: ElInfo[] = [], o: Partial<SlideInfo> = {}): SlideInfo => ({ id, title: id, look: '', notes: '', els, ...o })

// --- moves found by the longest common order
assert.deepEqual([...lcsKept(['a', 'b', 'c', 'd'], ['a', 'c', 'd', 'b'])], ['a', 'c', 'd'])
assert.deepEqual([...lcsKept(['a', 'b'], ['b', 'x', 'a'])].length, 1)

// --- objects
assert.equal(diffEl(el('t'), el('t')).st, 'same')
assert.equal(diffEl(undefined, el('t')).st, 'added')
assert.equal(diffEl(el('t'), undefined).st, 'deleted')
{
  const d = diffEl(el('t'), el('t', { r: { l: 40, t: 0, w: 100, h: 50 } }))
  assert.equal(d.st, 'moved')
  assert.deepEqual(d.what, ['position'])
}
{
  const d = diffEl(el('t'), el('t', { text: 'y', content: 'y', r: { l: 0, t: 0, w: 200, h: 50 } }))
  assert.equal(d.st, 'modified')
  assert.ok(d.moved, 'changed and resized: modified, the move kept')
  assert.equal(describe(d), 'text +1 −1 · resized')
}
assert.equal(diffEl(el('t'), el('t', { look: 'color:red' })).st, 'modified')
assert.equal(diffEl(el('t'), el('t'), true).st, 'moved', 'only its order changed')
// a live image refreshed from its file: updated
{
  const a = el('i', { kind: 'image', text: null, content: '', src: 'code:fig.png', good: 'assets/live/1.png|100' })
  assert.equal(diffEl(a, { ...a, good: 'assets/live/2.png|200' }).st, 'updated')
  assert.equal(diffEl(a, { ...a, src: 'code:other.png', good: '' }).st, 'modified')
}
// an HTML box without text: its HTML compared
assert.equal(diffEl(el('h', { text: null, content: '<b>1</b>' }), el('h', { text: null, content: '<b>2</b>' })).what[0], 'content')

// --- decks
{
  const a = [sl('s1', [el('t1')]), sl('s2', [el('t2')]), sl('s3'), sl('s4')]
  const b = [sl('s1', [el('t1')]), sl('s3'), sl('s2', [el('t2', { text: 'new', content: 'new' })]), sl('s5')]
  const d = diffDeck(a, b)
  assert.deepEqual(d.rows.map((r) => `${r.id}:${r.st}${r.moved ? '+moved' : ''}`), ['s1:same', 's3:same', 's4:deleted', 's2:modified+moved', 's5:added'])
  assert.deepEqual([d.rows[3].ai, d.rows[3].bi], [1, 2])
  assert.deepEqual([d.rows[2].ai, d.rows[2].bi], [3, null])
  assert.equal(d.counts.modified, 1)
  assert.equal(d.counts.deleted, 1)
}
// moved only: status moved; a slide only refreshed: updated; notes count as a change
{
  const img = el('i', { kind: 'image', text: null, content: '', src: 'code:f.png', good: '1' })
  const d = diffDeck([sl('a'), sl('b', [img]), sl('c', [], { notes: 'x' })], [sl('b', [{ ...img, good: '2' }]), sl('a'), sl('c', [], { notes: 'y' })])
  assert.deepEqual(d.rows.map((r) => r.st), ['updated', 'moved', 'modified'])
  assert.deepEqual(d.rows[2].what, ['notes'])
}
// deleted slides keep their place among other deleted ones; a deleted first slide comes first
{
  const d = diffDeck([sl('x'), sl('a'), sl('y'), sl('z'), sl('b')], [sl('a'), sl('b')])
  assert.deepEqual(d.rows.map((r) => r.id), ['x', 'a', 'y', 'z', 'b'])
}
// a deleted object goes where it was among the others
{
  const d = diffDeck([sl('s', [el('a'), el('gone'), el('b')])], [sl('s', [el('a'), el('b'), el('new')])])
  assert.deepEqual(d.rows[0].els.map((e) => `${e.id}:${e.st}`), ['a:same', 'gone:deleted', 'b:same', 'new:added'])
}

// --- words
{
  const p = wordDiff('Error drops 4x with sparse', 'Error drops 3x with sparse obs')
  assert.deepEqual(p.map((x) => [x.op, x.t]), [[0, 'Error drops '], [-1, '4x'], [1, '3x'], [0, ' with sparse'], [1, ' obs']])
  assert.deepEqual(wordCount(p), { add: 2, del: 1 })
  assert.deepEqual(wordDiff('same', 'same'), [{ op: 0, t: 'same' }])
  assert.deepEqual(wordDiff('', 'new text').map((x) => x.op), [1])
  assert.equal(wordDiff('a\nb', 'a\nc').map((x) => x.t).join(''), 'a\nbc')
}
console.log('deckdiff: all passed')
