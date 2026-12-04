// P5.7 · Image → LaTeX panels. Each opening is a job; a job can go to the background (P5.7.1) while it's reading,
// so you keep writing, and several can be reading at once. The job's panel stays mounted (hidden) while it's in the
// background, so nothing it was doing is lost; its chip in the note shows how it's going.
import { create } from 'zustand'
import type { EditorView } from '@codemirror/view'
import { useStore } from './store'

export interface Job {
  key: string
  view: EditorView | undefined
  /** in the background: the panel is hidden and its chip stands in the note */
  bg: boolean
  /** where the panel should grow from when it opens again (the chip it was) */
  from?: DOMRect
  chip?: ChipLook
}

let n = 0
export const useImgLatexJobs = create<{ jobs: Job[] }>(() => ({ jobs: [] }))
const patch = (key: string, p: Partial<Job>): void => useImgLatexJobs.setState((s) => ({ jobs: s.jobs.map((j) => (j.key === key ? { ...j, ...p } : j)) }))

/** The job whose panel is showing, if any. */
export const shownJob = (): string | null => {
  const o = useStore.getState().overlay
  return o?.id === 'imgLatex' ? ((o.props?.job as string | undefined) ?? null) : null
}

/** A fresh panel, for the note being edited. */
export function openImgLatex(view: EditorView): void {
  const key = `ilx${++n}`
  useImgLatexJobs.setState((s) => ({ jobs: [...s.jobs, { key, view, bg: false }] }))
  useStore.getState().open({ id: 'imgLatex', props: { job: key } })
}

export function toBackground(key: string): void {
  patch(key, { bg: true, from: undefined })
  if (shownJob() === key) useStore.getState().closeOverlay()
}

/** Open a background job's panel again (from its chip, which is at `from`). */
export function reopen(key: string, from?: DOMRect, view?: EditorView): void {
  patch(key, view ? { bg: false, from, view } : { bg: false, from })
  useStore.getState().open({ id: 'imgLatex', props: { job: key } })
}

/** The panel's own "to the background" (it animates into its chip); registered by each panel while it's mounted. */
const bgRequests = new Map<string, () => boolean>()
export const onBackgroundRequest = (key: string, f: (() => boolean) | null): void => void (f ? bgRequests.set(key, f) : bgRequests.delete(key))
/** Send the panel that's showing to the background, if it's reading something (else false). */
export const backgroundShown = (): boolean => {
  const k = shownJob()
  return !!k && !!bgRequests.get(k)?.()
}

/** What the job's chip says: drawn in the note, or floating at the corner when it isn't in a note any more. */
export interface ChipLook {
  state: 'busy' | 'check' | 'error' | 'done'
  label: string
}
export const setJobChip = (key: string, chip: ChipLook | undefined): void => patch(key, { chip })

export const endJob = (key: string): void => useImgLatexJobs.setState((s) => ({ jobs: s.jobs.filter((j) => j.key !== key) }))

// A panel that's closed (×, Esc, clicking away when there's nothing to wait for, another panel opening) without
// going to the background is done with.
useStore.subscribe((s, prev) => {
  if (s.overlay === prev.overlay) return
  const shown = shownJob()
  const gone = useImgLatexJobs.getState().jobs.filter((j) => !j.bg && j.key !== shown)
  if (gone.length) useImgLatexJobs.setState((st) => ({ jobs: st.jobs.filter((j) => j.bg || j.key === shown) }))
})
