import assert from 'node:assert/strict'
import { around, missingAll, whyLabel } from '../src/shared/around.ts'
import type { TrailEvent } from '../src/shared/types.ts'

type R = { k: string }
const lib: Record<string, string> = { jaeger: 'jaeger', lorenz: 'lorenz', pathak: 'pathak' }
const idx = {
  refsOf: {
    pathak: [{ k: 'jaeger' }, { k: 'lorenz' }, { k: 'lu2017' }, { k: 'ott' }],
    vlachas: [{ k: 'pathak' }, { k: 'lu2017' }, { k: 'ott' }],
    gauthier: [{ k: 'pathak' }, { k: 'lu2017' }],
    graphcast: [{ k: 'era5' }, { k: 'era5' }]
  } as Record<string, R[]>,
  match: (r: R) => lib[r.k],
  key: (r: R) => r.k
}
const trails: TrailEvent[] = [
  { t: '2026-12-04T13:05:00Z', item: 'pathak', from: 'vlachas', how: 'cited', why: { ref: '[31]', page: 7 } },
  { t: '2026-12-04T13:40:00Z', item: 'jaeger', from: 'pathak', how: 'cited', why: { ref: '[12]' } },
  { t: '2026-12-04T13:50:00Z', item: 'graphcast', from: 'pathak', how: 'link' } // guessed: no reason, ignored
]
const a = around('pathak', idx, trails, [['pathak', 'notes-x', 'related']], 2)
assert.deepEqual(a.cites, ['jaeger', 'lorenz'])
assert.deepEqual(a.citedBy.sort(), ['gauthier', 'vlachas'])
assert.deepEqual(a.cameFrom, [{ id: 'vlachas', how: 'cited', why: { ref: '[31]', page: 7 } }])
assert.deepEqual(a.wentTo.map((x) => x.id), ['jaeger'], 'the guessed link is not shown')
assert.deepEqual(a.linked, ['notes-x'])
assert.deepEqual(a.missing.map((m) => [m.ref.k, m.count]), [['lu2017', 3], ['ott', 2]], 'only refs of this paper, cited by ≥ 2')
assert.deepEqual(around('pathak', idx, trails, [], 3).missing.map((m) => m.ref.k), ['lu2017'])
assert.deepEqual(around('lorenz', idx, [], [], 2).missing, [], 'no PDF, no Missing')
assert.deepEqual(missingAll(idx, 2).map((m) => m.ref.k), ['lu2017', 'ott'], 'a paper citing the same work twice counts once')

assert.equal(whyLabel('cited', { ref: '[31]', page: 7 }), 'ref [31] · p. 7')
assert.equal(whyLabel('search', { query: 'next generation reservoir computing' }), 'search “next generation reservoir c…”')
assert.equal(whyLabel('link', { page: 21 }), 'link · p. 21')

console.log('around: all passed')
