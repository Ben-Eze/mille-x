import assert from 'node:assert/strict'
import { pressing } from '../src/shared/widget.ts'
import type { Ticket } from '../src/shared/tickets.ts'

const NOW = Date.parse('2026-12-04T12:00:00Z')
const H = 3600_000
const iso = (ms: number): string => new Date(ms).toISOString()
let n = 0
const tk = (p: Partial<Ticket>): Ticket => ({
  key: `MX-${++n}`, title: `t${n}`, status: 'todo', type: 'task', rank: n * 100, labels: [], created: iso(NOW - 48 * H), updated: iso(NOW - 48 * H),
  refs: [], commits: [], log: [], body: '', ...p
})

const tickets = [
  tk({ title: 'later todo' }),
  tk({ title: 'doing', status: 'doing' }),
  tk({ title: 'overdue', deadline: iso(NOW - 26 * H), deadlineSet: iso(NOW - 72 * H) }),
  tk({ title: 'ringing', status: 'backlog', remind: iso(NOW - H) }),
  tk({ title: 'seen', status: 'backlog', remind: iso(NOW - 2 * H), remindSeen: iso(NOW - H) }),
  tk({ title: 'next week', status: 'backlog', deadline: iso(NOW + 7 * 24 * H), deadlineSet: iso(NOW) }),
  tk({ title: 'tomorrow', status: 'backlog', remind: iso(NOW + 20 * H) }),
  tk({ title: 'far', status: 'backlog', deadline: iso(NOW + 60 * 24 * H), deadlineSet: iso(NOW) }),
  tk({ title: 'done', status: 'done', deadline: iso(NOW - H) }),
  tk({ title: 'high', status: 'backlog', high: true }),
  tk({ title: 'todo 2' }), tk({ title: 'todo 3' }), tk({ title: 'todo 4' })
]
const w = pressing([{ name: 'mille-X', slug: 'mx', tickets }], 'mx', NOW)
assert.deepEqual(w.now.map((i) => i.title), ['overdue', 'ringing', 'doing', 'high', 'later todo', 'todo 2', 'todo 3'])
assert.equal(w.now[0].label, 'overdue 1 day')
assert.equal(w.now[0].project, undefined, 'one project: no project names')
assert.deepEqual(w.soon.map((i) => i.title), ['tomorrow', 'next week'])
assert.equal(w.soon[0].label, 'reminder in 20 h')
assert.equal(w.project, 'mille-X')
assert.deepEqual(w.counts, { now: 7, soon: 2 })

// two projects: names shown; caps
const w2 = pressing([{ name: 'A', slug: 'a', tickets: [tk({ status: 'doing' })] }, { name: 'B', slug: 'b', tickets: [tk({ status: 'doing' })] }], 'b', NOW, 1)
assert.equal(w2.now.length, 1)
assert.equal(w2.counts.now, 2)
assert.equal(w2.now[0].project, 'A')
console.log('widget ok')
