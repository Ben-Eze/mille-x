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
// Parameter: empty = the board (the week runway: what's late, then the next 7 days) · calendar = the calendar's next two weeks.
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
  const sub = MODE === 'calendar' ? 'Calendar' : d && d.week ? 'This week' : ps.length > 1 ? 'All projects' : ps.length ? ps[0].name : d && d.project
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

// ---------------------------------------------------------------- week runway (the board)
// Late, then today and the next six days as columns: ticket deadlines are squares and reminders rings (the project's
// colour; ringing = filled yellow, overdue = red), events are bars (the event type's colour).

function icon(parent, name, colour, size) {
  const sym = SFSymbol.named(name)
  if (!sym) return null
  sym.applyFont(Font.semiboldSystemFont(size))
  const img = parent.addImage(sym.image)
  img.tintColor = new Color(colour)
  img.imageSize = new Size(size, size)
  return img
}

// a ticket from "Now": what it is, as a short label ("5 h late", "Ringing", "Doing")
function heroLabel(it) {
  const l = it.label.split(' · ')[0].replace('★ ', '')
  if (it.why === 'overdue') return ['flag.fill', l.replace(/^overdue /, '') + ' late']
  if (it.why === 'reminder') return ['bell.fill', 'Ringing']
  if (it.why === 'due') return ['flag.fill', 'Due ' + l.replace(/^due /, '')]
  if (it.why === 'doing') return ['play.fill', 'Doing']
  if (it.why === 'high') return ['exclamationmark', 'High priority']
  return [it.label.includes('★') ? 'star.fill' : 'circle', 'To do']
}
const alarm = (it) => it && (it.why === 'overdue' || it.why === 'reminder' || it.why === 'due')

// the next thing with a time, from now on
function nextUp(d) {
  const now = Date.now()
  for (const c of d.week.slice(1)) for (const m of c.marks) if (!m.allDay && Date.parse(m.at) > now) return Object.assign({ day: c }, m)
  return null
}
const whenText = (m) => (m.day.today ? '' : m.day.short + ' ') + m.time.split('–')[0]
const markUrl = (m) => (m.kind === 'event' ? openCal(m) : open(m))

function markStack(parent, m, o) {
  const s = parent.addStack()
  if (m.kind === 'event') {
    s.size = new Size(o.bar[0], o.bar[1])
    s.cornerRadius = o.bar[1] / 2
    s.backgroundColor = new Color(m.colour, 0.9)
    return s
  }
  s.size = new Size(o.mark, o.mark)
  const c = new Color(m.alert || m.colour)
  if (m.kind === 'deadline') {
    s.cornerRadius = 3
    s.backgroundColor = c
  } else {
    s.cornerRadius = o.mark / 2
    s.borderWidth = 2
    s.borderColor = c
    if (m.alert) s.backgroundColor = c
  }
  return s
}

// o: { colW, h, mark, bar: [w, h], dates, names }
function runwayStack(parent, d, o) {
  const row = parent.addStack()
  row.layoutHorizontally()
  row.spacing = 2
  for (const c of d.week) {
    const col = row.addStack()
    col.layoutVertically()
    col.centerAlignContent()
    col.size = new Size(o.colW, o.h)
    col.cornerRadius = 6
    col.setPadding(4, 0, 3, 0)
    if (c.late) col.backgroundColor = c.marks.length ? new Color('#FF8A8A', 0.16) : new Color('#FFFFFF', 0.04)
    else if (c.today) col.backgroundColor = new Color('#F2A541', 0.13)
    col.addSpacer()
    const room = Math.max(1, Math.floor((o.h - 19 - (o.dates ? 11 : 0)) / (o.mark + 3)))
    const shown = c.marks.length > room ? c.marks.slice(0, room - 1) : c.marks
    if (shown.length < c.marks.length) {
      const t = text(col, '+' + (c.marks.length - shown.length), Font.semiboldSystemFont(9), C.muted)
      t.centerAlignText()
      col.addSpacer(2)
    }
    for (const m of shown) {
      markStack(col, m, o)
      col.addSpacer(3)
    }
    const colour = c.late ? (c.marks.length ? '#FF8A8A' : C.faint) : c.today ? C.accent : C.faint
    const t = text(col, o.names ? c.short : c.letter, Font.semiboldSystemFont(10), colour)
    t.centerAlignText()
    if (o.dates) {
      const n = text(col, c.late ? 'late' : String(c.date), Font.systemFont(9), C.faint)
      n.centerAlignText()
    }
  }
  return row
}

// the most pressing line on small: an alarm, else the next timed thing, else what you're doing
function headline(parent, d, size) {
  const it = d.now[0]
  const nx = nextUp(d)
  const s = parent.addStack()
  s.layoutHorizontally()
  s.centerAlignContent()
  s.spacing = 5
  if (alarm(it) || (it && !nx)) {
    const [sym, label] = heroLabel(it)
    icon(s, sym, it.colour, size - 1)
    text(s, it.title + (alarm(it) ? ' · ' + label : ''), Font.semiboldSystemFont(size), it.colour)
  } else if (nx) {
    icon(s, nx.kind === 'event' ? 'calendar' : nx.kind === 'remind' ? 'bell.fill' : 'flag.fill', C.accent, size - 1)
    text(s, whenText(nx) + ' ' + nx.title, Font.semiboldSystemFont(size), C.accent)
  } else text(s, 'Clear week', Font.semiboldSystemFont(size), C.muted)
  s.addSpacer()
}

// a ticket from "Now", large: its label, title (up to 3 lines) and project
function hero(parent, it, size) {
  const [sym, label] = heroLabel(it)
  const l = parent.addStack()
  l.layoutHorizontally()
  l.centerAlignContent()
  l.spacing = 4
  icon(l, sym, it.colour, 11)
  text(l, label, Font.boldSystemFont(12), it.colour)
  parent.addSpacer(4)
  text(parent, it.title, Font.heavySystemFont(size), C.text, 3).minimumScaleFactor = 0.85
  if (it.project) {
    parent.addSpacer(3)
    text(parent, it.project, Font.semiboldSystemFont(11), it.pcolour || C.muted)
  }
}

// one entry in the day list under the runway
function runRow(parent, m, late, size) {
  const s = parent.addStack()
  s.layoutHorizontally()
  s.centerAlignContent()
  s.spacing = 6
  s.url = markUrl(m)
  if (m.kind === 'event') {
    const b = s.addStack()
    b.size = new Size(11, 11)
    b.centerAlignContent()
    markStack(b, m, { bar: [11, 4] })
  } else icon(s, m.kind === 'remind' ? 'bell.fill' : 'flag.fill', m.alert || m.colour, 11)
  text(s, m.title, Font.mediumSystemFont(size), m.alert || C.text)
  s.addSpacer()
  text(s, late ? 'late' : m.time, Font.systemFont(size - 1), m.alert || C.muted)
}

// the days under the runway, a heading each; budget = lines
function dayList(parent, d, budget, size) {
  let used = 0
  let left = 0
  for (const c of d.week) {
    if (!c.marks.length) continue
    if (used + 2 > budget) {
      left += c.marks.length
      continue
    }
    const h = text(parent, c.late ? 'Late' : c.today ? 'Today' : c.short + ' ' + c.date, Font.boldSystemFont(size - 2), c.late ? '#FF8A8A' : c.today ? C.accent : C.muted)
    parent.addSpacer(2)
    used++
    for (const m of c.marks) {
      if (used >= budget) {
        left++
        continue
      }
      runRow(parent, m, c.late, size)
      parent.addSpacer(3)
      used++
    }
    parent.addSpacer(3)
  }
  if (!used) muted(parent, 'Nothing on this week', size - 1)
  more(parent, left, '', size - 3)
}

function staleOr(parent, d, str, size) {
  text(parent, d.stale ? 'laptop away · ' + ago(d.generated) : str, Font.systemFont(size), C.muted).minimumScaleFactor = 0.8
}

function runwaySmall(w, d) {
  headline(w, d, 12)
  w.addSpacer()
  runwayStack(w, d, { colW: 15, h: 84, mark: 10, bar: [13, 4] })
  w.addSpacer(5)
  staleOr(w, d, d.weekLine || '', 11)
}

function runwayMedium(w, d) {
  const s = w.addStack()
  s.layoutHorizontally()
  s.spacing = 12
  const l = s.addStack()
  l.layoutVertically()
  l.size = new Size(114, 0)
  const it = d.now[0]
  const nx = nextUp(d)
  if (it) hero(l, it, 15)
  else if (nx) {
    text(l, whenText(nx), Font.boldSystemFont(12), C.accent)
    l.addSpacer(4)
    text(l, nx.title, Font.heavySystemFont(15), C.text, 3)
  } else text(l, 'Clear week', Font.heavySystemFont(15), C.muted)
  l.addSpacer()
  if (d.stale) staleOr(l, d, '', 10)
  else if (it && nx) {
    text(l, 'Next', Font.systemFont(11), C.muted)
    text(l, whenText(nx) + ' ' + nx.title, Font.semiboldSystemFont(12), C.text)
  } else staleOr(l, d, d.weekLine || '', 10)
  runwayStack(s, d, { colW: 21, h: 130, mark: 10, bar: [13, 4], dates: true })
}

function runwayLarge(w, d) {
  runwayStack(w, d, { colW: 36, h: 96, mark: 13, bar: [18, 5], dates: true, names: true })
  w.addSpacer(10)
  const it = d.now[0]
  if (it && !alarm(it)) {
    // what you're doing (alarms are already in the list)
    const [sym, label] = heroLabel(it)
    const s = w.addStack()
    s.layoutHorizontally()
    s.centerAlignContent()
    s.spacing = 6
    s.url = open(it)
    icon(s, sym, it.colour, 11)
    text(s, it.title, Font.semiboldSystemFont(13), C.text)
    s.addSpacer()
    text(s, label, Font.systemFont(12), it.colour)
    w.addSpacer(8)
  }
  dayList(w, d, it && !alarm(it) ? 9 : 10, 12)
}

function runwayXL(w, d) {
  runwayStack(w, d, { colW: 83, h: 110, mark: 13, bar: [22, 5], dates: true, names: true })
  w.addSpacer(12)
  const s = w.addStack()
  s.layoutHorizontally()
  s.spacing = 18
  const l = s.addStack()
  l.layoutVertically()
  l.size = new Size(330, 0)
  const r = s.addStack()
  r.layoutVertically()
  dayList(l, d, 10, 13)
  l.addSpacer()
  section(r, 'Now', d.now, d.counts.now, 8, 13, true)
  r.addSpacer()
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
  const runway = MODE !== 'calendar' && d && d.week && d.week.length
  if (!runway || fam === 'large' || fam === 'extraLarge') header(w, d)
  if (!d) {
    const t = w.addText("Can't reach the laptop yet. Is mille-X running, and the iPad on the same network (or Tailscale)?")
    t.font = Font.systemFont(12)
    t.textColor = new Color(C.muted)
    return w
  }
  if (MODE === 'calendar') calendarBody(w, d)
  // a copy kept from before the runway (laptop away since): the plain list
  else if (!runway) section(w, 'Now', d.now, d.counts.now, fam === 'large' || fam === 'extraLarge' ? 9 : 4, 13, fam !== 'small')
  else if (fam === 'small') runwaySmall(w, d)
  else if (fam === 'medium') runwayMedium(w, d)
  else if (fam === 'extraLarge') runwayXL(w, d)
  else runwayLarge(w, d)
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
