// Command registry (K, non-negotiable 6): every action has an id, a title and (usually) a key. The palette (O1),
// leader menu (O6), cheat sheet (O5), learning hints (O7), keymap editor (O8) and tooltips all read from here.
import type { PaneType } from '@/panes/registry'
import { useStore } from '@/state/store'
import { action } from '@/state/logs'
import { keyLabel } from './keys'

export interface Command {
  id: string
  title: string
  group: 'Panes' | 'Layout' | 'Capture' | 'Research' | 'Claude' | 'Pane keys' | 'Help' | 'Dev' | 'Scenes'
  /** default keys; user overrides live in keymap.json (localStorage in Phase 1) */
  keys?: string[]
  /** leader path after Ctrl+Space, space-separated, e.g. "l h" */
  leader?: string
  spec?: string
  /** single-key commands that only fire when this pane is active and you're not typing */
  scope?: PaneType
  /** hide from the palette (still in the cheat sheet) */
  hidden?: boolean
  /** key only applies while this is true (e.g. the notes editor has focus); such commands win over others with the
   *  same key, so Ctrl+I is italic in a note and Send to iPad elsewhere */
  when?: () => boolean
  run: () => void
}

const registry = new Map<string, Command>()

export function register(cmds: Command[]): void {
  for (const c of cmds) registry.set(c.id, c)
}

export const allCommands = (): Command[] => [...registry.values()]
export const getCommand = (id: string): Command | undefined => registry.get(id)

export function keysFor(id: string): string[] {
  const override = useStore.getState().keymap[id]
  if (override !== undefined) return override ? [override] : []
  return registry.get(id)?.keys ?? []
}

export const primaryKey = (id: string): string | undefined => keysFor(id)[0]

export function tooltip(id: string, fallback?: string): string {
  const c = registry.get(id)
  const k = primaryKey(id)
  return `${c?.title ?? fallback ?? id}${k ? `  (${keyLabel(k)})` : ''}`
}

export type Via = 'key' | 'mouse' | 'palette' | 'leader' | 'system'

export function run(id: string, via: Via = 'mouse'): void {
  const c = registry.get(id)
  if (!c) return
  action(c.spec ?? c.group, `${via}: ${c.title}`)
  c.run()
  // O7 learning hints: used the mouse for something that has a key.
  const k = primaryKey(id)
  if (via === 'mouse' && k && c.group !== 'Scenes') {
    useStore.getState().showHint({ command: id, keys: k, text: `Next time: ${c.title}` })
  }
}

/** Leader tree (K.2): built from the commands' leader paths plus these group labels. */
export const LEADER_GROUPS: Record<string, string> = {
  l: 'layout…',
  p: 'pane…',
  s: 'clipboard…',
  t: 'journey…',
  g: 'tab groups…',
  k: 'Claude…',
  d: 'developer…',
  o: 'project…',
  b: 'board…',
  r: 'reader…'
}

export interface LeaderNode {
  key: string
  label: string
  command?: Command
  children: LeaderNode[]
}

export function leaderTree(): LeaderNode {
  const root: LeaderNode = { key: '', label: 'Leader', children: [] }
  for (const c of allCommands()) {
    if (!c.leader) continue
    const parts = c.leader.split(' ')
    let node = root
    parts.forEach((p, i) => {
      let child = node.children.find((n) => n.key === p)
      if (!child) {
        const prefix = parts.slice(0, i + 1).join(' ')
        child = { key: p, label: i < parts.length - 1 ? LEADER_GROUPS[prefix] ?? `${p}…` : c.title, children: [] }
        node.children.push(child)
      }
      if (i === parts.length - 1) child.command = c
      node = child
    })
  }
  const sort = (n: LeaderNode): void => {
    n.children.sort((a, b) => (a.key === '?' ? 1 : b.key === '?' ? -1 : a.key.localeCompare(b.key)))
    n.children.forEach(sort)
  }
  sort(root)
  return root
}
