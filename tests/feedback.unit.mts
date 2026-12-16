// P10.10 · the feedback box → note (shared/feedback.ts)
import assert from 'node:assert/strict'
import { emptyFeedback, feedbackMd, feedbackTitle, fedSlides, hasFeedback, inkSvg, picFolder, slideTexts, strokeD, type Feedback } from '../src/shared/feedback.ts'

const f: Feedback = {
  ...emptyFeedback(),
  titles: ['Title', 'Results', 'Method'],
  texts: [
    { id: 'a', slide: 3, x: 10, y: 200, text: 'second line' },
    { id: 'b', slide: 3, x: 10, y: 120, text: 'TODO: rerun with 48 layouts' },
    { id: 'c', slide: 2, x: 10, y: 30, text: '- more seeds\n- *bigger* fonts' },
    { id: 'd', slide: 1, x: 10, y: 10, text: '   ' }
  ],
  strokes: [
    { id: 's1', slide: 3, pts: [[100, 300, 0.5], [140, 320, 0.6], [180, 300, 0.5]] },
    { id: 's2', slide: 3, pts: [[50, 260, 0.5]] }
  ],
  dividers: [{ slide: 2, y: 4 }, { slide: 3, y: 90 }]
}

// what counts
assert.equal(hasFeedback(emptyFeedback()), false)
assert.equal(hasFeedback({ ...emptyFeedback(), texts: [{ id: 'x', slide: 1, x: 0, y: 0, text: ' ' }] }), false)
assert.equal(hasFeedback(f), true)
assert.deepEqual(fedSlides(f), [2, 3]) // slide 1's blank line doesn't count
assert.deepEqual(slideTexts(f, 3).map((t) => t.id), ['b', 'a']) // top to bottom

// strokes
assert.match(strokeD([[1, 2, 0.5]]), /^M1 2l0\.1 0$/)
assert.match(strokeD([[0, 0, 0.5], [10, 0, 0.5], [20, 10, 0.5]]), /^M0 0Q/)
const ink = inkSvg(f.strokes)!
assert.ok(ink.svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"'))
assert.equal(ink.w, 180 - 50 + 16)
assert.equal(ink.h, 320 - 260 + 16)
assert.equal((ink.svg.match(/<path /g) ?? []).length, 2)
assert.equal(inkSvg([]), null)

// names
const at = new Date(2026, 11, 15, 10, 2)
assert.equal(feedbackTitle('Weekly', at, false), 'Feedback · Weekly · 15 Dec')
assert.equal(feedbackTitle('Weekly', at, true), 'Practice feedback · Weekly · 15 Dec')
assert.equal(picFolder('Weekly 3: results!', at), 'feedback-weekly-3-results-2026-12-15_1002')

// the note
const md = feedbackMd(f, 'Presented Tue 15 Dec, 10:02 · 24 min', (n) => (n === 3 ? { thumb: 'images/x/slide-3.png', ink: 'images/x/ink-3.svg' } : { thumb: 'images/x/slide-2.png' }))
assert.equal(
  md,
  [
    '*Presented Tue 15 Dec, 10:02 · 24 min*',
    '',
    '## Slide 2 · Results',
    '',
    '![Slide 2](images/x/slide-2.png){width=45%}',
    '',
    '- more seeds\n- *bigger* fonts',
    '',
    '## Slide 3 · Method',
    '',
    '![Slide 3](images/x/slide-3.png){width=45%} ![Notes written on slide 3](images/x/ink-3.svg){width=50%}',
    '',
    'TODO: rerun with 48 layouts',
    '',
    'second line',
    ''
  ].join('\n')
)

console.log('feedback: all passed')
