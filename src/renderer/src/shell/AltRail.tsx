// FM.4 · In focus mode the rail is gone; holding Alt brings back a slim reminder of it at the left edge: each pane's key
// and icon, in rail order (Settings › Layout), the active one lit. Alt+key opens as usual; the bar
// stays while Alt is held and goes when it's let go. A quick Alt+key doesn't flash it (it waits a moment).
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useStore } from '@/state/store'
import { railPanes, useRail } from '@/state/rail'
import { run } from '@/commands/registry'
import { Icon } from '@/components/icons'

const HOLD_MS = 260

export function AltRail(): ReactNode {
  const focusMode = useStore((s) => s.focusMode)
  const layout = useStore((s) => s.layout)
  const rail = useRail()
  const [shown, setShown] = useState(false)
  const up = useRef(false)

  useEffect(() => {
    if (!focusMode) {
      setShown(false)
      return
    }
    let timer = 0
    let held = false
    const show = (v: boolean): void => {
      up.current = v
      setShown(v)
    }
    const hide = (): void => {
      held = false
      clearTimeout(timer)
      show(false)
    }
    const altDown = (): void => {
      if (held) return
      held = true
      clearTimeout(timer)
      timer = window.setTimeout(() => held && show(true), HOLD_MS)
    }
    const onDown = (e: KeyboardEvent): void => {
      if (e.key === 'Alt') altDown()
      else if (held && !up.current) clearTimeout(timer) // a chord before the bar is up (Alt+W, Alt+Tab): not a hold
    }
    const onUp = (e: KeyboardEvent): void => void (e.key === 'Alt' && hide())
    window.addEventListener('keydown', onDown, true)
    window.addEventListener('keyup', onUp, true)
    window.addEventListener('blur', hide)
    // a web page with focus: main forwards Alt going down and up (views.ts)
    const off = window.millex?.on<boolean>('view:alt', (isDown) => (isDown ? altDown() : hide()))
    return () => {
      hide()
      window.removeEventListener('keydown', onDown, true)
      window.removeEventListener('keyup', onUp, true)
      window.removeEventListener('blur', hide)
      off?.()
    }
  }, [focusMode])

  if (!focusMode || !shown) return null
  const active = layout.focus.active
  return (
    <div className="alt-rail" data-spec-id="FM.4" onMouseDown={(e) => e.preventDefault()}>
      {railPanes(rail).map((p) => (
        <button key={p.type} className={`alt-rail-item${active === p.type ? ' on' : ''}`} title={`${p.name} · Alt+${p.key}`} onClick={() => run(`pane.open.${p.type}`)}>
          <kbd>{p.key}</kbd>
          <span className="ic" style={{ color: p.color }}><Icon name={p.icon} size={18} /></span>
        </button>
      ))}
    </div>
  )
}
