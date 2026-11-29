// Structured logger (DV.1): ring buffer + rolling file, forwarded live to the developer panel.
import { appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { LogEvent, LogLevel } from '@shared/api'

const RING = 5000
const MAX_FILE = 2 * 1024 * 1024

const ring: LogEvent[] = []
let file: string | null = null
let listener: ((e: LogEvent) => void) | null = null

export function initLogFile(dir: string): void {
  mkdirSync(dir, { recursive: true })
  file = join(dir, 'mille-x.log')
}

export function onLog(cb: (e: LogEvent) => void): void {
  listener = cb
}

export function recentLogs(): LogEvent[] {
  return ring.slice()
}

/** fromRenderer: events the UI already has; they are only stored and written to the file. */
export function write(e: LogEvent, fromRenderer = false): void {
  if (!fromRenderer) {
    ring.push(e)
    if (ring.length > RING) ring.shift()
    listener?.(e)
  }
  if (!file) return
  try {
    if (statSafe(file) > MAX_FILE) renameSync(file, file + '.1')
    const line = `${new Date(e.t).toISOString()} ${e.level.toUpperCase()} [${e.source}] ${e.msg}${e.stack ? '\n' + e.stack : ''}\n`
    appendFileSync(file, line)
  } catch {
    /* logging must never throw */
  }
}

function statSafe(p: string): number {
  try {
    return statSync(p).size
  } catch {
    return 0
  }
}

export const log = (level: LogLevel, source: string, msg: string, extra?: Partial<LogEvent>): void =>
  write({ t: Date.now(), level, source, msg, ...extra })
