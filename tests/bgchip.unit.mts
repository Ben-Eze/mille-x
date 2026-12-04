// npm test — P5.7.1: the Image → LaTeX chip that waits in the note follows the text as you keep writing, and leaves
// with the note when another note is opened in the same editor.
import assert from 'node:assert/strict'
import { _test } from '../src/renderer/src/components/mathocr/bgChip.ts'

const { chips, chipFx, EditorState } = _test
let s = EditorState.create({ doc: 'We have  and so on.', extensions: [chips] })
s = s.update({ effects: chipFx.of({ set: { key: 'a', pos: 8, state: 'busy', label: 'Converting to LaTeX' } }) }).state
assert.equal(s.field(chips)[0].pos, 8)

// Typing before it moves it; typing after it doesn't; you keep writing right where it is and your words go after it
// (the maths lands where you took it).
s = s.update({ changes: { from: 0, insert: 'So: ' }, userEvent: 'input.type' }).state
assert.equal(s.field(chips)[0].pos, 12)
s = s.update({ changes: { from: 12, insert: 'x' }, userEvent: 'input.type' }).state
assert.equal(s.field(chips)[0].pos, 12)
s = s.update({ changes: { from: 0, insert: 'A' }, userEvent: 'input.type' }).state
assert.equal(s.field(chips)[0].pos, 13)
s = s.update({ changes: { from: s.doc.length, insert: ' More.' }, userEvent: 'input.type' }).state
assert.equal(s.field(chips)[0].pos, 13)

// Its look changes in place.
s = s.update({ effects: chipFx.of({ set: { ...s.field(chips)[0], state: 'error', label: 'Couldn’t read the maths' } }) }).state
assert.deepEqual(s.field(chips).map((c) => [c.key, c.state, c.pos]), [['a', 'error', 13]])

// Select-all and type over it: it stays (in the new text), rather than vanishing.
const all = s.update({ changes: { from: 0, to: s.doc.length, insert: 'new' }, userEvent: 'input.type' }).state
assert.equal(all.field(chips).length, 1)

// Another note opened in the same editor (the whole document swapped, not by typing): the chip goes with the old note.
const swapped = s.update({ changes: { from: 0, to: s.doc.length, insert: '# Another note' } }).state
assert.equal(swapped.field(chips).length, 0)

// Removed.
s = s.update({ effects: chipFx.of({ remove: 'a' }) }).state
assert.equal(s.field(chips).length, 0)

console.log('bgchip: ok')
