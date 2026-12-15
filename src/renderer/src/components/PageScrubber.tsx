// P4.2 / D1.3 · The page scrubber: a handle on the right edge of the pages, as in a notes app. It shows while you
// scroll (and, with a mouse, when you point at the edge); drag it (finger, Pencil or mouse) to run through the whole
// paper at once, with the page and chapter beside it, chapters marked on the track (the handle settles on one when
// you let go close to it). Only the handle itself, while it shows, can be taken: a touch on the track or on the hidden
// handle does nothing (a hand resting on the iPad's right edge used to jump the paper somewhere).
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { chapterAt, type Chapter } from '@/panes/reader/outline'
import './PageScrubber.css'

/** where a chapter lands when you go to it: its heading a little below the top of the view */
export const CHAPTER_AT = 0.1

export interface ScrubPlace {
  page: number
  fy: number
}

export function PageScrubber({
  scroller,
  total,
  chapters,
  placeAt,
  yOf,
  goTo,
  onStart,
  variant
}: {
  scroller: RefObject<HTMLElement | null>
  /** the paper's page count */
  total: number
  chapters: Chapter[]
  /** the place in view now (the page and how far down it, at the reading line) */
  placeAt: () => ScrubPlace | null
  /** where a place is in the scroll (px from the top of the content), if it's laid out */
  yOf: (p: ScrubPlace) => number | null
  /** go exactly to a place (a chapter the handle settled on) */
  goTo: (p: ScrubPlace) => void
  /** a drag starts: the reader was moved by you (ends a live follow, etc.) */
  onStart?: () => void
  variant: 'laptop' | 'ipad'
}): ReactNode {
  const track = useRef<HTMLDivElement>(null)
  const [f, setF] = useState(0)
  const [shown, setShown] = useState(false)
  const [drag, setDrag] = useState<{ id: number; grab: number } | null>(null)
  const [label, setLabel] = useState<ScrubPlace | null>(null)
  const [scrollable, setScrollable] = useState(false)
  const hideT = useRef<ReturnType<typeof setTimeout> | null>(null)
  const THUMB = variant === 'ipad' ? 52 : 40

  const max = (el: HTMLElement): number => Math.max(1, el.scrollHeight - el.clientHeight)
  const show = useCallback((ms = 1400): void => {
    setShown(true)
    if (hideT.current) clearTimeout(hideT.current)
    hideT.current = setTimeout(() => setShown(false), ms)
  }, [])

  // follow the scroll
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    let raf = 0
    let last = el.scrollTop
    const on = (): void => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => {
        setF(el.scrollTop / max(el))
        setScrollable(el.scrollHeight > el.clientHeight * 1.5)
        // a real scroll shows it (not a layout change that moves nothing)
        if (Math.abs(el.scrollTop - last) > 2) show()
        last = el.scrollTop
      })
    }
    el.addEventListener('scroll', on, { passive: true })
    const ro = new ResizeObserver(on)
    ro.observe(el)
    on()
    return () => {
      cancelAnimationFrame(raf)
      el.removeEventListener('scroll', on)
      ro.disconnect()
    }
  }, [scroller, show])
  useEffect(() => () => void (hideT.current && clearTimeout(hideT.current)), [])

  // chapters on the track: where they are in the scroll (laid out), or by page
  const el = scroller.current
  const ticks = el && (shown || drag)
    ? chapters
        .filter((c) => c.depth === 0 || chapters.length <= 30)
        .map((c) => {
          const y = yOf({ page: c.page, fy: c.fy ?? 0 })
          const at = y === null ? (c.page - 1 + (c.fy ?? 0)) / Math.max(1, total) : (y - el.clientHeight * CHAPTER_AT) / max(el)
          return { c, at: Math.max(0, Math.min(1, at)) }
        })
    : []

  const trackH = (): number => track.current?.clientHeight ?? 1
  const moveTo = (clientY: number, grab: number): void => {
    const sc = scroller.current
    const t = track.current
    if (!sc || !t) return
    const r = t.getBoundingClientRect()
    const nf = Math.max(0, Math.min(1, (clientY - r.top - grab) / Math.max(1, r.height - THUMB)))
    sc.scrollTop = nf * max(sc)
    setF(nf)
    setLabel(placeAt())
  }
  const settle = (): void => {
    // let go close to a chapter's mark: settle on the chapter itself
    const span = Math.max(1, trackH() - THUMB)
    const near = ticks.reduce<{ c: Chapter; d: number } | null>((b, t) => {
      const d = Math.abs(t.at - f) * span
      return d < 10 && (!b || d < b.d) ? { c: t.c, d } : b
    }, null)
    if (near) goTo({ page: near.c.page, fy: near.c.fy ?? 0 })
  }

  if (!scrollable || total < 2) return null
  const top = f * Math.max(0, trackH() - THUMB)
  const ch = label ? chapterAt(chapters, label.page, label.fy) : null
  return (
    <div
      ref={track}
      className={`pscrub ${variant}${shown || drag ? ' shown' : ''}${drag ? ' dragging' : ''}`}
      data-spec-id={variant === 'ipad' ? 'D1.3' : 'P4.2'}
      onPointerEnter={(e) => e.pointerType === 'mouse' && show(2500)}
      onPointerMove={(e) => {
        if (drag && e.pointerId === drag.id) moveTo(e.clientY, drag.grab)
        else if (e.pointerType === 'mouse') show(2500)
      }}
      onPointerDown={(e) => {
        if (e.button > 0) return
        // only the handle, and only while it shows (scrolling has started, or the mouse is at the edge)
        const thumb = (e.target as Element).closest('.pscrub-thumb')
        if (!thumb || !(shown || drag)) return
        e.preventDefault()
        e.stopPropagation()
        thumb.setPointerCapture(e.pointerId)
        onStart?.()
        const r = track.current!.getBoundingClientRect()
        // hold the handle where it was taken: it doesn't jump
        const grab = Math.max(0, Math.min(THUMB, e.clientY - r.top - top))
        setDrag({ id: e.pointerId, grab })
        setShown(true)
        if (hideT.current) clearTimeout(hideT.current)
        setLabel(placeAt())
      }}
      onPointerUp={(e) => {
        if (!drag || e.pointerId !== drag.id) return
        settle()
        setDrag(null)
        setLabel(null)
        show()
      }}
      onPointerCancel={() => {
        setDrag(null)
        setLabel(null)
        show()
      }}
    >
      <div className="pscrub-line" />
      {ticks.map(({ c, at }, i) => (
        <div key={i} className={`pscrub-tick d${Math.min(c.depth, 1)}`} style={{ top: at * Math.max(0, trackH() - THUMB) + THUMB / 2 }} />
      ))}
      <div className="pscrub-thumb" style={{ top, height: THUMB }}>
        <span />
      </div>
      {drag && label && (
        <div className="pscrub-bubble" style={{ top: top + THUMB / 2 }}>
          <b>p. {label.page}</b> <span className="of">/ {total}</span>
          {ch && <div className="ch">{ch.title}</div>}
        </div>
      )}
    </div>
  )
}
