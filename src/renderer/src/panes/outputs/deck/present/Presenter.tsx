// P10.9 · The presenter view: a mille-X window of its own (?presenter=<deck>), on the laptop while the audience window
// shows the slides. This slide (large; what's still to appear on it faint), the next (or the next build), speaker
// notes (font ±), elapsed time and clock, n of N, the pre-flight line, a strip of every slide. It drives the audience
// window (present:apply). Keys as Stage (P10.6.8): → Space PgDn next · ← PgUp back · number + Enter go to · Home End ·
// B black · W white · L laser · D ink (mirrored) · X clear the ink · Esc end · Ctrl+Shift+F5 / ⌫ back from a detour.
// P10.9.1: a jump link clicked here (or on the audience screen) is a detour: mille-X shows that place to the audience.
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from 'react'
import { api } from '@/state/data'
import { Icon } from '@/components/icons'
import { placeLabel, slideOfHref } from '@/state/places'
import { buildSteps, stepFrom } from '@shared/deckRuntime'
import { SlideView } from '../SlideView'
import { H, W } from '../model'
import { deckCss, displayHtml, slidesOf } from '../dom'
import { NOTES_SEL } from '@shared/tray'
import { emptyFeedback, type Feedback } from '@shared/feedback'
import { FeedbackBox } from './Feedback'
import '../deck.css'
import './presenter.css'

interface Slide {
  id: string
  html: string
  notes: string
  steps: number
  hidden: boolean
  title: string
}
interface Info {
  name: string
  practice: boolean
  ext: boolean
  started: number
  missing: { ref: string; file: string; good: boolean }[]
}
type Tool = 'laser' | 'ink' | null

const INK = '#ff4d2e'
const fmtTime = (ms: number): string => {
  const s = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}`
}
const pathOf = (pts: number[][]): string => (pts.length ? `M${pts.map((p) => `${Math.round(p[0])} ${Math.round(p[1])}`).join(' L')}` : '')
const svgOf = (ds: string[]): string => ds.map((d) => `<path d="${d}" fill="none" stroke="${INK}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>`).join('')
/** CSS for a slide at a build step: what's still to come faint (here) or gone (the next-slide preview, as shown). */
const buildCss = (steps: number, step: number, look: 'faint' | 'gone'): string => {
  let out = ''
  for (let n = step + 1; n <= steps; n++) out += `.mx-stage [data-build="${n}"]{opacity:${look === 'faint' ? 0.22 : 0}!important}`
  return out
}

/** A slide drawn to fit its box. */
function Fit({ slide, css, extra, onSize, children, className }: { slide: Slide | undefined; css: string; extra?: string; onSize?: (k: number) => void; children?: ReactNode; className?: string }): ReactNode {
  const box = useRef<HTMLDivElement>(null)
  const [k, setK] = useState(0.2)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect()
      const z = Math.max(0.05, Math.min(r.width / W, r.height / H))
      setK(z)
      onSize?.(z)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return (
    <div ref={box} className={`pv-fit ${className ?? ''}`}>
      {slide ? (
        <div className="pv-slide" style={{ width: W * k, height: H * k }}>
          <SlideView html={slide.html} css={css + (extra ?? '')} scale={k} />
          {children}
        </div>
      ) : (
        <div className="pv-end" style={{ width: W * k, height: H * k }}>End of the deck</div>
      )}
    </div>
  )
}

export function Presenter({ name, from, practice }: { name: string; from: number; practice: boolean }): ReactNode {
  const [slides, setSlides] = useState<Slide[]>([])
  const [css, setCss] = useState('')
  const [info, setInfo] = useState<Info | null>(null)
  const [at, setAt] = useState({ i: Math.max(0, from - 1), step: 0 })
  const [veil, setVeil] = useState<'black' | 'white' | null>(null)
  const [tool, setTool] = useState<Tool>(null)
  const [laser, setLaser] = useState<[number, number] | null>(null)
  const [ink, setInk] = useState<Record<string, string[]>>({})
  const [drawing, setDrawing] = useState<number[][] | null>(null)
  const [detour, setDetour] = useState<string | null>(null)
  const [now, setNow] = useState(Date.now())
  const [paused, setPaused] = useState<{ at: number; total: number } | null>(null)
  const [offset, setOffset] = useState(0)
  const [noteSize, setNoteSize] = useState(() => Number(localStorage.getItem('millex.presenter.notes') ?? 20))
  const [showMissing, setShowMissing] = useState(false)
  const [help, setHelp] = useState(false)
  const [jump, setJump] = useState('')
  // P10.10 · the feedback box; main keeps a copy as it changes, and makes the note when the talk ends
  const [fb, setFb] = useState<Feedback>(emptyFeedback)
  const fbT = useRef<ReturnType<typeof setTimeout> | null>(null)
  const changeFb = (f: Feedback): void => {
    setFb(f)
    if (fbT.current) clearTimeout(fbT.current)
    fbT.current = setTimeout(() => void api('present:feedback', { ...f, titles: slidesRef.current.map((s) => s.title) }), 250)
  }
  const slidesRef = useRef<Slide[]>([])
  slidesRef.current = slides
  const fbRef = useRef(fb)
  fbRef.current = fb
  const curK = useRef(0.5)
  const curBox = useRef<HTMLDivElement>(null)

  // the deck as it is now, with live images (a missing file: its last good copy, as the audience sees it)
  const [rev, setRev] = useState(0)
  // a change saved meanwhile (a typo fixed in the editor, Claude) shows here too
  useEffect(() => window.millex?.on('present:changed', (n) => n === name && setRev((r) => r + 1)), [name])
  useEffect(() => {
    void (async () => {
      const inf = await api<Info | null>('present:info')
      setInfo(inf)
      const r = await api<{ html: string; base: string; origin: string }>('deck:read', name)
      const doc = new DOMParser().parseFromString(r.html, 'text/html')
      const gone = new Set((inf?.missing ?? []).map((m) => m.ref))
      const live = (img: Element): string | null => {
        const ref = img.getAttribute('data-live') ?? ''
        const good = img.getAttribute('data-good')
        if (gone.has(ref) && good) return r.base + good
        return r.origin + (img.getAttribute('src') ?? '').split('?')[0]
      }
      setCss(deckCss(doc, r.base))
      setSlides(
        slidesOf(doc).map((s) => {
          // (markdown notes keep their source in a script: only what it renders to is shown)
          const notes = (s.querySelector(`:scope > ${NOTES_SEL}`)?.innerHTML ?? '').replace(/<script\b[\s\S]*?<\/script>/gi, '')
          s.querySelector(`:scope > ${NOTES_SEL}`)?.remove()
          const html = displayHtml(s, r.base, r.origin, live)
          const title = (s.querySelector('.mx-md, .text:not([data-md])')?.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 80)
          return { id: s.getAttribute('data-id') ?? '', html, notes, steps: buildSteps(html), hidden: s.hasAttribute('data-hidden'), title }
        })
      )
      document.title = `${name.replace(/\.deck$/, '')} · ${inf?.practice ?? practice ? 'practice' : 'presenter'}`
    })()
  }, [name, rev])

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(t)
  }, [])
  useEffect(() => window.millex?.on('present:state', (s) => setDetour((s as { detour: string | null } | null)?.detour ?? null)), [])

  const steps = useMemo(() => slides.map((s) => s.steps), [slides])
  const cur = slides[at.i]
  const inkOf = (id: string | undefined): string => (id ? svgOf([...(ink[id] ?? []), ...(drawing && id === cur?.id ? [pathOf(drawing)] : [])]) : '')

  // what the audience sees follows this view
  useEffect(() => {
    if (!slides.length) return
    void api('present:apply', { i: at.i, step: at.step, veil, laser: tool === 'laser' ? laser : null, ink: inkOf(cur?.id) })
  }, [at, veil, laser, tool, ink, drawing, slides])

  const go = useCallback((i: number, step = 0) => setAt({ i: Math.max(0, Math.min(slides.length - 1, i)), step }), [slides.length])
  const hidden = useMemo(() => slides.map((s) => s.hidden), [slides])
  // from the beginning: the first slide that isn't hidden (P10.5.11; from a hidden slide on purpose: that one)
  const started = useRef(false)
  useEffect(() => {
    if (started.current || !slides.length) return
    started.current = true
    if (from <= 1 && hidden[0]) setAt({ i: Math.max(0, hidden.indexOf(false)), step: 0 })
  }, [slides, hidden, from])
  const move = useCallback((dir: 1 | -1) => setAt((a) => stepFrom(steps, a.i, a.step, dir, hidden) ?? a), [steps, hidden])
  const end = (): void => {
    // what was just written in the feedback box goes first
    if (fbT.current) clearTimeout(fbT.current)
    void api('present:feedback', { ...fbRef.current, titles: slidesRef.current.map((s) => s.title) }).finally(() => void api('present:end'))
  }
  const back = (): void => void api('present:back')

  /** A jump link: a slide of this deck, or a place in mille-X (a detour). */
  const follow = useCallback(
    (href: string) => {
      const n = slideOfHref(href)
      if (n) return go(n - 1)
      void api('present:detour', href, placeLabel(href))
    },
    [go]
  )

  const key = useCallback(
    (k: { key: string; shift?: boolean; ctrl?: boolean; alt?: boolean }): boolean => {
      const { key: c } = k
      if (k.ctrl && k.shift && c === 'F5') return back(), true
      if (k.ctrl || k.alt) return false
      if (/^[0-9]$/.test(c)) return setJump((j) => (j + c).slice(-3)), true
      if (c === 'Enter' && jump) {
        go(Number(jump) - 1)
        setJump('')
        return true
      }
      setJump('')
      if (c === 'ArrowRight' || c === 'ArrowDown' || c === 'PageDown' || c === ' ' || c === 'Enter' || c === 'n') move(1)
      else if (c === 'ArrowLeft' || c === 'ArrowUp' || c === 'PageUp' || c === 'p') move(-1)
      else if (c === 'Backspace') (detour ? back() : move(-1))
      else if (c === 'Home') go(Math.max(0, hidden.indexOf(false)))
      else if (c === 'End') {
        const j = Math.max(0, hidden.lastIndexOf(false))
        go(j, steps[j] ?? 0)
      }
      else if (c === 'b' || c === 'B' || c === '.') setVeil((v) => (v === 'black' ? null : 'black'))
      else if (c === 'w' || c === 'W') setVeil((v) => (v === 'white' ? null : 'white'))
      else if (c === 'l' || c === 'L') setTool((t) => (t === 'laser' ? null : 'laser'))
      else if (c === 'd' || c === 'D') setTool((t) => (t === 'ink' ? null : 'ink'))
      else if (c === 'x' || c === 'X') cur && setInk((m) => ({ ...m, [cur.id]: [] }))
      else if (c === '+' || c === '=') setNoteSize((z) => Math.min(48, z + 2))
      else if (c === '-') setNoteSize((z) => Math.max(12, z - 2))
      else if (c === '?') setHelp((h) => !h)
      else if (c === 'Escape') {
        if (help) setHelp(false)
        else if (tool) setTool(null)
        else if (veil) setVeil(null)
        else end()
      } else return false
      return true
    },
    [jump, move, go, detour, slides.length, steps, hidden, cur, tool, veil, help]
  )

  useEffect(() => {
    const down = (e: KeyboardEvent): void => {
      if ((e.target as HTMLElement | null)?.closest?.('input,textarea,[contenteditable="true"],[contenteditable="plaintext-only"],.fb')) return
      if (key({ key: e.key, shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey, alt: e.altKey })) e.preventDefault()
    }
    window.addEventListener('keydown', down)
    const offKey = window.millex?.on('present:key', (k) => void key(k as { key: string }))
    const offAud = window.millex?.on('present:audience', (m) => {
      const o = m as { slide?: number; go?: string; click?: 'next' | 'prev'; key?: string; shift?: boolean; ctrl?: boolean; alt?: boolean }
      if (o.key) key(o as { key: string })
      else if (o.slide) go(o.slide - 1)
      else if (o.go) follow(o.go)
      else if (o.click) move(o.click === 'next' ? 1 : -1)
    })
    return () => {
      window.removeEventListener('keydown', down)
      offKey?.()
      offAud?.()
    }
  }, [key, go, follow, move])
  useEffect(() => localStorage.setItem('millex.presenter.notes', String(noteSize)), [noteSize])

  // ink and laser on this slide, in the slide's own pixels
  const slidePt = (e: RPointerEvent): [number, number] => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H]
  }
  /** A jump link under the pointer (the slide is drawn under this layer, in a shadow root). */
  const linkAt = (e: { clientX: number; clientY: number; currentTarget: EventTarget }): string | null => {
    const host = (e.currentTarget as HTMLElement).parentElement?.querySelector('.deck-slide-host')
    for (const x of host?.shadowRoot?.elementsFromPoint(e.clientX, e.clientY) ?? []) {
      const a = (x as HTMLElement).closest?.('[data-go],a[href]')
      if (a) return a.getAttribute('data-go') ?? a.getAttribute('href')
    }
    return null
  }
  const down = (e: RPointerEvent): void => {
    if (tool === 'ink') {
      ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
      setDrawing([slidePt(e)])
      return
    }
    if (tool) return
    // a jump link on the slide
    const href = linkAt(e)
    if (href) {
      e.preventDefault()
      follow(href)
    }
  }
  const moveP = (e: RPointerEvent): void => {
    if (!tool) (e.currentTarget as HTMLElement).style.cursor = linkAt(e) ? 'pointer' : ''
    if (tool !== 'laser' && !(tool === 'ink' && drawing)) return
    const p = slidePt(e)
    if (tool === 'laser') setLaser(p)
    else setDrawing((d) => (d ? [...d, p] : d))
  }
  const up = (): void => {
    if (!drawing || !cur) return
    const d = drawing.length > 1 ? pathOf(drawing) : drawing.length ? `M${Math.round(drawing[0][0])} ${Math.round(drawing[0][1])} l0.1 0` : ''
    setDrawing(null)
    if (!d) return
    const list = [...(ink[cur.id] ?? []), d]
    setInk((m) => ({ ...m, [cur.id]: list }))
    void api('present:ink', cur.id, svgOf(list))
  }
  useEffect(() => {
    // X clears: the kept ink follows
    if (cur && ink[cur.id] && !ink[cur.id].length) void api('present:ink', cur.id, '')
  }, [ink])

  const nextAt = stepFrom(steps, at.i, at.step, 1, hidden)
  const next = nextAt ? slides[nextAt.i] : undefined
  const elapsed = paused ? paused.total : now - (info?.started ?? now) - offset
  const clock = new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  const missing = info?.missing ?? []

  return (
    <div className={`pv${tool ? ` pv-${tool}` : ''}`} data-spec-id="P10.9">
      <header className="pv-top">
        <span className={`pv-mode${practice ? ' practice' : ''}`}>{practice ? 'Practice' : 'Presenting'}</span>
        <button
          className={`pv-timer${paused ? ' paused' : ''}`}
          title="Elapsed · click: pause / go on · double-click: from 0"
          onClick={() => (paused ? (setOffset(now - (info?.started ?? now) - paused.total), setPaused(null)) : setPaused({ at: now, total: elapsed }))}
          onDoubleClick={() => (setOffset(now - (info?.started ?? now)), setPaused(null))}
        >
          {fmtTime(elapsed)}
        </button>
        <span className="pv-clock" title="Time now">{clock}</span>
        <span className="pv-count">
          {at.i + 1} <i>/ {slides.length}</i>
          {cur?.steps ? <em title="Build step on this slide">{at.step}/{cur.steps}</em> : null}
          {jump && <b className="pv-jump">→ {jump}</b>}
        </span>
        {missing.length > 0 && (
          <button className="pv-warn" data-spec-id="P10.5.10" onClick={() => setShowMissing((v) => !v)} title={missing.map((m) => m.file).join('\n')}>
            <Icon name="warn" size={13} /> {missing.length === 1 ? '1 figure’s file was' : `${missing.length} figures’ files were`} deleted: {missing.every((m) => m.good) ? 'showing the last good copy' : 'some show nothing'}
          </button>
        )}
        {detour && (
          <span className="pv-detour" data-spec-id="P10.9.1">
            Detour: {detour}
            <button className="btn sm pri" onClick={back} title="Back to the presentation (Ctrl+Shift+F5 · ⌫)">
              <Icon name="back" size={12} /> Back
            </button>
          </span>
        )}
        <span className="grow" />
        <div className="pv-tools">
          <button className={tool === 'laser' ? 'on' : ''} onClick={() => setTool((t) => (t === 'laser' ? null : 'laser'))} title="Laser pointer (L)"><Icon name="target" size={15} /></button>
          <button className={tool === 'ink' ? 'on' : ''} onClick={() => setTool((t) => (t === 'ink' ? null : 'ink'))} title="Draw on the slide (D) · X clears"><Icon name="pencil" size={15} /></button>
          <button onClick={() => cur && setInk((m) => ({ ...m, [cur.id]: [] }))} title="Clear the ink on this slide (X)"><Icon name="eraser" size={15} /></button>
          <button className={veil === 'black' ? 'on' : ''} onClick={() => setVeil((v) => (v === 'black' ? null : 'black'))} title="Black screen (B)"><span className="pv-sw black" /></button>
          <button className={veil === 'white' ? 'on' : ''} onClick={() => setVeil((v) => (v === 'white' ? null : 'white'))} title="White screen (W)"><span className="pv-sw white" /></button>
          <button onClick={() => setHelp((h) => !h)} title="Keys (?)">?</button>
        </div>
        <button className="btn sm pv-endbtn" onClick={end} title={practice ? 'End the practice (Esc)' : 'End the talk (Esc): keeps a copy of what was shown'}>
          End
        </button>
      </header>
      {showMissing && missing.length > 0 && (
        <div className="pv-missing">
          {missing.map((m) => (
            <div key={m.ref}>
              <Icon name="image" size={12} /> {m.file} <span>{m.good ? 'last good copy shown' : 'nothing to show'}</span>
            </div>
          ))}
        </div>
      )}
      <main className="pv-main">
        <section className="pv-cur" ref={curBox}>
          <Fit slide={cur} css={css} extra={cur ? buildCss(cur.steps, at.step, 'faint') : ''} onSize={(k) => (curK.current = k)}>
            <div className="pv-layer" onPointerDown={down} onPointerMove={moveP} onPointerUp={up} onPointerLeave={() => tool === 'laser' && setLaser(null)}>
              <svg viewBox={`0 0 ${W} ${H}`} dangerouslySetInnerHTML={{ __html: inkOf(cur?.id) }} />
              {tool === 'laser' && laser && <span className="pv-laser" style={{ left: `${(laser[0] / W) * 100}%`, top: `${(laser[1] / H) * 100}%` }} />}
            </div>
            {veil && <div className={`pv-veil ${veil}`}>{veil === 'black' ? 'Black screen' : 'White screen'} · {veil === 'black' ? 'B' : 'W'} to show the slide</div>}
          </Fit>
        </section>
        <aside className="pv-side">
          <div className="pv-label">{!nextAt ? 'Last slide' : nextAt.i === at.i ? `Next: appears on click (${nextAt.step} of ${cur?.steps})` : `Next · ${nextAt.i + 1}`}</div>
          <Fit className="pv-next" slide={next} css={css} extra={next && nextAt ? buildCss(next.steps, nextAt.step, 'gone') : ''} />
          <div className="pv-label pv-notes-head">
            Notes
            <span className="grow" />
            <button onClick={() => setNoteSize((z) => Math.max(12, z - 2))} title="Smaller (−)">A−</button>
            <button onClick={() => setNoteSize((z) => Math.min(48, z + 2))} title="Bigger (+)">A+</button>
          </div>
          <div className="pv-notes" style={{ fontSize: noteSize }} dangerouslySetInnerHTML={{ __html: cur?.notes || '<p class="pv-none">—</p>' }} />
          <FeedbackBox slide={at.i + 1} value={fb} onChange={changeFb} />
        </aside>
      </main>
      <nav className="pv-strip">
        {slides.map((s, i) => (
          <button key={s.id || i} className={`pv-thumb${i === at.i ? ' on' : ''}${s.hidden ? ' hid' : ''}`} onClick={() => go(i)} title={`Slide ${i + 1}`}>
            <SlideView html={s.html} css={css} scale={0.06} />
            <b>{i + 1}</b>
          </button>
        ))}
      </nav>
      {help && (
        <div className="pv-help" onClick={() => setHelp(false)}>
          {[
            ['→ Space PgDn', 'next (builds first)'], ['← PgUp', 'back'], ['12 Enter', 'go to slide 12'], ['Home End', 'first, last'],
            ['B / W', 'black / white screen'], ['L', 'laser pointer'], ['D', 'draw on the slide · X clears'], ['+ −', 'notes size'],
            ['Ctrl+Shift+F5 · ⌫', 'back from a detour'], ['click the feedback box', 'type there · P pen · E eraser · Esc back to the slides'], ['Esc', practice ? 'end the practice' : 'end (keeps a copy of what was shown)']
          ].map(([k, v]) => (
            <div key={k}><kbd>{k}</kbd><span>{v}</span></div>
          ))}
        </div>
      )}
    </div>
  )
}
