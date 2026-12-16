// P10.9 · A talk running (Present or Practice), as the main window sees it: during a detour (P10.9.1) it shows the
// place the presenter's jump link asked for, and the ◀ Back to presentation pill.
import { create } from 'zustand'
import { api } from './data'
import { useStore } from './store'
import { openPlace } from './places'

export interface Talk {
  name: string
  practice: boolean
  slide: number
  detour: string | null
}
export const usePresent = create<{ talk: Talk | null }>(() => ({ talk: null }))

export const inDetour = (): boolean => !!usePresent.getState().talk?.detour
export const backToTalk = (): void => void api('present:back')

let installed = false
export function installPresentSync(): void {
  if (installed || !window.millex) return
  installed = true
  window.millex.on('present:state', (t) => usePresent.setState({ talk: (t as Talk | null) ?? null }))
  window.millex.on('present:go', (href) => openPlace(String(href)))
  window.millex.on('present:saved', () => useStore.getState().toast('Kept a copy of what you presented: ⋯ › Presented in the deck', 'ok'))
  void api<Talk | null>('present:state').then((t) => usePresent.setState({ talk: t ?? null })).catch(() => undefined)
}
