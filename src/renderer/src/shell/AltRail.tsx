// FM.4 · In focus mode the rail is gone; holding Alt slides a notch in from the left edge (a phone's notch on its
// side): each pane's key and icon, in rail order (Settings › Layout), the active one lit. Alt+key opens as usual; a
// click opens, shift+click opens beside, and a pane can be dragged out of the notch into the drop picker (ST.4) or
// onto another window (ST.6), just as from the rail. The notch stays while Alt is held (or a drag from it is under
// way) and slides away when it's let go. A quick Alt+key doesn't flash it (it waits a moment).
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useStore } from '@/state/store'
import { railPanes, useRail } from '@/state/rail'
import { run } from '@/commands/registry'
import { Icon } from '@/components/icons'

const HOLD_MS = 260
const OUT_MS = 120 // the slide out (shell.css .alt-notch.out)

export function AltRail(): ReactNode {
  const focusMode = useStore((s) => s.focusMode)
  const layout = useStore((s) => s.layout)
  const rail = useRail()
  // 'in': shown; 'out': sliding away, still mounted; null: gone
  const [phase, setPhase] = useState<'in' | 'out' | null>(null)
  const [dragged, setDragged] = useState(false)
  const up = useRef(false)
  const drag = useRef(false) // a pane is being dragged out of the notch: keep it mounted until the drag ends
  const ctl = useRef<{ hide(): void }>({ hide: () => {} })

  useEffect(() => {
    if (!focusMode) {
      setPhase(null)
      return
    }
    let timer = 0
    let outTimer = 0
    let held = false
    const show = (v: boolean): void => {
      up.current = v
      clearTimeout(outTimer)
      if (v) return setPhase('in')
      setPhase((p) => (p ? 'out' : null))
      outTimer = window.setTimeout(() => setPhase((p) => (p === 'out' ? null : p)), OUT_MS)
    }
    const hide = (): void => {
      if (held) window.dispatchEvent(new CustomEvent('millex:alt-hold', { detail: false }))
      held = false
      clearTimeout(timer)
      if (!drag.current) show(false) // dragend hides it instead
    }
    // In case Alt going up was missed (a page that had focus stepped aside): the mouse moving without Alt hides it.
    const onMove = (e: MouseEvent): void => void (held && !e.altKey && !drag.current && hide())
    ctl.current.hide = hide
    const altDown = (): void => {
      if (held) return
      held = true
      // web pages take a snapshot now, to stand in for them while the notch is over them (WebView.tsx)
      window.dispatchEvent(new CustomEvent('millex:alt-hold', { detail: true }))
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
    window.addEventListener('mousemove', onMove, true)
    // a web page with focus: main forwards Alt going down and up (views.ts)
    const off = window.millex?.on<boolean>('view:alt', (isDown) => (isDown ? altDown() : hide()))
    return () => {
      drag.current = false
      hide()
      clearTimeout(outTimer)
      window.removeEventListener('keydown', onDown, true)
      window.removeEventListener('keyup', onUp, true)
      window.removeEventListener('blur', hide)
      window.removeEventListener('mousemove', onMove, true)
      off?.()
    }
  }, [focusMode])

  if (!focusMode || !phase) return null
  const active = layout.focus.active
  return (
    <div
      className={`alt-notch${phase === 'out' ? ' out' : ''}${dragged ? ' lifted' : ''}`}
      data-spec-id="FM.4"
      // keep focus where it was: a click mustn't take it from the pane being worked in. (preventDefault on mousedown
      // would do that, but it also stops a drag from starting, so put focus back once the press is over.)
      onMouseDown={() => {
        const was = document.activeElement as HTMLElement | null
        const back = (): void => {
          window.removeEventListener('mouseup', back, true)
          window.removeEventListener('dragend', back, true)
          setTimeout(() => was?.isConnected && was !== document.body && was.focus({ preventScroll: true }))
        }
        window.addEventListener('mouseup', back, true)
        window.addEventListener('dragend', back, true)
      }}
    >
      <span className="alt-notch-ear l" />
      {railPanes(rail).map((p) => (
        <button
          key={p.type}
          className={`alt-notch-item${active === p.type ? ' on' : ''}`}
          title={`${p.name} · Alt+${p.key} · shift+click: open beside · drag into a layout`}
          onClick={(e) => run(e.shiftKey ? `pane.beside.${p.type}` : `pane.open.${p.type}`)}
          draggable
          onDragStart={(e) => {
            e.dataTransfer.setData('text/millex-pane', p.type)
            // no effectAllowed = 'move': Alt is held here, which on macOS makes the drag a copy, and a move-only drag
            // would then be refused until Alt is let go
            drag.current = true
            // after the drag has begun: re-rendering the source during dragstart can cancel the drag
            setTimeout(() => {
              setDragged(true)
              useStore.setState({ dragging: { kind: 'pane', pane: p.type } })
            })
          }}
          onDragEnd={(e) => {
            drag.current = false
            setDragged(false)
            useStore.setState({ dragging: null })
            // key events don't arrive during a drag, so ask the event whether Alt is still down
            if (!e.altKey) ctl.current.hide()
          }}
        >
          <kbd>{p.key}</kbd>
          <span className="ic" style={{ color: p.color }}><Icon name={p.icon} size={18} /></span>
        </button>
      ))}
      <span className="alt-notch-ear r" />
    </div>
  )
}
