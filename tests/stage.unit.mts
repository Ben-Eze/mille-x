// P10.6 · Stage model: fractional beat numbers, cuts, timing.
import assert from 'node:assert/strict'
import { between, cutOrder, nextScene, planned, words } from '../src/renderer/src/panes/outputs/stage/model.ts'

// between: the shortest decimal strictly between two beats
assert.equal(between('2', '3'), '2.5')
assert.equal(between('2', '2.5'), '2.2')
assert.equal(between('2.2', '2.5'), '2.3')
assert.equal(between('2.2', '2.3'), '2.25')
assert.equal(between('2.25', '2.3'), '2.27')
assert.equal(between('1', null), '2')
assert.equal(between('3.7', null), '4')
for (const [a, b] of [['0.1', '0.2'], ['5', '5.01'], ['9.99', '10'], ['1', '1.0001']]) {
  const m = +between(a, b)
  assert.ok(m > +a && m < +b, `between(${a}, ${b}) = ${m}`)
}
// nextScene: a whole number when there's room, else a decimal
assert.equal(nextScene('2', '5'), '3')
assert.equal(nextScene('2.5', '4'), '3')
assert.equal(nextScene('2', '3'), '2.5')
assert.equal(nextScene(null, null), '1')

// cuts keep their own order and ignore beats that no longer exist
const p = { beats: [{ n: '1' }, { n: '1.5' }, { n: '2' }, { n: '3' }], cuts: { Short: ['1', '3', '9'], All: '*' as const } }
assert.deepEqual(cutOrder(p, 'Full'), ['1', '1.5', '2', '3'])
assert.deepEqual(cutOrder(p, 'Short'), ['1', '3'])
assert.deepEqual(cutOrder(p, 'All'), ['1', '1.5', '2', '3'])
assert.deepEqual(cutOrder({ beats: [{ n: '2.50' }], cuts: { X: ['2.5'] } }, 'X'), ['2.50'])

// timing: 150 words a minute, or dur
assert.equal(words('  one two   three '), 3)
assert.equal(planned({ n: '1', say: Array(150).fill('w').join(' ') }), 60)
assert.equal(planned({ n: '1', dur: 7 }), 7)
assert.equal(planned({ n: '1' }), 2.5)
console.log('stage: all passed')
