// P10.5.11 / P10.5.15–16 · layouts, footer, theme, next week's dates, snapshots (shared/deckWeekly.ts)
import assert from 'node:assert/strict'
import {
  citedKeys, dayIn, deadlinesMd, footAttrs, footCss, fmtDay, nextLayout, nextWeekly, noteHeadings, readFoot, relayoutPlan, sectionMd,
  setThemeVars, shiftDates, slideNumbers, slotsOf, themeVar, ticketsMd, weekMd, type Foot, type PlacedBox
} from '../src/shared/deckWeekly.ts'

let n = 0
const ok = (c: boolean, msg: string): void => {
  assert.ok(c, msg)
  n++
}
const eq = <T,>(a: T, b: T, msg: string): void => {
  assert.deepEqual(a, b, msg)
  n++
}

// layouts
const content = slotsOf('content')
eq(content.map((s) => s.ph), ['title', 'body'], 'content: title + body')
eq(slotsOf('blank'), [], 'blank: nothing')
eq(nextLayout('title'), 'content', 'after a title slide: content')
eq(nextLayout('two'), 'two', 'after two columns: two columns')
eq(nextLayout(null), 'content', 'no layout: content')

const boxes: PlacedBox[] = [
  { id: 't', ph: 'title', r: content[0].r, empty: false },
  { id: 'b', ph: 'body', r: content[1].r, empty: false }
]
let p = relayoutPlan(boxes, 'content', 'two')
eq(p.move.map((m) => [m.id, m.slot.ph]), [['t', 'title'], ['b', 'left']], 'content → two: the body becomes the left column')
eq(p.add.map((s) => s.ph), ['right'], 'content → two: a right column added')
eq(p.remove, [], 'nothing removed')
// a body the user moved keeps its place
p = relayoutPlan([boxes[0], { ...boxes[1], r: { l: 300, t: 300, w: 900, h: 500 } }], 'content', 'two')
eq(p.move.map((m) => m.id), ['t'], 'a moved body stays where it is')
eq(p.add.map((s) => s.ph), ['right'], '…and still fills the left slot (only the right is new)')
// two → content: an empty right column goes, a filled one stays
const two = slotsOf('two')
p = relayoutPlan([{ id: 't', ph: 'title', r: two[0].r, empty: false }, { id: 'l', ph: 'left', r: two[1].r, empty: false }, { id: 'r', ph: 'right', r: two[2].r, empty: true }], 'two', 'content')
eq(p.remove, ['r'], 'an empty right column is removed')
p = relayoutPlan([{ id: 't', ph: 'title', r: two[0].r, empty: false }, { id: 'l', ph: 'left', r: two[1].r, empty: false }, { id: 'r', ph: 'right', r: two[2].r, empty: false }], 'two', 'content')
eq(p.remove, [], 'a right column with text in it is kept')
p = relayoutPlan([], null, 'title')
eq(p.add.map((s) => s.ph), ['title', 'sub'], 'a slide without placeholders gets them all')

// footer
const f: Foot = { number: true, date: '2026-12-15', text: 'Group meeting', logo: 'assets/logo.png', corner: 'br' }
const attrs = footAttrs(f)
eq(readFoot((k) => attrs[k] ?? null), f, 'footer settings round-trip through the attributes')
const css = footCss(f)
ok(css.includes('content: "15 Dec 2026   ·   Group meeting"'), 'date · text on the left')
ok(css.includes('attr(data-n)'), 'the number from data-n')
ok(css.includes('[data-layout="title"]::before'), 'not on title slides')
ok(css.includes('background-position: right 60px bottom 40px'), 'logo bottom right')
eq(footCss({ number: false, date: null, text: '', logo: null, corner: 'tr' }), '', 'nothing on: no CSS')
ok(footCss({ ...f, text: 'say "hi" \\ there' }).includes('say \\"hi\\" \\\\ there'), 'quotes escaped in the CSS string')
eq(readFoot(() => null).number, false, 'no settings: no footer')
eq(slideNumbers([false, true, false, false]), [1, null, 2, 3], 'hidden slides are skipped in the numbering')
eq(fmtDay('2026-01-05'), '5 Jan 2026', 'day format')

// theme
const theme = ":root { --bg: #ffffff; --fg: #1d2024; --font: 'Inter', sans-serif; }\nsection.slide { color: var(--fg); }"
eq(themeVar(theme, '--bg'), '#ffffff', 'read a variable')
eq(themeVar(theme, '--font'), "'Inter', sans-serif", 'read a font list')
eq(themeVar(theme, '--nope'), null, 'missing variable')
let t2 = setThemeVars(theme, { '--bg': '#000', '--font-head': 'Georgia, serif' })
eq(themeVar(t2, '--bg'), '#000', 'set a variable')
eq(themeVar(t2, '--font-head'), 'Georgia, serif', 'add a variable')
eq(themeVar(t2, '--fg'), '#1d2024', 'others kept')
ok(t2.includes('section.slide { color: var(--fg); }'), 'the rest of the CSS kept')
t2 = setThemeVars('section.slide {}', { '--bg': '#111' })
eq(themeVar(t2, '--bg'), '#111', 'a :root rule made when there is none')

// next week
eq(nextWeekly('2026-12-15', new Date(2026, 11, 16)), '2026-12-22', 'a week on')
eq(nextWeekly('2026-12-01', new Date(2026, 11, 16)), '2026-12-22', 'weeks missed: the next one on the same weekday, not in the past')
eq(nextWeekly('2026-12-15', new Date(2026, 11, 22)), '2026-12-22', 'today counts')
eq(nextWeekly('2026-12-29', new Date(2026, 11, 16)), '2027-01-05', 'over the new year')
eq(shiftDates('Group meeting 15 Dec', '2026-12-15', '2026-12-22'), 'Group meeting 22 Dec', 'short date in a title')
eq(shiftDates('Weekly · 2026-12-15 · 15 December 2026', '2026-12-15', '2026-12-22'), 'Weekly · 2026-12-22 · 22 December 2026', 'ISO and long forms')
eq(shiftDates('group-meeting-15-dec', '2026-12-15', '2026-12-22'), 'group-meeting-22-dec', 'a folder name')
eq(shiftDates('115 Dec items, 15 Decimal', '2026-12-15', '2026-12-22'), '115 Dec items, 15 Decimal', 'no partial matches')
eq(shiftDates('Dec 15, 2026 and Dec 15', '2026-12-15', '2027-01-05'), 'Jan 5, 2027 and Jan 5', 'US forms')
eq(dayIn('weekly-2026-12-15', 2026), '2026-12-15', 'ISO in a name')
eq(dayIn('Group meeting 15 Dec', 2026), '2026-12-15', 'day month')
eq(dayIn('group-meeting-dec-8', 2026), '2026-12-08', 'month day in a slug')
eq(dayIn('Lab talk', 2026), null, 'no date')

// snapshots
const now = new Date(2026, 11, 16, 12)
const tk = [
  { key: 'MX-1', title: 'Fix | pipes', status: 'doing', rank: 2 },
  { key: 'MX-2', title: 'Write intro', status: 'todo', rank: 1, deadline: '2026-12-18T17:00:00' },
  { key: 'MX-3', title: 'Old', status: 'done', rank: 0, done: '2026-12-14T10:00:00Z' },
  { key: 'MX-4', title: 'Ancient', status: 'done', rank: 0, done: '2026-11-01T10:00:00Z' },
  { key: 'MX-5', title: 'Star', status: 'backlog', rank: 0, star: true, high: true }
]
let md = ticketsMd(tk, 'doing', now)
ok(md.includes('[MX-1](ticket:MX-1)') && md.includes('Fix \\| pipes') && !md.includes('MX-2'), 'in progress, pipes escaped, links to the ticket')
md = ticketsMd(tk, 'open', now)
ok(md.indexOf('MX-1') < md.indexOf('MX-2') && md.indexOf('MX-2') < md.indexOf('MX-5') && !md.includes('MX-3'), 'open: doing, to do, backlog; not done')
ok(md.includes('| Due |') && md.includes('18 Dec'), 'a due column when any has a deadline')
md = ticketsMd(tk, 'done7', now)
ok(md.includes('MX-3') && !md.includes('MX-4'), 'done this week')
eq(ticketsMd(tk, 'high', now).includes('MX-5'), true, 'high priority')
ok(ticketsMd([], 'doing', now).startsWith('*No tickets'), 'none: says so')
const ents = [
  { title: 'Group meeting', at: new Date(2026, 11, 15, 10), allDay: false, kind: 'event', eventId: 'ev-1' },
  { title: 'Lunch', at: new Date(2026, 11, 15, 12, 30), allDay: false, kind: 'event' },
  { title: 'Write intro', at: new Date(2026, 11, 18), allDay: true, kind: 'deadline', key: 'MX-2' }
]
md = weekMd(ents)
ok(md.includes('| Tue 15 Dec | 10:00 | [Group meeting](event:ev-1) |') && md.includes('|  | 12:30 | Lunch |'), 'week: the day once, then the times')
ok(md.includes('[MX-2](ticket:MX-2) Write intro (due)'), 'week: a ticket deadline')
md = deadlinesMd([ents[2]])
ok(md.includes('| Fri 18 Dec | [MX-2](ticket:MX-2) Write intro |'), 'deadlines')

const note = '---\ntitle: x\n---\n# Results\nintro\n## Error\nfalls 4x\n![plot](images/a.png)\n\n```\n# not a heading\n```\n## Next\nmore\n# Other\nz'
eq(noteHeadings(note).map((h) => h.text), ['Results', 'Error', 'Next', 'Other'], 'headings, not inside code')
eq(sectionMd(note, 'Error'), 'falls 4x\n\n```\n# not a heading\n```', 'a section up to the next heading at its level, pictures out')
ok(sectionMd(note, 'Results').includes('## Next') && !sectionMd(note, 'Results').includes('# Other'), 'a section keeps its subsections')
eq(sectionMd(note, 'Missing'), '', 'no such heading')
ok(sectionMd(note, null).startsWith('# Results'), 'no heading: the whole note, without its front matter')

eq(citedKeys(['see [@lam2022graphcast, p. 3] and @smith2020.', '[x](cite:lam2022graphcast#page=7) [y](cite:doe2019a)', 'mail a@b.com']), ['lam2022graphcast', 'smith2020', 'doe2019a'], 'cited keys, in order, once each')

console.log(`weekly: ${n} passed`)
