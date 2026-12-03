// Companion sync (DS.1/DS.2): talks to the laptop's server with the pairing token; captures and ink changes queue
// locally (localStorage) and are sent when the laptop is reachable. The laptop is the master copy.
import { create } from 'zustand'
import type { Clip, InkStroke } from '@shared/types'
import { doneUpload, pendingUploads } from './media'

export interface Capture {
  id: string
  text: string
  attach: 'Inbox' | 'Current trail' | 'Pick item' | 'Ticket'
  item?: string
  status: 'queued' | 'on laptop'
  time: string
}

export interface ReadingItem {
  id: string
  title: string
  short: string
  page?: number
  pages?: number
  sent: boolean
}

interface Remote {
  build?: string
  project: string
  current: string | null
  reading: ReadingItem[]
  shelf: Clip[]
  trail: string | null
  items: { id: string; title: string }[]
}

interface InkOp {
  item: string
  add?: InkStroke[]
  erase?: string[]
}

interface CmpState {
  online: boolean
  paired: boolean
  remote: Remote | null
  captures: Capture[]
  inkQueue: InkOp[]
  follow: boolean
  toast: string | null
  uploadsPending: number
  capture(text: string, attach: Capture['attach'], item?: string): void
  queueInk(op: InkOp): void
  say(t: string): void
  set(p: Partial<CmpState>): void
}

const params = new URLSearchParams(location.search)
if (params.get('t')) localStorage.setItem('millex.token', params.get('t')!)
const token = (): string => localStorage.getItem('millex.token') ?? ''
// DS.4: Add to Home Screen reads the manifest; the server puts the token in its start address when asked with it, so
// the Home Screen app (which has its own storage on iOS) opens paired.
const manifestLink = (): void => {
  if (token()) document.querySelector('link[rel="manifest"]')?.setAttribute('href', `manifest.webmanifest?t=${encodeURIComponent(token())}`)
}
manifestLink()
/** Pair with a scanned code (DS.4). */
export function setToken(t: string): void {
  localStorage.setItem('millex.token', t)
  manifestLink()
  useCmp.setState({ paired: true })
}
/** DS.7: the build this page came from (the laptop adds it when serving the page). */
export const pageBuild = document.querySelector('meta[name="millex-build"]')?.getAttribute('content') ?? null
let reloadPending = false
/** The laptop serves a newer build: reload, unless the user is typing or drawing (then on the next quiet sync). */
function maybeReload(serverBuild: string | undefined): void {
  if (!serverBuild || !pageBuild || serverBuild === pageBuild) return
  const a = document.activeElement
  const typing = !!a && (a.tagName === 'TEXTAREA' || a.tagName === 'INPUT' || (a as HTMLElement).isContentEditable)
  if (typing || document.querySelector('[data-drawing="1"]')) return void (reloadPending = true)
  location.reload()
}
addEventListener('visibilitychange', () => document.visibilityState === 'visible' && reloadPending && location.reload())
/** Opened from the Home Screen (not in Safari). */
export const standalone = (): boolean => (navigator as Navigator & { standalone?: boolean }).standalone === true || matchMedia('(display-mode: standalone)').matches
const deviceId = localStorage.getItem('millex.device') ?? `dev-${Math.random().toString(36).slice(2, 10)}`
localStorage.setItem('millex.device', deviceId)
const ua = navigator.userAgent
/** iPadOS Safari says "Macintosh": a touch screen tells it apart from a Mac. */
export const isIPad = (): boolean => /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) || (!/iPhone|Android.*Mobile/.test(ua) && innerWidth >= 700)
const deviceName = (): string => (/iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? 'iPad' : /Android/.test(ua) ? (isIPad() ? 'Android tablet' : 'Android phone') : isIPad() ? 'Tablet' : 'Phone')
const load = <T,>(k: string, d: T): T => {
  try {
    return JSON.parse(localStorage.getItem(k) ?? '') as T
  } catch {
    return d
  }
}

export const useCmp = create<CmpState>((set, get) => ({
  online: false,
  paired: !!token(),
  remote: load<Remote | null>('millex.remote', null),
  captures: load<Capture[]>('millex.captures', []),
  inkQueue: load<InkOp[]>('millex.inkQueue', []),
  follow: true,
  toast: null,
  uploadsPending: 0,
  capture: (text, attach, item) => {
    const c: Capture = { id: `${deviceId}-${Date.now()}`, text, attach, item, status: 'queued', time: new Date().toTimeString().slice(0, 5) }
    const captures = [c, ...get().captures].slice(0, 100)
    set({ captures })
    localStorage.setItem('millex.captures', JSON.stringify(captures))
    void sync()
  },
  queueInk: (op) => {
    const q = [...get().inkQueue, op]
    set({ inkQueue: q })
    localStorage.setItem('millex.inkQueue', JSON.stringify(q))
    void sync()
  },
  say: (t) => {
    set({ toast: t })
    setTimeout(() => get().toast === t && set({ toast: null }), 1900)
  },
  set: (p) => set(p)
}))

export function headers(): Record<string, string> {
  const s = useCmp.getState()
  return {
    'Content-Type': 'application/json',
    'X-Token': token(),
    'X-Device-Id': deviceId,
    'X-Device-Kind': isIPad() ? 'ipad' : 'phone',
    'X-Device-Name': encodeURIComponent(deviceName()),
    'X-Device-Queued': String(s.captures.filter((c) => c.status === 'queued').length + s.inkQueue.length + s.uploadsPending)
  }
}

export const pdfUrl = (id: string): string => `/api/pdf/${id}?t=${token()}`

let syncing = false
export async function sync(): Promise<void> {
  if (syncing || !token()) return
  syncing = true
  try {
    // Send queued captures first (idempotent on the laptop by capture id), then ink, then pull state.
    for (const c of useCmp.getState().captures.filter((x) => x.status === 'queued').reverse()) {
      const r = await fetch('/api/capture', { method: 'POST', headers: headers(), body: JSON.stringify(c) })
      if (!r.ok) throw new Error(String(r.status))
      const captures = useCmp.getState().captures.map((x) => (x.id === c.id ? { ...x, status: 'on laptop' as const } : x))
      useCmp.setState({ captures })
      localStorage.setItem('millex.captures', JSON.stringify(captures))
    }
    for (const u of await pendingUploads()) {
      const r = await fetch('/api/upload', { method: 'POST', headers: headers(), body: JSON.stringify(u) })
      if (!r.ok) throw new Error(String(r.status))
      await doneUpload(u.id)
      useCmp.setState({ uploadsPending: Math.max(0, useCmp.getState().uploadsPending - 1) })
    }
    while (useCmp.getState().inkQueue.length) {
      const op = useCmp.getState().inkQueue[0]
      const r = await fetch(`/api/ink/${op.item}`, { method: 'POST', headers: headers(), body: JSON.stringify(op) })
      if (!r.ok) throw new Error(String(r.status))
      const q = useCmp.getState().inkQueue.slice(1)
      useCmp.setState({ inkQueue: q })
      localStorage.setItem('millex.inkQueue', JSON.stringify(q))
    }
    const r = await fetch('/api/state', { headers: headers() })
    if (r.status === 401) {
      useCmp.setState({ online: false, paired: false })
      return
    }
    const remote = (await r.json()) as Remote
    useCmp.setState({ online: true, paired: true, remote })
    localStorage.setItem('millex.remote', JSON.stringify(remote))
    maybeReload(remote.build)
  } catch {
    useCmp.setState({ online: false })
  } finally {
    syncing = false
  }
}

export function startSync(): void {
  void pendingUploads().then((u) => useCmp.setState({ uploadsPending: u.length })).catch(() => undefined)
  void sync()
  setInterval(() => void sync(), 4000)
  addEventListener('online', () => void sync())
}

/** Copy on iOS over plain HTTP: navigator.clipboard needs HTTPS, so fall back to a hidden textarea. */
export function copyText(t: string): boolean {
  if (navigator.clipboard && window.isSecureContext) {
    void navigator.clipboard.writeText(t)
    return true
  }
  const ta = document.createElement('textarea')
  ta.value = t
  ta.setAttribute('readonly', '')
  ta.style.position = 'fixed'
  ta.style.opacity = '0'
  document.body.appendChild(ta)
  ta.select()
  ta.setSelectionRange(0, t.length)
  const ok = document.execCommand('copy')
  ta.remove()
  return ok
}
