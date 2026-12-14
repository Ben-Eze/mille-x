// P3 / TG · browser tabs. Each tab remembers what it was opened from (another tab and/or a library item).
// Tabs persist across restarts (localStorage; the pages themselves reload from their URLs).
import { create } from 'zustand'
import type { ViewState } from '@shared/types'

export interface Tab {
  id: string
  url: string
  title: string
  /** tab this one was opened from (TG trail grouping) */
  opener?: string
  /** library item this tab was followed from (a link on its page, or the Reader): saving links to it (links-v2) */
  from?: string
  /** the page it was followed from (P4.9 why) */
  fromUrl?: string
  /** the search this tab came through (a search page, then a result): saving records `search “…”` */
  search?: string
  /** library item this tab's page was saved as */
  itemId?: string
  detected?: ViewState['detected']
  loading?: boolean
  canBack?: boolean
  canForward?: boolean
  /** P3.2 · the page's zoom (1 = 100%) */
  zoom?: number
}

interface BrowserState {
  tabs: Tab[]
  active: string | null
  open(url: string, o?: { opener?: string; from?: string; fromUrl?: string; search?: string; itemId?: string; background?: boolean }): string
  close(id: string): void
  activate(id: string): void
  update(id: string, patch: Partial<Tab>): void
  /** ST.5: which Browser copy shows each tab (a page can only be in one place at a time) */
  shownBy: Record<string, string>
  show(tabId: string, pane: string): void
}

const load = (): { tabs: Tab[]; active: string | null } => {
  try {
    return JSON.parse(localStorage.getItem('millex.tabs') ?? '') as { tabs: Tab[]; active: string | null }
  } catch {
    return { tabs: [], active: null }
  }
}
const persist = (s: { tabs: Tab[]; active: string | null }): void =>
  localStorage.setItem('millex.tabs', JSON.stringify({ tabs: s.tabs.map(({ loading: _l, ...t }) => t), active: s.active }))

export const useTabs = create<BrowserState>((set, get) => ({
  ...load(),
  shownBy: {},
  show: (tabId, pane) => {
    if (get().shownBy[tabId] !== pane) set((s) => ({ shownBy: { ...s.shownBy, [tabId]: pane } }))
  },
  open: (url, o = {}) => {
    const existing = get().tabs.find((t) => t.url === url)
    if (existing && !o.opener) {
      get().activate(existing.id)
      return existing.id
    }
    const tab: Tab = { id: `tab-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, url, title: url.replace(/^https?:\/\/(www\.)?/, ''), opener: o.opener, from: o.from, fromUrl: o.fromUrl, search: o.search ?? searchQuery(url), itemId: o.itemId }
    set((s) => ({ tabs: [...s.tabs, tab], active: o.background ? s.active : tab.id }))
    persist(get())
    return tab.id
  },
  close: (id) => {
    window.millex?.send('view:destroy', id)
    set((s) => {
      const i = s.tabs.findIndex((t) => t.id === id)
      const tabs = s.tabs.filter((t) => t.id !== id).map((t) => (t.opener === id ? { ...t, opener: s.tabs[i]?.opener } : t))
      const active = s.active === id ? tabs[Math.max(0, i - 1)]?.id ?? null : s.active
      return { tabs, active }
    })
    persist(get())
  },
  activate: (id) => {
    set({ active: id })
    persist(get())
  },
  update: (id, patch) => {
    set((s) => ({ tabs: s.tabs.map((t) => (t.id === id ? { ...t, ...patch } : t)) }))
    persist(get())
  }
}))

/** Root of a tab's opener chain: the Trail group it belongs to. */
export function rootOf(tabs: Tab[], t: Tab): Tab {
  let cur = t
  const seen = new Set<string>()
  while (cur.opener && !seen.has(cur.id)) {
    seen.add(cur.id)
    const p = tabs.find((x) => x.id === cur.opener)
    if (!p) break
    cur = p
  }
  return cur
}

/** The query of a search page (Google, Scholar, Bing, DuckDuckGo, arXiv, Semantic Scholar), if it is one. */
export function searchQuery(url: string): string | undefined {
  try {
    const u = new URL(url)
    if (!/(^|\.)(google\.[a-z.]+|scholar\.google\.[a-z.]+|bing\.com|duckduckgo\.com|arxiv\.org|semanticscholar\.org)$/.test(u.hostname)) return undefined
    if (u.hostname.endsWith('arxiv.org') && !u.pathname.startsWith('/search')) return undefined
    return (u.searchParams.get('q') ?? u.searchParams.get('query') ?? '').trim() || undefined
  } catch {
    return undefined
  }
}

export const host = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}
