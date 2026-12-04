import assert from 'node:assert/strict'
import { dayLabel, ordinal, parseWhen, pastWhen, shortWhen, weekGrid, whenLabel } from '../src/shared/when.ts'

// "Now" is Thursday 3 Dec 2026, 10:00 local time.
const now = new Date(2026, 11, 3, 10, 0)
const d = (m: number, day: number, h = 0, min = 0, y = 2026): Date => new Date(y, m, day, h, min)
const iso = (x: Date): string => x.toISOString()

assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 31].map(ordinal), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '31st'])

// Day words: today/tomorrow, this week, next week, then dates
assert.equal(dayLabel(d(11, 3, 18), now), 'Today')
assert.equal(dayLabel(d(11, 4), now), 'Tomorrow')
assert.equal(dayLabel(d(11, 2), now), 'Yesterday')
assert.equal(dayLabel(d(11, 5), now), 'This Saturday (5th Dec)')
assert.equal(dayLabel(d(11, 6), now), 'This Sunday (6th Dec)')
assert.equal(dayLabel(d(11, 7), now), 'Next Monday (7th Dec)')
assert.equal(dayLabel(d(11, 13), now), 'Next Sunday (13th Dec)')
assert.equal(dayLabel(d(11, 14), now), 'Mon 14th Dec')
assert.equal(dayLabel(d(11, 1), now), 'Last Tuesday (1st Dec)')
assert.equal(dayLabel(d(0, 12, 0, 0, 2027), now), 'Tue 12th Jan', 'no year for the next few months')
assert.equal(dayLabel(d(0, 12, 0, 0, 2028), now), 'Wed 12th Jan 2028', 'a year when far off')
assert.equal(whenLabel(iso(d(11, 3, 17)), now), 'Today, 17:00')
assert.equal(whenLabel(iso(d(11, 5, 9, 30)), now), 'This Saturday (5th Dec), 9:30')
assert.equal(shortWhen(iso(d(11, 3, 17)), now), 'Today 17:00')
assert.equal(shortWhen(iso(d(11, 5, 17)), now), 'Sat 17:00')
assert.equal(shortWhen(iso(d(11, 8, 9)), now), 'Next Tue 9:00')
assert.equal(shortWhen(iso(d(0, 12, 9, 0, 2027)), now), '12th Jan')

// P2.3 / P4.8 Last opened: today with the time, yesterday, this past week by weekday, then the date
assert.equal(pastWhen(iso(d(11, 3, 9, 5)), now), 'Today 9:05')
assert.equal(pastWhen(iso(d(11, 2, 22)), now), 'Yesterday')
assert.equal(pastWhen(iso(d(10, 30, 8)), now), 'Mon')
assert.equal(pastWhen(iso(d(10, 27, 8)), now), 'Fri', 'six days back is still a weekday')
assert.equal(pastWhen(iso(d(10, 26, 8)), now), '26 Nov')
assert.equal(pastWhen(iso(d(10, 12, 8, 0, 2025)), now), '12 Nov 2025')
assert.equal(pastWhen('nonsense', now), '')

// Typed times
const p = (s: string, kind: 'remind' | 'deadline' = 'remind'): string | null => {
  const r = parseWhen(s, kind, now)
  return r ? `${r.getFullYear()}-${r.getMonth() + 1}-${r.getDate()} ${r.getHours()}:${String(r.getMinutes()).padStart(2, '0')}` : null
}
assert.equal(p('fri 5pm'), '2026-12-4 17:00')
assert.equal(p('Friday, 5 pm'), '2026-12-4 17:00')
assert.equal(p('tomorrow'), '2026-12-4 9:00', 'reminders default to the morning')
assert.equal(p('tomorrow', 'deadline'), '2026-12-4 17:00', 'deadlines to the end of the day')
assert.equal(p('tomorrow 9'), '2026-12-4 9:00')
assert.equal(p('sat', 'deadline'), '2026-12-5 17:00')
assert.equal(p('thursday'), '2026-12-10 9:00', 'a bare weekday is never today')
assert.equal(p('next mon'), '2026-12-7 9:00')
assert.equal(p('next fri'), '2026-12-11 9:00', 'next fri = Friday of next week')
assert.equal(p('this sat'), '2026-12-5 9:00')
assert.equal(p('next week'), '2026-12-7 9:00')
assert.equal(p('end of week'), '2026-12-4 17:00')
assert.equal(p('tonight'), '2026-12-3 20:00')
assert.equal(p('in 2h'), '2026-12-3 12:00')
assert.equal(p('in 30 min'), '2026-12-3 10:30')
assert.equal(p('in 3 days', 'deadline'), '2026-12-6 17:00')
assert.equal(p('in 2 weeks'), '2026-12-17 9:00')
assert.equal(p('12 jan'), '2027-1-12 9:00', 'January typed in December is next January')
assert.equal(p('jan 12 14:00', 'deadline'), '2027-1-12 14:00')
assert.equal(p('5th dec 14:30'), '2026-12-5 14:30')
assert.equal(p('12/1'), '2027-1-12 9:00', 'day/month')
assert.equal(p('2027-03-01'), '2027-3-1 9:00')
assert.equal(p('17:00'), '2026-12-3 17:00')
assert.equal(p('5'), '2026-12-3 17:00', 'a bare small hour is the afternoon')
assert.equal(p('9am'), '2026-12-4 9:00', 'a time already gone today means tomorrow')
assert.equal(p('noon'), '2026-12-3 12:00')
assert.equal(p('soonish'), null)
assert.equal(p('31 feb'), null)
// Working-hours defaults from Settings › Board
const wd = { remind: [8, 30] as [number, number], deadline: [18, 0] as [number, number] }
const pw = (s: string, kind: 'remind' | 'deadline'): string => { const r = parseWhen(s, kind, now, wd)!; return `${r.getDate()} ${r.getHours()}:${String(r.getMinutes()).padStart(2, '0')}` }
assert.equal(pw('tomorrow', 'remind'), '4 8:30')
assert.equal(pw('fri', 'deadline'), '4 18:00')
assert.equal(pw('end of week', 'remind'), '4 18:00', 'end of week = end of the working day')
assert.equal(pw('in 2 days', 'deadline'), '5 18:00')
assert.equal(p(''), null)

// The picker grid: Monday-first weeks from this week
const g = weekGrid(0, 3, now)
assert.equal(g.length, 3)
assert.equal(g[0][0].getDay(), 1)
assert.equal(g[0][0].getDate(), 30, 'this week starts Monday 30 Nov')
assert.equal(g[2][6].getDate(), 20)
assert.equal(weekGrid(3, 1, now)[0][0].getDate(), 21)

console.log('when: all passed')
