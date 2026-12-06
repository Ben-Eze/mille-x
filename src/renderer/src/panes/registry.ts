// The panes (P1–P11) and the launcher order (L). Each pane's key (0–9) is its number everywhere: rail, pane headers,
// side columns, Fill the rest, Alt+key to open, Alt+Shift+key to open beside.
import type { IconName } from '@/components/icons'
import { themed } from '@/components/colours'

export type PaneType = 'library' | 'browser' | 'reader' | 'notes' | 'code' | 'write' | 'claude' | 'bib' | 'outputs' | 'board' | 'calendar'

export interface PaneMeta {
  type: PaneType
  spec: string
  name: string
  short: string
  color: string
  /** Native panes render in mille-X and can host cutouts (D5). Embedded ones (web views, terminal, editor) cannot. */
  native: boolean
  key: string
  /** its icon (components/icons.tsx): rail, pane header, adding a window */
  icon: IconName
}

export const PANES: PaneMeta[] = [
  { type: 'board', spec: 'P11', name: 'Board', short: 'Board', color: '#F2A541', native: true, key: '0', icon: 'kanban' },
  // P2 Library holds the map (P1) as its Web and Tree views
  { type: 'library', spec: 'P2', name: 'Library', short: 'Library', color: '#7FB8FF', native: true, key: '1', icon: 'graph' },
  { type: 'browser', spec: 'P3', name: 'Browser', short: 'Browser', color: '#5FD39A', native: false, key: '2', icon: 'computer' },
  { type: 'reader', spec: 'P4', name: 'Reader', short: 'Reader', color: '#E58B6B', native: true, key: '3', icon: 'page' },
  { type: 'notes', spec: 'P5', name: 'Notes', short: 'Notes', color: '#B59CFF', native: true, key: '4', icon: 'notepad' },
  { type: 'code', spec: 'P6', name: 'Code', short: 'Code', color: '#E58B6B', native: false, key: '5', icon: 'code' },
  { type: 'write', spec: 'P7', name: 'Write', short: 'Write', color: '#7FB8FF', native: false, key: '6', icon: 'overleaf' },
  { type: 'bib', spec: 'P9', name: 'Bibliography', short: 'Bib', color: '#5FD39A', native: true, key: '7', icon: 'shelf' },
  { type: 'outputs', spec: 'P10', name: 'Outputs', short: 'Outputs', color: '#5FD39A', native: true, key: '8', icon: 'easel' },
  { type: 'claude', spec: 'P8', name: 'Claude', short: 'Claude', color: '#D97757', native: false, key: '9', icon: 'claude' },
  // P12 · the key after 0 on the number row (Alt+-)
  { type: 'calendar', spec: 'P12', name: 'Calendar', short: 'Cal', color: '#7FD3C8', native: true, key: '-', icon: 'calendar' }
]

for (const p of PANES) themed(p, ['color'])

export const META = Object.fromEntries(PANES.map((p) => [p.type, p])) as Record<PaneType, PaneMeta>

// ------------------------------------------------------------------------------------------------ copies (ST.5)
// A pane on screen is a copy of a pane type. The first copy's id is the type itself ('reader'); more copies are
// 'reader#2', 'reader#3'… Library, Bibliography and Board exist once.

/** A copy of a pane: 'reader' (the first) or 'reader#2'. */
export type PaneId = string

export const SINGLE_COPY: ReadonlySet<PaneType> = new Set<PaneType>(['library', 'bib', 'board', 'calendar'])
export const canCopy = (t: PaneType): boolean => !SINGLE_COPY.has(t)

export const typeOf = (id: PaneId): PaneType => id.split('#')[0] as PaneType
export const copyNo = (id: PaneId): number => Number(id.split('#')[1] ?? 1)
/** "Reader", or "Reader 2" for a second copy */
export const paneLabel = (id: PaneId, short = false): string => {
  const m = META[typeOf(id)]
  const n = copyNo(id)
  return `${short ? m.short : m.name}${n > 1 ? ` ${n}` : ''}`
}
/** Id for a new copy: the lowest number not in use. */
export function nextCopyId(t: PaneType, inUse: PaneId[]): PaneId {
  for (let n = 2; ; n++) if (!inUse.includes(`${t}#${n}`)) return `${t}#${n}`
}
/** Suffix for per-copy resources (web view / terminal ids): '' for the first copy, '-2' for 'x#2'. */
export const copySuffix = (id: PaneId): string => (copyNo(id) > 1 ? `-${copyNo(id)}` : '')
