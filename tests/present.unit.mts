// npm test — P10.9 / P10.5.12 the deck runtime's pure parts (shared/deckRuntime.ts): build steps, where → and ← go,
// the newest runtime swapped into a deck, and the ink kept in a presented copy.
import assert from 'node:assert/strict'
import { DECK_RUNTIME, buildSteps, stepFrom, withInk, withRuntime } from '../src/shared/deckRuntime.ts'

// --- builds: a slide's steps are its highest data-build
assert.equal(buildSteps('<section class="slide"><div data-build="1"></div><img data-build="3"></section>'), 3)
assert.equal(buildSteps('<section class="slide"><div></div></section>'), 0)

// --- → goes through a slide's builds first, then on; ← goes back through them, to the previous slide fully built
const steps = [0, 2, 1]
assert.deepEqual(stepFrom(steps, 0, 0, 1), { i: 1, step: 0 })
assert.deepEqual(stepFrom(steps, 1, 0, 1), { i: 1, step: 1 })
assert.deepEqual(stepFrom(steps, 1, 2, 1), { i: 2, step: 0 })
assert.deepEqual(stepFrom(steps, 2, 1, 1), null)
assert.deepEqual(stepFrom(steps, 2, 0, -1), { i: 1, step: 2 })
assert.deepEqual(stepFrom(steps, 1, 1, -1), { i: 1, step: 0 })
assert.deepEqual(stepFrom(steps, 0, 0, -1), null)
// P10.5.11: hidden slides are skipped both ways (and a hidden last slide ends the talk one sooner)
const hid = [false, true, false]
assert.deepEqual(stepFrom(steps, 0, 0, 1, hid), { i: 2, step: 0 })
assert.deepEqual(stepFrom(steps, 2, 0, -1, hid), { i: 0, step: 0 })
assert.deepEqual(stepFrom([0, 0, 0], 0, 0, 1, [false, false, true]), { i: 1, step: 0 })
assert.deepEqual(stepFrom([0, 0, 0], 1, 0, 1, [false, false, true]), null)

// --- the deck's runtime is replaced by the newest one; a page without one is left alone
const old = '<body><section class="slide"></section>\n<script id="mx-runtime">\n(function(){ old })()\n</script>\n</body>'
const now = withRuntime(old)
assert.ok(now.includes(DECK_RUNTIME) && !now.includes('old }'))
assert.equal(withRuntime('<body>Stage</body>'), '<body>Stage</body>')
assert.ok(DECK_RUNTIME.includes('mxDeck') && DECK_RUNTIME.includes('data-build'))
// the runtime itself parses (it is a string inside the deck)
new Function(DECK_RUNTIME)

// --- the ink drawn on a slide goes inside that slide, last; other slides untouched
const deck = '<section class="slide" data-id="s1"><p>a</p></section>\n<section class="slide" data-id="s2"><p>b</p></section>'
const inked = withInk(deck, { s2: '<path d="M0 0 L10 10"/>', s1: '  ', nope: '<path/>' })
assert.match(inked, /data-id="s2"><p>b<\/p><svg class="mx-ink"[^>]*><path d="M0 0 L10 10"\/><\/svg>\n<\/section>/)
assert.ok(!/data-id="s1"><p>a<\/p><svg/.test(inked))
assert.equal((inked.match(/mx-ink/g) ?? []).length, 1)

console.log('present ok')
