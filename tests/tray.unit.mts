// npm test — P10.8 deck tray (src/shared/tray.ts): row labels and the size a placed item starts at.
import assert from 'node:assert/strict'
import { placedSize, trayLabel } from '../src/shared/tray.ts'

// a row's label: the note when there is one, else the first words of what it is
assert.equal(trayLabel({ kind: 'text', note: '  show this key result ', md: 'whatever' }), 'show this key result')
assert.equal(trayLabel({ kind: 'text', note: '', md: '## Results\n\nThe error halves.' }), 'Results')
assert.equal(trayLabel({ kind: 'quote', note: '', md: '> Sparse is **better** [@lorenz1996, p. 3]' }), 'Sparse is better')
assert.equal(trayLabel({ kind: 'table', note: '', md: '| Model | RMSE |\n| --- | --- |\n| a | 1 |' }), 'Model · RMSE')
assert.equal(trayLabel({ kind: 'image', note: '', src: { live: 'code:figs/err.png' } }), 'err.png')
assert.equal(trayLabel({ kind: 'image', note: '', src: { file: 'tray/t1.png' } }), 't1.png')
// a region of a page: its citation alone isn't a label; where it came from is
assert.equal(trayLabel({ kind: 'image', note: '', md: '[@lorenz1996, p. 2]', src: { file: 'tray/t2.png' }, from: { label: 'Predictability, p. 2' } }), 'Predictability, p. 2')

// sizes: tables by their rows, text by its length, always on the slide
assert.deepEqual(placedSize({ kind: 'table', md: '' }, 4), { w: 1400, h: 70 + 58 * 4 })
assert.ok(placedSize({ kind: 'table', md: '' }, 100).h <= 820)
assert.ok(placedSize({ kind: 'text', md: 'x'.repeat(520) }).h > placedSize({ kind: 'text', md: 'short' }).h)
assert.equal(placedSize({ kind: 'ticket', md: '**K-1** · t' }).w, 900)

console.log('tray: all passed')
