// P10.5.1 / P10.5.3 · drawn over the slide, outside its shadow root (so moving things never redraws the slide): the
// selection (8 handles, the rotate handle, the size under it, as Figma), the outline of what's under the pointer, red
// smart guides and measured equal gaps, the marquee, Alt's distances, the group being edited, and the ⚠ on live images
// whose file was deleted (P10.5.10, the editor only). A selected line or arrow shows its two ends instead of handles,
// and while an end is dragged the anchors of the shape under it (P10.5.8); cropping an image shows the whole picture
// faded round the crop, with the crop's own handles (P10.5.9).
import type { PointerEvent as RPointerEvent, ReactNode } from 'react'
import { Icon } from '@/components/iconSet'
import { H, HANDLES, W, type Gap, type Guide, type Handle, type Rect } from './model'
import type { Pt } from './shapes'

export interface CropView {
  /** the whole picture and the part kept, on the slide */
  full: Rect
  c: Rect
  src: string
}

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
  scale, boxes, bound, hover, guides, gaps, measures, marquee, label, badge, scope, warns, builds = [], onHandle, onRotate, onWarn, ends, endKinds, onEnd, onEndMenu, anchors, hot, pin, hint, crop, onCrop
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
  /** P10.5.12 · what appears on click, and when (1, 2, 3…) */
  builds?: { id: string; r: Rect; n: number }[]
  onHandle: (e: RPointerEvent, h: Handle) => void
  onRotate: (e: RPointerEvent) => void
  onWarn: (e: RPointerEvent, id: string) => void
  /** a selected connector's two ends (then no box handles) */
  ends: Pt[] | null
  /** how each end is held: free, stuck to an anchor, pinned to a point of an object */
  endKinds: ('free' | 'anchor' | 'pin')[]
  onEnd: (e: RPointerEvent, i: 0 | 1) => void
  /** right-click on an end: pin it where it is, or let it go */
  onEndMenu: (e: React.MouseEvent, i: 0 | 1) => void
  /** the end being dragged is pinned (at `hot`) */
  pin: boolean
  /** a word beside the pointer while dragging an end */
  hint: { p: Pt; text: string } | null
  anchors: Pt[]
  hot: Pt | null
  crop: CropView | null
  onCrop: (e: RPointerEvent, h: Handle | 'pan') => void
}): ReactNode {
  const px = (r: Rect): React.CSSProperties => ({ left: r.l * scale, top: r.t * scale, width: r.w * scale, height: r.h * scale })
  const single = boxes.length === 1 && !bound ? boxes[0] : null
  const frame = crop || ends ? null : single ? { r: single.r, rot: single.rot } : bound ? { r: bound, rot: 0 } : null
  const hole = crop ? `path(evenodd, 'M0 0H${crop.full.w * scale}V${crop.full.h * scale}H0Z M${(crop.c.l - crop.full.l) * scale} ${(crop.c.t - crop.full.t) * scale}h${crop.c.w * scale}v${crop.c.h * scale}h${-crop.c.w * scale}Z')` : undefined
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
      {ends?.map((p, i) => (
        <span
          key={`e${i}`}
          className={`deck-end ${endKinds[i] ?? 'free'}`}
          style={{ left: p[0] * scale, top: p[1] * scale }}
          title={endKinds[i] === 'pin' ? 'Pinned to this point of the object · right-click: unpin' : endKinds[i] === 'anchor' ? 'Stuck to the object · right-click: let go' : 'Drag near an anchor to stick it, Ctrl: pin it anywhere on an object · right-click: pin here'}
          onPointerDown={(e) => { if (e.button !== 0) return; e.stopPropagation(); onEnd(e, i as 0 | 1) }}
          onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); onEndMenu(e, i as 0 | 1) }}
        />
      ))}
      {pin && hot && <span className="deck-pin" style={{ left: hot[0] * scale, top: hot[1] * scale }} />}
      {hint && <span className="deck-end-hint" style={{ left: hint.p[0] * scale + 14, top: hint.p[1] * scale + 14 }}>{hint.text}</span>}
      {anchors.map((p, i) => (
        <span key={`a${i}`} className={`deck-anchor${hot && Math.hypot(hot[0] - p[0], hot[1] - p[1]) < 0.5 ? ' hot' : ''}`} style={{ left: p[0] * scale, top: p[1] * scale }} />
      ))}
      {crop && (
        <>
          <img className="deck-crop-ghost" src={crop.src} alt="" style={{ ...px(crop.full), clipPath: hole }} onPointerDown={(e) => { e.stopPropagation(); onCrop(e, 'pan') }} draggable={false} />
          <div className="deck-crop" style={px(crop.c)} onPointerDown={(e) => { e.stopPropagation(); onCrop(e, 'pan') }}>
            {HANDLES.map((h) => (
              <span key={h} className={`deck-h deck-ch ${h}`} onPointerDown={(e) => { e.stopPropagation(); onCrop(e, h) }} />
            ))}
            {label && <span className="deck-size">{label}</span>}
          </div>
        </>
      )}
      {builds.map((b) => (
        <span key={b.id} className="deck-build" data-spec-id="P10.5.12" style={{ left: b.r.l * scale, top: b.r.t * scale }} title={`Appears on click ${b.n}`}>
          {b.n}
        </span>
      ))}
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
