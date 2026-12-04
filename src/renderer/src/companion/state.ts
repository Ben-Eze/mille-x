// Companion sync (DS.1/DS.2): talks to the laptop's server with the pairing token. What you do here (captures, ink,
// tickets, notes, Claude chats) queues locally and is sent when the laptop is reachable, each operation once. The
// laptop is the master copy; the app shows the last snapshot it got (and what it has queued on top).
import { create } from 'zustand'
import type { AnnObject, Highlight, InkStroke } from '@shared/types'
import type { Op, Snapshot } from '@shared/companion'
import { doneUpload, pendingUploads } from './media'

export type { Snapshot, CTicket, CNote, CItem, ReadingItem } from '@shared/companion'

export interface Capture {
  id: string
  text: string
  attach: 'Inbox' | 'Current trail' | 'Pick item' | 'Ticket'
  item?: string
  status: 'queued' | 'on laptop'
  time: string
}

/** One change to a paper's ink and page objects (DS.2): put in (or replace by id), take out. */
export interface InkOp {
  item: string
  add?: InkStroke[]
  erase?: string[]
  upsert?: AnnObject[]
  remove?: string[]
  /** D1.3 · text highlights (the laptop keeps them with its own) */
  hlAdd?: Highlight[]
  hlRemove?: string[]
}

/** An operation waiting in the outbox (DS.2), with when it was made (for "queued" labels). */
export type Queued = Op & { at: string }
type OpIn = Op extends infer O ? (O extends { id: string } ? Omit<O, 'id'> : never) : never

interface CmpState {
  online: boolean
  paired: boolean
  remote: Snapshot | null
  captures: Capture[]
  inkQueue: InkOp[]
  outbox: Queued[]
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
export const token = (): string => localStorage.getItem('millex.token') ?? ''
// DS.4: Add to Home Screen reads the manifest; the server puts the token in its start address when asked with it, so
// the Home Screen app (which has its own storage on iOS) opens paired.
const manifestLink = (): void => {
  if (token()) document.querySelector('link[rel="manifest"]')?.setAttribute('href', `manifest.webmanifest?t=${encodeURIComponent(token())}`)
}
manifestLink()
/** Pair with a scanned code (DS.4). */
export function setToken(t: string): void {
  localStorage.setItem('millex.token', t)
  localStorage.removeItem('millex.etag')
  manifestLink()
  useCmp.setState({ paired: true })
}
/** DS.3: the laptop's .local name, when the QR code gave it (remembered for ⋯ › connection). */
export const nameHint = (): string | null => localStorage.getItem('millex.nameHint')
/** 'yes' / 'no': whether this device reached the laptop by name on this network, last time it tried. */
export const nameWorks = (): string | null => localStorage.getItem('millex.nameWorks')
const isIp = /^\d+\.\d+\.\d+\.\d+$/.test(location.hostname)
async function tryName(host: string): Promise<boolean> {
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), 3000)
  try {
    await fetch(`${location.protocol}//${host}:${location.port}/ping`, { mode: 'no-cors', cache: 'no-store', signal: ctl.signal })
    return true
  } catch {
    return false
  } finally {
    clearTimeout(t)
  }
}
// DS.3: opened from the QR code at the number (always works on this Wi-Fi) with the name as a hint. If this device
// can reach the laptop by name, move there: the Home Screen app added from it is then one app on every Wi-Fi. If the
// network blocks names (most university Wi-Fi), stay on the number.
if (params.get('name')) {
  const host = params.get('name')!
  localStorage.setItem('millex.nameHint', host)
  if (isIp)
    void tryName(host).then((ok) => {
      localStorage.setItem('millex.nameWorks', ok ? 'yes' : 'no')
      if (ok) location.replace(`${location.protocol}//${host}:${location.port}${location.pathname}?t=${encodeURIComponent(token())}`)
      else history.replaceState(null, '', `${location.pathname}?t=${encodeURIComponent(token())}`)
    })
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
    return (JSON.parse(localStorage.getItem(k) ?? '') as T) ?? d
  } catch {
    return d
  }
}
const store = (k: string, v: unknown): void => {
  try {
    localStorage.setItem(k, JSON.stringify(v))
  } catch {
    /* full: the laptop still has everything */
  }
}

export const useCmp = create<CmpState>((set, get) => ({
  online: false,
  paired: !!token(),
  remote: load<Snapshot | null>('millex.remote', null),
  captures: load<Capture[]>('millex.captures', []),
  inkQueue: load<InkOp[]>('millex.inkQueue', []),
  outbox: load<Queued[]>('millex.outbox', []),
  follow: true,
  toast: null,
  uploadsPending: 0,
  capture: (text, attach, item) => {
    const c: Capture = { id: `${deviceId}-${Date.now()}`, text, attach, item, status: 'queued', time: new Date().toTimeString().slice(0, 5) }
    const captures = [c, ...get().captures].slice(0, 100)
    set({ captures })
    store('millex.captures', captures)
    void sync()
  },
  queueInk: (op) => {
    const q = [...get().inkQueue, op]
    set({ inkQueue: q })
    store('millex.inkQueue', q)
    void sync()
  },
  say: (t) => {
    set({ toast: t })
    setTimeout(() => get().toast === t && set({ toast: null }), 2200)
  },
  set: (p) => set(p)
}))

/** Queue an operation for the laptop (DS.2); it's applied there once, on this or a later sync. Returns its id. */
export function send(op: OpIn): string {
  const id = `${deviceId}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
  const outbox = [...useCmp.getState().outbox, { ...op, id, at: new Date().toISOString() } as Queued]
  useCmp.setState({ outbox })
  store('millex.outbox', outbox)
  void sync()
  return id
}

export function headers(): Record<string, string> {
  const s = useCmp.getState()
  return {
    'Content-Type': 'application/json',
    'X-Token': token(),
    'X-Device-Id': deviceId,
    'X-Device-Kind': isIPad() ? 'ipad' : 'phone',
    'X-Device-Name': encodeURIComponent(deviceName()),
    'X-Device-Queued': String(s.captures.filter((c) => c.status === 'queued').length + s.inkQueue.length + s.uploadsPending + s.outbox.length)
  }
}

export const pdfUrl = (id: string): string => `/api/pdf/${id}?t=${token()}`
/** An error on this device, sent to the laptop's log (D1/D2: there's no console to look at on an iPad). A few a
 *  minute at most; the same message once. */
const reported = new Set<string>()
export function reportError(where: string, e: unknown): void {
  const msg = e instanceof Error ? `${e.name}: ${e.message}` : String(e)
  console.error(where, e)
  const key = `${where}|${msg}`
  if (reported.has(key) || reported.size > 40) return
  reported.add(key)
  void fetch('/api/clientlog', { method: 'POST', headers: headers(), body: JSON.stringify({ where, msg: msg.slice(0, 500), stack: e instanceof Error ? e.stack?.slice(0, 800) : undefined, ua: navigator.userAgent, secure: window.isSecureContext }) }).catch(() => undefined)
}
addEventListener('error', (e) => reportError('page', e.error ?? e.message))
addEventListener('unhandledrejection', (e) => reportError('promise', e.reason))

/** A laptop path with the pairing code, for links and images (which can't send headers). */
export const authed = (p: string): string => `${p}${p.includes('?') ? '&' : '?'}t=${encodeURIComponent(token())}`
/** The address a Shortcut posts to (D2 "Send to mille-X"). */
export const shareUrl = (kind: 'claude' | 'note' | 'ticket'): string => `${location.origin}/api/share?kind=${kind}&t=${encodeURIComponent(token())}`

/** A detail from the laptop (a note, a ticket, BibTeX…): fetched when online, else the last copy this device saw. */
export async function fetchCached<T>(path: string): Promise<T | null> {
  const k = `millex.c:${path}`
  try {
    const r = await fetch(path, { headers: headers() })
    if (!r.ok) throw new Error(String(r.status))
    const v = (await r.json()) as T
    store(k, v)
    return v
  } catch {
    return load<T | null>(k, null)
  }
}
export const cachedCopy = <T,>(path: string): T | null => load<T | null>(`millex.c:${path}`, null)

let syncing = false
export async function sync(): Promise<void> {
  if (syncing || !token()) return
  syncing = true
  try {
    // Send queued captures first (idempotent on the laptop by capture id), then uploads, ink, the outbox; then pull.
    for (const c of useCmp.getState().captures.filter((x) => x.status === 'queued').reverse()) {
      const r = await fetch('/api/capture', { method: 'POST', headers: headers(), body: JSON.stringify(c) })
      if (!r.ok) throw new Error(String(r.status))
      const captures = useCmp.getState().captures.map((x) => (x.id === c.id ? { ...x, status: 'on laptop' as const } : x))
      useCmp.setState({ captures })
      store('millex.captures', captures)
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
      store('millex.inkQueue', q)
    }
    while (useCmp.getState().outbox.length) {
      const { at: _at, ...op } = useCmp.getState().outbox[0]
      const r = await fetch('/api/op', { method: 'POST', headers: headers(), body: JSON.stringify(op) })
      if (r.status === 401) throw new Error('401')
      // A rejected operation (e.g. a ticket deleted on the laptop meanwhile) is dropped, not retried forever.
      if (!r.ok && r.status !== 500 && r.status !== 400) throw new Error(String(r.status))
      if (!r.ok) useCmp.getState().say("One change couldn't be applied on the laptop")
      else {
        const res = (await r.json()) as { result?: { conflict?: boolean; name?: string } }
        if (res.result?.conflict) useCmp.getState().say(`Changed on the laptop meanwhile: saved as ${res.result.name}`)
      }
      const q = useCmp.getState().outbox.filter((x) => x.id !== op.id)
      useCmp.setState({ outbox: q })
      store('millex.outbox', q)
    }
    const r = await fetch('/api/state', { headers: { ...headers(), 'X-Have': localStorage.getItem('millex.etag') ?? '' } })
    if (r.status === 401) {
      useCmp.setState({ online: false, paired: false })
      return
    }
    if (r.status === 204) {
      useCmp.setState({ online: true, paired: true })
      return
    }
    const remote = (await r.json()) as Snapshot
    useCmp.setState({ online: true, paired: true, remote })
    store('millex.remote', remote)
    localStorage.setItem('millex.etag', r.headers.get('X-Etag') ?? '')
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
  setInterval(() => document.visibilityState === 'visible' && void sync(), 4000)
  addEventListener('online', () => void sync())
  addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void sync())
}

/** Copy on iOS over plain HTTP: navigator.clipboard needs HTTPS, so fall back to a hidden text box. iOS only copies
 *  from a box it can edit, with the text selected as a range (a read-only box or select() alone copies nothing), and
 *  zooms to a box with text under 16 px. Call it straight from a tap (copying needs the tap). */
export function copyText(t: string): boolean {
  if (navigator.clipboard && window.isSecureContext) {
    void navigator.clipboard.writeText(t)
    return true
  }
  const ta = document.createElement('textarea')
  ta.value = t
  ta.contentEditable = 'true'
  Object.assign(ta.style, { position: 'fixed', top: '0', left: '0', width: '1px', height: '1px', opacity: '0', fontSize: '16px' })
  document.body.appendChild(ta)
  const r = document.createRange()
  r.selectNodeContents(ta)
  const sel = getSelection()
  sel?.removeAllRanges()
  sel?.addRange(r)
  ta.setSelectionRange(0, t.length)
  let ok = false
  try {
    ok = document.execCommand('copy')
  } catch {
    ok = false
  }
  sel?.removeAllRanges()
  ta.remove()
  return ok
}

/** "3 min ago", "yesterday", "12 Nov". */
export function ago(iso: string): string {
  const s = (Date.now() - Date.parse(iso)) / 1000
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  if (s < 172800) return 'yesterday'
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
}
