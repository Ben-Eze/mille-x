// P11 helpers shared by the Board pane, the T.7 chip, O9 New ticket, the palette and the shelf: context capture from
// whatever you're looking at, reopening a reference at its source, promoting, copying and sending to Claude Code.
import { DEFAULT_TIERS, DEFAULT_WORK_HOURS, DONE_FOLD_DAYS, nextWorkDay, remindAfterDeadline, STATUSES, STATUS_LABEL, branchName, isNow, type DeadlineTier, type WorkHours, nowJoke, rankBetween, ticketAlert, ticketAsText, type Ticket, type TicketRef, type TicketStatus } from '@shared/tickets'
import type { Clip } from '@shared/types'
import { META, typeOf } from '@/panes/registry'
import { useStore, activePane, claudeTerminal, copyState, type PaneStates } from './store'
import { api, itemById, shortLabel, useData } from './data'
import { openItem, openUrl } from './open'
import { useTabs } from './browser'
import { clock, whenLabel, type WhenDefaults } from '@shared/when'
import { create } from 'zustand'
import { ptyWrite } from '@/components/Terminal'
import { rememberTicketCopy } from './clips'
import { deletedToast } from './trash'

const S = useStore.getState

export { TYPE_COLOUR } from '@shared/tickets'

export const tickets = (): Ticket[] => useData.getState().data?.tickets ?? []
export const ticketByKey = (key: string | null | undefined): Ticket | undefined => (key ? tickets().find((t) => t.key === key) : undefined)
export const starred = (): Ticket[] => tickets().filter((t) => t.star && t.status !== 'done')

export const nextStatus = (s: TicketStatus): TicketStatus | null => STATUSES[STATUSES.indexOf(s) + 1] ?? null
export const prevStatus = (s: TicketStatus): TicketStatus | null => STATUSES[STATUSES.indexOf(s) - 1] ?? null

export async function updateTicket(key: string, patch: Partial<Ticket>, note?: string): Promise<void> {
  await api('board:update', key, patch, note)
}

/** Move a ticket to another column (at the top of Done / the bottom of the others). */
export async function moveTo(t: Ticket, status: TicketStatus): Promise<void> {
  if (status === t.status) return
  const col = tickets().filter((x) => x.status === status && x.key !== t.key)
  const rank = status === 'done' ? (col.length ? Math.min(...col.map((x) => x.rank)) - 1000 : 1000) : col.length ? Math.max(...col.map((x) => x.rank)) + 1000 : 1000
  await api('board:move', [{ key: t.key, status, rank }])
  S().toast(`${t.key} → ${STATUS_LABEL[status]}`, 'ok')
}

/** Promote: Backlog → To do → Doing → Done. */
export async function promote(t: Ticket): Promise<void> {
  const n = nextStatus(t.status)
  if (n) await moveTo(t, n)
}

export async function toggleStar(t: Ticket): Promise<void> {
  await updateTicket(t.key, { star: !t.star })
}

// ------------------------------------------------------------------------------------------------ references

/** Open a reference where it came from: the paper at its page, the web page, the note, the code line, the clip. */
export function openRef(r: TicketRef): void {
  const s = S()
  if (r.kind === 'item' && r.item) {
    const it = itemById(r.item)
    if (!it) return s.toast('That item is no longer in the library', 'warn')
    openItem(it, { how: 'open' })
    if (r.page) s.setPane('reader', { gotoPage: r.page })
    return
  }
  if (r.kind === 'url' && r.url) return openUrl(r.url)
  if (r.kind === 'note' && r.note) {
    s.setPane('notes', { note: r.note })
    return s.openPane('notes')
  }
  if (r.kind === 'code' && r.file) {
    s.setPane('code', { file: r.file, sel: r.line ? [r.line, r.line] : null })
    return s.openPane('code')
  }
  if (r.kind === 'clip') return s.open({ id: 'clips', props: { q: r.label.slice(0, 20) } })
}

const quote = (text: string, src: string): string => `> ${text.trim().replace(/\r?\n/g, '\n> ')}\n>\n> — ${src}\n`

export interface TicketDraft {
  title: string
  body: string
  refs: TicketRef[]
  /** what the context came from, for the O9 header */
  from: string
  /** the text came from the clipboard rather than a selection */
  fromClipboard?: boolean
  /** where you were (paper + page, web page, note, code line), not added: O9's context button adds it */
  context?: { refs: TicketRef[]; from: string }
}

/**
 * For O9, called before the overlay opens (so focus and selection haven't moved yet). Selected text comes in as a quote
 * with a reference back to its source (paper + page, web page, note, code file:line): selecting is asking for it.
 * Without a selection the ticket starts empty, and where you were is only offered (`context`), since a ticket is
 * often about something else. `fromApp`: Ctrl+Alt+N pressed in another app, whose copied text is quoted.
 */
export async function gatherContext(fromApp = false): Promise<TicketDraft> {
  const id = activePane()
  const a = id ? typeOf(id) : null
  // this copy's state, under its type's key
  const st = { ...S().panes, ...(id && a ? { [a]: copyState(id, a) } : {}) } as PaneStates
  const domSel = window.getSelection()
  let text = domSel?.toString().trim() ?? ''
  const it = itemById(useData.getState().current)
  const refs: TicketRef[] = []
  let src = a ? META[typeOf(a)].name : 'mille-X'

  if (a === 'reader' && it) {
    const pageEl = (domSel?.anchorNode instanceof Element ? domSel.anchorNode : domSel?.anchorNode?.parentElement)?.closest?.('[data-page]') as HTMLElement | null
    const page = Number(pageEl?.dataset.page) || it.page || undefined
    const label = `${shortLabel(it).split(' · ')[0]}${page ? ` p.${page}` : ''}`
    refs.push({ kind: 'item', label, item: it.id, page })
    src = label
  } else if (a === 'browser') {
    const tab = useTabs.getState().tabs.find((t) => t.id === (st.browser.tabId ?? useTabs.getState().active))
    if (tab) {
      text = String((await window.millex?.invoke('view:exec', tab.id, 'window.getSelection().toString()').catch(() => '')) ?? '').trim()
      const bi = itemById(tab.itemId)
      const host = (() => { try { return new URL(tab.url).hostname.replace(/^www\./, '') } catch { return tab.url } })()
      if (bi) refs.push({ kind: 'item', label: shortLabel(bi).split(' · ')[0], item: bi.id })
      else refs.push({ kind: 'url', label: tab.title ? `${tab.title.slice(0, 40)} · ${host}` : host, url: tab.url })
      src = bi ? shortLabel(bi) : host
    }
  } else if (a === 'code' && st.code.file) {
    const name = st.code.file.split(/[\\/]/).pop() ?? st.code.file
    const line = st.code.sel?.[0]
    const label = `${name}${line ? `:${line}${st.code.sel && st.code.sel[1] > line ? '-' + st.code.sel[1] : ''}` : ''}`
    refs.push({ kind: 'code', label, file: st.code.file, line })
    src = label
  } else if (a === 'notes' && st.notes.note) {
    const n = useData.getState().data?.notes.find((x) => x.name === st.notes.note)
    refs.push({ kind: 'note', label: n?.title ?? st.notes.note, note: st.notes.note })
    src = n?.title ?? 'note'
  } else if (it) {
    refs.push({ kind: 'item', label: shortLabel(it).split(' · ')[0], item: it.id })
    src = shortLabel(it)
  }

  if (fromApp) {
    // from another app: what you copied there, with nothing about where mille-X happened to be
    const clip = window.millex ? (await api<string>('clipboard:read').catch(() => '')).trim() : ''
    return { title: '', body: clip && clip.length < 4000 ? `${clip}\n` : '', refs: [], from: '', fromClipboard: !!clip && clip.length < 4000 }
  }
  if (text) return { title: '', body: quote(text, src), refs, from: src }
  return { title: '', body: '', refs: [], from: '', context: refs.length ? { refs, from: src } : undefined }
}

/** O9 from a shelf card. */
export function draftFromClip(c: Clip): TicketDraft {
  const refs: TicketRef[] = [{ kind: 'clip', label: c.src.slice(0, 50), clip: c.id }]
  if (c.srcItem) refs.unshift({ kind: 'item', label: shortLabel(itemById(c.srcItem) ?? ({ title: c.src, authors: [] } as never)).split(' · ')[0], item: c.srcItem, page: Number(c.locator) || undefined })
  else if (c.url) refs.unshift({ kind: 'url', label: c.src.slice(0, 50), url: c.url })
  else if (c.locator && /:\d+$/.test(c.locator) && c.srcPane && typeOf(c.srcPane) === 'code') {
    const m = c.locator.match(/^(.*):(\d+)$/)!
    refs.unshift({ kind: 'code', label: c.src, file: m[1], line: Number(m[2]) })
  }
  return { title: '', body: quote(c.text, c.src), refs, from: c.src }
}

export async function newTicket(fromApp = false): Promise<void> {
  const draft = await gatherContext(fromApp)
  S().open({ id: 'newTicket', props: { draft } })
}

// ------------------------------------------------------------------------------------------------ clipboard + Claude

export type CopyKind = 'key' | 'commit' | 'branch' | 'markdown' | 'text'
export const COPY_LABEL: Record<CopyKind, string> = { key: 'Key', commit: 'Commit prefix', branch: 'Branch name', markdown: 'Markdown link', text: 'Whole ticket as text' }

export function copyTicket(t: Ticket, kind: CopyKind): void {
  const d = useData.getState().data
  const path = d ? `${d.researchRoot}\\projects\\${d.project.slug}\\tickets\\${t.key}.md` : ''
  const text = {
    key: t.key,
    commit: `${t.key}: ${t.title}`,
    branch: branchName(t),
    // <…> keeps a path with spaces (OneDrive - Imperial College London) one link
    markdown: `[${t.key}: ${t.title.replace(/[[\]]/g, '')}](<${path.replace(/\\/g, '/')}>)`,
    text: ticketAsText(t)
  }[kind]
  void api('clipboard:write', text)
  if (kind === 'key' || kind === 'commit' || kind === 'markdown') rememberTicketCopy(t.key, text) // pastes into a note as the ticket's chip
  S().toast(`Copied ${COPY_LABEL[kind].toLowerCase()} · ${text.length > 50 ? text.slice(0, 50) + '…' : text}`, 'ok')
}

/** D32 · delete a ticket: into this project's Recently deleted (tickets\_trash\), with a toast linking there. */
export async function deleteTicket(t: Ticket): Promise<void> {
  await api('board:delete', t.key)
  const b = S().panes.board
  if (b.detail === t.key || b.sel === t.key) S().setPane('board', { detail: b.detail === t.key ? null : b.detail, sel: b.sel === t.key ? null : b.sel })
  deletedToast(`${t.key} “${t.title}”`, 'ticket')
}

export function ticketPath(t: Ticket): string {
  const d = useData.getState().data
  return d ? `${d.researchRoot}\\projects\\${d.project.slug}\\tickets\\${t.key}.md` : `${t.key}.md`
}

/** Paste a one-line instruction into the Claude Code terminal pointing at the ticket file (not submitted). */
export function sendToClaude(t: Ticket): void {
  const s = S()
  if (!s.layout.focus.slots.includes('claude')) s.openPane('claude', 'beside')
  s.setPane('claude', { tab: 'code' })
  setTimeout(() => ptyWrite(claudeTerminal(), `Work on ticket ${t.key} (${t.title.replace(/["\r\n]/g, ' ')}); details in "${ticketPath(t)}". Start commit messages with "${t.key}: " and write "fixes ${t.key}" when it's done. `), 400)
  s.toast(`${t.key} pasted into Claude Code · press Enter to send`, 'ok')
}

// ------------------------------------------------------------------------------------------------ what the board shows

const matches = (t: Ticket, q: string): boolean => {
  if (!q.trim()) return true
  const hay = `${t.key} ${t.title} ${t.labels.map((l) => '#' + l).join(' ')} ${t.type} ${t.high ? '!high' : ''} ${t.star ? '*star' : ''} ${t.body}`.toLowerCase()
  return q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w))
}

/** The four columns as shown: filtered, ranked, and Done folded to the last two weeks unless "all done" is on. */
export function boardColumns(): { status: TicketStatus; tickets: Ticket[]; folded: number }[] {
  const st = S().panes.board
  const list = tickets().filter((t) => matches(t, st.filter))
  const cutoff = Date.now() - DONE_FOLD_DAYS * 86_400_000
  return STATUSES.map((status) => {
    let col = list.filter((t) => t.status === status).sort((a, b) => a.rank - b.rank)
    let folded = 0
    if (status === 'done' && !st.allDone) {
      const keep = col.filter((t) => Date.parse(t.done ?? t.updated) >= cutoff)
      folded = col.length - keep.length
      col = keep
    }
    return { status, tickets: col, folded }
  })
}

/** Keyboard selection on the board (arrows). */
export function moveSelection(dx: number, dy: number): void {
  const cols = boardColumns()
  const st = S().panes.board
  let ci = cols.findIndex((c) => c.tickets.some((t) => t.key === st.sel))
  let ri = ci >= 0 ? cols[ci].tickets.findIndex((t) => t.key === st.sel) : 0
  if (ci < 0) {
    ci = Math.max(0, cols.findIndex((c) => c.tickets.length))
    ri = 0
  } else if (dx) {
    let n = ci + dx
    while (n >= 0 && n < cols.length && !cols[n].tickets.length) n += dx
    if (n >= 0 && n < cols.length) {
      ci = n
      ri = Math.min(ri, cols[n].tickets.length - 1)
    }
  } else ri = Math.max(0, Math.min(cols[ci].tickets.length - 1, ri + dy))
  const key = cols[ci]?.tickets[ri]?.key ?? null
  S().setPane('board', { sel: key, ...(S().panes.board.detail ? { detail: key } : {}) })
  if (key) document.querySelector(`[data-ticket="${key}"]`)?.scrollIntoView({ block: 'nearest' })
}

/** Shift+Up/Down: move the selected card within its column. */
export async function reorderSelected(dir: -1 | 1): Promise<void> {
  const t = ticketByKey(S().panes.board.sel)
  if (!t) return
  const col = boardColumns().find((c) => c.status === t.status)!.tickets
  const i = col.findIndex((x) => x.key === t.key)
  const j = i + dir
  if (j < 0 || j >= col.length) return
  const rank = dir < 0 ? rankBetween(col[j - 1]?.rank, col[j].rank) : rankBetween(col[j].rank, col[j + 1]?.rank)
  await api('board:move', [{ key: t.key, status: t.status, rank }])
}

// ------------------------------------------------------------------------------------------------ P11.6 reminders

const at = (days: number, h: number, m = 0, base = new Date()): Date => {
  const d = new Date(base)
  d.setDate(d.getDate() + days)
  d.setHours(h, m, 0, 0)
  return d
}
/** Days from today to the next given weekday (0 = Sunday), 1–7: "Friday" on a Friday means next week's. */
const toWeekday = (wd: number, base = new Date()): number => ((wd - base.getDay() + 7) % 7) || 7

/** One-click times for the detail pane; ones already past are left out. */
export function quickTimes(kind: 'remind' | 'deadline', now = new Date()): { label: string; iso: string }[] {
  // Presets follow the working day (Settings › Board): reminders start it, deadlines end it.
  const { remind: [sh, sm], deadline: [eh, em] } = workDefaults()
  const start = clock(new Date(2000, 0, 1, sh, sm))
  const end = clock(new Date(2000, 0, 1, eh, em))
  const list: [string, Date][] =
    kind === 'remind'
      ? [
          ['In 1 h', new Date(now.getTime() + 3600_000)],
          ['End of day', at(0, eh, em, now)],
          // the next working day (Monday on a Friday)
          [`${nextWorkLabel(now)} ${start}`, at(dayDiffTo(nextWorkDay(now, useReminderSettings.getState().hours), now), sh, sm, now)],
          [`Monday ${start}`, at(toWeekday(1, now), sh, sm, now)]
        ]
      : [
          [`Today ${end}`, at(0, eh, em, now)],
          [`Tomorrow ${end}`, at(1, eh, em, now)],
          [`Friday ${end}`, at(now.getDay() === 5 && now.getHours() * 60 + now.getMinutes() < eh * 60 + em ? 0 : toWeekday(5, now), eh, em, now)],
          ['In a week', at(7, eh, em, now)]
        ]
  const seen = new Set<string>()
  return list.filter(([, d]) => d.getTime() > now.getTime() + 60_000).map(([label, d]) => ({ label, iso: d.toISOString() })).filter((x) => !seen.has(x.iso) && seen.add(x.iso))
}

export async function setRemind(t: Ticket, iso: string | null): Promise<void> {
  if (remindAfterDeadline(iso, t.deadline)) return S().toast(`A reminder can't be after the deadline (${whenLabel(t.deadline!)})`, 'warn')
  await api('board:update', t.key, { remind: iso })
  if (iso) S().toast(`${t.key}: reminder ${whenLabel(iso)}`, 'ok')
}

export async function setDeadline(t: Ticket, iso: string | null): Promise<void> {
  const drops = remindAfterDeadline(t.remind, iso)
  await api('board:update', t.key, { deadline: iso })
  if (!iso) return
  if (isNow(iso)) S().toast(nowJoke(), 'warn')
  else S().toast(`${t.key}: due ${whenLabel(iso)}`, 'ok')
  // The main process drops a reminder that's now after the deadline; say so.
  if (drops) S().toast(`Reminder (${whenLabel(t.remind!)}) deleted: it was after the new deadline`, 'warn')
}

/** The reminder has been noticed (card opened, notification clicked): the card stops being yellow. */
export async function markSeen(t: Ticket): Promise<void> {
  if (!ticketAlert(t).ringing) return
  await api('board:update', t.key, { remindSeen: new Date().toISOString() })
}

/** Snooze: remind again in a while. */
export const snooze = (t: Ticket, minutes = 60): Promise<void> => setRemind(t, new Date(Date.now() + minutes * 60_000).toISOString())
/** Snooze until the start of the next working day. */
export const snoozeTomorrow = (t: Ticket): Promise<void> => {
  const [h, m] = workDefaults().remind
  const now = new Date()
  return setRemind(t, at(dayDiffTo(nextWorkDay(now, useReminderSettings.getState().hours), now), h, m, now).toISOString())
}
/** "Tomorrow", or the weekday name when the next working day is further (e.g. "Monday" on a Friday). */
export function nextWorkLabel(now = new Date()): string {
  const d = nextWorkDay(now, useReminderSettings.getState().hours)
  return dayDiffTo(d, now) === 1 ? 'Tomorrow' : d.toLocaleDateString('en-GB', { weekday: 'long' })
}
const dayDiffTo = (d: Date, now: Date): number => Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86_400_000)

// ------------------------------------------------------------------------------------------------ P11.6 settings

export interface ReminderSettings {
  tiers: DeadlineTier[]
  hours: WorkHours
  defaults: { tiers: DeadlineTier[]; hours: WorkHours }
}
/** This computer's reminder settings (Settings › Board), loaded at start and after saving. */
export const useReminderSettings = create<{ tiers: DeadlineTier[]; hours: WorkHours }>(() => ({ tiers: DEFAULT_TIERS, hours: DEFAULT_WORK_HOURS }))
export async function loadReminderSettings(): Promise<ReminderSettings | null> {
  if (!window.millex) return null
  const r = await api<ReminderSettings>('reminders:settings').catch(() => null)
  if (r) useReminderSettings.setState({ tiers: r.tiers, hours: r.hours })
  return r
}
export async function saveReminderSettings(next: { tiers?: DeadlineTier[] | null; hours?: WorkHours | null }): Promise<ReminderSettings> {
  const r = await api<ReminderSettings>('reminders:save', next)
  useReminderSettings.setState({ tiers: r.tiers, hours: r.hours })
  return r
}
/** Default times: reminders at the start of the working day, deadlines at its end. */
export function workDefaults(): WhenDefaults {
  const { start, end } = useReminderSettings.getState().hours
  return { remind: [Math.floor(start / 60), start % 60], deadline: [Math.floor(end / 60), end % 60] }
}

/** R / D on the board: open the ticket and its reminder or deadline picker. */
export function focusWhen(t: Ticket, kind: 'remind' | 'deadline'): void {
  S().setPane('board', { sel: t.key, detail: t.key })
  setTimeout(() => (document.getElementById(kind === 'remind' ? 'td-remind' : 'td-deadline') as HTMLButtonElement | null)?.click(), 60)
}
