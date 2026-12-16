// P10.5.15–16 · snapshots: what a snapshot box shows, made again from its source (data-snap) when it's inserted or
// refreshed. Tickets (one of TICKET_SETS), this week's calendar, upcoming deadlines, a note's section, the references
// (the papers cited in the deck, in the project's citation style). Markdown, so it renders as any text box does.
import { api, useData } from '@/state/data'
import { useStore } from '@/state/store'
import { tickets } from '@/state/tickets'
import { useCal } from '@/state/calendar'
import { calEntries, weekStart, type CalEntry } from '@shared/calendar'
import { TICKET_SETS, deadlinesMd, sectionMd, snapKind, ticketsMd, weekMd, type SnapEntry } from '@shared/deckWeekly'
import { format } from '@/panes/bib/Bibliography'
import { deckCitedKeys } from './weekly'

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const entry = (e: CalEntry): SnapEntry => ({ title: e.title, at: e.at, allDay: e.allDay, kind: e.kind, key: e.key, eventId: e.event?.id, project: e.project })

async function cal(): Promise<NonNullable<ReturnType<typeof useCal.getState>['data']>> {
  if (!useCal.getState().data) await useCal.getState().load()
  const d = useCal.getState().data
  if (!d) throw new Error('No calendar yet')
  return d
}

/** A snapshot's title (for a new slide or box) and markdown, from its source as it is now. */
export async function snapMd(snap: string, doc: Document | null, now = new Date()): Promise<{ title: string; md: string }> {
  const kind = snapKind(snap)
  const arg = snap.slice(snap.indexOf(':') + 1)
  switch (kind) {
    case 'tickets':
      return { title: TICKET_SETS.find((s) => s.id === arg)?.label ?? 'Tickets', md: ticketsMd(tickets(), arg, now) }
    case 'week': {
      const from = weekStart(now)
      const to = new Date(from.getTime() + 7 * 86400000)
      const es = calEntries(await cal(), from, to, { now }).filter((e) => e.kind === 'event' || e.kind === 'deadline').filter((e) => !e.cont)
      const last = new Date(to.getTime() - 86400000)
      return { title: `This week · ${from.getDate()}${from.getMonth() !== last.getMonth() ? ` ${MON[from.getMonth()]}` : ''}–${last.getDate()} ${MON[last.getMonth()]}`, md: weekMd(es.map(entry)) }
    }
    case 'deadlines': {
      const to = new Date(now.getTime() + 21 * 86400000)
      const es = calEntries(await cal(), now, to, { now }).filter((e) => e.kind === 'deadline' || (e.kind === 'event' && e.type === 'deadline'))
      return { title: 'Coming up', md: deadlinesMd(es.map(entry)) }
    }
    case 'note': {
      const [note, ...h] = arg.split('#')
      const heading = h.join('#') || null
      const text = await api<string>('notes:read', note)
      const md = sectionMd(text, heading)
      const title = heading ?? useData.getState().data?.notes.find((n) => n.name === note)?.title ?? note.replace(/\.md$/, '')
      return { title, md: md || `*“${heading ?? note}” isn't in the note any more*` }
    }
    case 'refs': {
      const keys = doc ? deckCitedKeys(doc) : []
      const items = useData.getState().data?.allItems ?? []
      // the style picked in the Bibliography pane (BibTeX there: APA here)
      const picked = useStore.getState().panes.bib?.style ?? 'APA'
      const style = picked === 'BibTeX' ? 'APA' : picked
      const lines = keys.map((k, i) => {
        const it = items.find((x) => x.key === k)
        return it ? format(it, style, i) : `@${k} (not in the library)`
      })
      const sorted = style === 'IEEE' ? lines : [...lines].sort((a, b) => a.localeCompare(b))
      const esc = (s: string): string => s.replace(/([*_`[\]\\])/g, '\\$1').replace(/\$/g, '\\$')
      return { title: 'References', md: sorted.length ? sorted.map(esc).join('\n\n') : '*No papers cited on the slides yet*' }
    }
    default:
      throw new Error(`Not a snapshot: ${snap}`)
  }
}
