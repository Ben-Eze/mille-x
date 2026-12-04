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

// DS.9 summaries: counts per project, most pressing first, and the words the small sizes show
{
  const quiet = [tk({ status: 'doing' }), tk({}), tk({})]
  const busy = [
    tk({ remind: iso(NOW + 3 * H) }), tk({ status: 'backlog', remind: iso(NOW + 30 * H) }), tk({ status: 'backlog', remind: iso(NOW - H) }),
    tk({ title: 'paper', status: 'backlog', deadline: iso(NOW + 5 * 24 * H), deadlineSet: iso(NOW) }),
    tk({ status: 'done', remind: iso(NOW + H) }), tk({ status: 'backlog', deadline: iso(NOW + 60 * 24 * H), deadlineSet: iso(NOW) })
  ]
  const w3 = pressing([{ name: 'Quiet', slug: 'q', tickets: quiet }, { name: 'Busy', slug: 'b', tickets: busy }, { name: 'Empty', slug: 'e', tickets: [] }], 'q', NOW)
  assert.deepEqual(w3.projects.map((p) => p.name), ['Busy', 'Quiet'], 'most pressing first; nothing on: left out')
  const [b, q] = w3.projects
  assert.deepEqual([b.reminders, b.ringing, b.deadlines, b.overdue], [3, 1, 1, 0])
  assert.equal(b.line, '3 reminders · 1 deadline')
  assert.equal(b.alert, '#F2D16B', 'a ringing reminder: yellow')
  assert.equal(b.next, 't' + (n - 5) + ' · reminder in 3 h')
  assert.equal(q.line, '1 doing · 2 to do', 'nothing dated: to do counts too')
  assert.equal(q.alert, undefined)
  assert.equal(w3.total.line, '3 reminders · 1 deadline · 1 doing')
  assert.ok(w3.now.every((i) => /^#/.test(i.pcolour)), 'items carry their project colour')
  assert.notEqual(b.colour, q.colour)
  const one = pressing([{ name: 'Solo', slug: 's', tickets: [tk({}), tk({ deadline: iso(NOW - H), deadlineSet: iso(NOW - 72 * H) })] }], 's', NOW)
  assert.equal(one.projects[0].line, '1 overdue')
  assert.equal(one.total.alert, '#FF8A8A')
  assert.equal(pressing([], '', NOW).total.line, 'nothing pressing')
}
console.log('widget ok')

// DS.9 calendar agenda
import { agenda } from '../src/shared/widget.ts'
{
  const now = new Date(2026, 11, 4, 12, 0) // Fri 4 Dec, noon (local)
  const at = (d: number, h: number, m = 0): string => new Date(2026, 11, d, h, m).toISOString()
  const ev = (id: string, o: Record<string, unknown>) => ({ id, title: id, type: 'meeting', created: at(1, 9), updated: at(1, 9), ...o })
  const data = {
    events: [
      ev('morning', { start: at(4, 9), end: at(4, 10) }), // over
      ev('afternoon', { start: at(4, 14), end: at(4, 15, 30), project: 'p' }),
      ev('conf', { type: 'travel', start: new Date(2026, 11, 7).toISOString(), end: new Date(2026, 11, 8).toISOString(), allDay: true }),
      ev('far', { start: at(30, 9) }) // past two weeks
    ],
    tickets: [{ slug: 'p', key: 'P-1', title: 'paper due', status: 'todo', deadline: at(5, 17) }],
    projects: [{ slug: 'p', name: 'P' }]
  } as never
  const days = agenda(data, now)
  assert.deepEqual(days.map((d) => d.label), ['Today', 'Tomorrow', 'Next Monday (7th Dec)', 'Next Tuesday (8th Dec)'])
  assert.deepEqual(days[0].entries.map((e) => [e.title, e.time]), [['afternoon', '14:00–15:30']])
  assert.equal(days[1].entries[0].kind, 'deadline')
  assert.equal(days[1].entries[0].id, 'P-1')
  assert.equal(days[1].entries[0].icon, '⚑')
  assert.equal(days[2].entries[0].time, 'all day')
  assert.notEqual(days[0].entries[0].colour, days[2].entries[0].colour, 'a project event takes its colour')
  console.log('agenda ok')
}
