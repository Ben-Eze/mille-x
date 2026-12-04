// DS.9 · The Scriptable script behind the Home Screen widget, with this laptop's address and pairing code filled in.
// Served at /api/widget.js (paired devices only); the iPad's ⋯ › Home Screen widget copies it. It draws
// /api/widget (shared/widget.ts): "Now" and "Coming up", sized to the widget, and keeps the last copy for when the
// laptop is away. Plain JavaScript for Scriptable (https://scriptable.app), not bundled.

import { createHash } from 'node:crypto'

/** The script's version: a hash of its code (address and pairing code left out). /api/widget says it, and a script
 *  that's older replaces itself with the laptop's (so new widget features arrive without copying it again). */
export const widgetScriptVersion = (): string => createHash('sha1').update(widgetScript('', '', '')).digest('hex').slice(0, 10)

export function widgetScript(base: string, token: string, version = widgetScriptVersion()): string {
  return `// mille-X · Home Screen widget (DS.9). Made by mille-X for this laptop; paste into a new Scriptable script.
// Add a Scriptable widget to the Home Screen (or Lock Screen), long-press › Edit Widget › Script: this one.
// Parameter: empty = the board (what's pressing) · calendar = the calendar's next two weeks.
const BASE = ${JSON.stringify(base)}
const TOKEN = ${JSON.stringify(token)}
const VERSION = ${JSON.stringify(version)}

const C = { bg: '#15181D', text: '#E6E9EE', muted: '#8B95A3', faint: '#5B6573', accent: '#F2A541' }
const fam = config.widgetFamily || 'large'
// "calendar", "Calendar", "cal", with or without quotes
let MODE = /cal/i.test(String(args.widgetParameter || '')) ? 'calendar' : 'board'
let updated = false

// mille-X has a newer script: this one replaces itself (it's used from the next refresh)
async function selfUpdate(want) {
  if (!want || want === VERSION || typeof module === 'undefined' || !module.filename) return
  try {
    const r = new Request(BASE + '/api/widget.js?t=' + encodeURIComponent(TOKEN))
    r.timeoutInterval = 8
    const src = await r.loadString()
    if (!src.includes('const VERSION = ' + JSON.stringify(want))) return
    const f = module.filename.includes('/Mobile Documents/') ? FileManager.iCloud() : FileManager.local()
    f.writeString(module.filename, src)
    updated = true
  } catch (e) {
    // keep this one; try again next time
  }
}
const fm = FileManager.local()
const cache = fm.joinPath(fm.documentsDirectory(), 'mille-x-widget.json')

async function load() {
  try {
    const r = new Request(BASE + '/api/widget?t=' + encodeURIComponent(TOKEN))
    r.timeoutInterval = 8
    const d = await r.loadJSON()
    if (!d || !d.now) throw new Error((d && d.error) || 'no data')
    fm.writeString(cache, JSON.stringify(d))
    await selfUpdate(d.script)
    return d
  } catch (e) {
    if (fm.fileExists(cache)) return Object.assign(JSON.parse(fm.readString(cache)), { stale: true })
    return null
  }
}

const open = (it) => BASE + '/companion.html?t=' + encodeURIComponent(TOKEN) + '&section=board' + (it ? '&ticket=' + encodeURIComponent(it.id) : '')
const openCal = (e) => (e && e.kind !== 'event' ? open(e) : BASE + '/companion.html?t=' + encodeURIComponent(TOKEN) + '&section=calendar')
const ago = (iso) => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000)
  return m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' days ago'
}

function row(parent, it, size, showLabel, inGroup) {
  const s = parent.addStack()
  s.layoutHorizontally()
  s.centerAlignContent()
  s.spacing = 6
  if (fam !== 'small') s.url = open(it)
  const dot = s.addText('●')
  dot.font = Font.systemFont(size - 4)
  dot.textColor = new Color(it.colour)
  const t = s.addText(it.title)
  t.font = Font.mediumSystemFont(size)
  t.textColor = new Color(C.text)
  t.lineLimit = 1
  if (showLabel) {
    s.addSpacer()
    const l = s.addText((it.project && !inGroup ? it.project + ' · ' : '') + it.label)
    l.font = Font.systemFont(size - 2)
    l.textColor = new Color(it.colour)
    l.lineLimit = 1
  } else s.addSpacer()
}

function section(parent, title, items, total, max, size, showLabel) {
  const h = parent.addText(title.toUpperCase())
  h.font = Font.semiboldSystemFont(size - 3)
  h.textColor = new Color(C.muted)
  parent.addSpacer(3)
  if (!items.length) {
    const e = parent.addText(title === 'Now' ? 'Nothing pressing' : 'Nothing in the next two weeks')
    e.font = Font.systemFont(size - 1)
    e.textColor = new Color(C.faint)
  }
  for (const it of items.slice(0, max)) {
    row(parent, it, size, showLabel)
    parent.addSpacer(3)
  }
  if (total > max && items.length) {
    const m = parent.addText('+' + (total - Math.min(max, items.length)) + ' more')
    m.font = Font.systemFont(size - 3)
    m.textColor = new Color(C.faint)
  }
}

function header(w, d) {
  const s = w.addStack()
  s.layoutHorizontally()
  s.centerAlignContent()
  const a = s.addText('mille-X')
  a.font = Font.boldSystemFont(13)
  a.textColor = new Color(C.accent)
  const ps = (d && d.projects) || []
  const sub = MODE === 'calendar' ? 'Calendar' : ps.length > 1 ? 'All projects' : ps.length ? ps[0].name : d && d.project
  if (fam !== 'small' && sub) {
    const p = s.addText('  ' + sub)
    p.font = Font.systemFont(12)
    p.textColor = new Color(C.muted)
    p.lineLimit = 1
  }
  s.addSpacer()
  if (d && d.stale) {
    const t = s.addText('laptop away · ' + ago(d.generated))
    t.font = Font.systemFont(10)
    t.textColor = new Color(C.faint)
  }
  w.addSpacer(6)
}


// ---------------------------------------------------------------- board summaries (every project)

const text = (parent, str, font, colour, lines) => {
  const t = parent.addText(str)
  t.font = font
  t.textColor = new Color(colour)
  t.lineLimit = lines || 1
  return t
}
const muted = (parent, str, size) => text(parent, str, Font.systemFont(size), C.faint)
const more = (parent, n, what, size) => {
  if (n > 0) muted(parent, '+' + n + ' more' + (what ? ' ' + what + (n === 1 ? '' : 's') : ''), size)
}

// "3 deadlines · 2 reminders", every project together
function totalLine(parent, d, size) {
  const t = text(parent, d.total.line, Font.semiboldSystemFont(size), d.total.alert || C.text, 2)
  t.minimumScaleFactor = 0.8
}

// ● Project   3 reminders · 1 deadline (stacked: the counts on a line of their own)
function projLine(parent, p, size, stacked) {
  const s = parent.addStack()
  s.layoutHorizontally()
  s.centerAlignContent()
  s.spacing = 5
  text(s, '●', Font.systemFont(size - 3), p.colour)
  text(s, p.name, Font.semiboldSystemFont(size), C.text)
  s.addSpacer()
  if (!stacked) {
    const l = text(s, p.line, Font.systemFont(size - 1), p.alert || C.muted)
    l.minimumScaleFactor = 0.85
    return
  }
  const r = parent.addStack()
  r.layoutHorizontally()
  r.addSpacer(size)
  const l = text(r, p.line, Font.systemFont(size - 1), p.alert || C.muted)
  l.minimumScaleFactor = 0.85
  r.addSpacer()
}

// the pressing tickets under their project's line, projects most pressing first; budget = lines
function grouped(parent, d, budget, size) {
  let used = 0
  let shown = 0
  for (const p of d.projects) {
    const mine = d.now.filter((it) => it.slug === p.slug)
    if (!mine.length) continue
    if (used + 2 > budget) break
    if (d.projects.length > 1) {
      projLine(parent, p, size, false)
      parent.addSpacer(2)
      used++
    }
    for (const it of mine) {
      if (used >= budget) break
      row(parent, it, size - 1, true, true)
      parent.addSpacer(2)
      used++
      shown++
    }
    parent.addSpacer(4)
  }
  more(parent, d.counts.now - shown, '', size - 3)
}

function boardSmall(w, d) {
  const ps = d.projects
  if (!ps.length) return void muted(w, 'Nothing pressing', 12)
  if (ps.length === 1) {
    projLine(w, ps[0], 12, true)
    w.addSpacer(6)
    for (const it of d.now.slice(0, 3)) {
      row(w, it, 11, false, true)
      w.addSpacer(2)
    }
    return
  }
  totalLine(w, d, 13)
  w.addSpacer(6)
  const show = ps.length <= 3 ? ps : ps.slice(0, 2)
  for (const p of show) {
    projLine(w, p, 12, true)
    w.addSpacer(4)
  }
  more(w, ps.length - show.length, 'project', 10)
}

function boardMedium(w, d) {
  const ps = d.projects
  if (!ps.length) return void muted(w, 'Nothing pressing', 13)
  let lines = 4
  totalLine(w, d, 14)
  w.addSpacer(6)
  const show = ps.length === 1 ? [] : ps.length <= 4 ? ps : ps.slice(0, 3)
  for (const p of show) {
    projLine(w, p, 13, false)
    w.addSpacer(4)
    lines--
  }
  if (show.length && ps.length > show.length) return void more(w, ps.length - show.length, 'project', 11)
  // room left: the most pressing tickets
  if (lines > 0) w.addSpacer(2)
  for (const it of d.now.slice(0, lines)) {
    row(w, it, 12, true)
    w.addSpacer(2)
  }
}

function boardLarge(w, d) {
  if (!d.projects.length) return void muted(w, 'Nothing pressing', 13)
  totalLine(w, d, 15)
  w.addSpacer(8)
  grouped(w, d, d.soon.length ? 10 : 15, 13)
  if (!d.soon.length) return
  w.addSpacer(6)
  section(w, 'Coming up', d.soon, d.counts.soon, 4, 13, true)
}

// extra large (iPad): a column per project, most pressing first
function boardXL(w, d) {
  const ps = d.projects
  if (ps.length < 2) {
    const s = w.addStack()
    s.layoutHorizontally()
    s.spacing = 18
    const l = s.addStack()
    l.layoutVertically()
    const r = s.addStack()
    r.layoutVertically()
    if (ps.length) {
      totalLine(l, d, 15)
      l.addSpacer(6)
    }
    section(l, 'Now', d.now, d.counts.now, ps.length ? 8 : 9, 14, true)
    l.addSpacer()
    section(r, 'Coming up', d.soon, d.counts.soon, 9, 14, true)
    r.addSpacer()
    return
  }
  totalLine(w, d, 15)
  w.addSpacer(8)
  const cols = ps.slice(0, 3)
  const s = w.addStack()
  s.layoutHorizontally()
  s.spacing = 16
  const width = Math.floor((680 - 16 * (cols.length - 1)) / cols.length)
  for (const p of cols) {
    const c = s.addStack()
    c.layoutVertically()
    c.size = new Size(width, 0)
    projLine(c, p, 14, true)
    c.addSpacer(6)
    const mine = d.now.filter((it) => it.slug === p.slug).concat(d.soon.filter((it) => it.slug === p.slug))
    for (const it of mine.slice(0, 8)) {
      row(c, it, 13, true, true)
      c.addSpacer(3)
    }
    if (!mine.length) muted(c, 'nothing pressing', 12)
    c.addSpacer()
  }
  if (ps.length > cols.length) {
    w.addSpacer(4)
    muted(w, '+ ' + ps.slice(3).map((p) => p.name + ': ' + p.line).join('  ·  '), 11)
  }
}

// Lock Screen: no colours; a line per project
function boardAccessory(w, d) {
  if (fam === 'accessoryCircular') {
    const t = w.addText(String(d ? d.counts.now : '–'))
    t.font = Font.boldSystemFont(22)
    t.centerAlignText()
    return
  }
  if (!d) return void w.addText('mille-X: laptop away')
  const ps = d.projects || []
  if (fam === 'accessoryInline') return void w.addText(d.total ? d.total.line : d.counts.now + ' pressing')
  if (!ps.length) return void w.addText('Nothing pressing')
  const lines = ps.length === 1 ? [ps[0].line].concat(d.now.slice(0, 2).map((it) => it.title)) : (ps.length <= 3 ? ps : ps.slice(0, 2)).map((p) => p.name + ': ' + p.line)
  if (ps.length > 3) lines.push('+' + (ps.length - 2) + ' more projects')
  for (const l of lines) {
    const t = w.addText(l)
    t.font = Font.systemFont(12)
    t.lineLimit = 1
  }
}

// ---------------------------------------------------------------- calendar (Parameter: calendar)
// "2 events · 1 deadline"
function daySummary(day) {
  const n = { event: 0, deadline: 0, remind: 0 }
  for (const e of day.entries) n[e.kind] = (n[e.kind] || 0) + 1
  const p = (k, one) => (n[k] ? n[k] + ' ' + one + (n[k] === 1 ? '' : 's') : '')
  return [p('event', 'event'), p('deadline', 'deadline'), p('remind', 'reminder')].filter(Boolean).join(' · ')
}
const dayName = (day) => day.label.split(' (')[0]
const dayColour = (day) => (day.label === 'Today' ? C.accent : C.muted)

// the days ahead, a line of counts each
function daySummaries(parent, days, max, size, stacked, noMore) {
  for (const day of days.slice(0, max)) {
    const alert = day.entries.find((e) => e.alert)
    if (stacked) {
      text(parent, dayName(day), Font.semiboldSystemFont(size - 1), dayColour(day))
      text(parent, daySummary(day), Font.systemFont(size - 1), (alert && alert.alert) || C.text)
      parent.addSpacer(4)
    } else {
      const s = parent.addStack()
      s.layoutHorizontally()
      s.spacing = 6
      text(s, dayName(day), Font.semiboldSystemFont(size - 1), dayColour(day))
      s.addSpacer()
      text(s, daySummary(day), Font.systemFont(size - 1), (alert && alert.alert) || C.text)
      parent.addSpacer(3)
    }
  }
  if (!noMore) more(parent, days.length - max, 'day', size - 3)
}

// small: what's next, then the next days counted
function calendarSmall(w, days) {
  if (!days.length) return void muted(w, 'Nothing on in the next two weeks', 12)
  const e = days[0].entries[0]
  text(w, (days[0].label === 'Today' ? '' : dayName(days[0]) + ' ') + e.time, Font.mediumMonospacedSystemFont(11), e.alert || dayColour(days[0]))
  text(w, e.title, Font.semiboldSystemFont(13), e.alert || C.text, 2)
  w.addSpacer(6)
  daySummaries(w, days, 2, 12, true)
}

// medium: the days counted on the left, the next few on the right
function calendarMedium(w, days) {
  if (!days.length) return void muted(w, 'Nothing on in the next two weeks', 13)
  const s = w.addStack()
  s.layoutHorizontally()
  s.spacing = 14
  const l = s.addStack()
  l.layoutVertically()
  l.size = new Size(118, 0)
  daySummaries(l, days, 3, 12, true, true)
  l.addSpacer()
  const r = s.addStack()
  r.layoutVertically()
  agendaList(r, days, 4, 12, true)
  r.addSpacer()
}


function calRow(parent, e, size, icons) {
  const s = parent.addStack()
  s.layoutHorizontally()
  s.centerAlignContent()
  s.spacing = 6
  if (fam !== 'small') s.url = openCal(e)
  const bar = s.addText('▍')
  bar.font = Font.systemFont(size)
  bar.textColor = new Color(e.colour)
  const t = s.addText(e.time)
  t.font = Font.mediumMonospacedSystemFont(size - 2)
  t.textColor = new Color(e.alert || C.muted)
  t.lineLimit = 1
  const n = s.addText((icons ? e.icon + ' ' : '') + e.title)
  n.font = Font.mediumSystemFont(size)
  n.textColor = new Color(e.alert || C.text)
  n.lineLimit = 1
  s.addSpacer()
}

function agendaList(parent, days, maxRows, size, icons) {
  const total = days.reduce((n, d) => n + d.entries.length, 0)
  if (!total) {
    const e = parent.addText('Nothing on in the next two weeks')
    e.font = Font.systemFont(size - 1)
    e.textColor = new Color(C.faint)
    return
  }
  let rows = 0
  for (const day of days) {
    if (rows >= maxRows - 1) break
    const h = parent.addText(day.label)
    h.font = Font.semiboldSystemFont(size - 3)
    h.textColor = new Color(day.label === 'Today' ? C.accent : C.muted)
    h.lineLimit = 1
    parent.addSpacer(2)
    for (const e of day.entries) {
      if (rows >= maxRows) break
      calRow(parent, e, size, icons)
      parent.addSpacer(2)
      rows++
    }
    parent.addSpacer(4)
  }
  if (total > rows) {
    const m = parent.addText('+' + (total - rows) + ' more')
    m.font = Font.systemFont(size - 3)
    m.textColor = new Color(C.faint)
  }
}

function calendarBody(w, d) {
  const days = d.days || []
  if (fam === 'small') calendarSmall(w, days)
  else if (fam === 'medium') calendarMedium(w, days)
  else if (fam === 'extraLarge') {
    // two columns: the days split where the rows are about even
    const all = days.reduce((n, x) => n + x.entries.length, 0)
    let acc = 0
    let cut = days.length
    for (let i = 0; i < days.length; i++) {
      acc += days[i].entries.length
      if (acc >= all / 2) { cut = i + 1; break }
    }
    const s = w.addStack()
    s.layoutHorizontally()
    s.spacing = 18
    const l = s.addStack()
    l.layoutVertically()
    const r = s.addStack()
    r.layoutVertically()
    agendaList(l, days.slice(0, cut), 12, 14, true)
    l.addSpacer()
    if (cut < days.length) agendaList(r, days.slice(cut), 12, 14, true)
    r.addSpacer()
  } else agendaList(w, days, 11, 13, true)
}

function calendarAccessory(w, d) {
  const next = d ? (d.days || []).flatMap((x) => x.entries.map((e) => Object.assign({ day: x.label }, e))) : []
  if (fam === 'accessoryCircular') {
    const today = d && d.days && d.days[0] && d.days[0].label === 'Today' ? d.days[0].entries.length : 0
    const t = w.addText(String(d ? today : '–'))
    t.font = Font.boldSystemFont(22)
    t.centerAlignText()
    return
  }
  if (!next.length) w.addText(d ? 'Nothing on' : 'mille-X: laptop away')
  for (const e of next.slice(0, fam === 'accessoryInline' ? 1 : 3)) {
    const t = w.addText((e.day === 'Today' ? '' : e.day.split(' (')[0] + ' ') + (e.allDay ? '' : e.time.split('–')[0] + ' ') + e.title)
    t.font = Font.systemFont(12)
    t.lineLimit = 1
  }
}

async function build() {
  const d = await load()
  const w = new ListWidget()
  w.url = MODE === 'calendar' ? openCal(null) : open(null)
  w.refreshAfterDate = new Date(Date.now() + (updated ? 1 : 15) * 60000)
  if (MODE === 'calendar' && fam.startsWith('accessory')) {
    calendarAccessory(w, d)
    return w
  }
  if (fam.startsWith('accessory')) {
    boardAccessory(w, d)
    return w
  }
  w.backgroundColor = new Color(C.bg)
  w.setPadding(12, 14, 12, 14)
  header(w, d)
  if (!d) {
    const t = w.addText("Can't reach the laptop yet. Is mille-X running, and the iPad on the same network (or Tailscale)?")
    t.font = Font.systemFont(12)
    t.textColor = new Color(C.muted)
    return w
  }
  // a copy kept from before the summaries (laptop away since): the plain list
  if (MODE !== 'calendar' && !d.projects) d.projects = []
  if (MODE === 'calendar') calendarBody(w, d)
  else if (!d.total) section(w, 'Now', d.now, d.counts.now, fam === 'large' || fam === 'extraLarge' ? 9 : 4, 13, fam !== 'small')
  else if (fam === 'small') boardSmall(w, d)
  else if (fam === 'medium') boardMedium(w, d)
  else if (fam === 'extraLarge') boardXL(w, d)
  else boardLarge(w, d)
  w.addSpacer()
  return w
}

let show = true
if (!config.runsInWidget) {
  // run in Scriptable: preview either
  const a = new Alert()
  a.title = 'mille-X widget preview'
  a.addAction('Board')
  a.addAction('Calendar')
  a.addCancelAction('Cancel')
  const i = await a.presentSheet()
  if (i === 1) MODE = 'calendar'
  show = i !== -1
}
if (show) {
  const widget = await build()
  if (config.runsInWidget) Script.setWidget(widget)
  else await widget.presentLarge()
}
Script.complete()
`
}
