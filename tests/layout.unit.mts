// npm test — ST.4 layouts: drag-and-drop placement, cutout rules (D5), migration of the old presets
import assert from 'node:assert/strict'
import { PRESETS, cantPlace, migrateFocus, placeIn, withoutMapPane, type Layout } from '../src/renderer/src/state/layout.ts'

const base = (focus: Layout['focus']): Layout => ({ focus, left: ['library'], right: ['bib', 'notes', 'browser', 'claude'], pinned: [] })
const halves = base({ preset: 'halves', slots: ['reader', 'code'], ratios: [3, 1], rowRatio: 1, cutout: null, active: 'reader' })

assert.deepEqual(PRESETS.map((p) => p.id), ['single', 'halves', 'thirds', 'grid', 'bigStack', 'cutoutCorner'])

// Halves, drop Notes on the right: Reader stays left, Code goes to the right column, ratios kept.
let r = placeIn(halves, 'notes', 'halves', 1).layout
assert.deepEqual(r.focus.slots, ['reader', 'notes'])
assert.deepEqual(r.focus.ratios, [3, 1])
assert.equal(r.right[0], 'code')
assert.ok(!r.right.includes('notes'), 'dropped pane leaves its column')
assert.equal(r.focus.active, 'notes')

// Thirds, drop on the left: the others keep their order after it; nothing goes to a column.
r = placeIn(halves, 'notes', 'thirds', 0).layout
assert.deepEqual(r.focus.slots, ['notes', 'reader', 'code'])
assert.deepEqual(r.focus.ratios, [1, 1, 1])

// Rearranging: drag Reader (already in focus) to the right half → swap.
r = placeIn(halves, 'reader', 'halves', 1).layout
assert.deepEqual(r.focus.slots, ['code', 'reader'])

// Single: everything else goes to the right column.
r = placeIn(halves, 'bib', 'single', 0).layout
assert.deepEqual(r.focus.slots, ['bib'])
assert.ok(r.right.includes('reader') && r.right.includes('code'))

// 2×2 with three panes: one empty slot left for "fill the rest".
r = placeIn(halves, 'notes', 'grid', 3).layout
assert.deepEqual(r.focus.slots, ['reader', 'code', null, 'notes'])

// Cutout corner over the active native pane (Reader): allowed; Code goes to the column.
assert.equal(cantPlace(halves, 'notes', 'cutoutCorner', 'cutout'), null)
r = placeIn(halves, 'notes', 'cutoutCorner', 'cutout').layout
assert.deepEqual(r.focus.slots, ['reader'])
assert.equal(r.focus.cutout?.pane, 'notes')

// D5: nothing may sit over a web page / terminal pane.
const overCode = base({ ...halves.focus, active: 'code' })
assert.match(cantPlace(overCode, 'notes', 'cutoutCorner', 'cutout') ?? '', /Code/)
assert.match(cantPlace(halves, 'browser', 'cutoutCorner', 0) ?? '', /Browser/)
assert.equal(cantPlace(halves, 'browser', 'cutoutCorner', 'cutout'), null, 'a web pane may itself be the cutout')
assert.equal(placeIn(overCode, 'notes', 'cutoutCorner', 'cutout').layout, overCode, 'banned drop changes nothing')

// Big native pane as the base, the active one goes in the corner.
r = placeIn(halves, 'bib', 'cutoutCorner', 0).layout
assert.deepEqual(r.focus.slots, ['bib'])
assert.equal(r.focus.cutout?.pane, 'reader')

// Old presets migrate to halves with the same look.
const two = migrateFocus({ preset: 'twoThirds' as never, slots: ['write', 'bib'], ratios: [2, 1], rowRatio: 1, cutout: null, active: 'write' })
assert.equal(two.preset, 'halves')
assert.deepEqual(two.ratios, [2, 1])
const strip = migrateFocus({ preset: 'cutoutStrip' as never, slots: ['bib'], ratios: [1], rowRatio: 1, cutout: { pane: 'notes', corner: 'tr' }, active: 'bib' })
assert.equal(strip.preset, 'halves')
assert.deepEqual(strip.slots, ['bib', 'notes'])
assert.equal(strip.cutout, null)
assert.equal(migrateFocus(halves.focus), halves.focus, 'current presets are untouched')

console.log('layout: all passed')

// ---------------------------------------------------------------- ST.5 copies
import { canCopy, copyNo, copySuffix, nextCopyId, paneLabel, typeOf } from '../src/renderer/src/panes/registry.ts'
assert.equal(typeOf('reader#2'), 'reader')
assert.equal(typeOf('reader'), 'reader')
assert.equal(copyNo('notes#3'), 3)
assert.equal(paneLabel('reader#2'), 'Reader 2')
assert.equal(paneLabel('reader'), 'Reader')
assert.equal(copySuffix('claude#2'), '-2')
assert.equal(copySuffix('claude'), '')
assert.equal(nextCopyId('reader', ['reader', 'reader#2', 'reader#4']), 'reader#3')
for (const t of ['library', 'bib', 'board'] as const) assert.equal(canCopy(t), false)
for (const t of ['reader', 'notes', 'browser', 'code', 'claude', 'write', 'outputs'] as const) assert.equal(canCopy(t), true)

// Copies behave like any pane in layouts: two Readers side by side, a copy as a cutout over a native pane.
const twoReaders = placeIn(halves, "reader#2", "halves", 1).layout
assert.deepEqual(twoReaders.focus.slots, ["reader", "reader#2"])
assert.equal(cantPlace(halves, 'reader#2', 'cutoutCorner', 0), null, 'a Reader copy is native')
assert.match(cantPlace(halves, 'claude#2', 'cutoutCorner', 0) ?? '', /Claude/)

console.log('copies: all passed')

// P2: layouts saved with the old Map pane show the Library there, once
{
  const old: Layout = { focus: { preset: 'halves', slots: ['map', 'library'], ratios: [1, 1], rowRatio: 1, cutout: null, active: 'map' }, left: ['reader'], right: ['bib'], pinned: [] }
  const m = withoutMapPane(old)
  assert.deepEqual(m.focus.slots, ['library', null])
  assert.equal(m.focus.active, 'library')
  const side: Layout = { focus: { preset: 'single', slots: ['reader'], ratios: [1], rowRatio: 1, cutout: { pane: 'map', corner: 'tr' }, active: 'reader' }, left: ['library', 'map'], right: ['bib'], pinned: ['map'] }
  const n = withoutMapPane(side)
  assert.equal(n.focus.cutout?.pane, 'library')
  assert.deepEqual(n.left, [])
  assert.deepEqual(n.pinned, ['library'])
  assert.equal(withoutMapPane(base(old.focus)).right.includes('map'), false)
  console.log('layout (no map pane): all passed')
}
