// P11 helpers shared by the Board pane, the T.7 chip, O9 New ticket, the palette and the shelf: context capture from
// whatever you're looking at, reopening a reference at its source, promoting, copying and sending to Claude Code.
import { DONE_FOLD_DAYS, STATUSES, STATUS_LABEL, branchName, rankBetween, ticketAsText, type Ticket, type TicketRef, type TicketStatus } from '@shared/tickets'
import type { Clip } from '@shared/types'
import { META, typeOf } from '@/panes/registry'
import { useStore, activePane, claudeTerminal, copyState, type PaneStates } from './store'
import { api, itemById, shortLabel, useData } from './data'
import { openItem, openUrl } from './open'
import { useTabs } from './browser'
import { ptyWrite } from '@/components/Terminal'

const S = useStore.getState

export const TYPE_COLOUR = { task: '#7FB8FF', bug: '#FF8A8A', idea: '#B59CFF' } as const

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
  if (r.kind === 'clip') return useStore.setState({ shelfOpen: true, shelfQuery: r.label.slice(0, 20) })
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
}

/**
 * What you're looking at right now, for O9: the selected text (or the clipboard when nothing is selected) as a quote,
 * plus a reference back to its source (paper + page, web page, note, code file:line). Call before the overlay opens,
 * so focus and selection haven't moved yet.
 */
export async function gatherContext(): Promise<TicketDraft> {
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

  let fromClipboard = false
  if (!text && window.millex) {
    const clip = (await api<string>('clipboard:read').catch(() => '')).trim()
    if (clip && clip.length < 4000) {
      text = clip
      fromClipboard = true
    }
  }
  const body = text ? (fromClipboard && !refs.length ? `${text}\n` : quote(text, src)) : ''
  return { title: '', body, refs, from: src, fromClipboard }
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

export async function newTicket(): Promise<void> {
  const draft = await gatherContext()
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
    markdown: `[${t.key}: ${t.title}](${path.replace(/\\/g, '/')})`,
    text: ticketAsText(t)
  }[kind]
  void api('clipboard:write', text)
  S().toast(`Copied ${COPY_LABEL[kind].toLowerCase()} · ${text.length > 50 ? text.slice(0, 50) + '…' : text}`, 'ok')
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
