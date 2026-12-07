// npm test — moving a ticket card's line up or down in a note (P5.12).
import assert from 'node:assert/strict'
import { applyChanges, moveLine } from '../src/renderer/src/components/noteMove.ts'

let n = 0
const eq = (a: unknown, b: unknown, name: string): void => {
  n++
  assert.deepEqual(a, b, name)
}
const mv = (text: string, line: number, gap: number): string | null => {
  const c = moveLine(text, line, gap)
  return c ? applyChanges(text, c) : null
}

const doc = 'a\nMX-1\nb\nc'
eq(mv(doc, 1, 0), 'MX-1\na\nb\nc', 'to the top')
eq(mv(doc, 1, 3), 'a\nb\nMX-1\nc', 'down one')
eq(mv(doc, 1, 4), 'a\nb\nc\nMX-1', 'to the bottom (no final line break)')
eq(mv(doc, 1, 1), null, 'its own gap above')
eq(mv(doc, 1, 2), null, 'its own gap below')
eq(mv(doc, 3, 0), 'c\na\nMX-1\nb', 'last line to the top')
eq(mv(doc, 3, 2), 'a\nMX-1\nc\nb', 'last line up one')
eq(mv(doc, 0, 4), 'MX-1\nb\nc\na', 'first line to the bottom')

// a note ending with a line break keeps it
const nl = 'a\nMX-1\nb\n'
eq(mv(nl, 1, 4), 'a\nb\nMX-1\n', 'below the final line break = below the last line')
eq(mv(nl, 1, 3), 'a\nb\nMX-1\n', 'below the last line')
eq(mv(nl, 2, 4), null, 'already the last line of text')
eq(mv(nl, 1, 0), 'MX-1\na\nb\n', 'to the top, final line break kept')

// empty lines around the card
eq(mv('x\n\nMX-1', 2, 1), 'x\nMX-1\n', 'last line up past an empty line')
eq(mv('MX-1\n\ny', 0, 3), '\ny\nMX-1', 'first line to the bottom past an empty line')
eq(mv('', 0, 1), null, 'empty note')

// the other text is untouched: two small changes, not the whole note rewritten
eq(moveLine('a\nMX-1\nb\nc', 1, 4), [{ from: 2, to: 7, insert: '' }, { from: 10, to: 10, insert: '\nMX-1' }], 'two changes')

console.log(`noteMove: ${n} passed`)
