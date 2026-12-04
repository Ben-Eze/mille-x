import assert from 'node:assert/strict'
import { byLastOpened, openedTimes } from '../src/shared/opened.ts'
import type { Item, TrailEvent } from '../src/shared/types.ts'

const item = (id: string, added: string, opened?: string): Item => ({ id, type: 'paper', title: id, authors: [], status: 'unread', added, tags: [], opened })
const items = [
  item('a', '2026-11-01T10:00:00.000Z', '2026-12-01T09:00:00.000Z'),
  item('b', '2026-11-02T10:00:00.000Z'),
  item('c', '2026-11-03T10:00:00.000Z'),
  item('d', '2026-11-04T10:00:00.000Z', '2026-11-20T09:00:00.000Z'),
  item('e', '2026-11-05T10:00:00.000Z')
]
const trails: TrailEvent[] = [
  { t: '2026-12-02T09:00:00.000Z', item: 'b', how: 'open' }, // an open, only in the trail (before `opened` existed)
  { t: '2026-12-03T09:00:00.000Z', item: 'c', how: 'capture' }, // saved, not opened
  { t: '2026-11-10T09:00:00.000Z', item: 'd', how: 'cited' }, // older than its stamp
  { t: '2026-12-03T09:00:00.000Z', item: 'e', how: 'phone' } // shared from the phone, not opened
]

const t = openedTimes(items, trails)
assert.equal(t.get('a'), '2026-12-01T09:00:00.000Z', 'the stamp on the item')
assert.equal(t.get('b'), '2026-12-02T09:00:00.000Z', 'falls back to the trail')
assert.equal(t.has('c'), false, 'a capture is not an open')
assert.equal(t.get('d'), '2026-11-20T09:00:00.000Z', 'the later of stamp and trail')
assert.equal(t.has('e'), false)

// Most recent first; never opened at the bottom, newest added first among those.
assert.deepEqual([...items].sort(byLastOpened(t)).map((i) => i.id), ['b', 'a', 'd', 'e', 'c'])

console.log('opened: all passed')
