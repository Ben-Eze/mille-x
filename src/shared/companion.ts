// D1 / D2 · What the laptop sends the phone and iPad apps (one snapshot) and what they send back (operations, applied
// once by id). Main: companionApi.ts; apps: companion/state.ts.
import type { Clip, Item } from './types'
import type { Ticket, TicketStatus } from './tickets'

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
  annotated: boolean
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
  /** the watched GoodNotes export folder's name, if one is set (D1, P5.4) */
  goodnotes: string | null
  /** Claude Code is running in the laptop's Claude terminal */
  claude: boolean
  /** what was opened on the laptop lately (the trail), newest first */
  recent: { id: string; title: string; url?: string; pdf: boolean; at: string }[]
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
