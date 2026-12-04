// D1.8 · live follow, the laptop's side: the follow now (from main), and starting / updating / stopping it.
import { create } from 'zustand'
import type { Track, TrackState, TrackView } from '@shared/companion'

export const useTrack = create<{ track: Track | null; v: number }>(() => ({ track: null, v: 0 }))

let started = false
export function watchTrack(): void {
  if (started || !window.millex) return
  started = true
  const set = (s: TrackState): void => void (s.v >= useTrack.getState().v && useTrack.setState({ track: s.track, v: s.v }))
  void window.millex.invoke<TrackState>('companion:track').then(set).catch(() => undefined)
  window.millex.on<TrackState>('companion:track', set)
}

const call = (action: 'start' | 'update' | 'stop', view?: TrackView): void => void window.millex?.invoke('companion:track', action, view).catch(() => undefined)
export const startTrack = (view: TrackView): void => call('start', view)
export const updateTrack = (view: TrackView): void => call('update', view)
export const stopTrack = (): void => call('stop')

/** Hold to follow live, click for once: a press over HOLD_MS is a hold. */
export const HOLD_MS = 450
