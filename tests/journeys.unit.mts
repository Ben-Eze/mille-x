import assert from 'node:assert/strict'
import { dropGuessed, idleBetween, isFollow, mergeSpans, sessions } from '../src/shared/journeys.ts'
import type { ActivitySpan, TrailEvent } from '../src/shared/types.ts'

const T = (hm: string, day = '04'): string => new Date(`2026-12-${day}T${hm}:00`).toISOString()
const ev = (hm: string, item: string, o: Partial<TrailEvent> = {}): TrailEvent => ({ t: T(hm), item, how: 'open', ...o })

// idle: the longest stretch not covered by activity
const m = (hm: string): number => Date.parse(T(hm))
assert.equal(idleBetween(m('10:00'), m('11:00'), []), 3_600_000, 'no activity: the whole interval')
assert.equal(idleBetween(m('10:00'), m('11:00'), [[m('10:00'), m('10:50')]]), 600_000, 'covered until 10:50')
assert.equal(idleBetween(m('10:00'), m('11:00'), [[m('10:10'), m('10:20')], [m('10:30'), m('11:00')]]), 600_000)
assert.deepEqual(mergeSpans([[T('10:30'), T('11:00')], [T('10:00'), T('10:40')]]), [[m('10:00'), m('11:00')]])

// Following: cited / search / quoted / picked, and link only with a reason (old guessed captures were 'link' with no why)
assert.equal(isFollow({ from: 'a', how: 'cited' }), true)
assert.equal(isFollow({ from: 'a', how: 'link' }), false)
assert.equal(isFollow({ from: 'a', how: 'link', why: { url: 'https://x' } }), true)
assert.equal(isFollow({ from: 'a', how: 'capture' }), false)
assert.equal(isFollow({ how: 'cited' }), false)

const trails: TrailEvent[] = [
  ev('10:05', 'graphcast'),
  ev('10:20', 'neuralgcm'),
  // a 2-hour meeting
  ev('12:50', 'vlachas'),
  ev('13:05', 'pathak', { from: 'vlachas', how: 'cited', why: { ref: '[31]', page: 7 } }),
  // lunch, 35 min
  ev('13:40', 'jaeger', { from: 'pathak', how: 'cited', why: { ref: '[12]' } }),
  ev('13:45', 'vlachas'), // reopened: shown once
  ev('13:50', 'blog', { from: 'graphcast', how: 'link', why: { url: 'https://deepmind.google' } }) // from an earlier session
]
const s = sessions(trails, [], 45)
assert.equal(s.length, 2, 'the meeting splits; lunch (35 min) does not')
assert.equal(s[0].start, T('12:50'), 'newest first')
assert.equal(s[0].count, 4)
assert.deepEqual(s[0].roots.map((r) => r.e.item), ['vlachas', 'blog'])
assert.equal(s[0].roots[1].continued, true, 'followed from a paper opened in an earlier session')
assert.deepEqual(s[0].roots[0].children.map((c) => c.e.item), ['pathak'])
assert.deepEqual(s[0].roots[0].children[0].children.map((c) => c.e.item), ['jaeger'])
assert.equal(sessions(trails, [], 30).length, 3, 'a shorter gap splits at lunch too')

// Reading one PDF for an hour opens nothing, but you were there: no break
const reading: ActivitySpan[] = [[T('10:20'), T('12:50')]]
assert.equal(sessions(trails, reading, 45).length, 1)

// A guessed link (capture with what was in focus) is not drawn as a step under it
const guessed = sessions([ev('09:00', 'a'), ev('09:05', 'b', { from: 'a', how: 'link' })], [], 45)
assert.deepEqual(guessed[0].roots.map((r) => r.e.item), ['a', 'b'])

// links-v2 migration
const d = dropGuessed([ev('09:00', 'a'), ev('09:05', 'b', { from: 'a', how: 'link' }), ev('09:06', 'c', { from: 'a', how: 'phone' }), ev('09:07', 'd', { from: 'a', how: 'cited' })])
assert.equal(d.dropped, 2)
assert.deepEqual(d.trails.map((e) => e.from ?? null), [null, null, null, 'a'])
assert.equal(dropGuessed(d.trails).dropped, 0, 'idempotent')

console.log('journeys: all passed')
