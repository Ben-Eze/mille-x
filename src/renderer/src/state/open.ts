// Opening things: routes an item to the right pane, sets it as the current item, records the open (and, for a follow,
// the link with its reason: links-v2), and keeps the ← → history (T.3).
import { create } from 'zustand'
import type { Item, TrailHow, TrailWhy } from '@shared/types'
import { useStore } from './store'
import { api, itemById, paneFor, useData } from './data'
import { useTabs } from './browser'
import { urlKey } from '@shared/web'

export interface OpenOptions {
  beside?: boolean
  /** ST.5: open in a new copy of the pane, beside the current one (Shift+click / middle-click) */
  newCopy?: boolean
  /** the item this was followed from: kept only with a follow's `how` (cited, link + why, search, quoted, picked) */
  from?: string
  how?: TrailHow
  /** P4.9 · why: the citation, the page, the search… */
  why?: TrailWhy
  /** a ← → step: don't add to the history */
  step?: boolean
}

/** T.3 · back / forward through what you've opened this session (Ctrl+← →, also Ctrl+[ ]). The Reader reopens a paper
 *  where you left it (P4.4), so stepping back lands on the page you were reading. */
export const useHistory = create<{ list: string[]; at: number }>(() => ({ list: [], at: -1 }))

function remember(id: string): void {
  const { list, at } = useHistory.getState()
  if (list[at] === id) return
  const next = [...list.slice(0, at + 1), id].slice(-200)
  useHistory.setState({ list: next, at: next.length - 1 })
}

export function stepHistory(dir: -1 | 1): boolean {
  const { list, at } = useHistory.getState()
  let i = at + dir
  while (i >= 0 && i < list.length && !itemById(list[i])) i += dir // skip things since removed
  const it = itemById(list[i])
  if (!it) return false
  useHistory.setState({ at: i })
  openItem(it, { how: 'open', step: true })
  return true
}

export function openItem(it: Item, o: OpenOptions = {}): void {
  const s = useStore.getState()
  const pane = paneFor(it)
  useData.getState().setCurrent(it.id)
  if (!o.step) remember(it.id)
  if (o.newCopy && pane !== 'browser') {
    s.newCopy(pane, 'beside', pane === 'reader' ? { doc: it.id } : pane === 'notes' ? { note: '' } : {})
    recordOpen(it, o)
    return
  }
  if (pane === 'reader') s.setPane('reader', { doc: it.id })
  if (pane === 'browser' && it.url) openUrl(it.url, { from: o.from, itemId: it.id })
  if (pane === 'notes') s.setPane('notes', { note: '' })
  s.openPane(pane, o.beside ? 'beside' : 'focus')
  recordOpen(it, o)
  if (it.status === 'unread' && pane === 'reader') void api('item:update', it.id, { status: 'reading' })
}

/** Records an open: the trail event, which also stamps the item's Last opened (P2.3 / P4.8). */
export function recordOpen(it: Item, o: Pick<OpenOptions, 'from' | 'how' | 'why' | 'step'> = {}): void {
  if (!o.step) remember(it.id)
  if (window.millex) void api('trail:add', o.from ? { item: it.id, from: o.from, how: o.how ?? 'link', why: o.why } : { item: it.id, how: o.how === 'start' ? 'start' : 'open' })
}

/** Open a URL in a browser tab: the item's tab (or one already on that page) if there is one, else a new tab, made
 *  the one the Browser you're using shows. Done here, not by the Browser pane, so it's the right tab even when the
 *  Browser wasn't on screen (it used to come up on the tab it showed last). */
export function openUrl(url: string, o: { from?: string; itemId?: string; newTab?: boolean } = {}): void {
  const tabs = useTabs.getState()
  const same = o.newTab ? undefined : (o.itemId ? tabs.tabs.find((t) => t.itemId === o.itemId) : undefined) ?? tabs.tabs.find((t) => urlKey(t.url) === urlKey(url))
  const id =
    same?.id ??
    tabs.open(url, {
      from: o.from,
      fromUrl: o.from ? itemById(o.from)?.url : undefined,
      itemId: o.itemId,
      opener: o.from ? tabs.tabs.find((t) => t.itemId === o.from)?.id : undefined
    })
  tabs.activate(id)
  const s = useStore.getState()
  s.setPane('browser', { tabId: id })
  s.openPane('browser')
}
