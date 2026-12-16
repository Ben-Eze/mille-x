// P10.10 · The feedback box in the presenter view: one page where typed lines and handwriting live together, each
// filed by the slide shown when it was started (a divider with the slide's number marks where a slide's part
// begins). Click on the page: a line of text there (or just type while the box has the keys); P or the pen button
// (or a stylus): write and draw; E: erase strokes; Ctrl+Z: undo. While the box has the keys (its ring shows), they're
// its own (arrows don't change slides); Esc gives them back to the slides. What's written goes to main as it changes;
// when the talk ends main makes it a note (shared/feedback.ts).
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from 'react'
import { Icon } from '@/components/icons'
import { strokeD, type FbStroke, type FbText, type Feedback } from '@shared/feedback'

type Mode = 'type' | 'pen' | 'erase'
const INK = '#7fb0ff'
const LINE = 20
let seq = 0
const newId = (p: string): string => `${p}${Date.now().toString(36)}${(seq++).toString(36)}`

/** How far down the page something reaches (texts: by their lines). */
function bottomOf(f: Feedback): number {
  let b = 0
  for (const t of f.texts) b = Math.max(b, t.y + Math.max(1, t.text.split('\n').length) * LINE + 4)
  for (const s of f.strokes) for (const p of s.pts) b = Math.max(b, p[1] + 3)
  for (const d of f.dividers) b = Math.max(b, d.y + 22)
  return b
}

function TextLine({ t, focus, onText, onDone }: { t: FbText; focus: boolean; onText: (s: string) => void; onDone: () => void }): ReactNode {
  const el = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!el.current) return
    el.current.textContent = t.text
    if (focus) {
      el.current.focus()
      const r = document.createRange()
      r.selectNodeContents(el.current)
      r.collapse(false)
      const sel = getSelection()
      sel?.removeAllRanges()
      sel?.addRange(r)
    }
  }, [])
  return (
    <div
      ref={el}
      className={`fb-text${/^\s*(todo|to-?do)\s*:/i.test(t.text) ? ' todo' : ''}`}
      style={{ left: t.x, top: t.y }}
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      spellCheck={false}
      data-id={t.id}
      onInput={(e) => onText((e.currentTarget.textContent ?? '').replace(/ /g, ' '))}
      onBlur={onDone}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          ;(e.currentTarget.closest('.fb') as HTMLElement | null)?.focus()
        }
      }}
    />
  )
}

export function FeedbackBox({ slide, value, onChange }: { slide: number; value: Feedback; onChange: (f: Feedback) => void }): ReactNode {
  const box = useRef<HTMLDivElement>(null)
  const page = useRef<HTMLDivElement>(null)
  const [mode, setMode] = useState<Mode>('type')
  const [live, setLive] = useState<FbStroke | null>(null)
  const [focusId, setFocusId] = useState<string | null>(null)
  const f = useRef(value)
  f.current = value
  const undo = useRef<Feedback[]>([])
  const commit = (next: Feedback, keep = true): void => {
    if (keep) undo.current = [...undo.current.slice(-80), f.current]
    f.current = next
    onChange(next)
  }

  // this slide's part of the page: below everything so far, after a divider (made when the first thing is written)
  const lastDiv = value.dividers[value.dividers.length - 1]
  const pending = lastDiv?.slide !== slide
  const pendY = pending ? (bottomOf(value) ? bottomOf(value) + 14 : 4) : 0
  const minY = pending ? pendY + 24 : lastDiv.y + 24
  /** The page with this slide's divider in place (if it isn't yet). */
  const withSection = (g: Feedback): Feedback => (g.dividers[g.dividers.length - 1]?.slide === slide ? g : { ...g, dividers: [...g.dividers, { slide, y: pendY }] })
  // a new slide: its part of the page comes into view
  useEffect(() => {
    const p = page.current
    if (p && pending && pendY > p.clientHeight - 60) p.scrollTo({ top: pendY - 40, behavior: 'smooth' })
  }, [slide])

  const at = (e: { clientX: number; clientY: number }): [number, number] => {
    const r = page.current!.getBoundingClientRect()
    return [e.clientX - r.left + page.current!.scrollLeft, e.clientY - r.top + page.current!.scrollTop]
  }
  const addText = (x: number, y: number, text = ''): void => {
    const t: FbText = { id: newId('t'), slide, x: Math.max(6, Math.round(x)), y: Math.max(minY, Math.round(y)), text }
    setFocusId(t.id)
    commit(withSection({ ...f.current, texts: [...f.current.texts, t] }))
  }
  const eraseAt = (x: number, y: number): void => {
    const near = (s: FbStroke): boolean => s.pts.some((p) => Math.hypot(p[0] - x, p[1] - y) < 9)
    if (!f.current.strokes.some(near)) return
    commit({ ...f.current, strokes: f.current.strokes.filter((s) => !near(s)) })
  }

  const down = (e: RPointerEvent): void => {
    if (e.button !== 0) return
    const t = e.target as HTMLElement
    if (t.closest('.fb-text')) return // typing in a line
    e.preventDefault()
    box.current?.focus()
    const [x, y] = at(e)
    const pen = mode === 'pen' || e.pointerType === 'pen'
    if (mode === 'erase' && e.pointerType !== 'pen') {
      page.current!.setPointerCapture(e.pointerId)
      eraseAt(x, y)
      setLive({ id: 'erase', slide, pts: [] })
      return
    }
    if (pen) {
      page.current!.setPointerCapture(e.pointerId)
      setLive({ id: newId('s'), slide, pts: [[x, y, e.pressure || 0.5]] })
      return
    }
    addText(x, y - LINE / 2)
  }
  const move = (e: RPointerEvent): void => {
    if (!live) return
    const [x, y] = at(e)
    if (live.id === 'erase') return eraseAt(x, y)
    const evs = (e.nativeEvent.getCoalescedEvents?.() ?? []).map((c) => [c.clientX, c.clientY, c.pressure] as const)
    const pts = (evs.length ? evs : [[e.clientX, e.clientY, e.pressure] as const]).map(([cx, cy, p]) => {
      const [px, py] = at({ clientX: cx, clientY: cy })
      return [px, py, p || 0.5] as [number, number, number]
    })
    setLive((s) => (s ? { ...s, pts: [...s.pts, ...pts] } : s))
  }
  const up = (): void => {
    const s = live
    setLive(null)
    if (!s || s.id === 'erase' || !s.pts.length) return
    commit(withSection({ ...f.current, strokes: [...f.current.strokes, s] }))
  }

  // the box's own keys (when the focus is on the box, not in a line of text)
  const key = (e: React.KeyboardEvent): void => {
    e.stopPropagation()
    if ((e.target as HTMLElement).closest('.fb-text')) return
    const k = e.key
    if (k === 'Escape') {
      e.preventDefault()
      box.current?.blur()
      return
    }
    if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'z') {
      e.preventDefault()
      const prev = undo.current.pop()
      if (prev) commit(prev, false)
      return
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return
    if (k === 'p' || k === 'P') return void (e.preventDefault(), setMode((m) => (m === 'pen' ? 'type' : 'pen')))
    if (k === 'e' || k === 'E') return void (e.preventDefault(), setMode((m) => (m === 'erase' ? 'type' : 'erase')))
    // just typing: a new line at the next free place in this slide's part
    if (k.length === 1 && k !== ' ') {
      e.preventDefault()
      addText(12, Math.max(minY, bottomOf(f.current) + 4), k)
    }
  }
  const setText = (id: string, text: string): void => {
    f.current = { ...f.current, texts: f.current.texts.map((t) => (t.id === id ? { ...t, text } : t)) }
    onChange(f.current)
  }
  const doneText = (id: string): void => {
    setFocusId(null)
    const t = f.current.texts.find((x) => x.id === id)
    if (t && !t.text.trim()) {
      f.current = { ...f.current, texts: f.current.texts.filter((x) => x.id !== id) }
      // (an empty slide's divider goes too)
      const used = new Set([...f.current.texts.map((x) => x.slide), ...f.current.strokes.map((x) => x.slide)])
      const ds = f.current.dividers
      if (ds.length && !used.has(ds[ds.length - 1].slide)) f.current = { ...f.current, dividers: ds.slice(0, -1) }
      onChange(f.current)
    }
  }

  const height = Math.max(bottomOf(value) + 160, pendY + 200)
  const empty = !value.texts.length && !value.strokes.length
  return (
    <div ref={box} className={`fb fb-${mode}`} tabIndex={0} data-spec-id="P10.10" onKeyDown={key}>
      <div className="pv-label fb-head">
        Feedback
        <span className="grow" />
        <button className={mode === 'pen' ? 'on' : ''} onClick={() => setMode((m) => (m === 'pen' ? 'type' : 'pen'))} title="Write and draw (P) · a stylus always writes">
          <Icon name="pencil" size={13} />
        </button>
        <button className={mode === 'erase' ? 'on' : ''} onClick={() => setMode((m) => (m === 'erase' ? 'type' : 'erase'))} title="Erase strokes (E)">
          <Icon name="eraser" size={13} />
        </button>
        <button onClick={() => { const prev = undo.current.pop(); if (prev) commit(prev, false) }} title="Undo (Ctrl+Z)">
          <Icon name="undo" size={13} />
        </button>
      </div>
      <div ref={page} className="fb-page" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <div className="fb-sheet" style={{ height }}>
          {value.dividers.map((d) => (
            <div key={`${d.slide}-${d.y}`} className="fb-div" style={{ top: d.y }}>
              <span>Slide {d.slide}</span>
            </div>
          ))}
          {pending && !empty && (
            <div className="fb-div pending" style={{ top: pendY }}>
              <span>Slide {slide}</span>
            </div>
          )}
          {empty && <div className="fb-hint">Slide {slide}</div>}
          <svg className="fb-ink">
            <g fill="none" stroke={INK} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
              {value.strokes.map((s) => <path key={s.id} d={strokeD(s.pts)} />)}
              {live && live.id !== 'erase' && <path d={strokeD(live.pts)} />}
            </g>
          </svg>
          {value.texts.map((t) => (
            <TextLine key={t.id} t={t} focus={t.id === focusId} onText={(s) => setText(t.id, s)} onDone={() => doneText(t.id)} />
          ))}
        </div>
      </div>
    </div>
  )
}
