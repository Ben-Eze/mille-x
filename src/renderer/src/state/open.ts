// Opening things: routes an item to the right pane, sets it as the current item, records the trail.
import type { Item, TrailHow } from '@shared/types'
import { useStore } from './store'
import { api, paneFor, useData } from './data'

export interface OpenOptions {
  beside?: boolean
  /** ST.5: open in a new copy of the pane, beside the current one (Shift+click / middle-click) */
  newCopy?: boolean
  /** item this was opened from (creates the opened-from link that builds the map) */
  from?: string
  how?: TrailHow
}

export function openItem(it: Item, o: OpenOptions = {}): void {
  const s = useStore.getState()
  const pane = paneFor(it)
  useData.getState().setCurrent(it.id)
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
export function recordOpen(it: Item, o: Pick<OpenOptions, 'from' | 'how'> = {}): void {
  if (window.millex) void api('trail:add', { item: it.id, from: o.from, how: o.how ?? (o.from ? 'link' : 'open') })
}

/** Open a URL in a browser tab (the Browser pane listens for this). */
export function openUrl(url: string, o: { from?: string; itemId?: string; newTab?: boolean } = {}): void {
  window.dispatchEvent(new CustomEvent('millex:browser-open', { detail: { url, ...o } }))
  useStore.getState().openPane('browser')
}
