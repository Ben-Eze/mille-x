// L / T.6 · the rail's order and hidden panes: keys follow the place in the rail; a hidden pane has none; panes the
// saved order doesn't know about are slotted in after the pane they follow by default.
import assert from 'node:assert/strict'
import { DEFAULT_ORDER, normaliseRail, railKeys, railPanes, isDefaultRail } from '../src/renderer/src/state/rail'

// the default order gives the keys the panes always had
const def = normaliseRail(null)
assert.deepEqual(def.order, DEFAULT_ORDER)
const k0 = railKeys(def)
assert.equal(k0.board, '0')
assert.equal(k0.notes, '4')
assert.equal(k0.write, '6')
assert.equal(k0.calendar, '-')
assert.ok(isDefaultRail(def))

// hiding Write (Overleaf): it has no key and everything after it moves up one
const noWrite = normaliseRail({ order: DEFAULT_ORDER, hidden: ['write'] })
const k1 = railKeys(noWrite)
assert.equal(k1.write, '')
assert.equal(k1.code, '5')
assert.equal(k1.bib, '6')
assert.equal(k1.calendar, '9')
assert.equal(railPanes(noWrite).length, DEFAULT_ORDER.length - 1)
assert.ok(!isDefaultRail(noWrite))

// moving Notes to the top: it's Alt+0
const notesFirst = normaliseRail({ order: ['notes', ...DEFAULT_ORDER.filter((t) => t !== 'notes')] })
assert.equal(railKeys(notesFirst).notes, '0')
assert.equal(railKeys(notesFirst).board, '1')

// unknown and repeated entries are dropped; a pane missing from a saved order comes back after its default neighbour
const old = normaliseRail({ order: ['reader', 'reader', 'nope' as never, 'board', 'library', 'browser', 'notes', 'code', 'write', 'bib', 'outputs', 'claude'], hidden: ['nope' as never] })
assert.equal(old.order.length, DEFAULT_ORDER.length)
assert.equal(old.order.indexOf('calendar'), old.order.indexOf('claude') + 1)
assert.deepEqual(old.hidden, [])
assert.equal(old.order[0], 'reader')

console.log('rail: all passed')
