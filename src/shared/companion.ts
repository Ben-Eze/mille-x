// D1 / D2 · What the laptop sends the phone and iPad apps (one snapshot) and what they send back (operations, applied
// once by id). Main: companionApi.ts; apps: companion/state.ts.
import type { Clip, Item } from './types'
import type { Ticket, TicketStatus } from './tickets'
import type { CalData, CalEvent } from './calendar'

export interface CTicket {
  key: string
  title: string
  status: TicketStatus
  type: Ticket['type']
  rank: number
  star?: boolean
  high?: boolean
  labels: string[]
  updated: string
  done?: string
  check?: { done: number; total: number }
  body: boolean
}
export interface CNote {
  name: string
  title: string
  updated: string
  claude: boolean
}
export interface CItem {
  id: string
  title: string
  authors: string
  year?: number
  type: Item['type']
  status: Item['status']
  key?: string
  url?: string
  pdf: boolean
  ipad: boolean
  venue?: string
  added: string
}

export interface ReadingItem {
  id: string
  title: string
  short: string
  page?: number
  pages?: number
  sent: boolean
}

export interface Snapshot {
  build?: string
  project: string
  current: string | null
  reading: ReadingItem[]
  shelf: Clip[]
  trail: string | null
  items: { id: string; title: string }[]
  tickets: CTicket[]
  /** ticket key prefix, e.g. "WMT" */
  prefix: string
  notes: CNote[]
  library: CItem[]
  /** Claude Code is running in the laptop's Claude terminal */
  claude: boolean
  /** what was opened on the laptop lately (the trail), newest first */
  recent: { id: string; title: string; url?: string; pdf: boolean; at: string }[]
  /** D1.7 · "show this on the iPad", pressed on the laptop: the paper and the place in it (a page, and how far down
   *  it). The iPad goes there once per id. */
  goto?: Place & { id: string; at: string }
  /** PR.7 · the current project's colour (shared/projectColours.ts), and its slug */
  colour?: string
  slug?: string
  /** P12 · the calendar (account-wide): events, every project's ticket dates, the projects and their colours */
  calendar?: CalData
}

/** D1.8 · live follow: what the leading device shows (its reading line, and the top and bottom of its view) */
export interface TrackView extends Place {
  top: { page: number; fy: number }
  bottom: { page: number; fy: number }
}
/** D1.8 · a live follow: the leading device (where the button was held) and its latest view; the other follows */
export interface Track extends TrackView {
  id: string
  primary: 'laptop' | 'ipad'
}
/** What /api/track answers: the follow now (null: none), and its version (it changes with every update or stop) */
export interface TrackState {
  v: number
  track: Track | null
}

/** A place in a paper, the same on any screen: the page, and how far down it (0 top … 1 bottom) the view's
 *  reading line (a third of the way down) is. */
export interface Place {
  item: string
  page: number
  fy: number
}

export type Op =
  | { id: string; kind: 'ticket.new'; title: string; body?: string; status?: TicketStatus; type?: Ticket['type']; star?: boolean }
  | { id: string; kind: 'ticket.update'; key: string; patch: Partial<Pick<Ticket, 'status' | 'star' | 'high' | 'title' | 'body' | 'type' | 'rank'>> }
  | { id: string; kind: 'note.new'; title: string; body: string }
  | { id: string; kind: 'note.append'; name: string; text: string }
  | { id: string; kind: 'note.save'; name: string; text: string; base: string }
  | { id: string; kind: 'claude.save'; title: string; text: string; link?: string; ticket?: boolean; ask?: string }
  | { id: string; kind: 'claude.ask'; prompt: string; note?: string }
  | { id: string; kind: 'item.update'; item: string; patch: Partial<Pick<Item, 'status'>> & { ipad?: boolean } }
  /** P12 · add (no id) or change an event; delete one; move a ticket's date (any project) */
  | { id: string; kind: 'event.save'; event: Partial<CalEvent> }
  | { id: string; kind: 'event.delete'; event: string }
  | { id: string; kind: 'ticket.when'; slug: string; key: string; patch: { remind?: string | null; deadline?: string | null } }
  /** D1.7 · "show this on the laptop", pressed on the iPad */
  | ({ id: string; kind: 'place.show' } & Place)
