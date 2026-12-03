// D1.3 / P4 · What's drawn on a page, the same in the laptop's Reader and on the iPad: ink strokes (freehand, dashed,
// lines, arrows), a graph's edges and nodes with their labels, text boxes. SVG elements for the caller's own <svg>
// (page pixels w × h). Labels and text take $…$ maths (KaTeX). Plus the paper of an inserted page.
import { memo, type ReactNode } from 'react'
import katex from 'katex'
import 'katex/dist/katex.min.css'
import type { AnnObject, InkStroke } from '@shared/types'
import { strokeGeometry } from '@shared/ink'
import { edgeEnds, type Node } from '@shared/graph'

/** Text with $…$ maths, as HTML. */
export function mathHtml(text: string): string {
  const esc = (s: string): string => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!)
  return text
    .split(/(\$[^$]+\$)/g)
    .map((part) => {
      if (/^\$[^$]+\$$/.test(part)) {
        try {
          return katex.renderToString(part.slice(1, -1), { throwOnError: false })
        } catch {
          return esc(part)
        }
      }
      return esc(part).replace(/\n/g, '<br/>')
    })
    .join('')
}

/** One stroke. */
export function StrokeShape({ s, w, h, live = false, faded = false }: { s: Pick<InkStroke, 'points' | 'tool' | 'colour' | 'width' | 'dash' | 'shape' | 'arrow'>; w: number; h: number; live?: boolean; faded?: boolean }): ReactNode {
  const g = strokeGeometry(s, w, h, live)
  const hl = s.tool === 'highlighter'
  const op = (hl ? 0.38 : 1) * (faded ? 0.45 : 1)
  const blend = hl ? { mixBlendMode: 'multiply' as const } : undefined
  return (
    <g opacity={op} style={blend}>
      {g.fill && <path d={g.fill} fill={s.colour} />}
      {/* dotted: round dots (a near-zero dash with round caps), spaced by the line's width */}
      {g.line && <path d={g.line} fill="none" stroke={s.colour} strokeWidth={g.width} strokeLinecap={hl && !s.dash ? 'butt' : 'round'} strokeLinejoin="round" strokeDasharray={s.dash ? `0.01 ${g.width * 2.1}` : undefined} />}
      {g.head && <path d={g.head} fill={s.colour} />}
    </g>
  )
}

/** A label (maths allowed) centred on (x, y). */
function Label({ x, y, text, size, colour }: { x: number; y: number; text: string; size: number; colour: string }): ReactNode {
  const W = Math.max(120, text.length * size)
  return (
    <foreignObject x={x - W / 2} y={y - size * 0.9} width={W} height={size * 1.9} style={{ overflow: 'visible', pointerEvents: 'none' }}>
      <div className="ann-label" style={{ font: `${size}px/1.4 var(--serif, Georgia, serif)`, color: colour, textAlign: 'center', whiteSpace: 'nowrap' }} dangerouslySetInnerHTML={{ __html: mathHtml(text) }} />
    </foreignObject>
  )
}

/** A label starting at (x, y), to the right of what it names. */
function LabelBeside({ x, y, text, size, colour }: { x: number; y: number; text: string; size: number; colour: string }): ReactNode {
  return (
    <foreignObject x={x} y={y - size * 0.95} width={Math.max(120, text.length * size)} height={size * 1.9} style={{ overflow: 'visible', pointerEvents: 'none' }}>
      <div className="ann-label" style={{ font: `${size}px/1.4 var(--serif, Georgia, serif)`, color: colour, whiteSpace: 'nowrap' }} dangerouslySetInnerHTML={{ __html: mathHtml(text) }} />
    </foreignObject>
  )
}

/** Edges, nodes and text boxes on one page. `selected`: ids drawn highlighted. */
export function Objects({ objects, w, h, selected, pending }: { objects: AnnObject[]; w: number; h: number; selected?: Set<string>; pending?: string | null }): ReactNode {
  const nodes = objects.filter((o): o is Node => o.kind === 'node')
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const k = w / 800
  const sel = (id: string): boolean => !!selected?.has(id)
  return (
    <>
      {objects.map((o) => {
        if (o.kind !== 'edge') return null
        const a = byId.get(o.from)
        const b = byId.get(o.to)
        if (!a || !b) return null
        const e = edgeEnds(a, b, w, h)
        if (!e) return null
        const [x1, y1, x2, y2] = e
        const width = 2 * k * (o.width ?? 1)
        const len = Math.hypot(x2 - x1, y2 - y1) || 1
        const [ux, uy] = [(x2 - x1) / len, (y2 - y1) / len]
        const hl = 10 * k * Math.sqrt(o.width ?? 1)
        const [bx, by] = o.arrow ? [x2 - ux * hl, y2 - uy * hl] : [x2, y2]
        return (
          <g key={o.id}>
            {sel(o.id) && <path d={`M${x1} ${y1}L${x2} ${y2}`} stroke="#7FB8FF" strokeWidth={width + 7 * k} strokeOpacity={0.35} strokeLinecap="round" />}
            <path d={`M${x1} ${y1}L${bx} ${by}`} stroke={o.colour} strokeWidth={width} strokeLinecap="round" strokeDasharray={o.dash ? `0.01 ${width * 2.1}` : undefined} />
            {o.arrow && <path d={`M${x2} ${y2}L${bx - uy * hl * 0.55} ${by + ux * hl * 0.55}L${bx + uy * hl * 0.55} ${by - ux * hl * 0.55}Z`} fill={o.colour} />}
            {o.label && <Label x={(x1 + x2) / 2 - uy * 12 * k} y={(y1 + y2) / 2 + ux * 12 * k} text={o.label} size={13 * k} colour={o.colour} />}
          </g>
        )
      })}
      {nodes.map((n) => {
        const r = n.r * w
        // Solid dots, the label beside them (to the right, a little up)
        const size = Math.max(11 * k, Math.min(16 * k, 10 * k + r * 0.5))
        return (
          <g key={n.id}>
            {(sel(n.id) || pending === n.id) && <circle cx={n.x * w} cy={n.y * h} r={r + 5 * k} fill="none" stroke={pending === n.id ? '#F2A541' : '#7FB8FF'} strokeWidth={3 * k} strokeOpacity={0.8} />}
            <circle cx={n.x * w} cy={n.y * h} r={r} fill={n.fill ?? n.colour} />
            {n.label && <LabelBeside x={n.x * w + r + 4 * k} y={n.y * h - r * 0.6} text={n.label} size={size} colour={n.colour} />}
          </g>
        )
      })}
      {objects.map((o) =>
        o.kind === 'text' ? (
          <foreignObject key={o.id} x={o.x * w} y={o.y * h} width={Math.max(40, (1 - o.x) * w)} height={o.size * w * 1.5 * Math.max(1, o.text.split('\n').length)} style={{ overflow: 'visible', pointerEvents: 'none' }}>
            <div className="ann-label" style={{ font: `${o.size * w}px/1.4 var(--font, system-ui)`, color: o.colour, whiteSpace: 'pre-wrap', outline: sel(o.id) ? '2px solid rgba(127,184,255,.7)' : undefined }} dangerouslySetInnerHTML={{ __html: mathHtml(o.text) }} />
          </foreignObject>
        ) : null
      )}
    </>
  )
}

/** Strokes and objects of a page, unchanged unless they change (pages that aren't being drawn on don't redraw). */
export const AnnShapes = memo(function AnnShapes({ strokes, objects, w, h, selected, pending, faded }: { strokes: InkStroke[]; objects: AnnObject[]; w: number; h: number; selected?: Set<string>; pending?: string | null; faded?: Set<string> }): ReactNode {
  return (
    <>
      {strokes.map((s) => (
        <g key={s.id}>
          {selected?.has(s.id) && <StrokeShape s={{ ...s, colour: '#7FB8FF', width: (s.width ?? 1) * 2.4, tool: 'pen', dash: false }} w={w} h={h} faded />}
          <StrokeShape s={s} w={w} h={h} faded={faded?.has(s.id)} />
        </g>
      ))}
      <Objects objects={objects} w={w} h={h} selected={selected} pending={pending} />
    </>
  )
})

/** The paper of an inserted page: blank, lined (ruled like a notebook) or squared. */
export function Paper({ paper, w, h }: { paper: 'blank' | 'lined' | 'grid'; w: number; h: number }): ReactNode {
  if (paper === 'blank') return null
  const step = w / 28
  const lines: ReactNode[] = []
  if (paper === 'lined') {
    for (let y = step * 3; y < h - step; y += step) lines.push(<line key={`h${y}`} x1={0} x2={w} y1={y} y2={y} stroke="#B9CDE6" strokeWidth={0.8} />)
    lines.push(<line key="m" x1={step * 3} x2={step * 3} y1={0} y2={h} stroke="#E8A9A9" strokeWidth={0.8} />)
  } else {
    for (let y = step; y < h; y += step) lines.push(<line key={`h${y}`} x1={0} x2={w} y1={y} y2={y} stroke="#D3DCE6" strokeWidth={0.6} />)
    for (let x = step; x < w; x += step) lines.push(<line key={`v${x}`} x1={x} x2={x} y1={0} y2={h} stroke="#D3DCE6" strokeWidth={0.6} />)
  }
  return <>{lines}</>
}
