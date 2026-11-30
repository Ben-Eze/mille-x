import assert from 'node:assert/strict'
import { branchName, checklist, closesKey, keysInMessage, nextKey, parseTicket, prefixFor, rankBetween, serializeTicket, type Ticket } from '../src/shared/tickets.ts'

// Prefixes from project names
assert.equal(prefixFor('mille-X'), 'MX')
assert.equal(prefixFor('My research'), 'MR')
assert.equal(prefixFor('Weekend Koopman ideas now'), 'WKI')
assert.equal(prefixFor('phd'), 'PHD')
assert.equal(prefixFor('2024 survey'), 'T2S')

// Keys
assert.equal(nextKey('MX', []), 'MX-1')
assert.equal(nextKey('MX', ['MX-1', 'MX-12', 'MX-3', 'AB-40']), 'MX-13')

// Round trip
const t: Ticket = {
  key: 'MX-7', title: 'Implement "thinned" ERA5: half sensors', status: 'doing', type: 'idea', rank: 1500, star: true, labels: ['l96', 'data'],
  created: '2026-11-30T10:00:00.000Z', updated: '2026-11-30T11:00:00.000Z',
  refs: [{ kind: 'item', label: 'Lam 2023 p.4', item: 'abc', page: 4 }], commits: [], log: [['2026-11-30T10:00:00.000Z', 'created']],
  body: '> quoted text\n\n- [x] read\n- [ ] code it\n'
}
const text = serializeTicket(t)
assert.ok(text.startsWith('---\nkey: "MX-7"\n'))
assert.ok(!text.includes('commits:'), 'empty arrays are left out')
const back = parseTicket(text)
assert.deepEqual({ ...back, high: undefined, done: undefined, device: undefined, capture: undefined }, { ...t, high: undefined, done: undefined, device: undefined, capture: undefined })

// Hand-edited file: plain YAML scalars, CRLF, missing fields
const hand = parseTicket('---\r\nkey: MX-9\r\ntitle: Fix the reader\r\nstatus: todo\r\nstar: true\r\nlabels: a, b\r\n---\r\nBody here\r\n')
assert.equal(hand.key, 'MX-9')
assert.equal(hand.title, 'Fix the reader')
assert.equal(hand.status, 'todo')
assert.equal(hand.star, true)
assert.deepEqual(hand.labels, ['a', 'b'])
assert.equal(hand.type, 'task')
assert.equal(hand.body.trim(), 'Body here')
// No frontmatter at all
const bare = parseTicket('# Just a heading\n\ntext', 'MX-2')
assert.equal(bare.key, 'MX-2')
assert.equal(bare.title, 'Just a heading')
assert.equal(bare.status, 'backlog')

// Commit messages
assert.deepEqual(keysInMessage('MX', 'MX-12: thin sensors; also mx-3 and MX-120'), ['MX-12', 'MX-3', 'MX-120'])
assert.deepEqual(keysInMessage('MX', 'AMX-12 is not ours'), [])
assert.equal(closesKey('MX', 'MX-12', 'Fixes MX-12: thin sensors'), true)
assert.equal(closesKey('MX', 'MX-12', 'closes mx-12'), true)
assert.equal(closesKey('MX', 'MX-12', 'MX-12: start on it'), false)
assert.equal(closesKey('MX', 'MX-1', 'fixes MX-12'), false)

// Ranks, branch names, checklists
assert.equal(rankBetween(), 1000)
assert.equal(rankBetween(1000, 2000), 1500)
assert.equal(rankBetween(undefined, 1000), 0)
assert.equal(rankBetween(1000), 2000)
assert.equal(branchName({ key: 'MX-7', title: 'Implement "thinned" ERA5: half sensors now please' }), 'mx-7-implement-thinned-era5-half-sensors')
assert.deepEqual(checklist(t.body), { done: 1, total: 2 })

console.log('tickets: all passed')
