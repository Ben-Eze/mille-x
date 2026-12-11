// P5.15.9 · Live tables' data in the window: the tickets (from the data store) and CSV files (read through the main
// process, read again when they change while a table shows them). The editor and the preview both ask liveResult().
import type { TableAt } from '@shared/tables'
import { csvCells, liveTable, ticketRows, type LiveResult } from '@shared/liveTables'
import { api, useData } from '@/state/data'

interface Csv {
  rows: string[][] | null
  error?: string
  mtime: number
}
const files = new Map<string, Csv>()
const loading = new Set<string>()
/** The files a table on screen shows (a count per file): only those are checked for changes. */
const watched = new Map<string, number>()
const subs = new Set<() => void>()
let version = 0

/** Something a live table shows changed (a CSV was read): redraw. */
export const onLiveChange = (f: () => void): (() => void) => {
  subs.add(f)
  return () => void subs.delete(f)
}
const changed = (): void => {
  version++
  for (const f of subs) f()
}
/** Bumped whenever a CSV's rows change (part of a live table's signature, so it redraws). */
export const liveVersion = (): number => version

async function read(path: string): Promise<void> {
  if (loading.has(path) || !window.millex) return
  loading.add(path)
  try {
    const known = files.get(path)?.mtime ?? 0
    const r = await api<{ text?: string; error?: string; mtime: number } | null>('tables:csv', path, known)
    if (r) {
      files.set(path, r.text !== undefined ? { rows: csvCells(r.text, path), mtime: r.mtime } : { rows: null, error: r.error, mtime: r.mtime })
      changed()
    }
  } catch (e) {
    files.set(path, { rows: null, error: (e as Error).message, mtime: -3 })
    changed()
  } finally {
    loading.delete(path)
  }
}

/** A table on screen shows `path`: check it for changes every couple of seconds until it's let go. */
export function watchCsv(path: string): () => void {
  watched.set(path, (watched.get(path) ?? 0) + 1)
  if (!files.has(path)) void read(path)
  startPolling()
  return () => {
    const n = (watched.get(path) ?? 1) - 1
    if (n > 0) watched.set(path, n)
    else watched.delete(path)
  }
}
let timer: ReturnType<typeof setInterval> | null = null
function startPolling(): void {
  if (timer) return
  timer = setInterval(() => {
    if (!watched.size) {
      clearInterval(timer!)
      timer = null
      return
    }
    for (const p of watched.keys()) void read(p)
  }, 2000)
}

/** A live table's rows now (tickets: at once; a CSV: once it's read, "…" until then). */
export function liveResult(at: TableAt): LiveResult {
  const live = at.live!
  if (live.kind === 'tickets') {
    const r = ticketRows(useData.getState().data?.tickets ?? [], live)
    return liveTable(at.table, live, r.rows, { keys: r.keys, columns: r.columns })
  }
  const path = live.arg.trim()
  if (!path) return liveTable(at.table, live, [['']], { error: 'Which file? Type its path after ```csv' })
  const f = files.get(path)
  if (!f) {
    void read(path)
    return liveTable(at.table, live, [['…']])
  }
  if (!f.rows) return liveTable(at.table, live, [['']], { error: f.error ?? `Can't read ${path}` })
  return liveTable(at.table, live, f.rows)
}

/** The signature of what a live table shows (so its widget redraws when it changes). */
export function liveSig(at: TableAt): string {
  if (at.live!.kind === 'tickets') return 't'
  const f = files.get(at.live!.arg.trim())
  return `c${f?.mtime ?? 0}|${f?.error ?? ''}`
}

/** The project's CSV files in its outputs, newest first (for \tab_csv). */
export async function csvList(): Promise<string[]> {
  if (!window.millex) return []
  try {
    return await api<string[]>('tables:csvList')
  } catch {
    return []
  }
}
