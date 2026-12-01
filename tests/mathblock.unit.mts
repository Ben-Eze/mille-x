// npm test — $$ maths blocks in notes (P5.2 preview, P10 export)
import assert from 'node:assert/strict'
import { mathError, readMathBlock } from '../src/shared/mathBlock.ts'

// The note that broke the preview: opening and closing $$ on their own lines, inside/after list items.
const note = [
  '- say we have two events A, B, the probability that A _and_ B happen is given as',
  '',
  '$$',
  'P(A, B) = P(A | B) P(B) = P(B | A) P(A)',
  '$$',
  '',
  '- dividing by $P(B)$ we get',
  '',
  '$$',
  'P(A|B) = \\frac{P(B | A) P(A)} {P(B)}',
  '$$'
]
const a = readMathBlock(note, 2)!
assert.deepEqual(a, { tex: 'P(A, B) = P(A | B) P(B) = P(B | A) P(A)', end: 4 })
const b = readMathBlock(note, 8)!
assert.deepEqual(b, { tex: 'P(A|B) = \\frac{P(B | A) P(A)} {P(B)}', end: 10 })

// One line, and closing on the last content line.
assert.deepEqual(readMathBlock(['$$ x^2 $$'], 0), { tex: 'x^2', end: 0 })
assert.deepEqual(readMathBlock(['  $$ a = b', 'c = d $$', 'after'], 0), { tex: 'a = b\nc = d', end: 1 })

// Never closed → null (the preview shows a short message instead of eating the rest of the note).
assert.equal(readMathBlock(['$$', 'x^2', '', 'more text'], 0), null)

assert.equal(mathError(new Error('KaTeX parse error: Undefined control sequence: \\fracc at position 3: x \\fracc{1}')), 'Undefined control sequence: \\fracc')

console.log('mathblock: all passed')
