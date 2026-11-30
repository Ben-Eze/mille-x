// The panes (P1–P11) and the launcher order (L, Alt+1…0, Alt+B for the Board).
export type PaneType = 'map' | 'library' | 'browser' | 'reader' | 'notes' | 'code' | 'write' | 'claude' | 'bib' | 'outputs' | 'board'

export interface PaneMeta {
  type: PaneType
  spec: string
  name: string
  short: string
  color: string
  /** Native panes render in mille-X and can host cutouts (D5). Embedded ones (web views, terminal, editor) cannot. */
  native: boolean
  key: string
}

export const PANES: PaneMeta[] = [
  { type: 'map', spec: 'P1', name: 'Map', short: 'Map', color: '#F2A541', native: true, key: '1' },
  { type: 'library', spec: 'P2', name: 'Library', short: 'Library', color: '#7FB8FF', native: true, key: '2' },
  { type: 'browser', spec: 'P3', name: 'Browser', short: 'Browser', color: '#5FD39A', native: false, key: '3' },
  { type: 'reader', spec: 'P4', name: 'Reader', short: 'Reader', color: '#E58B6B', native: true, key: '4' },
  { type: 'notes', spec: 'P5', name: 'Notes', short: 'Notes', color: '#B59CFF', native: true, key: '5' },
  { type: 'code', spec: 'P6', name: 'Code', short: 'Code', color: '#E58B6B', native: false, key: '6' },
  { type: 'write', spec: 'P7', name: 'Write', short: 'Write', color: '#7FB8FF', native: false, key: '7' },
  { type: 'claude', spec: 'P8', name: 'Claude', short: 'Claude', color: '#D97757', native: false, key: '8' },
  { type: 'bib', spec: 'P9', name: 'Bibliography', short: 'Bib', color: '#5FD39A', native: true, key: '9' },
  { type: 'outputs', spec: 'P10', name: 'Outputs', short: 'Outputs', color: '#5FD39A', native: true, key: '0' },
  { type: 'board', spec: 'P11', name: 'Board', short: 'Board', color: '#F2A541', native: true, key: 'B' }
]

export const META = Object.fromEntries(PANES.map((p) => [p.type, p])) as Record<PaneType, PaneMeta>
