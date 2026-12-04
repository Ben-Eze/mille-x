// P12 · The calendar's data on the laptop: events and every project's ticket dates, from main (calendar:data),
// reloaded when anything changes (an event, a ticket, a file synced from another computer).
import { create } from 'zustand'
import type { CalData, CalEvent } from '@shared/calendar'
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
