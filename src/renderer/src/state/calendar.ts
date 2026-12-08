// P12 · The calendar's data on the laptop: events and every project's ticket dates, from main (calendar:data),
// reloaded when anything changes (an event, a ticket, a file synced from another computer).
import { create } from 'zustand'
import { dayKey, type CalData, type CalEvent } from '@shared/calendar'
import { MONTHS, WEEKDAYS, clock } from '@shared/when'
import { offsetFor } from '@/components/calendar/CalParts'
import { rememberSmartCopy } from './clips'
import type { Ticket } from '@shared/tickets'
import { api, useData } from './data'
import { useStore } from './store'

interface CalState {
  data: CalData | null
  load(): Promise<void>
}

export const useCal = create<CalState>((set) => ({
  data: null,
  load: async () => {
    if (!window.millex) return
    try {
      set({ data: await window.millex.invoke<CalData>('calendar:data') })
    } catch {
      /* no research folder yet */
    }
  }
}))

let installed = false
/** Load once, then keep in step (called by the Calendar pane and the T.1 colour). */
export function installCalendarSync(): void {
  if (installed || !window.millex) return
  installed = true
  let t: ReturnType<typeof setTimeout> | null = null
  const soon = (): void => {
    if (t) clearTimeout(t)
    t = setTimeout(() => void useCal.getState().load(), 150)
  }
  window.millex.on('calendar:changed', soon)
  useData.subscribe((s, prev) => s.data !== prev.data && soon())
  void useCal.getState().load()
}

/** Optimistic: the change shows at once; main's reload follows. */
function patchLocal(fn: (d: CalData) => CalData): void {
  const d = useCal.getState().data
  if (d) useCal.setState({ data: fn(d) })
}

export async function saveEvent(e: Partial<CalEvent>): Promise<CalEvent> {
  const out = await api<CalEvent>('calendar:save', e)
  patchLocal((d) => ({ ...d, events: [...d.events.filter((x) => x.id !== out.id), out] }))
  return out
}

export async function deleteEvent(id: string): Promise<void> {
  patchLocal((d) => ({ ...d, events: d.events.filter((x) => x.id !== id) }))
  await api('calendar:delete', id)
}

/** Move (or with null, remove) a ticket's deadline or reminder, in any project. */
export async function setTicketWhen(slug: string, key: string, patch: { remind?: string | null; deadline?: string | null }): Promise<void> {
  patchLocal((d) => ({ ...d, tickets: d.tickets.map((t) => (t.slug === slug && t.key === key ? { ...t, ...(Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, v ?? undefined])) as Partial<Ticket>) } : t)) }))
  await api('calendar:ticketWhen', slug, key, patch)
}

/** Open a ticket on the board, in its own project (switching to it first when it's another one's). */
export async function revealTicket(slug: string, key: string): Promise<void> {
  if (useData.getState().data?.project.slug !== slug) await api('project:switch', slug).catch(() => {})
  useStore.getState().setPane('board', { sel: key, detail: key })
  useStore.getState().openPane('board')
}

// ------------------------------------------------------------------ D32 · copy and show an event

/** Where an event's chip points: that day of a repeat (at the event's time), else the event itself (it moves with it). */
export function eventAt(ev: CalEvent, day?: string): Date {
  const s = new Date(ev.start)
  if (!day || !ev.repeat) return s
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d, s.getHours(), s.getMinutes())
}

/** "Tue 9 Dec, 14:00" (the year when it isn't this one; no time for a whole day) */
export function eventWhen(ev: CalEvent, at: Date): string {
  const d = `${WEEKDAYS[at.getDay()].slice(0, 3)} ${at.getDate()} ${MONTHS[at.getMonth()]}${at.getFullYear() !== new Date().getFullYear() ? ` ${at.getFullYear()}` : ''}`
  return ev.allDay ? d : `${d}, ${clock(at)}`
}

/** An event (that day of it) as its label and as the markdown of its chip in a note. */
export function eventLink(ev: CalEvent, at = new Date(ev.start)): { label: string; md: string } {
  const label = `${ev.title.replace(/[[\]()]/g, '').trim() || 'Event'} · ${eventWhen(ev, at)}`
  return { label, md: `[${label}](event:${ev.id}#${dayKey(at)})` }
}

/** Copy an event (that day of it): "Title · Tue 9 Dec, 14:00"; pasted into a note it's the event's chip,
 *  [Title · Tue 9 Dec, 14:00](event:<id>#<day>), which stays readable as plain markdown. */
export function copyEvent(ev: CalEvent, at = new Date(ev.start)): void {
  const { label, md } = eventLink(ev, at)
  void api('clipboard:write', label)
  rememberSmartCopy(label, md)
  useStore.getState().toast(`Copied ${label}`, 'ok')
}

/** Show an event in the calendar (on `day` for one of a repeat's days), highlighted. */
export function revealEvent(id: string, day?: string): void {
  const s = useStore.getState()
  const ev = useCal.getState().data?.events.find((e) => e.id === id)
  if (!ev) return s.toast('That event isn’t in the calendar any more', 'info')
  const at = eventAt(ev, day)
  s.setPane('calendar', { offset: offsetFor(s.panes.calendar.view, at, new Date()), sel: `${ev.id}@${dayKey(at)}`, form: null })
  s.openPane('calendar')
}
