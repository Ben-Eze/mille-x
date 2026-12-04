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

function row(parent, it, size, showLabel) {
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
    const l = s.addText((it.project ? it.project + ' · ' : '') + it.label)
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
  const sub = MODE === 'calendar' ? 'Calendar' : d && d.project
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


// ---------------------------------------------------------------- calendar (Parameter: calendar)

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
  if (fam === 'small') agendaList(w, days, 4, 12, false)
  else if (fam === 'medium') agendaList(w, days, 4, 13, true)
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
  if (fam === 'accessoryInline' || fam === 'accessoryRectangular' || fam === 'accessoryCircular') {
    // Lock Screen: the top one or two, no colours
    const top = d ? d.now.concat(d.soon) : []
    if (fam === 'accessoryCircular') {
      const t = w.addText(String(d ? d.counts.now : '–'))
      t.font = Font.boldSystemFont(22)
      t.centerAlignText()
      return w
    }
    if (!top.length) w.addText(d ? 'Nothing pressing' : 'mille-X: laptop away')
    for (const it of top.slice(0, fam === 'accessoryInline' ? 1 : 3)) {
      const t = w.addText(it.title + (it.why === 'doing' || it.why === 'todo' ? '' : ' · ' + it.label))
      t.font = Font.systemFont(12)
      t.lineLimit = 1
    }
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
  if (MODE === 'calendar') calendarBody(w, d)
  else if (fam === 'small') {
    section(w, 'Now', d.now, d.counts.now, 4, 12, false)
  } else if (fam === 'medium') {
    const both = d.now.slice(0, 4)
    section(w, 'Now', both, d.counts.now, 4, 13, true)
  } else if (fam === 'extraLarge') {
    const s = w.addStack()
    s.layoutHorizontally()
    s.spacing = 18
    const l = s.addStack()
    l.layoutVertically()
    const r = s.addStack()
    r.layoutVertically()
    section(l, 'Now', d.now, d.counts.now, 9, 14, true)
    l.addSpacer()
    section(r, 'Coming up', d.soon, d.counts.soon, 9, 14, true)
    r.addSpacer()
  } else {
    section(w, 'Now', d.now, d.counts.now, 6, 13, true)
    w.addSpacer(8)
    section(w, 'Coming up', d.soon, d.counts.soon, 4, 13, true)
  }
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
