// npm test — highlight rectangles merge into smooth blocks, one per line (P4.2)
import assert from 'node:assert/strict'
import { mergeRects, type Rect } from '../src/renderer/src/panes/reader/highlights.ts'

const near = (a: number, b: number, eps = 1e-9): boolean => Math.abs(a - b) < eps
const H = 0.012 // text height (fraction of page)

// One line made of word-sized rects (small gaps, slightly different heights) → one block spanning them all.
const line: Rect[] = [[0.1, 0.2, 0.05, 0.012], [0.155, 0.199, 0.04, 0.0125], [0.2, 0.2, 0.08, 0.012]]
const one = mergeRects(line)
assert.equal(one.length, 1)
assert.ok(near(one[0][0], 0.1) && near(one[0][0] + one[0][2], 0.28))
assert.ok(near(one[0][3], 0.012), 'block is the text height')

// Two lines → two blocks of the same height, in reading order.
const two = mergeRects([[0.1, 0.24, 0.3, 0.012], ...line])
assert.equal(two.length, 2)
assert.ok(two[0][1] < two[1][1])
assert.ok(near(two[0][3], two[1][3]))

// Same line in two columns (gutter wider than a word gap) → kept apart.
assert.equal(mergeRects([[0.1, 0.5, 0.35, 0.012], [0.52, 0.5, 0.3, 0.012]]).length, 2)

// A line with maths, like P(ψ(t_k) | ψ(t_{k-1}), F): words, a subscript sitting lower, a superscript higher, tall
// brackets. Before, these made bumps (extra small blocks and a taller block); now: one block, text height, on the line.
const y = 0.4
const maths: Rect[] = [
  [0.1, y, 0.2, H], // words
  [0.31, y - 0.002, 0.01, H * 1.45], // tall bracket
  [0.32, y, 0.015, H], // ψ
  [0.336, y + 0.006, 0.006, H * 0.6], // subscript t_k (lower, small)
  [0.343, y + 0.008, 0.004, H * 0.45], // sub-subscript k-1
  [0.35, y - 0.004, 0.006, H * 0.55], // superscript
  [0.36, y, 0.25, H] // more words
]
const m = mergeRects(maths)
assert.equal(m.length, 1, 'equation pieces fold into the line')
assert.ok(near(m[0][3], H), 'block keeps the text height')
assert.ok(near(m[0][1] + m[0][3] / 2, y + H / 2, 1e-4), 'block is centred on the text line')
assert.ok(near(m[0][0], 0.1) && near(m[0][0] + m[0][2], 0.61))

// The next line still gets its own block (its subscripts don't join the line above).
const next: Rect[] = [[0.1, y + 0.0165, 0.3, H], [0.4, y + 0.0165 + 0.006, 0.006, H * 0.6]]
assert.equal(mergeRects([...maths, ...next]).length, 2)

// A display equation line made only of tall pieces keeps its own (taller) block.
const display = mergeRects([...line, [0.3, 0.3, 0.2, H * 2.4]])
assert.equal(display.length, 2)
assert.ok(display[1][3] > H * 2)

// Idempotent: merging the stored blocks again changes nothing (they are merged on save and on display).
const again = mergeRects(mergeRects([...maths, ...next, ...line]))
assert.deepEqual(again, mergeRects([...maths, ...next, ...line]))

// Empty rects are dropped.
assert.equal(mergeRects([[0.1, 0.1, 0, 0.01]]).length, 0)

console.log('highlights: all passed')
