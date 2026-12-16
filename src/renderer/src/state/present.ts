// P10.9 · A talk running (Present or Practice), as the main window sees it: during a detour (P10.9.1) it shows the
// place the presenter's jump link asked for, and the ◀ Back to presentation pill.
import { create } from 'zustand'
import { api, useData } from './data'
import { useStore } from './store'
import { openPlace } from './places'

export interface Talk {
  name: string
  practice: boolean
  slide: number
  detour: string | null
}
export const usePresent = create<{ talk: Talk | null }>(() => ({ talk: null }))

/** Bumped when a feedback note is written (the deck editor's bar shows the latest). */
export const useFeedback = create<{ sig: number }>(() => ({ sig: 0 }))

export const inDetour = (): boolean => !!usePresent.getState().talk?.detour
export const backToTalk = (): void => void api('present:back')

let installed = false
export function installPresentSync(): void {
  if (installed || !window.millex) return
  installed = true
  window.millex.on('present:state', (t) => usePresent.setState({ talk: (t as Talk | null) ?? null }))
  window.millex.on('present:go', (href) => openPlace(String(href)))
  window.millex.on('present:saved', () => useStore.getState().toast('Kept a copy of what you presented: ⋯ › Presented in the deck', 'ok'))
  // P10.10 · the feedback box became a note: it opens beside the deck (in this project)
  window.millex.on('present:feedbackNote', (v) => {
    const r = v as { error?: string; note?: string; project?: string; title?: string; deck?: string }
    const s = useStore.getState()
    if (r.error || !r.note) return s.toast(`The feedback note couldn’t be written: ${r.error ?? 'unknown'}`, 'warn')
    useFeedback.setState((f) => ({ sig: f.sig + 1 }))
    if (useData.getState().data?.project.slug !== r.project) return s.toast(`Feedback from the talk is in ${r.project}: “${r.title}”`, 'ok')
    s.newCopy('notes', 'beside', { note: r.note })
    s.toast(`Feedback from the talk: “${r.title}”`, 'ok')
  })
  void api<Talk | null>('present:state').then((t) => usePresent.setState({ talk: t ?? null })).catch(() => undefined)
}
