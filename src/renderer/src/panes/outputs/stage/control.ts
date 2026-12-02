// P10.6.7 · The open Stage editor's actions, for the command registry (palette, keys, cheat sheet). Keys only apply
// while focus is inside the editor (its canvas is an iframe, which the pane-scope logic can't see).
export type StageAction =
  | 'next' | 'prev' | 'addBuild' | 'addScene' | 'camera' | 'record' | 'script' | 'read' | 'present' | 'presentHere'
  | 'undo' | 'redo' | 'ask' | 'frame' | 'text' | 'interact' | 'ghosts' | 'path' | 'fit' | 'delBeat' | 'insert' | 'versions' | 'director'

export const stageCtl: { active: ((a: StageAction) => void) | null; root: HTMLElement | null; editing: boolean } = { active: null, root: null, editing: false }

/** Focus is in the Stage editor and not in a text field of its panels (iframe counts as in). */
export function stageFocused(): boolean {
  if (!stageCtl.active || !stageCtl.root) return false
  const a = document.activeElement
  return !!a && stageCtl.root.contains(a)
}
export const stageKeysOk = (): boolean => stageFocused() && !stageCtl.editing
