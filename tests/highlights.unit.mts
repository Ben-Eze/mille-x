// npm test — highlight rectangles merge into one block per line (P4.2)
import assert from 'node:assert/strict'
import { mergeRects, type Rect } from '../src/renderer/src/panes/reader/highlights.ts'

const near = (a: number, b: number): boolean => Math.abs(a - b) < 1e-9

// One line made of word-sized rects (small gaps, slightly different heights) → one block spanning them all.
const line: Rect[] = [[0.1, 0.2, 0.05, 0.012], [0.155, 0.199, 0.04, 0.014], [0.2, 0.2, 0.08, 0.012]]
const one = mergeRects(line)
assert.equal(one.length, 1)
assert.ok(near(one[0][0], 0.1) && near(one[0][0] + one[0][2], 0.28))
assert.ok(near(one[0][1], 0.199) && near(one[0][1] + one[0][3], 0.213))

// Two lines → two blocks, in reading order.
const two = mergeRects([[0.1, 0.24, 0.3, 0.012], ...line])
assert.equal(two.length, 2)
assert.ok(two[0][1] < two[1][1])

// Same line in two columns (gutter wider than a word gap) → kept apart.
const cols = mergeRects([[0.1, 0.5, 0.35, 0.012], [0.52, 0.5, 0.3, 0.012]])
assert.equal(cols.length, 2)

// Empty rects are dropped.
assert.equal(mergeRects([[0.1, 0.1, 0, 0.01]]).length, 0)

console.log('highlights: all passed')
