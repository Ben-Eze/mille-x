import assert from 'node:assert/strict'
import { calEntries, dayKey, doneHistory, draftEvent, dueEventReminders, eventRemindAt, guessType, nextOccurrence, normaliseEvent, occurrences, parseQuickAdd, type CalData, type CalEvent } from '../src/shared/calendar.ts'
import { projectColour, PROJECT_COLOURS } from '../src/shared/projectColours.ts'

// "Now" is Thursday 3 Dec 2026, 10:00 local time.
const now = new Date(2026, 11, 3, 10, 0)
const d = (m: number, day: number, h = 0, min = 0, y = 2026): Date => new Date(y, m, day, h, min)
const ev = (p: Partial<CalEvent>): CalEvent => normaliseEvent({ id: 'e1', title: 'x', start: d(11, 3, 14).toISOString(), ...p })!

// ---------------------------------------------------------------- types from words
assert.equal(guessType('Lunch with Sam'), 'social')
assert.equal(guessType('Group meeting'), 'meeting')
assert.equal(guessType('Supervision'), 'meeting')
assert.equal(guessType('Paper due'), 'deadline')
assert.equal(guessType("Mum's birthday"), 'birthday')
assert.equal(guessType('Flight to Vienna'), 'travel')
assert.equal(guessType('Something else'), 'other')
assert.equal(guessType('Football with Tom'), 'sport')
assert.equal(guessType('Gym'), 'sport')
assert.equal(guessType('Maths exam'), 'exam')
assert.equal(guessType('Choir rehearsal'), 'music')
assert.equal(guessType('Tate gallery'), 'art')
assert.equal(guessType('Dentist'), 'health')
assert.equal(guessType('Pottery class'), 'art')

// ---------------------------------------------------------------- quick add
{
  const q = parseQuickAdd('Lunch with Sam fri 1pm', now)
  assert.equal(q.title, 'Lunch with Sam')
  assert.equal(q.type, 'social')
  assert.equal(q.start?.getTime(), d(11, 4, 13).getTime())
  assert.equal(q.allDay, false)
}
{
  const q = parseQuickAdd('Group meeting tomorrow 10 for 2h', now)
  assert.equal(q.title, 'Group meeting')
  assert.equal(q.start?.getTime(), d(11, 4, 10).getTime())
  assert.equal(q.minutes, 120)
}
{
  // a day without a time: a whole day; a deadline on a day is due at its end
  const b = parseQuickAdd("Mum's birthday 12 jan", now)
  assert.equal(b.allDay, true)
  assert.equal(b.start?.getTime(), d(0, 12, 0, 0, 2027).getTime())
  const p = parseQuickAdd('Paper due next mon', now)
  assert.equal(p.title, 'Paper due')
  assert.equal(p.allDay, false)
  assert.equal(p.start?.getTime(), d(11, 7, 17).getTime())
}
{
  // time words first
  const q = parseQuickAdd('tomorrow 9am call Alex', now)
  assert.equal(q.title, 'call Alex')
  assert.equal(q.type, 'call')
  assert.equal(q.start?.getTime(), d(11, 4, 9).getTime())
}
// numbers in titles are not times, unless after "at"
assert.equal(parseQuickAdd('Read chapter 3', now).start, null)
assert.equal(parseQuickAdd('Dinner at 7', now).start?.getTime(), d(11, 3, 19).getTime())
assert.equal(parseQuickAdd('Dinner at 7', now).title, 'Dinner')
assert.equal(parseQuickAdd('Just a title', now).start, null)

// drafts take the type's defaults
{
  const x = draftEvent({ title: 'Sync', type: 'meeting', start: d(11, 4, 10) }, now)
  assert.equal(x.end, d(11, 4, 11).toISOString())
  assert.equal(x.remind, 15)
  const y = draftEvent({ type: 'birthday', day: d(11, 9) }, now)
  assert.equal(y.allDay, true)
  assert.equal(y.start, d(11, 9).toISOString())
  assert.equal(y.end, undefined)
}

// ---------------------------------------------------------------- normalise
assert.equal(normaliseEvent({ title: 'no start' }), null)
assert.equal(normaliseEvent({ start: 'rubbish' }), null)
assert.equal(normaliseEvent({ id: 'a/b', start: '2026-12-05 17:00', type: 'nope' })!.type, 'other')
assert.equal(normaliseEvent({ id: 'a/b', start: '2026-12-05 17:00' })!.id, 'ab')

// ---------------------------------------------------------------- repeats
{
  const weekly = ev({ start: d(11, 1, 10).toISOString(), repeat: 'weekly' }) // Tuesdays
  const occ = occurrences(weekly, d(11, 1), d(11, 29))
  assert.deepEqual(occ.map(dayKey), ['2026-12-01', '2026-12-08', '2026-12-15', '2026-12-22'])
  const skipped = { ...weekly, skip: ['2026-12-08'], until: d(11, 15).toISOString() }
  assert.deepEqual(occurrences(skipped, d(11, 1), d(11, 29)).map(dayKey), ['2026-12-01', '2026-12-15'])
  assert.equal(dayKey(nextOccurrence(weekly, now)!), '2026-12-08')
  const weekdays = ev({ start: d(11, 4, 9).toISOString(), repeat: 'weekdays' }) // from Friday
  assert.deepEqual(occurrences(weekdays, d(11, 4), d(11, 9)).map(dayKey), ['2026-12-04', '2026-12-07', '2026-12-08'])
  // a daily repeat from long ago doesn't walk every day
  const old = ev({ start: d(0, 1, 8, 0, 2020).toISOString(), repeat: 'daily' })
  assert.deepEqual(occurrences(old, d(11, 3), d(11, 5)).map(dayKey), ['2026-12-03', '2026-12-04'])
  // monthly on the 31st skips short months
  const m31 = ev({ start: d(0, 31, 9, 0, 2027).toISOString(), repeat: 'monthly' })
  assert.deepEqual(occurrences(m31, d(0, 1, 0, 0, 2027), d(4, 1, 0, 0, 2027)).map(dayKey), ['2027-01-31', '2027-03-31'])
}

// ---------------------------------------------------------------- reminders
{
  const meet = ev({ start: d(11, 3, 10, 10).toISOString(), remind: 15 })
  assert.equal(eventRemindAt(meet, new Date(meet.start))!.getTime(), d(11, 3, 9, 55).getTime())
  assert.equal(dueEventReminders([meet], now).length, 1)
  assert.equal(dueEventReminders([meet], d(11, 3, 9, 50)).length, 0)
  assert.equal(dueEventReminders([meet], d(11, 3, 10, 20)).length, 0) // it has started
  // all day: "on the day" is the morning, "the day before" the morning before
  const bday = ev({ start: d(11, 4).toISOString(), allDay: true, remind: 0 })
  assert.equal(eventRemindAt(bday, d(11, 4), 9 * 60)!.getTime(), d(11, 4, 9).getTime())
  assert.equal(dueEventReminders([bday], d(11, 4, 9, 30)).length, 1)
  assert.equal(dueEventReminders([{ ...bday, remind: 1440 }], now).length, 1)
  assert.equal(dueEventReminders([{ ...bday, remind: undefined }], d(11, 4, 9, 30)).length, 0)
}

// ---------------------------------------------------------------- entries
{
  const data: CalData = {
    projects: [{ slug: 'phd', name: 'PhD' }],
    events: [
      ev({ id: 'a', title: 'Conference', start: d(11, 7).toISOString(), end: d(11, 9).toISOString(), allDay: true, type: 'travel' }),
      ev({ id: 'b', title: 'Sync', start: d(11, 8, 10).toISOString(), type: 'meeting', project: 'phd' })
    ],
    tickets: [
      { slug: 'phd', key: 'P-1', title: 'Due', status: 'todo', deadline: d(11, 8, 17).toISOString() },
      { slug: 'phd', key: 'P-2', title: 'Late', status: 'doing', deadline: d(11, 2, 17).toISOString() },
      { slug: 'phd', key: 'P-3', title: 'Ring', status: 'todo', remind: d(11, 3, 9).toISOString() },
      { slug: 'phd', key: 'P-4', title: 'Seen', status: 'todo', remind: d(11, 3, 9).toISOString(), remindSeen: d(11, 3, 9, 30).toISOString() },
      { slug: 'phd', key: 'P-5', title: 'Finished', status: 'done', deadline: d(11, 8, 12).toISOString(), done: d(11, 2, 15).toISOString() }
    ]
  }
  const all = calEntries(data, d(11, 1), d(11, 14), { now })
  const on8 = all.filter((e) => dayKey(e.at) === '2026-12-08')
  // the conference spans three days; on the 8th it comes first (whole day), then 10:00, then 17:00
  assert.deepEqual(on8.map((e) => e.title), ['Conference', 'Sync', 'Due'])
  assert.equal(all.filter((e) => e.title === 'Conference').length, 3)
  assert.equal(all.find((e) => e.key === 'P-2')!.overdue, true)
  assert.equal(all.find((e) => e.key === 'P-3')!.ringing, true)
  assert.equal(all.some((e) => e.key === 'P-4'), false) // seen reminders leave
  assert.equal(all.some((e) => e.key === 'P-5'), false) // done tickets only with the history
  const hist = calEntries(data, d(11, 1), d(11, 14), { now, history: true })
  assert.equal(hist.find((e) => e.key === 'P-5' && e.kind === 'done')!.at.getTime(), d(11, 2, 15).getTime())
  assert.equal(hist.find((e) => e.key === 'P-5' && e.kind === 'deadline')!.doneTicket, true)
  // filter by project ('' = account-wide events)
  const only = calEntries(data, d(11, 1), d(11, 14), { now, only: new Set(['']) })
  assert.deepEqual([...new Set(only.map((e) => e.title))], ['Conference'])
}

// ---------------------------------------------------------------- history ribbon
{
  const h = doneHistory(
    [
      { slug: 'a', key: 'A-1', title: '', status: 'done', done: d(11, 3, 9).toISOString() },
      { slug: 'b', key: 'B-1', title: '', status: 'done', done: d(11, 3, 11).toISOString() },
      { slug: 'a', key: 'A-2', title: '', status: 'done', done: d(11, 2, 9).toISOString() },
      { slug: 'a', key: 'A-3', title: '', status: 'done', done: d(10, 30, 9).toISOString() }, // Monday, gap on Tuesday
      { slug: 'a', key: 'A-4', title: '', status: 'todo', done: d(11, 3, 9).toISOString() },
      { slug: 'a', key: 'A-5', title: '', status: 'done', done: d(5, 1, 9).toISOString() } // too old
    ],
    4,
    now
  )
  assert.equal(h.days.length, 4)
  assert.equal(h.days[3][0].day, '2026-11-30') // this week's Monday
  assert.deepEqual(h.days[3][3].per, { a: 1, b: 1 })
  assert.equal(h.total, 4)
  assert.equal(h.max, 2)
  assert.equal(h.streak, 2)
  assert.equal(h.best, 'Thursday')
}

// ---------------------------------------------------------------- project colours
assert.equal(projectColour({ slug: 'phd-thesis' }).id, projectColour({ slug: 'phd-thesis' }).id) // stable
assert.equal(projectColour({ slug: 'x', colour: 'rose' }).id, 'rose')
assert.notEqual(projectColour({ slug: 'x', colour: 'nope' }).id, 'slate') // unknown → from the slug, never "no colour"
assert.ok(PROJECT_COLOURS.every((c) => /^#[0-9a-f]{6}$/i.test(c.frame) && parseInt(c.frame.slice(1, 3), 16) < 0x20))

console.log('calendar: ok')
