// npm test — moving a ticket card's line up or down in a note (P5.12).
import assert from 'node:assert/strict'
import { applyChanges, moveLine, moveLines, moveSpan } from '../src/renderer/src/components/noteMove.ts'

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

// several lines at once (a reference card)
const ml = (text: string, a: number, b: number, gap: number): string | null => {
  const c = moveLines(text, a, b, gap)
  return c ? applyChanges(text, c) : null
}
const rc = 'top\n> one\n> two — @k\nend'
eq(ml(rc, 1, 2, 0), '> one\n> two — @k\ntop\nend', 'a card to the top')
eq(ml(rc, 1, 2, 4), 'top\nend\n> one\n> two — @k', 'a card to the bottom')
eq(ml(rc, 1, 2, 2), null, 'inside itself')
eq(ml(rc, 1, 2, 3), null, 'its own gap below')
eq(ml('a\n\n> q\n> c', 2, 3, 1), 'a\n> q\n> c\n', 'last lines up past an empty line')

// an inline chip moved in the text
const ms = (text: string, from: number, to: number, pos: number): string | null => {
  const c = moveSpan(text, from, to, pos)
  return c ? applyChanges(text, c) : null
}
const s = 'see MX-1 then go'
eq(ms(s, 4, 8, 16), 'see then go MX-1', 'to the end, its space goes with it')
eq(ms(s, 4, 8, 0), 'MX-1 see then go', 'to the start')
eq(ms(s, 4, 8, 4), null, 'where it is')
eq(ms(s, 4, 8, 9), null, 'just after its own space')
eq(ms('a MX-1.', 2, 6, 0), 'MX-1 a.', 'the space before it, when it ends a sentence')
eq(ms('x\nMX-1 y', 2, 6, 1), 'x MX-1\ny', 'from a line start to the end of the line above')
eq(ms('go (here) MX-1', 10, 14, 4), 'go (MX-1 here)', 'after a bracket: no space')

console.log(`noteMove: ${n} passed`)
