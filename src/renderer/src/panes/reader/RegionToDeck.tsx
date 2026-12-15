// P10.8 · A region of a page to a deck: the command (leader r d) turns the pointer into a crosshair over the Reader's
// pages; drag a box on a page and that part of it (as drawn, at the page's resolution) goes to Add to deck ▸ with the
// paper and page as where it came from. Esc or a click without a drag cancels.
import { useEffect, useState, type ReactNode, type RefObject } from 'react'
import { addToDeck, regionDraft } from '@/state/tray'
import { useStore } from '@/state/store'

export const REGION_EVENT = 'millex:reader-region'

export function RegionToDeck({ wrap, itemId }: { wrap: RefObject<HTMLDivElement | null>; itemId: string }): ReactNode {
  const [on, setOn] = useState(false)
  const [box, setBox] = useState<{ l: number; t: number; w: number; h: number } | null>(null)

  useEffect(() => {
    const go = (): void => {
      // only the Reader copy that's on screen (the focused one if there are several)
      if (!wrap.current?.isConnected || !wrap.current.offsetParent) return
      setOn(true)
      useStore.getState().toast('Drag a box on the page · Esc cancels', 'info')
    }
    window.addEventListener(REGION_EVENT, go)
    return () => window.removeEventListener(REGION_EVENT, go)
  }, [])

  useEffect(() => {
    if (!on) return
    let start: { x: number; y: number; page: HTMLElement } | null = null
    const clampTo = (r: DOMRect, x: number, y: number): [number, number] => [Math.max(r.left, Math.min(r.right, x)), Math.max(r.top, Math.min(r.bottom, y))]
    const down = (e: MouseEvent): void => {
      const page = (e.target as HTMLElement | null)?.closest<HTMLElement>('.pdf-page')
      if (e.button !== 0 || !page || !wrap.current?.contains(page)) return stop()
      e.preventDefault()
      e.stopPropagation()
      start = { x: e.clientX, y: e.clientY, page }
    }
    const move = (e: MouseEvent): void => {
      if (!start) return
      e.preventDefault()
      const [x, y] = clampTo(start.page.getBoundingClientRect(), e.clientX, e.clientY)
      setBox({ l: Math.min(start.x, x), t: Math.min(start.y, y), w: Math.abs(x - start.x), h: Math.abs(y - start.y) })
    }
    const up = async (e: MouseEvent): Promise<void> => {
      if (!start) return
      e.preventDefault()
      e.stopPropagation()
      const s = start
      start = null
      const pr = s.page.getBoundingClientRect()
      const [x, y] = clampTo(pr, e.clientX, e.clientY)
      const r = { x: Math.min(s.x, x) - pr.left, y: Math.min(s.y, y) - pr.top, w: Math.abs(x - s.x), h: Math.abs(y - s.y) }
      stop()
      const canvas = s.page.querySelector('canvas')
      if (!canvas || r.w < 8 || r.h < 8) return
      const draft = await regionDraft(canvas, r, Number(s.page.dataset.page), itemId)
      if (draft) addToDeck(draft, e.clientX, e.clientY + 8)
    }
    const key = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      stop()
    }
    const stop = (): void => {
      setOn(false)
      setBox(null)
    }
    document.body.classList.add('region-pick')
    window.addEventListener('mousedown', down, true)
    window.addEventListener('mousemove', move, true)
    window.addEventListener('mouseup', up, true)
    window.addEventListener('keydown', key, true)
    return () => {
      document.body.classList.remove('region-pick')
      window.removeEventListener('mousedown', down, true)
      window.removeEventListener('mousemove', move, true)
      window.removeEventListener('mouseup', up, true)
      window.removeEventListener('keydown', key, true)
    }
  }, [on, itemId])

  return box ? <div className="region-box" data-spec-id="P10.8" style={{ left: box.l, top: box.t, width: box.w, height: box.h }} /> : null
}
