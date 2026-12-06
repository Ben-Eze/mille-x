// Live project data from the research root (main process owns the files; this mirrors the latest snapshot).
import { create } from 'zustand'
import { mergeMacros } from '@shared/macros'
import { setTexMacros } from '@/components/texMacros'
import { DEFAULT_RESEARCH, type Clip, type Item, type Project, type ProjectData, type ResearchSettings, type SaveOptions, type TrailEvent } from '@shared/types'
import { log } from './logs'
import { isFollow } from '@shared/journeys'

interface DataState {
  data: ProjectData | null
  projects: Project[]
  error: string | null
  /** item currently being read/browsed (Around follows it; links are never made from it by guessing: links-v2) */
  current: string | null
  /** Settings › Research (per computer) */
  research: ResearchSettings
  load(): Promise<void>
  setCurrent(id: string | null): void
}

export const useData = create<DataState>((set) => ({
  data: null,
  projects: [],
  error: null,
  current: null,
  research: DEFAULT_RESEARCH,
  load: async () => {
    if (!window.millex) return set({ error: 'Browser preview: open the desktop app to use your files.' })
    try {
      const r = await window.millex.invoke<{ data: ProjectData; projects: Project[] }>('data:load')
      set({ data: r.data, projects: r.projects, error: null })
      void window.millex.invoke<ResearchSettings>('research:get').then((research) => set({ research })).catch(() => undefined)
    } catch (e) {
      set({ error: (e as Error).message })
    }
  },
  setCurrent: (id) => {
    set({ current: id })
    window.millex?.send('state:current', id) // D1.5 Follow laptop
  }
}))

export function installDataSync(): void {
  // P5.6: maths everywhere renders with the current project's LaTeX macros.
  useData.subscribe((s) => s.data && setTexMacros(mergeMacros(s.data.macros?.global ?? {}, s.data.macros?.project ?? {})))
  window.millex?.on<ProjectData>('data:changed', async (data) => {
    useData.setState({ data })
    void window.millex!.invoke<ResearchSettings>('research:get').then((research) => useData.setState({ research })).catch(() => undefined)
    const projects = await window.millex!.invoke<Project[]>('data:projects')
    useData.setState({ projects })
  })
  useData.getState().load()
}

/** Call a main-process handler; errors are logged and re-thrown. */
export async function api<T = unknown>(channel: string, ...args: unknown[]): Promise<T> {
  if (!window.millex) throw new Error('Only available in the desktop app')
  try {
    return await window.millex.invoke<T>(channel, ...args)
  } catch (e) {
    const msg = String((e as Error).message).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
    log('error', channel, msg)
    throw new Error(msg)
  }
}

// ------------------------------------------------------------------------------------------------ helpers

export const items = (): Item[] => useData.getState().data?.items ?? []
export const itemById = (id: string | undefined | null): Item | undefined => (id ? useData.getState().data?.allItems.find((i) => i.id === id) : undefined)

function lastName(a: string): string {
  return a.includes(',') ? a.split(',')[0].trim() : a.trim().split(/\s+/).pop() ?? a
}

/** "Lam 2023 · GraphCast" — short label used in trails, the map, side cards. */
export function shortLabel(it: Item): string {
  const who = it.authors[0] ? lastName(it.authors[0]) : it.site ?? ''
  const short = it.title.includes(':') && it.title.indexOf(':') < 40 ? it.title.split(':')[0] : it.title.split(/\s+/).slice(0, 5).join(' ')
  return [who && `${who}${it.year ? ' ' + it.year : ''}`, short].filter(Boolean).join(' · ')
}

export function authorsShort(it: Item): string {
  if (!it.authors.length) return it.site ?? '—'
  return it.authors.length > 2 ? `${lastName(it.authors[0])} et al.` : it.authors.map(lastName).join(' & ')
}

/** Which pane opens an item. */
export function paneFor(it: Item): 'reader' | 'browser' | 'notes' {
  if (it.file || it.type === 'paper' || it.type === 'pdf') return it.file ? 'reader' : 'browser'
  if (it.type === 'snippet') return 'notes'
  return 'browser'
}

/** How you got to the most recent open: walk back through the follows that led to it (P1.8; guessed links are gone). */
export function currentTrail(trails: TrailEvent[]): string[] {
  if (!trails.length) return []
  const byItem = new Map<string, TrailEvent>()
  for (const e of trails) if (isFollow(e)) byItem.set(e.item, e)
  const chain: string[] = []
  let cur: string | undefined = trails[trails.length - 1].item
  while (cur && !chain.includes(cur) && chain.length < 12) {
    chain.unshift(cur)
    cur = byItem.get(cur)?.from
  }
  return chain
}

/** Saves anything to the library. Linked only to what `opts.openedFrom` names, with a follow's `how` (links-v2). */
export async function saveCapture(input: string, opts: SaveOptions = {}): Promise<Item> {
  return api<Item>('ingest:save', input, opts)
}

export async function addClip(c: Omit<Clip, 'id' | 'created'>): Promise<Clip | undefined> {
  if (!window.millex) return undefined
  return api<Clip>('shelf:add', { device: 'laptop', ...c })
}
