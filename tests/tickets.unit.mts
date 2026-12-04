import assert from 'node:assert/strict'
import { DEFAULT_TIERS, DEFAULT_WORK_HOURS, NOW_JOKES, intoWorkHours, nextWorkDay, normaliseHours, remindAfterDeadline, branchName, checklist, closesKey, deadlinePatch, deadlineWarnAt, isNow, keysInMessage, minutesLabel, nextKey, normaliseTiers, nowJoke, parseMinutes, parseTicket, prefixFor, rankBetween, relTime, serializeTicket, ticketAlert, type Ticket } from '../src/shared/tickets.ts'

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
const unset = { high: undefined, done: undefined, device: undefined, capture: undefined, remind: undefined, remindSeen: undefined, deadline: undefined, deadlineSet: undefined, deadlineWarn: undefined }
assert.deepEqual({ ...back, ...unset }, { ...t, ...unset })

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

// ---------------------------------------------------------------- P11.6 reminders and deadlines
const H = 3600_000
const M = 60_000
const base = Date.parse('2026-12-03T10:00:00.000Z')
const iso = (ms: number): string => new Date(ms).toISOString()
const lead = (spanMs: number): number => (spanMs - (Date.parse(deadlineWarnAt(iso(base + spanMs), iso(base))) - base)) / M

// Tiers: the reminder lead depends on how far away the deadline is when it's set
assert.equal(lead(10 * M), 10, 'within 15 min: warn at once (it is "now")')
assert.equal(lead(2 * H), 15, 'later today, soon: 15 min before')
assert.equal(lead(10 * H), 60, 'later today: 1 h before')
assert.equal(lead(10 * 24 * H), 24 * 60, 'within a month: 1 day before')
assert.equal(lead(45 * 24 * H), 3 * 24 * 60, 'over a month: 3 days before')
assert.equal(lead(90 * 24 * H), 7 * 24 * 60, 'over two months: a week before')
assert.equal(lead(20 * M), 10, 'never more than half the time there was')
assert.equal(lead(41.4 * H), 720, '…rounded down to a nice lead (12 h, not 1242 min)')
assert.equal(lead(5 * H), 60, 'tier lead used when it fits')

// Settings tiers survive JSON (Infinity → null) and get sorted with a catch-all
const fromJson = JSON.parse(JSON.stringify([{ within: 1440, lead: 30 }, { within: 60, lead: 5 }, { within: 99999, lead: 120 }]))
assert.deepEqual(normaliseTiers(fromJson), [{ within: 60, lead: 5 }, { within: 1440, lead: 30 }, { within: Infinity, lead: 120 }])
assert.deepEqual(normaliseTiers(JSON.parse(JSON.stringify(DEFAULT_TIERS))), DEFAULT_TIERS)
assert.deepEqual(normaliseTiers([]), DEFAULT_TIERS)
assert.equal(lead(30 * 24 * H) === 24 * 60, true)

// Card states
const open: Ticket = { ...t, status: 'todo', created: iso(base) }
assert.deepEqual(ticketAlert(open, base), { ringing: false, due: false, overdue: false })
const rem = { ...open, remind: iso(base + H) }
assert.equal(ticketAlert(rem, base).ringing, false, 'not yet')
assert.equal(ticketAlert(rem, base + 2 * H).ringing, true, 'yellow once the time comes')
assert.equal(ticketAlert({ ...rem, remindSeen: iso(base + 2 * H) }, base + 3 * H).ringing, false, 'seen → no longer yellow')
assert.equal(ticketAlert({ ...rem, remindSeen: iso(base - H), remind: iso(base + H) }, base + 2 * H).ringing, true, 'seeing an older reminder does not count')
assert.equal(ticketAlert({ ...rem, status: 'done' }, base + 2 * H).ringing, false, 'done never rings')
const dl = { ...open, ...deadlinePatch(iso(base + 10 * 24 * H), null, new Date(base)) }
assert.equal(dl.deadlineWarn, iso(base + 9 * 24 * H))
assert.deepEqual(ticketAlert(dl, base + 8 * 24 * H), { ringing: false, due: false, overdue: false })
assert.deepEqual(ticketAlert(dl, base + 9.5 * 24 * H), { ringing: false, due: true, overdue: false }, 'red from the reminder…')
assert.deepEqual(ticketAlert(dl, base + 11 * 24 * H), { ringing: false, due: false, overdue: true }, '…and overdue after')
assert.deepEqual(deadlinePatch(undefined), { deadline: undefined, deadlineSet: undefined, deadlineWarn: undefined })
// A hand-typed deadline without a warn time still works (from the created time)
assert.equal(ticketAlert({ ...open, deadline: iso(base + 2 * H) }, base + 1.9 * H).due, true)

// Round trip of the new fields, and hand-written times
const withTimes = parseTicket(serializeTicket({ ...rem, ...dl, remind: rem.remind }))
assert.equal(withTimes.remind, rem.remind)
assert.equal(withTimes.deadlineWarn, dl.deadlineWarn)
assert.ok(parseTicket('---\nkey: MX-1\ndeadline: 2026-12-05 17:00\nremind: nonsense\n---\n').deadline)
assert.equal(parseTicket('---\nkey: MX-1\nremind: nonsense\n---\n').remind, undefined)

// Words
assert.equal(isNow(iso(Date.now() + 10 * M)), true)
assert.equal(isNow(iso(Date.now() + 30 * M)), false)
assert.ok(NOW_JOKES.includes(nowJoke()) && nowJoke() !== nowJoke(), 'jokes rotate')
assert.equal(relTime(iso(base + 2 * H), base), 'in 2 h')
assert.equal(relTime(iso(base - 5 * M), base), '5 min ago')
assert.equal(relTime(iso(base + 3 * 24 * H), base), 'in 3 days')
assert.equal(relTime(iso(base + 59.8 * M), base), 'in 1 h', 'no "60 min"')
assert.equal(minutesLabel(15), '15 min')
assert.equal(minutesLabel(60), '1 h')
assert.equal(minutesLabel(3 * 24 * 60), '3 days')
assert.equal(minutesLabel(7 * 24 * 60), '1 week')
assert.equal(minutesLabel(62 * 24 * 60), '2 months')
assert.equal(parseMinutes(minutesLabel(31 * 24 * 60)), 31 * 24 * 60)
assert.equal(parseMinutes('15 min'), 15)
assert.equal(parseMinutes('2h'), 120)
assert.equal(parseMinutes('3 days'), 3 * 24 * 60)
assert.equal(parseMinutes('1 week'), 7 * 24 * 60)
assert.equal(parseMinutes('2 months'), 62 * 24 * 60)
assert.equal(parseMinutes('soon'), null)
for (const x of DEFAULT_TIERS) assert.equal(parseMinutes(minutesLabel(x.lead)), x.lead, 'labels read back')

// Working hours: deadline reminders land inside them (local time)
const L = (day: number, h: number, m = 0): number => new Date(2026, 11, day, h, m).getTime()
const WH = DEFAULT_WORK_HOURS
assert.equal(intoWorkHours(L(3, 12), WH), L(3, 12), 'inside: unchanged')
assert.equal(intoWorkHours(L(3, 17), WH), L(3, 17), 'the end itself is fine')
assert.equal(intoWorkHours(L(3, 20), WH), L(3, 17), 'evening → end of that day')
assert.equal(intoWorkHours(L(3, 3), WH), L(2, 17), 'small hours → end of the day before')
assert.equal(intoWorkHours(L(3, 8, 30), { start: 8 * 60, end: 18 * 60, days: [1, 2, 3, 4, 5] }), L(3, 8, 30), 'custom hours')
const warnAt = (due: number, set: number): number => Date.parse(deadlineWarnAt(iso(due), iso(set), null, WH))
assert.equal(warnAt(L(15, 8, 30), L(5, 10)), L(11, 17), '1 day before Tue 8:30 = Mon 8:30 → Sunday evening → back over the weekend to Friday 17:00')
assert.equal(warnAt(L(3, 22), L(3, 10)), L(3, 17), '1 h before a 22:00 deadline → 17:00')
assert.equal(warnAt(L(3, 21), L(3, 20)), L(3, 20, 45), 'never before it was set: stays 15 min before')
assert.equal(warnAt(L(10, 17), L(3, 10)), L(9, 17), 'already inside: unchanged')
assert.equal(Date.parse(deadlineWarnAt(iso(L(3, 22)), iso(L(3, 10)))), L(3, 21), 'no hours given → no shift')
assert.deepEqual(normaliseHours({ start: 600, end: 540 }), DEFAULT_WORK_HOURS, 'start after end → defaults')
assert.deepEqual(normaliseHours({ start: 480, end: 1080 }), { start: 480, end: 1080, days: [1, 2, 3, 4, 5] })
assert.deepEqual(normaliseHours(undefined), DEFAULT_WORK_HOURS)
// Working days (Dec 2026: Fri 4, Sat 5, Sun 6, Mon 7)
assert.equal(intoWorkHours(L(5, 12), WH), L(4, 17), 'Saturday midday → Friday 17:00')
assert.equal(intoWorkHours(L(6, 20), WH), L(4, 17), 'Sunday evening → Friday 17:00')
assert.equal(intoWorkHours(L(7, 8), WH), L(4, 17), 'Monday before the start → Friday 17:00')
assert.equal(intoWorkHours(L(5, 12), { ...WH, days: [1, 2, 3, 4, 5, 6] }), L(5, 12), 'Saturdays on: unchanged')
assert.equal(intoWorkHours(L(7, 8), { ...WH, days: [2, 3, 4] }), L(3, 17), 'Tue–Thu only: Monday 8:00 → Thursday')
assert.equal(warnAt(L(7, 9), L(1, 10)), L(4, 17), '1 day before Monday 9:00 = Sunday → Friday 17:00')
assert.equal(nextWorkDay(new Date(2026, 11, 4, 15)).getDate(), 7, 'after Friday comes Monday')
assert.equal(nextWorkDay(new Date(2026, 11, 3, 15)).getDate(), 4)
assert.deepEqual(normaliseHours({ start: 540, end: 1020, days: [] }).days, [1, 2, 3, 4, 5], 'no days → Mon–Fri')
assert.deepEqual(normaliseHours({ start: 540, end: 1020, days: [6, 1, 1, 9] }).days, [1, 6])

// A reminder can't be after the deadline
assert.equal(remindAfterDeadline(iso(base + 2 * H), iso(base + H)), true)
assert.equal(remindAfterDeadline(iso(base + H), iso(base + H)), false, 'the same time is fine')
assert.equal(remindAfterDeadline(iso(base), iso(base + H)), false)
assert.equal(remindAfterDeadline(undefined, iso(base)), false)
assert.equal(remindAfterDeadline(iso(base), null), false)

console.log('tickets: all passed')
