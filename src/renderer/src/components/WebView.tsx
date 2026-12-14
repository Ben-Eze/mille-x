// Host for a native WebContentsView: keeps the view glued to this element's rectangle, and hides it while any
// overlay, menu or drag layer is open (native views always draw above the page, so they would cover them).
// FM.4: the Alt notch is always on top too: a page it overlaps steps aside (moved off-screen at the same size, so it
// neither reflows nor loses keyboard focus) and a snapshot taken as Alt went down stands in for it meanwhile.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { create } from 'zustand'
import type { ViewState } from '@shared/types'
import { useThumbs } from '@/panes/minis'

const OVERLAY_SELECTOR = '.overlay, .popover, .scrim, .snap-layer, .sel-bar, .cite-card, .fill-rest-modal, .tb-drag-layer'

export const useCovered = create<{ covered: boolean }>(() => ({ covered: false }))

let installed = false
function installCoverWatch(): void {
  if (installed) return
  installed = true
  const check = (): void => {
    const covered = !!document.querySelector(OVERLAY_SELECTOR)
    if (covered !== useCovered.getState().covered) useCovered.setState({ covered })
  }
  new MutationObserver(check).observe(document.body, { childList: true, subtree: true })
  check()
  // Shortcuts pressed while a page has focus are forwarded by main; replay them so the command registry sees them.
  window.millex?.on<{ key: string; code: string; ctrl: boolean; shift: boolean; alt: boolean }>('view:key', (k) => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: k.key, code: k.code, ctrlKey: k.ctrl, shiftKey: k.shift, altKey: k.alt, bubbles: true }))
  })
}

const listeners = new Map<string, Set<(s: ViewState) => void>>()
let stateSub = false
export function onViewState(id: string, cb: (s: ViewState) => void): () => void {
  if (!stateSub && window.millex) {
    stateSub = true
    window.millex.on<ViewState>('view:state', (s) => listeners.get(s.id)?.forEach((f) => f(s)))
  }
  if (!listeners.has(id)) listeners.set(id, new Set())
  listeners.get(id)!.add(cb)
  return () => listeners.get(id)?.delete(cb)
}

export interface ViewOpts {
  keys?: 'app' | 'editor'
  partition?: string
  background?: string
}

export function WebView({ id, url, onState, style, opts }: { id: string; url: string; onState?: (s: ViewState) => void; style?: React.CSSProperties; opts?: ViewOpts }): ReactNode {
  const ref = useRef<HTMLDivElement>(null)
  const covered = useCovered((s) => s.covered)
  const [ready, setReady] = useState(false)
  // FM.4: the page as it looked when Alt went down, drawn under the view (seen only while the view steps aside)
  const [shot, setShot] = useState<string | null>(null)
  const notched = useRef(false)
  useEffect(() => {
    let clear = 0
    const onHold = (e: Event): void => {
      clearTimeout(clear)
      if ((e as CustomEvent<boolean>).detail) void window.millex?.invoke<string | null>('view:capture', id, true).then((img) => img && setShot(img))
      else clear = window.setTimeout(() => !notched.current && setShot(null), 1000) // let go: free it once the page is back
    }
    window.addEventListener('millex:alt-hold', onHold)
    return () => {
      clearTimeout(clear)
      window.removeEventListener('millex:alt-hold', onHold)
    }
  }, [id])

  useEffect(() => {
    installCoverWatch()
    if (!window.millex) return
    let alive = true
    window.millex.invoke<ViewState>('view:ensure', id, url, opts).then((s) => {
      if (!alive) return
      setReady(true)
      onState?.(s)
    })
    const off = onState ? onViewState(id, onState) : undefined
    return () => {
      alive = false
      off?.()
      sendBounds(id, null)
    }
  }, [id])

  // Track the placeholder rectangle every frame (cheap; catches every layout change: splits, dividers, cutouts).
  useEffect(() => {
    if (!ready) return
    let raf = 0
    let last = ''
    const tick = (): void => {
      const el = ref.current
      if (el) {
        const r = el.getBoundingClientRect()
        const vis = !covered && r.width > 2 && r.height > 2 && el.offsetParent !== null
        // FM.4: under the Alt notch? Then off-screen, same size (no reflow; keyboard focus stays in the page)
        const n = vis ? document.querySelector('.alt-notch')?.getBoundingClientRect() : undefined
        notched.current = !!n && n.right > r.left && n.left < r.right && n.bottom > r.top && n.top < r.bottom
        const x = notched.current ? -20000 - r.width : r.x
        const key = vis ? `${x},${r.y},${r.width},${r.height}` : 'hidden'
        if (key !== last) {
          last = key
          sendBounds(id, vis ? { x, y: r.y, width: r.width, height: r.height } : null)
        }
      }
      raf = requestAnimationFrame(tick)
    }
    tick()
    // Snapshot for the side-column preview while visible (native views can't be captured once hidden).
    const snap = (): void => void window.millex?.invoke<string | null>('view:capture', id).then((img) => img && useThumbs.setState({ [id]: img }))
    const t1 = setTimeout(snap, 2500)
    const t2 = setInterval(snap, 15000)
    return () => {
      cancelAnimationFrame(raf)
      clearTimeout(t1)
      clearInterval(t2)
    }
  }, [ready, covered, id])

  return (
    <div ref={ref} style={{ flex: 1, minHeight: 0, background: opts?.background ?? '#fff', position: 'relative', ...style }}>
      {!window.millex && <div className="muted" style={{ padding: 20 }}>Web pages open in the desktop app.</div>}
      {shot && <img src={shot} alt="" draggable={false} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }} />}
      {covered && <div style={{ position: 'absolute', inset: 0, background: '#e9eaec', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#888', fontSize: 12 }}>page hidden while a menu is open</div>}
    </div>
  )
}

function sendBounds(id: string, r: { x: number; y: number; width: number; height: number } | null): void {
  window.millex?.send('view:bounds', id, r)
}

export const viewSend = (channel: string, ...args: unknown[]): void => window.millex?.send(channel, ...args)
