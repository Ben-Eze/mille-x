// D1.8 · live follow, the iPad's side: one request always waiting at the laptop (/api/track long poll), so a follow
// starting, moving or stopping arrives at once (the regular sync runs every 4 s).
import { create } from 'zustand'
import type { Track, TrackState, TrackView } from '@shared/companion'
import { headers, token } from './state'

export const useTrack = create<{ track: Track | null; v: number }>(() => ({ track: null, v: -1 }))
const take = (s: TrackState): void => void useTrack.setState({ track: s.track, v: s.v })

let running = false
async function loop(): Promise<void> {
  if (running) return
  running = true
  try {
    while (document.visibilityState === 'visible' && token()) {
      try {
        const r = await fetch(`/api/track?v=${useTrack.getState().v}`, { headers: headers() })
        if (!r.ok) throw new Error(String(r.status))
        take((await r.json()) as TrackState)
      } catch {
        await new Promise((ok) => setTimeout(ok, 3000))
      }
    }
  } finally {
    running = false
  }
}

export function startTrackSync(): void {
  void loop()
  addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void loop())
  addEventListener('online', () => void loop())
}

const post = (action: 'start' | 'update' | 'stop', view?: TrackView): void =>
  void fetch('/api/track', { method: 'POST', headers: headers(), body: JSON.stringify({ action, view }) })
    .then((r) => r.json() as Promise<TrackState>)
    .then(take)
    .catch(() => undefined)
export const startTrack = (view: TrackView): void => post('start', view)
export const updateTrack = (view: TrackView): void => post('update', view)
export const stopTrack = (): void => post('stop')
export const HOLD_MS = 450
