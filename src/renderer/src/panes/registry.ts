// The panes (P1–P11) and the launcher order (L, Alt+1…0, Alt+B for the Board).
import type { IconName } from '@/components/icons'

export type PaneType = 'library' | 'browser' | 'reader' | 'notes' | 'code' | 'write' | 'claude' | 'bib' | 'outputs' | 'board'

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
  // P2 Library holds the map (P1) as its Web and Tree views
  { type: 'library', spec: 'P2', name: 'Library', short: 'Library', color: '#7FB8FF', native: true, key: '1', icon: 'graph' },
  { type: 'browser', spec: 'P3', name: 'Browser', short: 'Browser', color: '#5FD39A', native: false, key: '3', icon: 'computer' },
  { type: 'reader', spec: 'P4', name: 'Reader', short: 'Reader', color: '#E58B6B', native: true, key: '4', icon: 'page' },
  { type: 'notes', spec: 'P5', name: 'Notes', short: 'Notes', color: '#B59CFF', native: true, key: '5', icon: 'notepad' },
  { type: 'code', spec: 'P6', name: 'Code', short: 'Code', color: '#E58B6B', native: false, key: '6', icon: 'code' },
  { type: 'write', spec: 'P7', name: 'Write', short: 'Write', color: '#7FB8FF', native: false, key: '7', icon: 'overleaf' },
  { type: 'claude', spec: 'P8', name: 'Claude', short: 'Claude', color: '#D97757', native: false, key: '8', icon: 'claude' },
  { type: 'bib', spec: 'P9', name: 'Bibliography', short: 'Bib', color: '#5FD39A', native: true, key: '9', icon: 'shelf' },
  { type: 'outputs', spec: 'P10', name: 'Outputs', short: 'Outputs', color: '#5FD39A', native: true, key: '0', icon: 'easel' },
  { type: 'board', spec: 'P11', name: 'Board', short: 'Board', color: '#F2A541', native: true, key: 'B', icon: 'kanban' }
]

export const META = Object.fromEntries(PANES.map((p) => [p.type, p])) as Record<PaneType, PaneMeta>

// ------------------------------------------------------------------------------------------------ copies (ST.5)
// A pane on screen is a copy of a pane type. The first copy's id is the type itself ('reader'); more copies are
// 'reader#2', 'reader#3'… Library, Bibliography and Board exist once.

/** A copy of a pane: 'reader' (the first) or 'reader#2'. */
export type PaneId = string

export const SINGLE_COPY: ReadonlySet<PaneType> = new Set<PaneType>(['library', 'bib', 'board'])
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
