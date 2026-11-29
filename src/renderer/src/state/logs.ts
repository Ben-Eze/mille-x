// Renderer side of the logger (DV.1) and the action recorder (last 50 commands/clicks for reports, DV.2).
import { create } from 'zustand'
import type { LogEvent, LogLevel } from '@shared/api'

interface LogState {
  events: LogEvent[]
  actions: LogEvent[]
  /** errors since the developer panel was last opened (DV.0 badge) */
  unseenErrors: number
  push(e: LogEvent): void
  markSeen(): void
}

const RING = 2000

export const useLogs = create<LogState>((set) => ({
  events: [],
  actions: [],
  unseenErrors: 0,
  push: (e) =>
    set((s) => ({
      events: [...s.events.slice(-(RING - 1)), e],
      actions: e.level === 'action' ? [...s.actions.slice(-49), e] : s.actions,
      unseenErrors: s.unseenErrors + (e.level === 'error' ? 1 : 0)
    })),
  markSeen: () => set({ unseenErrors: 0 })
}))

export function log(level: LogLevel, source: string, msg: string, extra?: Partial<LogEvent>): void {
  const e: LogEvent = { t: Date.now(), level, source, msg, ...extra }
  useLogs.getState().push(e)
  window.millex?.log(e)
}

export const action = (source: string, msg: string): void => log('action', source, msg)

export function installErrorHooks(): void {
  window.addEventListener('error', (ev) => log('error', 'renderer', ev.message, { stack: ev.error?.stack }))
  window.addEventListener('unhandledrejection', (ev) =>
    log('error', 'renderer', String(ev.reason?.message ?? ev.reason), { stack: ev.reason?.stack })
  )
  window.millex?.mainLogs().then((list) => list.forEach((e) => useLogs.getState().push(e)))
  window.millex?.onMainLog((e) => useLogs.getState().push(e))
}
