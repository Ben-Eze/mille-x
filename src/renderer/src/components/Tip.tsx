// Tooltips for the icon buttons (and anything else with a title): styled, instead of the system's, and as soon as
// Settings › Look › Tooltips says (LK.4). Any element's `title` works, so no component needs to change. While the pointer is on an element its
// title moves to data-tip (so the system tooltip never appears) and comes back when the pointer leaves.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { create } from 'zustand'

/** LK.4 · How soon a tip shows (Settings › Look › Tooltips), per computer. */
export type TipSpeed = 'now' | 'fast' | 'slow' | 'off'
export const TIP_SPEEDS: { v: TipSpeed; label: string }[] = [
  { v: 'now', label: 'Immediate' },
  { v: 'fast', label: 'Fast' },
  { v: 'slow', label: 'Slow' },
  { v: 'off', label: 'Off' }
]
// ms before the first tip, and after a tip closes how long the next one shows at once (moving along a toolbar)
const TIMING: Record<Exclude<TipSpeed, 'off'>, { delay: number; warm: number }> = {
  now: { delay: 0, warm: 0 },
  fast: { delay: 300, warm: 600 },
  slow: { delay: 900, warm: 0 }
}
const KEY = 'millex.tipSpeed'
const readSpeed = (): TipSpeed => {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'now' || v === 'fast' || v === 'off' ? v : 'slow'
  } catch {
    return 'slow'
  }
}
export const useTipSpeed = create<{ speed: TipSpeed; setSpeed: (s: TipSpeed) => void }>((set) => ({
  speed: readSpeed(),
  setSpeed: (speed) => {
    try {
      localStorage.setItem(KEY, speed)
    } catch {
      /* private window */
    }
    set({ speed })
  }
}))

interface At { text: string; x: number; y: number; place: 'below' | 'above' | 'right' }

export function Tips(): ReactNode {
  const [at, setAt] = useState<At | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)

  useEffect(() => {
    let el: HTMLElement | null = null
    let timer = 0
    let lastHide = 0
    const restore = (): void => {
      if (el?.dataset.tip !== undefined) {
        if (!el.hasAttribute('title')) el.setAttribute('title', el.dataset.tip)
        delete el.dataset.tip
      }
    }
    const hide = (): void => {
      clearTimeout(timer)
      restore()
      if (el) lastHide = Date.now()
      el = null
      setAt(null)
    }
    const show = (t: HTMLElement): void => {
      const text = t.dataset.tip
      if (!text || !t.isConnected) return
      const r = t.getBoundingClientRect()
      // The rail's tips go to its right, so they don't cover the icons below.
      if (t.closest('.rail')) return setAt({ text, x: r.right + 8, y: r.top + r.height / 2, place: 'right' })
      const below = r.bottom + 40 < window.innerHeight
      setAt({ text, x: r.left + r.width / 2, y: below ? r.bottom + 6 : r.top - 6, place: below ? 'below' : 'above' })
    }
    const over = (e: PointerEvent): void => {
      const t = (e.target as Element | null)?.closest?.('[title], [data-tip]') as HTMLElement | null
      if (t === el) return
      hide()
      if (!t || !(t.getAttribute('title') ?? t.dataset.tip)?.trim()) return
      el = t
      if (t.hasAttribute('title')) {
        t.dataset.tip = t.getAttribute('title')!
        t.removeAttribute('title')
      }
      const speed = useTipSpeed.getState().speed
      if (speed === 'off') return
      const { delay, warm } = TIMING[speed]
      if (delay === 0 || Date.now() - lastHide < warm) show(t)
      else timer = window.setTimeout(() => show(t), delay)
    }
    const leaveWindow = (e: PointerEvent): void => void (!e.relatedTarget && hide())
    window.addEventListener('pointerover', over, true)
    window.addEventListener('pointerout', leaveWindow, true)
    window.addEventListener('pointerdown', hide, true)
    window.addEventListener('keydown', hide, true)
    window.addEventListener('scroll', hide, true)
    window.addEventListener('blur', hide)
    return () => {
      hide()
      window.removeEventListener('pointerover', over, true)
      window.removeEventListener('pointerout', leaveWindow, true)
      window.removeEventListener('pointerdown', hide, true)
      window.removeEventListener('keydown', hide, true)
      window.removeEventListener('scroll', hide, true)
      window.removeEventListener('blur', hide)
    }
  }, [])

  // Keep it on screen: centred on the element, clamped to the window edges.
  useEffect(() => {
    if (!at || !box.current) return setPos(null)
    const { width, height } = box.current.getBoundingClientRect()
    if (at.place === 'right') return setPos({ left: at.x, top: Math.max(6, at.y - height / 2) })
    const left = Math.max(6, Math.min(window.innerWidth - width - 6, at.x - width / 2))
    setPos({ left, top: at.place === 'below' ? at.y : at.y - height })
  }, [at])

  if (!at) return null
  return (
    <div ref={box} className="tip" role="tooltip" style={pos ?? { left: -9999, top: -9999 }}>
      {at.text}
    </div>
  )
}
