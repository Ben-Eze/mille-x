// P10.5.1 / P10.5.3 · drawn over the slide, outside its shadow root (so moving things never redraws the slide): the
// selection (8 handles, the rotate handle, the size under it, as Figma), the outline of what's under the pointer, red
// smart guides and measured equal gaps, the marquee, Alt's distances, the group being edited, and the ⚠ on live images
// whose file was deleted (P10.5.10, the editor only).
import type { PointerEvent as RPointerEvent, ReactNode } from 'react'
import { Icon } from '@/components/iconSet'
import { H, HANDLES, W, type Gap, type Guide, type Handle, type Rect } from './model'

export interface OverlayBox {
  id: string
  r: Rect
  rot: number
}

function GapMark({ g, scale }: { g: Gap; scale: number }): ReactNode {
  const len = Math.round(Math.abs(g.b - g.a))
  if (len < 1) return null
  const a = Math.min(g.a, g.b) * scale
  const b = Math.max(g.a, g.b) * scale
  const at = g.at * scale
  const style = g.axis === 'x' ? { left: a, top: at, width: b - a } : { left: at, top: a, height: b - a }
  return (
    <div className={`deck-gap ${g.axis}`} style={style}>
      <span className="deck-gap-n">{len}</span>
    </div>
  )
}

export function Overlay({
  scale, boxes, bound, hover, guides, gaps, measures, marquee, label, badge, scope, warns, onHandle, onRotate, onWarn
}: {
  scale: number
  boxes: OverlayBox[]
  /** around several selected (what they cover); null with one */
  bound: Rect | null
  hover: OverlayBox | null
  guides: Guide[]
  gaps: Gap[]
  measures: Gap[]
  marquee: Rect | null
  label: string | null
  badge: { text: string; live: boolean } | null
  scope: Rect | null
  warns: { id: string; r: Rect; ref: string }[]
  onHandle: (e: RPointerEvent, h: Handle) => void
  onRotate: (e: RPointerEvent) => void
  onWarn: (e: RPointerEvent, id: string) => void
}): ReactNode {
  const px = (r: Rect): React.CSSProperties => ({ left: r.l * scale, top: r.t * scale, width: r.w * scale, height: r.h * scale })
  const single = boxes.length === 1 && !bound ? boxes[0] : null
  const frame = single ? { r: single.r, rot: single.rot } : bound ? { r: bound, rot: 0 } : null
  return (
    <div className="deck-overlay" style={{ width: W * scale, height: H * scale }} data-spec-id="P10.5.1">
      {scope && <div className="deck-scope" style={px(scope)} />}
      {hover && !boxes.some((b) => b.id === hover.id) && <div className="deck-hover" style={{ ...px(hover.r), transform: hover.rot ? `rotate(${hover.rot}deg)` : undefined }} />}
      {/* each of several selected: a thin outline */}
      {boxes.length > 1 && boxes.map((b) => <div key={b.id} className="deck-sel-one" style={{ ...px(b.r), transform: b.rot ? `rotate(${b.rot}deg)` : undefined }} />)}
      {frame && (
        <div className="deck-sel" style={{ ...px(frame.r), transform: frame.rot ? `rotate(${frame.rot}deg)` : undefined }}>
          {badge && <span className={`deck-badge${badge.live ? ' live' : ''}`}>{badge.text}</span>}
          {HANDLES.map((h) => (
            <span key={h} className={`deck-h ${h}`} onPointerDown={(e) => { e.stopPropagation(); onHandle(e, h) }} />
          ))}
          {single && (
            <span className="deck-rot" title="Turn (Shift: steps of 15°)" onPointerDown={(e) => { e.stopPropagation(); onRotate(e) }} />
          )}
          {label && <span className="deck-size">{label}</span>}
        </div>
      )}
      {guides.map((g, i) => (
        <div key={`g${i}`} className={`deck-guide ${g.axis}`} style={g.axis === 'x' ? { left: g.at * scale, top: g.from * scale, height: (g.to - g.from) * scale } : { top: g.at * scale, left: g.from * scale, width: (g.to - g.from) * scale }} />
      ))}
      {[...gaps, ...measures].map((g, i) => <GapMark key={`m${i}`} g={g} scale={scale} />)}
      {marquee && <div className="deck-marquee" style={px(marquee)} />}
      {warns.map((w) => (
        <span
          key={w.id}
          className="deck-warn"
          style={{ left: (w.r.l + w.r.w) * scale, top: w.r.t * scale }}
          title={`File deleted: ${w.ref.split(':').slice(1).join(':')} · showing the last good copy`}
          data-spec-id="P10.5.10"
          onPointerDown={(e) => { e.stopPropagation(); onWarn(e, w.id) }}
        >
          <Icon name="warn" size={13} />
        </span>
      ))}
    </div>
  )
}
