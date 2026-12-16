// P10.5 · the open deck editor's actions, for the command registry (palette, keys, cheat sheet): every key in the
// editor is a registered command (non-negotiable 6). Keys apply while focus is in the editor and no text is being
// edited (see defaults.ts).
export type DeckAction =
  | 'undo' | 'redo' | 'selectAll' | 'nextObj' | 'prevObj' | 'delete' | 'duplicate' | 'copy' | 'cut' | 'paste'
  | 'copyStyle' | 'pasteStyle' | 'group' | 'ungroup' | 'lock'
  | 'alignLeft' | 'alignCentre' | 'alignRight' | 'alignTop' | 'alignMiddle' | 'alignBottom' | 'distH' | 'distV'
  | 'front' | 'forward' | 'backward' | 'back'
  | 'left' | 'right' | 'up' | 'down' | 'left10' | 'right10' | 'up10' | 'down10'
  | 'edit' | 'text' | 'image' | 'newSlide' | 'dupSlide' | 'nextSlide' | 'prevSlide' | 'present' | 'presentHere' | 'practice' | 'presentAudience' | 'build' | 'rename' | 'versions' | 'tray'
  | 'bigger' | 'smaller' | 'textLeft' | 'textCentre' | 'textRight' | 'textJustify' | 'anchor' | 'spacing' | 'fit' | 'font' | 'colour' | 'toMd'
  | 'rect' | 'round' | 'ellipse' | 'tri' | 'callout' | 'line' | 'arrow' | 'table' | 'equation'
  | 'fill' | 'stroke' | 'width' | 'dash' | 'heads' | 'route'
  | 'crop' | 'corners' | 'border' | 'shadow' | 'replace' | 'source'
  | 'zoomIn' | 'zoomOut' | 'zoomFit' | 'zoomSel' | 'feedback' | 'cardLook' | 'cardMono'
  | 'sorter' | 'hideSlide' | 'section' | 'layout' | 'theme' | 'snap' | 'snapRefresh' | 'refsSlide' | 'notes'
  | 'commit' | 'histNext' | 'histPrev' | 'histView' | 'histAnimate' | 'histText' | 'histOnly' | 'histAuto' | 'histRevert' | 'histRestore'

/** Each open deck editor's "write what isn't saved yet" (before its folder is renamed). */
export const deckFlush = new Map<string, () => Promise<unknown>>()

export const deckCtl: { active: ((a: DeckAction) => void) | null; root: HTMLElement | null } = { active: null, root: null }

/** While a text box is being edited (Ctrl+B / Ctrl+I go to it; see commands/defaults.ts). */
export let deckEditing = false
export const setDeckEditing = (on: boolean): void => {
  deckEditing = on
}

/** P10.5.5 · while a markdown box is being edited (in the Notes editor: Ctrl+B and the rest are the Notes keys). */
export let deckMdEditing = false
export const setDeckMdEditing = (on: boolean): void => {
  deckMdEditing = on
}
/** The keys that also work while typing in a markdown box (the text's size). */
export const deckTextKeysOk = (): boolean => deckKeysOk() || (deckMdEditing && !!deckCtl.root?.contains(document.activeElement))

/** P10.5.14 · while the deck's history is open (its own keys apply, not the editor's). */
export let deckHistOpen = false
export const setDeckHistOpen = (on: boolean): void => {
  deckHistOpen = on
}
/** Focus in the open history, not in its commit message. */
export function deckHistOk(): boolean {
  if (!deckHistOpen || !deckCtl.active || !deckCtl.root) return false
  const a = document.activeElement as HTMLElement | null
  if (!a || !deckCtl.root.contains(a)) return false
  return a.tagName !== 'INPUT' && a.tagName !== 'TEXTAREA' && !a.isContentEditable
}

/** Focus is in the deck editor, not in a field of it (the Ask Claude box) and not editing text. */
export function deckKeysOk(): boolean {
  if (!deckCtl.active || !deckCtl.root || deckEditing || deckHistOpen) return false
  const a = document.activeElement as HTMLElement | null
  if (!a || !deckCtl.root.contains(a)) return false
  return a.tagName !== 'INPUT' && a.tagName !== 'TEXTAREA' && !a.isContentEditable
}

/** Copied objects or slides, shared by every deck editor (P10.5.4: paste into another deck). The system clipboard gets
 *  a marker, so a paste knows whether it still holds these or something copied in another app since. */
export interface DeckClip {
  kind: 'objects' | 'slides'
  deck: string
  slide: string
  html: string[]
  marker: string
}
export let deckClip: DeckClip | null = null
export const setDeckClip = (c: DeckClip | null): void => {
  deckClip = c
}
/** Copied formatting (Ctrl+Alt+C), applied with Ctrl+Alt+V. */
export let deckStyleClip: Record<string, string> | null = null
export const setDeckStyleClip = (c: Record<string, string> | null): void => {
  deckStyleClip = c
}
