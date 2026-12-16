// P10.9.1 · ◀ Back to presentation · slide 7: floats at the top centre of mille-X while a jump link from the talk is
// being shown (a detour), whatever is opened meanwhile. Click it (or Ctrl+Shift+F5, or ⌫ outside a text field) to put
// the slides back on the audience screen at the same slide. Drag it sideways if it's in the way.
import { useRef, useState, type ReactNode } from 'react'
import { backToTalk, usePresent } from '@/state/present'
import { Icon } from '@/components/icons'
import { Keys } from '@/components/ui'

export function TalkPill(): ReactNode {
  const talk = usePresent((s) => s.talk)
  const [dx, setDx] = useState(0)
  const drag = useRef<{ x: number; dx: number; moved: boolean } | null>(null)
  if (!talk?.detour) return null
  return (
    <div
      className="talk-pill fadein"
      data-spec-id="P10.9.1"
      style={{ transform: `translateX(calc(-50% + ${dx}px))` }}
      title="Back to the presentation (Ctrl+Shift+F5 · ⌫) · drag to move it"
      onPointerDown={(e) => {
        ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
        drag.current = { x: e.clientX, dx, moved: false }
      }}
      onPointerMove={(e) => {
        const d = drag.current
        if (!d) return
        if (Math.abs(e.clientX - d.x) > 4) d.moved = true
        if (d.moved) setDx(Math.max(-window.innerWidth / 2 + 160, Math.min(window.innerWidth / 2 - 160, d.dx + e.clientX - d.x)))
      }}
      onPointerUp={() => {
        const d = drag.current
        drag.current = null
        if (d && !d.moved) backToTalk()
      }}
    >
      <Icon name="back" size={13} />
      <span>Back to presentation · slide {talk.slide}</span>
      <Keys k="Ctrl+Shift+F5" />
    </div>
  )
}
