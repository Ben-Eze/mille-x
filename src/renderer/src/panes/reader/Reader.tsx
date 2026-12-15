// P4 · Reader: real PDFs via PDF.js. Toolbar (P4.1), page view with selectable text + citation hover (P4.2),
// strip with outline and your highlights (P4.3), status + progress (P4.4), references (P4.5), side notes (P4.6).
// Highlights and notes are sidecar files (annotations/<item>.json); the PDF is never modified.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import type { AnnObject, Annotations, Highlight, Item, TrailWhy } from '@shared/types'
import { PaneHeader, usePaneCtx, usePaneState } from '../PaneFrame'
import { FromChip, followTo } from '@/components/FromChip'
import { useStore } from '@/state/store'
import { api, itemById, saveCapture, shortLabel, useData } from '@/state/data'
import { openItem, openUrl, recordOpen } from '@/state/open'
import { pretty } from '@/state/env'
import { run, tooltip } from '@/commands/registry'
import { Keys, Seg } from '@/components/ui'
import { allText, loadPdf, pdfjs } from './pdf'
import { inLibrary, parseReferences, type Ref } from './refs'
import { groupColour, knownGroups, mergeRects, padBlock, rememberGroup } from './highlights'
import { chapters, type Chapter } from './outline'
import { CHAPTER_AT, PageScrubber } from '@/components/PageScrubber'
import { Icon, IconText } from '@/components/icons'
import { pageOrder, type Inserted } from '@shared/graph'
import { AnnShapes, Paper } from '@/components/AnnLayer'
import { findPassage, layerDivs, matchRects, paint, search, textIndex, type Match, type PageText } from './find'
import { PaperSwitcher } from './Switcher'
import { useThumbs } from '../minis'
import { HOLD_MS, startTrack, stopTrack, updateTrack, useTrack } from '@/state/track'
import type { TrackView } from '@shared/companion'
import { RegionToDeck } from './RegionToDeck'
import { addToDeck, passageDraft } from '@/state/tray'
import './reader.css'

const COLOURS = ['#F7D154', '#7FB8FF', '#7EE2A8', '#F59BB0']
const EMPTY: Annotations = { highlights: [], ink: [], notes: [] }
const MISSING = '@@file-missing' // err value: the file is on another computer

export function Reader(): ReactNode {
  const [st, set] = usePaneState('reader') // ST.5: this copy's state
  const data = useData((s) => s.data)
  const ctx = usePaneCtx()
  const it = itemById(st.doc) ?? data?.items.find((i) => i.file && (i.type === 'paper' || i.type === 'pdf'))
  const [file, setFile] = useState<string | null>(null)
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [ann, setAnn] = useState<Annotations>(EMPTY)
  const [page, setPage] = useState(1)
  const [zoom, setZoom] = useState(1)
  const [find, setFind] = useState('')
  const [findOpen, setFindOpen] = useState(false)
  const [index, setIndex] = useState<PageText[] | null>(null)
  const [matches, setMatches] = useState<Match[]>([])
  const [cur, setCur] = useState(-1)
  const findInput = useRef<HTMLInputElement>(null)
  const [spring, setSpringNow] = useState<SpringPt | null>(null)
  const [springDir, setSpringDir] = useState<'up' | 'down' | null>(null)
  const [flash, setFlash] = useState(0)
  const [landing, setLanding] = useState<Landing | null>(null)
  const [colour, setColour] = useState(COLOURS[0])
  const [refs, setRefs] = useState<Ref[] | null>(null)
  const [outline, setOutline] = useState<Chapter[]>([])
  const scroller = useRef<HTMLDivElement>(null)
  /** the item whose PDF `doc` is (a jump waits for the new paper's PDF, not the one being replaced) */
  const docOf = useRef('')
  /** the latest jump (P5.13: finding a passage takes a moment; a newer jump or closing the Reader drops it) */
  const jumpId = useRef(0)

  useEffect(() => {
    if (it && it.id !== useData.getState().current) useData.getState().setCurrent(it.id)
  }, [it?.id])

  // Load the item's file
  useEffect(() => {
    setDoc(null)
    setErr(null)
    setRefs(null)
    setOutline([])
    setAnn(EMPTY)
    if (!it || !window.millex) return
    let cancelled = false
    api<string | null>('item:file', it.id).then(async (f) => {
      if (cancelled) return
      setFile(f)
      if (!f) return
      try {
        const d = await loadPdf(f)
        if (cancelled) return
        docOf.current = it.id
        setDoc(d)
        setAnn(await api<Annotations>('ann:get', it.id))
        if (!it.pages || it.pages !== d.numPages) void api('item:update', it.id, { pages: d.numPages })
        allText(f, d)
          .then((pages) => !cancelled && setRefs(parseReferences(pages)))
          .catch(() => !cancelled && setRefs([]))
        // P4.3 outline: the PDF's bookmarks, or the headings in its text
        void chapters(d).then((c) => !cancelled && setOutline(c))
      } catch (e) {
        if (cancelled) return
        // Added on another computer from outside the research root: say so, rather than PDF.js's server error.
        const missing = await api<boolean>('item:fileMissing', it.id).catch(() => false)
        if (!cancelled) setErr(missing ? MISSING : (e as Error).message)
      }
    })
    return () => {
      cancelled = true
    }
  }, [it?.id, it?.file])

  const saveAnn = useCallback(
    (a: Annotations) => {
      setAnn(a)
      if (it) void api('ann:save', it.id, a)
    },
    [it?.id]
  )
  const updateHl = (id: string, patch: Partial<Highlight>): void => saveAnn({ ...ann, highlights: ann.highlights.map((h) => (h.id === id ? { ...h, ...patch } : h)) })

  // Jump to a page when asked (e.g. a full-text search hit).
  useEffect(() => {
    if (!doc || docOf.current !== it?.id || (!st.gotoPage && !st.gotoText)) return
    const p = st.gotoPage
    const fy = st.gotoAt
    const passage = st.gotoText
    set({ gotoPage: undefined, gotoAt: undefined, gotoText: undefined })
    // (clearing the request re-runs this effect, so a cleanup can't cancel the jump: a newer jump or leaving does)
    const my = ++jumpId.current
    const gone = (): boolean => jumpId.current !== my || docOf.current !== it?.id
    setTimeout(() => {
      if (gone()) return
      // D1.7: a place from the iPad lands at the same height a spring does, with the same flash
      if (fy !== undefined && p && scroller.current) {
        scrollToPoint(scroller.current, { page: p, fy })
        setLanding({ page: p, fy, key: Date.now() })
      } else if (p) goto(p)
      // P5.13: a quoted passage: find it (on that page first), land on it and light it up
      if (passage)
        void textIndex(doc).then((pages) => {
          const m = gone() ? null : findPassage(pages, passage, p)
          if (!m || !scroller.current) return
          scrollToPoint(scroller.current, { page: m.page, fy: m.fy })
          setLanding({ page: m.page, fy: m.fy, key: Date.now(), rects: mergeRects(matchRects(pages[m.page - 1], m)) })
        })
    }, 300)
  }, [doc, st.gotoPage, st.gotoText])
  useEffect(() => () => void jumpId.current++, [])

  // iPad ink arrives live (D1.3 → DS.2).
  useEffect(() => {
    if (!it || !window.millex) return
    return window.millex.on<string>('ink:changed', (id) => {
      if (id === it.id) void api<Annotations>('ann:get', it.id).then(setAnn)
    })
  }, [it?.id])

  // P4.4 · Remember where you are: the page at the top of the view and how far down it, so reopening the paper (or
  // the app) scrolls back to the same spot, whatever the zoom or pane width. Saved shortly after you stop scrolling,
  // and straight away when you switch paper or close the window.
  const pos = useRef<{ id: string; page: number; resume: { page: number; at: number } } | null>(null)
  const posTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  /** the page at the top of the view (for the side card's picture, D3) */
  const seenPage = useRef(1)
  const savePos = useCallback((): void => {
    if (posTimer.current) clearTimeout(posTimer.current)
    const p = pos.current
    pos.current = null
    if (p) void api('item:update', p.id, { page: p.page, resume: p.resume })
  }, [])
  const trackPos = (sc: HTMLElement, mid: number): void => {
    if (!it) return
    let top: HTMLElement | null = null
    for (const p of sc.querySelectorAll<HTMLElement>('[data-page]')) if (p.offsetTop <= sc.scrollTop + 1) top = p
    if (!top || !top.offsetHeight) return
    const at = Math.min(1, Math.max(0, (sc.scrollTop - top.offsetTop) / top.offsetHeight))
    pos.current = { id: it.id, page: mid, resume: { page: Number(top.dataset.page), at: Math.round(at * 1000) / 1000 } }
    seenPage.current = Number(top.dataset.page)
    if (posTimer.current) clearTimeout(posTimer.current)
    posTimer.current = setTimeout(savePos, 800)
  }
  useEffect(() => {
    window.addEventListener('beforeunload', savePos)
    return () => {
      window.removeEventListener('beforeunload', savePos)
      savePos() // switching paper or closing the pane
    }
  }, [it?.id, savePos])

  // D3 · the Reader's side card shows the page you were on: a small picture of it, taken when the Reader leaves the
  // focus area or switches paper
  useLayoutEffect(() => {
    const sc = scroller.current
    const id = it?.id
    if (!sc || !id || !doc) return
    return () => {
      const c = sc.querySelector<HTMLCanvasElement>(`[data-page="${seenPage.current}"] canvas`) ?? sc.querySelector<HTMLCanvasElement>('[data-page] canvas')
      if (!c?.width) return
      try {
        const out = document.createElement('canvas')
        out.width = 360
        out.height = Math.round(c.height * (360 / c.width))
        out.getContext('2d')?.drawImage(c, 0, 0, out.width, out.height)
        useThumbs.setState({ [`reader:${id}`]: out.toDataURL('image/jpeg', 0.75) })
      } catch {
        /* a canvas that can't be read */
      }
    }
  }, [doc, it?.id])

  // Reopening: scroll back once the pages have their final size (layout settles over a few frames).
  const restoredFor = useRef('')
  useEffect(() => {
    if (!doc || !it || restoredFor.current === it.id) return
    restoredFor.current = it.id
    const r = spots.get(it.id) ?? it.resume ?? (it.page && it.page > 1 ? { page: it.page, at: 0 } : null)
    if (!r || st.gotoPage || st.gotoText || (r.page <= 1 && r.at < 0.005)) return
    let last = -1
    let stable = 0
    let tries = 0
    let raf = 0
    const step = (): void => {
      const sc = scroller.current
      const el = sc?.querySelector<HTMLElement>(`[data-page="${r.page}"]`)
      if (sc && el && el.offsetHeight > 0) {
        stable = sc.scrollHeight === last ? stable + 1 : 0
        last = sc.scrollHeight
        if (stable >= 3 || tries > 90) {
          sc.scrollTop = el.offsetTop + r.at * el.offsetHeight
          return
        }
      }
      if (++tries < 150) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [doc, it?.id])

  const addHighlight = useCallback(
    (c = colour): void => {
      const sel = window.getSelection()
      if (!sel || sel.isCollapsed || !scroller.current) return
      const range = sel.getRangeAt(0)
      const pageEl = (range.startContainer.parentElement as HTMLElement | null)?.closest<HTMLElement>('[data-page]')
      if (!pageEl || !scroller.current.contains(pageEl)) return
      const pr = pageEl.getBoundingClientRect()
      const rects = [...range.getClientRects()]
        .filter((r) => r.width > 1 && r.height > 1)
        .map((r) => [(r.left - pr.left) / pr.width, (r.top - pr.top) / pr.height, r.width / pr.width, r.height / pr.height] as [number, number, number, number])
      const merged = mergeRects(rects)
      if (!merged.length) return
      const h: Highlight = { id: String(Date.now()), page: Number(pageEl.dataset.page), rects: merged, text: sel.toString().trim(), colour: c, created: new Date().toISOString() }
      saveAnn({ ...ann, highlights: [...ann.highlights, h] })
      sel.removeAllRanges()
    },
    [ann, colour, saveAnn]
  )

  useEffect(() => {
    const onHl = (): void => addHighlight()
    window.addEventListener('millex:reader-highlight', onHl)
    return () => window.removeEventListener('millex:reader-highlight', onHl)
  }, [addHighlight])

  // ---------------------------------------------------------------- P4.1 find
  useEffect(() => {
    setIndex(null)
    setMatches([])
    setCur(-1)
  }, [doc])
  useEffect(() => {
    if (findOpen && doc && !index) void textIndex(doc).then(setIndex)
  }, [findOpen, doc, index])
  /** Scroll a match into view, unless it is already comfortably in view. */
  const reveal = (m: Match): void => {
    userMoved()
    const sc = scroller.current
    const el = sc?.querySelector<HTMLElement>(`[data-page="${m.page}"]`)
    if (!sc || !el) return
    const y = el.offsetTop + m.fy * el.offsetHeight - sc.scrollTop
    if (y < sc.clientHeight * 0.1 || y > sc.clientHeight * 0.8) scrollToPoint(sc, m)
    const x = el.offsetLeft + m.fx * el.offsetWidth - sc.scrollLeft
    if (sc.scrollWidth > sc.clientWidth && (x < 40 || x > sc.clientWidth - 80)) sc.scrollLeft = el.offsetLeft + m.fx * el.offsetWidth - sc.clientWidth / 3
  }
  // Search as you type: the first match at or after the view becomes the current one.
  useEffect(() => {
    if (!findOpen || !index) {
      setMatches([])
      setCur(-1)
      return
    }
    const t = setTimeout(() => {
      const ms = search(index, find)
      setMatches(ms)
      const sc = scroller.current
      const here = sc && pointAt(sc, 0)
      let i = ms.findIndex((m) => !here || m.page > here.page || (m.page === here.page && m.fy >= here.fy - 0.01))
      if (i < 0 && ms.length) i = 0
      setCur(i)
      if (i >= 0) reveal(ms[i])
    }, 120)
    return () => clearTimeout(t)
  }, [find, index, findOpen])
  const step = (d: 1 | -1): void => {
    if (!matches.length) return
    const i = (cur + d + matches.length) % matches.length
    setCur(i)
    reveal(matches[i])
  }
  // Mark the matches on the drawn pages, and again whenever a page draws its text.
  const painted = useRef({ index, matches, cur, findOpen })
  painted.current = { index, matches, cur, findOpen }
  useEffect(() => {
    const draw = (): void => {
      const p = painted.current
      paint(scroller.current, p.index, p.findOpen ? p.matches : [], p.cur)
    }
    draw()
    window.addEventListener('millex:reader-textlayer', draw)
    return () => window.removeEventListener('millex:reader-textlayer', draw)
  }, [index, matches, cur, findOpen])
  useEffect(() => () => paint(null, null, [], -1), [])
  const closeFind = (): void => {
    setFindOpen(false)
    findInput.current?.blur()
  }

  // ---------------------------------------------------------------- P4.7 spring
  // B plants a spring where you are; B again springs you back to it, and the spring moves to where you were, so
  // B keeps bouncing between the two places. Shift+B (or × on its chip) removes it. Kept per paper for the session.
  useEffect(() => {
    setSpringNow(it ? (springs.get(it.id) ?? null) : null)
    setLanding(null)
  }, [it?.id])
  const setSpring = (p: SpringPt | null): void => {
    if (it) p ? springs.set(it.id, p) : springs.delete(it.id)
    setSpringNow(p)
  }
  const springDirOf = (): void => {
    const sc = scroller.current
    const el = spring && sc?.querySelector<HTMLElement>(`[data-page="${spring.page}"]`)
    if (!sc || !el) return setSpringDir(null)
    const y = el.offsetTop + spring.fy * el.offsetHeight - sc.scrollTop
    setSpringDir(y < 12 ? 'up' : y > sc.clientHeight - 12 ? 'down' : null)
  }
  useEffect(springDirOf, [spring, zoom, doc, st.side])
  const springNow = (): void => {
    const sc = scroller.current
    const here = sc && pointAt(sc)
    if (!sc || !here) return
    if (!spring) {
      setSpring(here)
      setFlash((f) => f + 1)
      return
    }
    if (samePlace(sc, here, spring)) {
      setFlash((f) => f + 1)
      useStore.getState().toast('You are at the spring · Shift+B removes it', 'info')
      return
    }
    userMoved()
    scrollToPoint(sc, spring)
    setLanding({ ...spring, key: Date.now() })
    setSpring(here)
    setFlash((f) => f + 1)
  }
  // D1.7 · show this place on the iPad: the iPad opens the paper at the same page and height (the mirror of the
  // iPad's own button, which brings the laptop here).
  const showOnIpad = (): void => {
    const sc = scroller.current
    const here = sc && pointAt(sc)
    if (!it || !here) return
    void api('companion:showOnIpad', { item: it.id, ...here })
      .then(() => useStore.getState().toast(`Showing p.${here.page} on the iPad (it moves there within a few seconds)`, 'ok'))
      .catch((e) => useStore.getState().toast(`Couldn't send it to the iPad: ${(e as Error).message}`, 'warn'))
  }
  // ---------------------------------------------------------------- D1.8 live follow
  // Hold [On iPad] (or Shift+I): the iPad follows this Reader live; hold the iPad's button: this Reader follows the
  // iPad. The leader sends its view when its scrolling stops; the follower (zoomed out) moves only when that view is
  // off its screen: a glide, or a jump when it's far. Scrolling the follower yourself (not zooming) ends it, and so
  // does pressing either button again.
  const track = useTrack((s) => s.track)
  const leading = !!track && track.primary === 'laptop' && track.item === it?.id
  const following = !!track && track.primary === 'ipad' && track.item === it?.id
  const viewNow = (): TrackView | null => {
    const sc = scroller.current
    const mid = sc && pointAt(sc)
    if (!sc || !it || !mid) return null
    return { item: it.id, ...mid, top: pointAt(sc, 0) ?? mid, bottom: pointAt(sc, 1) ?? mid }
  }
  const toggleLive = (): void => {
    if (useTrack.getState().track) {
      stopTrack()
      useStore.getState().toast('Stopped following', 'info')
      return
    }
    const v = viewNow()
    if (!v) return
    startTrack(v)
    useStore.getState().toast('Live: the iPad follows this Reader · press On iPad again (or Shift+I) to stop', 'ok')
  }
  const pressOnIpad = (): void => {
    if (useTrack.getState().track) toggleLive()
    else showOnIpad()
  }
  const hold = useRef<number | null>(null)
  const holdDown = (): void => {
    hold.current = window.setTimeout(() => {
      hold.current = null
      toggleLive()
    }, HOLD_MS)
  }
  const holdUp = (fire: boolean): void => {
    if (hold.current === null) return
    clearTimeout(hold.current)
    hold.current = null
    if (fire) pressOnIpad()
  }
  // Leading: send the view whenever scrolling stops (and at once, e.g. after opening another paper)
  useEffect(() => {
    const sc = scroller.current
    if (!sc || !doc || !useTrack.getState().track || useTrack.getState().track?.primary !== 'laptop' || !mine()) return
    const send = (): void => void ((v) => v && updateTrack(v))(viewNow())
    send()
    let t = 0
    const onScroll = (): void => {
      clearTimeout(t)
      t = window.setTimeout(send, 300)
    }
    sc.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      clearTimeout(t)
      sc.removeEventListener('scroll', onScroll)
    }
  }, [track?.id, track?.primary, it?.id, doc])
  // Following: zoomed out when it starts; then go to the leader's view when it's off this screen
  const followed = useRef<string | null>(null)
  useEffect(() => {
    if (!following || !track || followed.current === track.id) return
    followed.current = track.id
    setZoom((z) => Math.min(z, 0.6))
  }, [following, track?.id])
  useEffect(() => {
    if (!following || !track || !doc) return
    const t = setTimeout(() => {
      const sc = scroller.current
      if (!sc) return
      const yOf = (p: SpringPt): number | null => {
        const el = sc.querySelector<HTMLElement>(`[data-page="${p.page}"]`)
        return el ? el.offsetTop + p.fy * el.offsetHeight : null
      }
      const a = yOf(track.top)
      const b = yOf(track.bottom)
      if (a === null || b === null) return
      const top = sc.scrollTop
      const h = sc.clientHeight
      if (a >= top && b <= top + h) return // in view already: small moves change nothing here
      const target = b - a <= h ? (a + b) / 2 - h / 2 : a - 16
      if (Math.abs(target - top) > 3 * h) sc.scrollTop = target
      else sc.scrollTo({ top: target, behavior: 'smooth' })
    }, 250)
    return () => clearTimeout(t)
  }, [following, track?.id, track?.top.page, track?.top.fy, track?.bottom.page, track?.bottom.fy, doc, zoom])
  // Following: scrolling this Reader yourself ends it (zooming doesn't)
  useEffect(() => {
    const sc = scroller.current
    if (!following || !sc) return
    const onWheel = (e: WheelEvent): void => void (!e.ctrlKey && !e.metaKey && userMoved())
    const onDown = (e: MouseEvent): void => void (e.target === sc && userMoved()) // the scrollbar
    const NAV = new Set(['j', 'k', ' ', 'PageUp', 'PageDown', 'ArrowUp', 'ArrowDown', 'Home', 'End'])
    const onKey = (e: KeyboardEvent): void => {
      const t = e.target as HTMLElement | null
      if (!mine() || !NAV.has(e.key) || e.ctrlKey || e.metaKey || t?.closest?.('input, textarea, [contenteditable="true"]')) return
      userMoved()
    }
    sc.addEventListener('wheel', onWheel, { passive: true })
    sc.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey, true)
    return () => {
      sc.removeEventListener('wheel', onWheel)
      sc.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [following])

  const springRef = useRef(springNow)
  springRef.current = springNow
  const toggleLiveRef = useRef(toggleLive)
  toggleLiveRef.current = toggleLive
  const pressRef = useRef(pressOnIpad)
  pressRef.current = pressOnIpad
  const mine = (): boolean => activeReader() === scroller.current
  useEffect(() => {
    const onSpring = (e: Event): void => {
      if (!mine()) return
      if ((e as CustomEvent<{ clear?: boolean }>).detail?.clear) {
        setSpring(null)
        useStore.getState().toast('Spring removed', 'info')
      } else springRef.current()
    }
    const onFind = (): void => {
      if (!mine()) return
      setFindOpen(true)
      setTimeout(() => findInput.current?.select(), 0)
    }
    const onToIpad = (e: Event): void => {
      if (!mine()) return
      if ((e as CustomEvent<{ live?: boolean }>).detail?.live) toggleLiveRef.current()
      else pressRef.current()
    }
    window.addEventListener('millex:reader-spring', onSpring)
    window.addEventListener('millex:reader-find', onFind)
    window.addEventListener('millex:reader-toipad', onToIpad)
    return () => {
      window.removeEventListener('millex:reader-toipad', onToIpad)
      window.removeEventListener('millex:reader-spring', onSpring)
      window.removeEventListener('millex:reader-find', onFind)
    }
  }, [it?.id])
  const springMark: SpringMark | undefined = spring ? { ...spring, flash } : undefined

  const gotoChapter = (c: { page: number; fy?: number }): void => {
    userMoved()
    const sc = scroller.current
    if (!sc) return
    if (c.fy === undefined) return goto(c.page)
    scrollToPoint(sc, { page: c.page, fy: c.fy }, CHAPTER_AT)
  }
  const goto = (n: number): void => {
    userMoved()
    const el = scroller.current?.querySelector<HTMLElement>(`[data-page="${n}"]`)
    if (el && scroller.current) scroller.current.scrollTo({ top: el.offsetTop - 16, behavior: 'smooth' })
  }

  // Provenance (O4): hovering a shelf clip from this item outlines the passage.
  const hoverClip = useStore((s) => s.hoverClip)
  const pulseHl = hoverClip?.srcItem === it?.id ? ann.highlights.find((h) => hoverClip?.text.includes(h.text.slice(0, 40)))?.id : undefined
  useEffect(() => {
    if (pulseHl) goto(ann.highlights.find((h) => h.id === pulseHl)!.page)
  }, [pulseHl])

  // P4.8: switch this copy to another paper (Shift: a new copy beside), recorded as an open (trail + Last opened)
  const pick = (x: Item, newCopy: boolean): void => {
    if (newCopy) return openItem(x, { newCopy: true })
    if (x.id === it?.id) return
    set({ doc: x.id })
    useData.getState().setCurrent(x.id)
    recordOpen(x)
    if (x.status === 'unread') void api('item:update', x.id, { status: 'reading' })
  }

  if (!it || !window.millex) return <NoDoc />
  const roomForSide = !ctx.tiny && !(ctx.reserve && ctx.width < 900)
  const showSide = st.side && roomForSide

  return (
    <>
      <PaneHeader
        title={<PaperSwitcher it={it} mine={mine} onPick={pick} />}
        chip={followTo(it.id, data?.trails ?? []) ? undefined : file ? pretty(file) : it.url}
        extra={<FromChip id={it.id} />}
        spec="P4"
        more={[
          { label: 'Open in default PDF app', run: () => api('item:openExternal', it.id) },
          { label: 'Show in folder', run: () => api('item:showInFolder', it.id) },
          ...(it.url ? [{ label: 'Open web page', run: () => openUrl(it.url!, { from: it.id }) }] : [])
        ]}
      />
      <div className="toolbar" data-spec-id="P4.1">
        <div className="row-flex" style={{ gap: 4 }} title={`${tooltip('reader.highlight')} · select text first`}>
          <button className="btn icon" onClick={() => addHighlight()}><span style={{ color: colour, display: 'inline-flex' }}><IconText icon="marker" label={<span style={{ color: 'var(--text)' }}>Highlight</span>} /></span></button>
          {COLOURS.map((c) => (
            <span key={c} onClick={() => setColour(c)} style={{ width: 14, height: 14, borderRadius: 4, background: c, cursor: 'pointer', outline: c === colour ? '2px solid var(--text)' : undefined, outlineOffset: 1 }} />
          ))}
        </div>
        <button className="btn icon" title={tooltip('reader.note')} onClick={() => set({ tab: 'notes', side: true })}><IconText icon="pencil" label="Note" /></button>
        {findOpen ? (
          <div className="find-bar" data-spec-id="P4.1">
            <Icon name="search" size={13} />
            <input
              ref={findInput}
              autoFocus
              placeholder="Find in PDF"
              value={find}
              onChange={(e) => setFind(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  step(e.shiftKey ? -1 : 1)
                } else if (e.key === 'Escape') {
                  e.stopPropagation()
                  closeFind()
                } else if (e.key === 'F3') {
                  e.preventDefault()
                  step(e.shiftKey ? -1 : 1)
                }
              }}
            />
            <span className={`find-count${find.trim() && index && !matches.length ? ' none' : ''}`}>{!find.trim() ? '' : !index ? '…' : matches.length ? `${cur + 1} / ${matches.length}` : 'No results'}</span>
            <button className="btn icon sm" title="Previous match · Shift+Enter" disabled={!matches.length} onClick={() => step(-1)}><Icon name="up" size={13} /></button>
            <button className="btn icon sm" title="Next match · Enter" disabled={!matches.length} onClick={() => step(1)}><Icon name="down" size={13} /></button>
            <button className="btn icon sm" title="Close · Esc" onClick={closeFind}><Icon name="close" size={12} /></button>
          </div>
        ) : (
          <button className="btn icon" title={tooltip('reader.find')} onClick={() => { setFindOpen(true); setTimeout(() => findInput.current?.select(), 0) }}><IconText icon="search" label="Find" /></button>
        )}
        <button
          className={`btn icon${spring ? ' on spring-on' : ''}`}
          data-spec-id="P4.7"
          title={spring ? `Spring back to p.${spring.page} · ${tooltip('reader.spring')}\nShift+click or Shift+B removes it` : `Set a spring here, to come back to · ${tooltip('reader.spring')}`}
          onClick={(e) => (e.shiftKey ? setSpring(null) : springNow())}
        >
          <IconText icon="spring" label="Spring" />
          {spring && <span style={{ fontSize: 11 }}>p.{spring.page}</span>}
        </button>
        {!ctx.tbNarrow && (
          <>
            <button className="btn icon" onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.15).toFixed(2)))}>−</button>
            <span className="muted" style={{ fontSize: 11, width: 34, textAlign: 'center' }}>{Math.round(zoom * 100)}%</span>
            <button className="btn icon" onClick={() => setZoom((z) => Math.max(z, Math.min(3, +(z + 0.15).toFixed(2))))}>+</button>
          </>
        )}
        <button
          className={`btn icon${track ? ' on live-on' : ''}`}
          data-spec-id="D1.7"
          title={track ? `${leading ? 'The iPad follows this Reader' : following ? 'Following the iPad' : 'Live follow on'} · press to stop` : `Show this place on the iPad · ${tooltip('reader.toIpad')}\nHold (or ${tooltip('reader.trackIpad')}): the iPad keeps following`}
          onPointerDown={(e) => e.button === 0 && holdDown()}
          onPointerUp={() => holdUp(true)}
          onPointerLeave={() => holdUp(false)}
          onPointerCancel={() => holdUp(false)}
        >
          <IconText icon={following ? 'tolaptop' : 'toipad'} label={track ? 'Live' : 'On iPad'} />
        </button>
        {!ctx.tiny && <button className="btn icon" title={tooltip('send.ipad')} onClick={() => run('send.ipad')}><IconText icon="send" label={ctx.narrow ? 'iPad' : 'Send to iPad'} /></button>}
        <button className={`btn icon${st.strip ? ' on' : ''}`} title="Outline · your highlights (P4.3)" onClick={() => set({ strip: st.strip ? null : 'outline' })}><IconText icon="outline" label="Outline" /></button>
        <span className="grow" />
        <div data-spec-id="P4.4" className="row-flex" style={{ gap: 6 }}>
          <Seg options={['unread', 'reading', 'read', 'key'] as const} value={it.status} onChange={(v) => api('item:update', it.id, { status: v })} labels={{ unread: 'Unread', reading: 'Reading', read: 'Read', key: 'Key' }} />
          {!ctx.narrow && doc && <span className="muted" style={{ fontSize: 11, whiteSpace: 'nowrap' }}>p.{page} / {doc.numPages}</span>}
        </div>
        {roomForSide && <button className={`btn icon${st.side ? ' on' : ''}`} title={`${tooltip('reader.side')} (P4.5/P4.6)`} onClick={() => set({ side: !st.side })}><Icon name="sidepanel" size={15} /></button>}
      </div>
      <div className="pane-body" style={{ flexDirection: 'row' }}>
        {st.strip && <Strip outline={outline} ann={ann} onGo={goto} onChapter={gotoChapter} onDelete={(id) => saveAnn({ ...ann, highlights: ann.highlights.filter((h) => h.id !== id) })} tab={st.strip === 'highlights' ? 'highlights' : 'outline'} onTab={(t) => set({ strip: t })} />}
        <div className="grow" style={{ position: 'relative', display: 'flex', minWidth: 0, minHeight: 0 }}>
        {spring && springDir && (
          <div className={`spring-chip ${springDir}`} title="Spring back here · B" onClick={springNow}>
            <span>{springDir === 'up' ? '↑' : '↓'}</span>
            <Icon name="spring" size={13} />
            <span>p.{spring.page}</span>
            <Keys k="B" />
            <span className="x" title="Remove the spring · Shift+B" onClick={(e) => { e.stopPropagation(); setSpring(null) }}>×</span>
          </div>
        )}
        <div
          ref={scroller}
          data-reader-scroll
          data-item-id={it?.id}
          data-spec-id="P4.2"
          className="grow scroll"
          style={{ background: 'var(--reader-bg)', padding: '20px 40px', position: 'relative', overflowAnchor: 'none' }}
          onScroll={(e) => {
            const el = e.currentTarget
            const pages = el.querySelectorAll<HTMLElement>('[data-page]')
            let cur = 1
            for (const p of pages) if (p.offsetTop - el.scrollTop < el.clientHeight / 2) cur = Number(p.dataset.page)
            if (cur !== page) setPage(cur)
            trackPos(el, cur)
            springDirOf()
          }}
        >
          {err === MISSING && it && (
            <div style={{ padding: 20, maxWidth: 620, lineHeight: 1.5 }}>
              <div style={{ color: 'var(--bad)', marginBottom: 8 }}>This PDF isn't on this computer.</div>
              <div className="muted" style={{ marginBottom: 12 }}>
                It was added from <code>{file}</code>, outside your research folder, so OneDrive never synced it. Open mille-X once on the computer
                that has it and it copies the file into <code>papers/</code>; it then appears here. Or find a copy on this computer:
              </div>
              <button className="btn pri" onClick={() => void api('item:locate', it.id)}>Find the file…</button>
            </div>
          )}
          {err && err !== MISSING && <div style={{ color: 'var(--bad)', padding: 20 }}>Couldn't open the PDF: {err}</div>}
          {!file && <NoFile it={it} />}
          {doc && <Pages doc={doc} zoom={zoom} onZoom={setZoom} ann={ann} spring={springMark} landing={landing ?? undefined} refs={refs ?? []} pulse={pulseHl} onDeleteHl={(id) => saveAnn({ ...ann, highlights: ann.highlights.filter((h) => h.id !== id) })} onUpdateHl={updateHl} onHighlight={addHighlight} item={it} />}
        </div>
        {doc && (
          <PageScrubber
            variant="laptop"
            scroller={scroller}
            total={doc.numPages}
            chapters={outline}
            placeAt={() => (scroller.current ? pointAt(scroller.current) : null)}
            yOf={(p) => {
              const el = scroller.current?.querySelector<HTMLElement>(`[data-page="${p.page}"]`)
              return el ? el.offsetTop + p.fy * el.offsetHeight : null
            }}
            goTo={gotoChapter}
            onStart={userMoved}
          />
        )}
        </div>
        {showSide && <SidePanel tab={st.tab} onTab={(t) => set({ tab: t })} onHide={() => set({ side: false })} refs={refs} ann={ann} onAnn={saveAnn} item={it} onGo={goto} />}
      </div>
    </>
  )
}

function NoDoc(): ReactNode {
  const data = useData((s) => s.data)
  const pdfs = (data?.items ?? []).filter((i) => i.file)
  return (
    <>
      <PaneHeader title="Reader" research={false} spec="P4" />
      <div className="pane-body scroll" style={{ padding: 28, gap: 12, display: 'flex', flexDirection: 'column', maxWidth: 620 }}>
        <strong style={{ fontSize: 16 }}>Nothing open</strong>
        <span className="muted">Open a PDF from your library, or add one.</span>
        {pdfs.slice(0, 12).map((i) => (
          <div key={i.id} className="list-row" style={{ border: '1px solid var(--line)' }} onClick={() => openItem(i)}>
            <span className="tag" style={{ color: 'var(--coral)' }}>PDF</span>
            <span className="grow">{shortLabel(i)}</span>
            {i.page && i.pages && <span className="muted" style={{ fontSize: 11 }}>p.{i.page}/{i.pages}</span>}
          </div>
        ))}
        <div className="row-flex">
          <button className="btn pri" onClick={() => run('capture.quick')}>Capture a paper…</button>
          {window.millex && <button className="btn" onClick={() => api('ingest:pickFiles')}>Add PDF files…</button>}
        </div>
      </div>
    </>
  )
}

function NoFile({ it }: { it: Item }): ReactNode {
  return (
    <div className="col-flex" style={{ maxWidth: 560, margin: '40px auto', color: 'var(--text-2)', gap: 12 }}>
      <strong style={{ fontSize: 16, color: 'var(--text)' }}>{it.title}</strong>
      <span>There's no PDF for this item yet (not open access, or behind a sign-in). Open it in the browser and download it: mille-X catches the download and offers to file it.</span>
      <div className="row-flex">
        {(it.url || it.doi) && <button className="btn pri" onClick={() => openUrl(it.url ?? `https://doi.org/${it.doi}`, { from: it.id })}>Open in browser</button>}
        <button className="btn" onClick={async () => { const r = await api<Item[]>('ingest:pickFiles'); if (r[0]) await api('item:update', it.id, { file: r[0].file }) }}>Attach a PDF…</button>
      </div>
    </div>
  )
}

// ------------------------------------------------------------------------------------------------ pages

// P4.4 · Keep your place when the Reader changes size. Pages are sized to the pane's width, so showing the side
// panel, dragging a divider, changing layout or zooming makes every page taller or shorter, and the same scroll
// offset lands somewhere else. The spot you're reading (page at the top of the view and how far down it) is kept on
// every scroll and put back before the resized pages are painted. Kept per paper for the session, too, so a Reader
// that is re-created by a layout change reopens exactly there rather than at the last saved position.
type Spot = { page: number; at: number }

// P4.7 · spring: a point in the paper you can spring back to (fractions of a page; the line drawn on the page).
type SpringPt = { page: number; fy: number }
/** where a jump landed (flashed briefly): a line at that height, or a found passage's rectangles (P5.13) */
type Landing = SpringPt & { key: number; rects?: [number, number, number, number][] }
type SpringMark = SpringPt & { flash: number }
const springs = new Map<string, SpringPt>()
/** Where on the page the view is anchored: this far down the view (a spring puts it back at the same height). */
const SPRING_AT = 0.35
function pointAt(sc: HTMLElement, frac = SPRING_AT): SpringPt | null {
  const y = sc.scrollTop + sc.clientHeight * frac
  for (const p of sc.querySelectorAll<HTMLElement>('[data-page]')) {
    if (p.offsetTop + p.offsetHeight + 16 > y && p.offsetHeight) return { page: Number(p.dataset.page), fy: Math.min(1, Math.max(0, (y - p.offsetTop) / p.offsetHeight)) }
  }
  return null
}
function scrollToPoint(sc: HTMLElement, pt: SpringPt, frac = SPRING_AT): void {
  const el = sc.querySelector<HTMLElement>(`[data-page="${pt.page}"]`)
  if (el) sc.scrollTop = el.offsetTop + pt.fy * el.offsetHeight - sc.clientHeight * frac
}
function samePlace(sc: HTMLElement, a: SpringPt, b: SpringPt): boolean {
  const y = (p: SpringPt): number => {
    const el = sc.querySelector<HTMLElement>(`[data-page="${p.page}"]`)
    return el ? el.offsetTop + p.fy * el.offsetHeight : NaN
  }
  return Math.abs(y(a) - y(b)) < 60
}
/** D1.8: you moved the Reader yourself: a live follow of the iPad ends */
function userMoved(): void {
  if (useTrack.getState().track?.primary !== 'ipad') return
  stopTrack()
  useStore.getState().toast('Stopped following the iPad', 'info')
}
/** The Reader that pane keys act on (the focused one, else the only one). */
const activeReader = (): HTMLElement | null => document.querySelector<HTMLElement>('.pane.in-focus.active [data-reader-scroll]') ?? document.querySelector<HTMLElement>('[data-reader-scroll]')
const MAX_SCALE = 4 // ×  the PDF's own size
/** A point on a page (fractions of its size) and where it sits in the view (px from the view's top left). */
type Anchor = { page: number; fx: number; fy: number; vx: number; vy: number }
const spots = new Map<string, Spot>()

function spotOf(sc: HTMLElement): Spot | null {
  if (!sc.clientHeight) return null // hidden or collapsed: nothing to read from
  for (const p of sc.querySelectorAll<HTMLElement>('[data-page]')) {
    if (p.offsetTop + p.offsetHeight > sc.scrollTop) {
      if (!p.offsetHeight) return null
      return { page: Number(p.dataset.page), at: Math.max(0, (sc.scrollTop - p.offsetTop) / p.offsetHeight) }
    }
  }
  return null
}

function Pages({ doc, zoom, onZoom, ann, spring, landing, refs, pulse, onDeleteHl, onUpdateHl, onHighlight, item }: { doc: PDFDocumentProxy; zoom: number; onZoom: (z: number) => void; ann: Annotations; spring?: SpringMark; landing?: Landing; refs: Ref[]; pulse?: string; onDeleteHl: (id: string) => void; onUpdateHl: (id: string, patch: Partial<Highlight>) => void; onHighlight: (c?: string) => void; item: Item }): ReactNode {
  const wrap = useRef<HTMLDivElement>(null)
  const [base, setBase] = useState<{ w: number; h: number } | null>(null)
  const [width, setWidth] = useState(800)
  // x, y: where the selection ended (window coordinates); top, left: the Reader's scroll position then.
  const [selBar, setSelBar] = useState<{ x: number; y: number; top: number; left: number } | null>(null)
  const [selScroll, setSelScroll] = useState<{ top: number; left: number; clip: DOMRect } | null>(null)
  const pressAt = useRef<{ x: number; y: number } | null>(null)
  // The highlight menu stays with its text: it moves as the Reader scrolls (hidden while the text is scrolled out of
  // view) and closes when you click away from it, press Esc, or the Reader changes size.
  useEffect(() => {
    if (!selBar) return
    const close = (): void => setSelBar(null)
    const sc = wrap.current?.parentElement
    const onScroll = (): void => void (sc && setSelScroll({ top: sc.scrollTop, left: sc.scrollLeft, clip: sc.getBoundingClientRect() }))
    setSelScroll(null)
    sc?.addEventListener('scroll', onScroll, { passive: true })
    const onDown = (e: MouseEvent): void => void (!(e.target as HTMLElement | null)?.closest?.('.sel-bar') && close())
    const onKey = (e: KeyboardEvent): void => void (e.key === 'Escape' && close())
    let first = true
    const ro = new ResizeObserver(() => (first ? (first = false) : close()))
    if (wrap.current) ro.observe(wrap.current)
    window.addEventListener('mousedown', onDown, true)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('resize', close)
    return () => {
      sc?.removeEventListener('scroll', onScroll)
      ro.disconnect()
      window.removeEventListener('mousedown', onDown, true)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('resize', close)
    }
  }, [selBar])
  const [cite, setCite] = useState<CiteAt | null>(null)
  const citeHover = useCiteHover(setCite)
  const [hlMenu, setHlMenu] = useState<{ id: string; x: number; y: number } | null>(null)

  useEffect(() => {
    doc.getPage(1).then((p) => {
      const v = p.getViewport({ scale: 1 })
      setBase({ w: v.width, h: v.height })
    })
  }, [doc])
  useEffect(() => {
    const el = wrap.current?.parentElement
    if (!el) return
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const fit = base ? (width - 20) / base.w : 1
  const scale = base ? Math.min(MAX_SCALE, Math.max(0.4, fit * zoom)) : 1

  // P4.1 · Ctrl + wheel, Cmd + wheel (macOS) or a touchpad pinch (Windows and macOS) zoom the Reader around the mouse: the
  // point under it stays put. Only the Reader zooms; elsewhere the wheel scrolls as usual.
  const zoomAt = useRef<Anchor | null>(null)
  const zoomNow = useRef(zoom)
  zoomNow.current = zoom
  useEffect(() => {
    const sc = wrap.current?.parentElement
    if (!sc || !base) return
    const onWheel = (e: WheelEvent): void => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      const r = sc.getBoundingClientRect()
      const vx = e.clientX - r.left
      const vy = e.clientY - r.top
      const x = sc.scrollLeft + vx
      const y = sc.scrollTop + vy
      for (const p of sc.querySelectorAll<HTMLElement>('[data-page]')) {
        if (p.offsetTop + p.offsetHeight < y) continue
        zoomAt.current = { page: Number(p.dataset.page), fx: (x - p.offsetLeft) / p.offsetWidth, fy: (y - p.offsetTop) / p.offsetHeight, vx, vy }
        break
      }
      // A touchpad pinch (Windows precision touchpads and Mac trackpads alike) arrives as Ctrl + wheel with small
      // deltas of 100·ln(scale), so this follows the fingers exactly; a mouse-wheel notch (≥100) is one 18% step,
      // whatever the display scaling.
      const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY
      const f = Math.exp(-Math.max(-0.2, Math.min(0.2, dy * 0.01)))
      const fitNow = ((sc.clientWidth || 800) - 20 - 80) / base.w // the scroller's 40 px side padding, both sides
      const z = Math.min(MAX_SCALE / Math.max(0.01, fitNow), Math.max(0.5, zoomNow.current * f))
      if (Math.abs(z - zoomNow.current) > 1e-4) onZoom(+z.toFixed(4))
      else zoomAt.current = null
    }
    sc.addEventListener('wheel', onWheel, { passive: false })
    return () => sc.removeEventListener('wheel', onWheel)
  }, [base, onZoom])

  // Keep your place across size changes (see spots above).
  useEffect(() => {
    const sc = wrap.current?.parentElement
    if (!sc) return
    const onScroll = (): void => {
      const sp = spotOf(sc)
      if (sp) spots.set(item.id, sp)
    }
    sc.addEventListener('scroll', onScroll, { passive: true })
    return () => sc.removeEventListener('scroll', onScroll)
  }, [item.id])
  const lastScale = useRef(scale)
  useLayoutEffect(() => {
    if (lastScale.current === scale) return
    lastScale.current = scale
    const sc = wrap.current?.parentElement
    const a = zoomAt.current
    zoomAt.current = null
    if (sc && a) {
      // Zoomed with the wheel: keep the point under the mouse where it was.
      const el = sc.querySelector<HTMLElement>(`[data-page="${a.page}"]`)
      if (el) {
        sc.scrollTop = el.offsetTop + a.fy * el.offsetHeight - a.vy
        sc.scrollLeft = el.offsetLeft + a.fx * el.offsetWidth - a.vx
        return
      }
    }
    const sp = spots.get(item.id)
    const el = sp && sc?.querySelector<HTMLElement>(`[data-page="${sp.page}"]`)
    if (sc && sp && el) sc.scrollTop = el.offsetTop + sp.at * el.offsetHeight
  }, [scale, item.id])

  return (
    <div
      ref={wrap}
      onMouseDown={(e) => void (pressAt.current = { x: e.clientX, y: e.clientY })}
      onMouseUp={(e) => {
        // P4.3: the highlight menu opens where a selection ends (a drag, or a double/triple click). A plain click never
        // moves it; clicking away, Esc or a resize closes it (see the effect above).
        const d = pressAt.current
        pressAt.current = null
        const made = e.detail >= 2 || (d && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4)
        if (!made) return
        const sel = window.getSelection()
        const sc = wrap.current?.parentElement
        if (sel && !sel.isCollapsed && sel.toString().trim().length > 1) setSelBar({ x: e.clientX, y: e.clientY, top: sc?.scrollTop ?? 0, left: sc?.scrollLeft ?? 0 })
      }}
      onMouseMove={(e) => refs.length && citeHover.move(e.clientX, e.clientY)}
      onMouseLeave={() => citeHover.away()}
    >
      {base &&
        // D1.3: the PDF's pages and the pages inserted on the iPad (blank, lined, squared), in reading order
        pageOrder(doc.numPages, (ann.objects ?? []).filter((o): o is Inserted => o.kind === 'page')).map(({ key, inserted }) =>
          inserted ? (
            <InsertedPage key={`ins-${key}`} paper={inserted.paper} strip={inserted.cut !== undefined} w={base.w * scale} h={base.w * scale * inserted.aspect} ink={ann.ink.filter((s) => s.page === key)} objects={(ann.objects ?? []).filter((o) => o.page === key && o.kind !== 'page')} />
          ) : (
            <Page key={key - 1} doc={doc} n={key} scale={scale} w={base.w * scale} h={base.h * scale} hls={ann.highlights.filter((h) => h.page === key)} ink={ann.ink.filter((s) => s.page === key)} objects={(ann.objects ?? []).filter((o) => o.page === key && o.kind !== 'page')} spring={spring?.page === key ? spring : undefined} landing={landing?.page === key ? landing : undefined} pulse={pulse} onDeleteHl={onDeleteHl} onClickHl={(id, x, y) => { setSelBar(null); setHlMenu({ id, x, y }) }} />
          )
        )}
      {selBar && (() => {
        const x = selBar.x - (selScroll ? selScroll.left - selBar.left : 0)
        const y = selBar.y - (selScroll ? selScroll.top - selBar.top : 0)
        const c = selScroll?.clip
        const out = !!c && (y < c.top || y > c.bottom || x < c.left || x > c.right)
        return (
        <div className="sel-bar fadein" style={{ left: x - 70, top: y + 12, visibility: out ? 'hidden' : undefined }} onMouseDown={(e) => e.preventDefault()}>
          {COLOURS.map((c) => (
            <span key={c} className="sw" style={{ background: c }} title="Highlight" onClick={() => { onHighlight(c); setSelBar(null) }} />
          ))}
          <button className="btn sm" title="To ticket: a new ticket quoting this, with the paper and page · Ctrl+Alt+N" data-spec-id="O9" onClick={() => { run('board.new', 'mouse'); setSelBar(null) }}><IconText icon="toTicket" label="Ticket" size={13} /></button>
          <button className="btn sm" title="Copy and pin to the clipboard history · Ctrl+Shift+C (Ctrl+C copies without pinning; both paste into a note as a reference card)" onClick={() => { run('clip', 'mouse'); setSelBar(null) }}><IconText icon="copypin" label="Pin" size={13} /></button>
          <button className="btn sm" title="Add to deck: the passage as a quote with its citation and page (leader o a)" data-spec-id="P10.8" onClick={() => { const d = passageDraft(); setSelBar(null); if (d) addToDeck(d, x - 70, y + 48) }}><IconText icon="slide" label="Deck" size={13} /></button>
        </div>
        )
      })()}
      <RegionToDeck wrap={wrap} itemId={item.id} />
      {cite && <div className="cite-mark" style={{ left: cite.box.left - 2, top: cite.box.top - 1, width: cite.box.width + 4, height: cite.box.height + 2 }} />}
      {cite && <CiteCard cite={cite} refs={refs} item={item} onEnter={citeHover.stay} onLeave={citeHover.away} />}
      {hlMenu && ann.highlights.some((h) => h.id === hlMenu.id) && (
        <HlMenu
          hl={ann.highlights.find((h) => h.id === hlMenu.id)!}
          x={hlMenu.x}
          y={hlMenu.y}
          used={ann.highlights.flatMap((h) => h.groups ?? [])}
          onUpdate={(patch) => onUpdateHl(hlMenu.id, patch)}
          onDelete={() => { onDeleteHl(hlMenu.id); setHlMenu(null) }}
          onClose={() => setHlMenu(null)}
        />
      )}
    </div>
  )
}

/** D1.3 · A page inserted on the iPad between the PDF's pages: its paper, ink and objects (it has no number). A strip
 *  the iPad sets into a page (splitting it) shows here as a thin page just after that page. */
function InsertedPage({ paper, strip, w, h, ink, objects }: { paper: Inserted['paper']; strip: boolean; w: number; h: number; ink: Annotations['ink']; objects: AnnObject[] }): ReactNode {
  return (
    <div className="pdf-page" data-inserted style={{ width: w, height: h }}>
      <svg className="ink-layer" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none">
        <Paper paper={paper} w={w} h={h} strip={strip} />
        <AnnShapes strokes={ink} objects={objects} w={w} h={h} />
      </svg>
    </div>
  )
}

function Page({ doc, n, scale, w, h, hls, ink, objects, spring, landing, pulse, onDeleteHl, onClickHl }: { doc: PDFDocumentProxy; n: number; scale: number; w: number; h: number; hls: Highlight[]; ink: Annotations['ink']; objects: AnnObject[]; spring?: SpringMark; landing?: Landing; pulse?: string; onDeleteHl: (id: string) => void; onClickHl: (id: string, x: number, y: number) => void }): ReactNode {
  const ref = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const text = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(false)
  const [rendered, setRendered] = useState(0)
  const [hoverHl, setHoverHl] = useState<string | null>(null)

  // Pages near the view are drawn; pages further away give their pixels back (they're drawn again before they
  // scroll into view).
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { rootMargin: '1200px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [])

  // While zooming, the drawn page simply stretches to the new size (the canvas fills the page box) and the text
  // layer follows at once; the page is redrawn sharply once the zoom has stopped changing for a moment.
  const [drawScale, setDrawScale] = useState(scale)
  const drawn = useRef(0)
  const scaleNow = useRef(scale)
  scaleNow.current = scale
  useEffect(() => {
    text.current?.style.setProperty('--total-scale-factor', String(scale))
    if (!drawn.current) return setDrawScale(scale)
    const t = setTimeout(() => setDrawScale(scale), 180)
    return () => clearTimeout(t)
  }, [scale])

  useEffect(() => {
    const c = canvas.current
    if (!near) {
      if (c && drawn.current) {
        c.width = c.height = 0
        drawn.current = 0
      }
      return
    }
    if (!c || !text.current || drawn.current === drawScale) return
    let cancelled = false
    let task: { cancel: () => void } | null = null
    doc.getPage(n).then(async (page: PDFPageProxy) => {
      if (cancelled) return
      const vp = page.getViewport({ scale: drawScale })
      // Very high zoom: draw at a lower resolution so a page stays under ~16 million pixels.
      const dpr = Math.min(window.devicePixelRatio || 1, Math.sqrt(16e6 / (vp.width * vp.height)))
      // Draw off screen, then swap in, so the old drawing stays visible (stretched) until the new one is ready.
      const off = document.createElement('canvas')
      off.width = Math.floor(vp.width * dpr)
      off.height = Math.floor(vp.height * dpr)
      const rt = page.render({ canvas: off, viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined } as never)
      task = rt
      try {
        await rt.promise
      } catch {
        return
      }
      if (cancelled) return
      c.width = off.width
      c.height = off.height
      c.getContext('2d')!.drawImage(off, 0, 0)
      off.width = off.height = 0
      drawn.current = drawScale
      const tl = text.current!
      tl.innerHTML = ''
      tl.style.setProperty('--total-scale-factor', String(scaleNow.current))
      const layer = new pdfjs.TextLayer({ textContentSource: page.streamTextContent(), container: tl, viewport: vp })
      await layer.render()
      layerDivs.set(tl, layer.textDivs)
      if (cancelled) return
      setRendered((r) => r + 1)
      window.dispatchEvent(new CustomEvent('millex:reader-textlayer')) // find re-marks its matches
    })
    return () => {
      cancelled = true
      task?.cancel()
    }
  }, [near, drawScale, doc, n])


  return (
    <div
      ref={ref}
      className={`pdf-page${hoverHl ? ' hl-hover' : ''}`}
      data-page={n}
      style={{ width: w, height: h }}
      // The text layer sits above the highlights (so text stays selectable), so hit-test highlights here.
      // Left click (without selecting text) opens the highlight's menu: groups, colour, remove. Right click removes.
      onMouseMove={(e) => {
        if (e.buttons) return // selecting text
        const id = hitHighlight(hls, e)?.id ?? null
        if (id !== hoverHl) setHoverHl(id)
      }}
      onMouseLeave={() => setHoverHl(null)}
      onClick={(e) => {
        if (!window.getSelection()?.isCollapsed) return
        const hit = hitHighlight(hls, e)
        if (hit) onClickHl(hit.id, e.clientX, e.clientY)
      }}
      onContextMenu={(e) => {
        const hit = hitHighlight(hls, e)
        if (!hit) return
        e.preventDefault()
        onDeleteHl(hit.id)
      }}
    >
      <canvas ref={canvas} />
      {!rendered && <div className="placeholder">p.{n}</div>}
      <div className="hl-layer">
        {hls.flatMap((hl) => {
          // Older highlights were saved one rectangle per word; merge on display too.
          const rs = mergeRects(hl.rects)
          const blocks = rs.map(padBlock).map(([x, y, rw, rh], i) => (
            <div key={hl.id + i} className={`hl-rect${pulse === hl.id ? ' pulse-hl' : ''}`} style={{ left: `${x * 100}%`, top: `${y * 100}%`, width: `${rw * 100}%`, height: `${rh * 100}%`, background: hl.colour }} />
          ))
          // Groups: small dots just left of the first line; their names appear above it while you hover.
          const first = rs[0]
          if (first && hl.groups?.length) {
            const hover = hoverHl === hl.id
            blocks.push(
              <div key={hl.id + 'g'} className={`hl-groups${hover ? ' named' : ''}`} style={{ left: `${first[0] * 100}%`, top: `${(hover ? first[1] : first[1] + first[3] / 2) * 100}%` }}>
                {hl.groups.map((g) => <span key={g} title={g} style={{ background: groupColour(g) }}>{hover ? g : ''}</span>)}
              </div>
            )
          }
          return blocks
        })}
      </div>
      {(ink.length > 0 || objects.length > 0) && (
        <svg className="ink-layer" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none">
          {/* D1.3: ink, graphs and text boxes, drawn exactly as on the iPad (components/AnnLayer.tsx) */}
          <AnnShapes strokes={ink} objects={objects} w={w} h={h} />
        </svg>
      )}
      <div ref={text} className="textLayer" />
      {spring && (
        <div key={spring.flash} className="spring-mark" style={{ top: `${spring.fy * 100}%` }}>
          <span className="spring-tag" title="Your spring · B springs here and back · Shift+B removes it"><Icon name="spring" size={13} /></span>
        </div>
      )}
      {landing && !landing.rects && <div key={landing.key} className="spring-landing" style={{ top: `${landing.fy * 100}%` }} />}
      {landing?.rects?.map(([x, y, rw, rh], i) => <div key={`${landing.key}-${i}`} className="quote-flash" style={{ left: `${x * 100}%`, top: `${y * 100}%`, width: `${rw * 100}%`, height: `${rh * 100}%` }} />)}
      <span className="pnum">{n}</span>
    </div>
  )
}

/** The highlight under the pointer on a page, if any (topmost = most recent). */
function hitHighlight(hls: Highlight[], e: React.MouseEvent<HTMLElement>): Highlight | undefined {
  const r = e.currentTarget.getBoundingClientRect()
  const px = (e.clientX - r.left) / r.width
  const py = (e.clientY - r.top) / r.height
  return [...hls].reverse().find((hl) => mergeRects(hl.rects).some(([x, y, rw, rh]) => px >= x && px <= x + rw && py >= y && py <= y + rh))
}

/** P4.2 · click a highlight: put it in groups (Important, ??, or new ones), recolour it, or remove it. */
function HlMenu({ hl, x, y, used, onUpdate, onDelete, onClose }: { hl: Highlight; x: number; y: number; used: string[]; onUpdate: (p: Partial<Highlight>) => void; onDelete: () => void; onClose: () => void }): ReactNode {
  const [draft, setDraft] = useState('')
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const down = (e: MouseEvent): void => {
      if (!box.current?.contains(e.target as Node)) onClose()
    }
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('mousedown', down)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('mousedown', down)
      window.removeEventListener('keydown', key)
    }
  }, [onClose])
  const groups = hl.groups ?? []
  const toggle = (g: string): void => onUpdate({ groups: groups.includes(g) ? groups.filter((x) => x !== g) : [...groups, g] })
  const add = (): void => {
    const g = draft.trim()
    if (!g) return
    rememberGroup(g)
    if (!groups.includes(g)) onUpdate({ groups: [...groups, g] })
    setDraft('')
  }
  return (
    <div ref={box} className="hl-menu fadein" data-spec-id="P4.2" style={{ left: Math.min(x, window.innerWidth - 250), top: Math.min(y + 10, window.innerHeight - 320) }}>
      <div className="hl-menu-text">“{hl.text.length > 90 ? hl.text.slice(0, 90) + '…' : hl.text}”</div>
      <span className="label">Groups</span>
      {knownGroups([...used, ...groups]).map((g) => (
        <div key={g} className="menu-item hl-menu-row" onClick={() => toggle(g)}>
          <span className="hl-check">{groups.includes(g) ? '✓' : ''}</span>
          <span className="hl-dot" style={{ background: groupColour(g) }} />
          {g}
        </div>
      ))}
      <input className="fld" placeholder="New group… ↵" value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} style={{ padding: '4px 8px', margin: '4px 0' }} />
      <div className="row-flex" style={{ gap: 5 }}>
        {COLOURS.map((c) => (
          <span key={c} className="sw" title="Change colour" style={{ background: c, outline: c === hl.colour ? '2px solid var(--text)' : undefined, outlineOffset: 1 }} onClick={() => onUpdate({ colour: c })} />
        ))}
        <span className="grow" />
        <button className="btn sm" style={{ color: 'var(--bad)' }} onClick={onDelete}>Remove</button>
      </div>
    </div>
  )
}

const GroupChips = ({ groups }: { groups?: string[] }): ReactNode =>
  groups?.length ? (
    <span style={{ display: 'inline-flex', gap: 3, marginRight: 4, verticalAlign: 1 }}>
      {groups.map((g) => <span key={g} className="hl-chip" style={{ background: groupColour(g) }}>{g}</span>)}
    </span>
  ) : null

/** P4.9 · following a reference records why: "[31]", and the page the citation was on when it's known. */
const refWhy = (r: Ref, page?: number): TrailWhy => ({ ref: `[${r.n}]`, ...(page ? { page } : {}) })

async function openRef(r: Ref, from: Item, page?: number): Promise<void> {
  const s = useStore.getState()
  const id = r.arxiv ? `arXiv:${r.arxiv}` : r.doi ? `doi:${r.doi}` : null
  if (id) {
    s.toast('Fetching the reference…', 'info')
    try {
      const it = await saveCapture(id, { openedFrom: from.id, how: 'cited', why: refWhy(r, page) })
      openItem(it, { from: from.id, how: 'cited', why: refWhy(r, page) })
    } catch (e) {
      s.toast((e as Error).message, 'warn')
    }
  } else openUrl(r.url ?? `https://scholar.google.com/scholar?q=${encodeURIComponent(r.title ?? r.text.slice(0, 160))}`, { from: from.id })
}

// ------------------------------------------------------------------------------------------------ citation hover (P4.2)
// A card with the cited references opens only while the pointer rests on the citation itself ("[227, 229]"), not on
// the rest of its line (a PDF text run is often a whole line), and closes shortly after the pointer leaves it.

const CITATION = /\[(\d{1,3}(?:\s*[,–-]\s*\d{1,3})*)\]/g
interface CiteAt {
  nums: number[]
  /** the citation's box on screen */
  box: { left: number; top: number; width: number; height: number }
  key: string
  /** the page the citation is on */
  page?: number
}

const citeNums = (inner: string): number[] =>
  inner.split(/\s*,\s*/).flatMap((p) => {
    const [a, b] = p.split(/\s*[–-]\s*/).map(Number)
    return b ? Array.from({ length: Math.min(b - a + 1, 6) }, (_, i) => a + i) : [a]
  })

/** The citation under the pointer, if the pointer is on one. */
function citationAt(x: number, y: number): CiteAt | null {
  const caret = document.caretRangeFromPoint?.(x, y)
  const node = caret?.startContainer
  if (!node || node.nodeType !== Node.TEXT_NODE || !node.parentElement?.closest('.textLayer')) return null
  const text = node.textContent ?? ''
  const at = caret!.startOffset
  for (const m of text.matchAll(CITATION)) {
    const from = m.index!
    const to = from + m[0].length
    if (at < from || at > to) continue
    const r = document.createRange()
    r.setStart(node, from)
    r.setEnd(node, to)
    const b = r.getBoundingClientRect()
    // caretRangeFromPoint snaps to the nearest character: make sure the pointer is really over the citation.
    if (x < b.left - 2 || x > b.right + 2 || y < b.top - 2 || y > b.bottom + 2) return null
    const page = Number((node.parentElement?.closest('[data-page]') as HTMLElement | null)?.dataset.page) || undefined
    return { nums: citeNums(m[1]), box: { left: b.left, top: b.top, width: b.width, height: b.height }, key: `${b.left.toFixed(0)},${b.top.toFixed(0)}`, page }
  }
  return null
}

/** Opens after a short rest on a citation; closes ~0.3 s after leaving both the citation and the card. */
function useCiteHover(setCite: (c: CiteAt | null) => void): { move: (x: number, y: number) => void; away: () => void; stay: () => void } {
  const open = useRef<ReturnType<typeof setTimeout> | null>(null)
  const shut = useRef<ReturnType<typeof setTimeout> | null>(null)
  const shown = useRef<string | null>(null)
  const pending = useRef<string | null>(null)
  const clear = (t: typeof open): void => {
    if (t.current) clearTimeout(t.current)
    t.current = null
  }
  useEffect(() => () => (clear(open), clear(shut)), [])
  const away = (): void => {
    clear(open)
    pending.current = null
    if (!shut.current && shown.current)
      shut.current = setTimeout(() => {
        shut.current = null
        shown.current = null
        setCite(null)
      }, 300)
  }
  return {
    move: (x, y) => {
      const c = citationAt(x, y)
      if (!c) return away()
      clear(shut)
      if (c.key === shown.current || c.key === pending.current) return
      clear(open)
      pending.current = c.key
      open.current = setTimeout(() => {
        shown.current = c.key
        pending.current = null
        setCite(c)
      }, 250)
    },
    away,
    stay: () => clear(shut)
  }
}

/** At most this many references in the card; the rest are counted. */
const CARD_MAX = 4

function CiteCard({ cite, refs, item, onEnter, onLeave }: { cite: CiteAt; refs: Ref[]; item: Item; onEnter: () => void; onLeave: () => void }): ReactNode {
  const data = useData((s) => s.data)
  const all = cite.nums.map((n) => refs.find((r) => r.n === n)).filter(Boolean) as Ref[]
  if (!all.length) return null
  const list = all.slice(0, CARD_MAX)
  const below = cite.box.top + cite.box.height + 6
  const top = below + 270 > window.innerHeight ? Math.max(8, cite.box.top - 276) : below
  return (
    <div className="overlay cite-card fadein" style={{ left: Math.max(8, Math.min(cite.box.left, window.innerWidth - 350)), top }} onMouseEnter={onEnter} onMouseLeave={onLeave}>
      {all.length > CARD_MAX && <span className="muted" style={{ fontSize: 11 }}>{all.length} references · showing the first {CARD_MAX}</span>}
      {list.map((r) => {
        const lib = inLibrary(r, data?.allItems ?? [])
        return (
          <div key={r.n} className="cite-ref">
            <span className="cite-text" title={r.text}>
              <span className="muted">[{r.n}]</span> {r.text.length > 170 ? r.text.slice(0, 170) + '…' : r.text}
            </span>
            <div className="row-flex" style={{ gap: 6 }}>
              <span style={{ fontSize: 10.5, color: lib ? 'var(--green)' : 'var(--muted)' }}>{lib ? '✓ In library' : 'Not in library'}</span>
              <span className="grow" />
              <button className="btn sm" onClick={() => (lib ? openItem(lib, { from: item.id, how: 'cited', why: refWhy(r, cite.page) }) : openRef(r, item, cite.page))}>Open</button>
              {!lib && (r.arxiv || r.doi) && <button className="btn sm" onClick={() => saveCapture(r.arxiv ? `arXiv:${r.arxiv}` : `doi:${r.doi}`, { openedFrom: item.id, how: 'cited', why: refWhy(r, cite.page) }).then((x) => useStore.getState().toast(`Saved ${shortLabel(x)}`, 'ok'))}>Save</button>}
            </div>
          </div>
        )
      })}
    </div>
  )
}

// ------------------------------------------------------------------------------------------------ strip + side panel

function Strip({ outline, ann, onGo, onChapter, onDelete, tab, onTab }: { outline: Chapter[]; ann: Annotations; onGo: (n: number) => void; onChapter: (c: Chapter) => void; onDelete: (id: string) => void; tab: 'outline' | 'highlights'; onTab: (t: 'outline' | 'highlights') => void }): ReactNode {
  // Filter "Yours" by group (P4.2 groups); only shown once a highlight is in a group.
  const [only, setOnly] = useState<string | null>(null)
  const used = [...new Set(ann.highlights.flatMap((h) => h.groups ?? []))]
  const group = only && used.includes(only) ? only : null
  const shown = group ? ann.highlights.filter((h) => h.groups?.includes(group)) : ann.highlights
  return (
    <div data-spec-id="P4.3" style={{ width: 200, borderRight: '1px solid var(--line)', display: 'flex', flexDirection: 'column', flexShrink: 0 }}>
      <div className="seg" style={{ margin: 8, display: 'flex' }}>
        {(['outline', 'highlights'] as const).map((s) => (
          <button key={s} className={s === tab ? 'on' : ''} style={{ flex: 1 }} onClick={() => onTab(s)}>{s === 'outline' ? 'Outline' : `Yours · ${ann.highlights.length}`}</button>
        ))}
      </div>
      <div className="scroll" style={{ padding: '0 8px 10px', display: 'flex', flexDirection: 'column', gap: 4 }}>
        {tab === 'outline' && (outline.length ? outline.map((o, i) => <div key={i} className="list-row" style={{ fontSize: o.depth ? 11.5 : 12, padding: '4px 6px', paddingLeft: 6 + Math.min(o.depth, 3) * 12, color: o.depth ? 'var(--text-2)' : undefined }} onClick={() => onChapter(o)}><span className="grow">{o.title}</span><span className="muted" style={{ fontSize: 10 }}>{o.page}</span></div>) : <span className="muted" style={{ fontSize: 12, padding: 6 }}>No chapters found in this PDF.</span>)}
        {tab === 'highlights' && used.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginBottom: 4 }}>
            {[null, ...used].map((g) => (
              <span key={g ?? '*'} className={`hl-chip filter${g ? '' : ' all'}${group === g ? ' on' : ''}`} style={g ? { background: groupColour(g) } : undefined} onClick={() => setOnly(g)}>{g ?? 'All'}</span>
            ))}
          </div>
        )}
        {tab === 'highlights' &&
          (shown.length ? shown.map((h) => (
            <div key={h.id} onClick={() => onGo(h.page)} style={{ fontSize: 11.5, borderLeft: `3px solid ${h.colour}`, paddingLeft: 7, color: 'var(--text-2)', cursor: 'pointer', lineHeight: 1.4, display: 'flex', gap: 4 }}>
              <span className="grow"><GroupChips groups={h.groups} />p.{h.page} · {h.text.slice(0, 140)}</span>
              <button className="btn sm ghost" title="Remove highlight" onClick={(e) => { e.stopPropagation(); onDelete(h.id) }}>×</button>
            </div>
          )) : <span className="muted" style={{ fontSize: 12, padding: 6 }}>Select text and press H or pick a colour.</span>)}
      </div>
    </div>
  )
}

function SidePanel({ tab, onTab, onHide, refs, ann, onAnn, item, onGo }: { tab: 'refs' | 'notes'; onTab: (t: 'refs' | 'notes') => void; onHide: () => void; refs: Ref[] | null; ann: Annotations; onAnn: (a: Annotations) => void; item: Item; onGo: (n: number) => void }): ReactNode {
  const ctx = usePaneCtx()
  const data = useData((s) => s.data)
  const [draft, setDraft] = useState('')
  const [q, setQ] = useState('')
  const shown = useMemo(() => (refs ?? []).filter((r) => !q || r.text.toLowerCase().includes(q.toLowerCase())), [refs, q])
  return (
    <div style={{ width: ctx.narrow ? 240 : 300, borderLeft: '1px solid var(--line)', display: 'flex', flexDirection: 'column', overflow: 'hidden', flexShrink: 0 }}>
      <div style={{ display: 'flex', borderBottom: '1px solid var(--line)', flexShrink: 0 }}>
        <button className="btn ghost" data-spec-id="P4.5" style={{ flex: 1, borderRadius: 0, justifyContent: 'center', ...(tab === 'refs' ? { background: 'var(--line)', color: 'var(--text)' } : {}) }} onClick={() => onTab('refs')}>
          References · {refs ? refs.length : '…'}
        </button>
        <button className="btn ghost" data-spec-id="P4.6" style={{ flex: 1, borderRadius: 0, justifyContent: 'center', ...(tab === 'notes' ? { background: 'var(--line)', color: 'var(--text)' } : {}) }} onClick={() => onTab('notes')}>
          Notes · {ann.notes.length + ann.highlights.length}
        </button>
        <button className="btn ghost" style={{ borderRadius: 0, padding: '0 10px' }} title={`Hide this panel · ${tooltip('reader.side')}`} onClick={onHide}>×</button>
      </div>
      {tab === 'refs' && refs && refs.length > 8 && <input className="fld" style={{ margin: 8, width: 'auto', padding: '4px 8px' }} placeholder="Filter references" value={q} onChange={(e) => setQ(e.target.value)} />}
      <div className="scroll">
        {tab === 'refs' && refs === null && <div className="muted" style={{ padding: 14, fontSize: 12 }}>Reading references…</div>}
        {tab === 'refs' && refs?.length === 0 && <div className="muted" style={{ padding: 14, fontSize: 12, lineHeight: 1.5 }}>No reference list found in this PDF.</div>}
        {tab === 'refs' &&
          shown.map((r) => {
            const lib = inLibrary(r, data?.allItems ?? [])
            return (
              <div key={r.n} style={{ display: 'flex', flexDirection: 'column', gap: 5, padding: '8px 12px', borderBottom: '1px solid var(--line-soft)', fontSize: 11.5, lineHeight: 1.4 }}>
                <span style={{ userSelect: 'text' }}><span className="muted">[{r.n}]</span> {r.text.slice(0, 260)}</span>
                {lib ? (
                  <span style={{ fontSize: 11, color: 'var(--green)', cursor: 'pointer' }} onClick={() => openItem(lib, { from: item.id, how: 'cited', why: refWhy(r) })}>✓ In library · open</span>
                ) : (
                  <div className="row-flex">
                    <button className="btn sm" onClick={() => openRef(r, item)}>Open</button>
                    {(r.arxiv || r.doi) && <button className="btn sm" onClick={() => saveCapture(r.arxiv ? `arXiv:${r.arxiv}` : `doi:${r.doi}`, { openedFrom: item.id, how: 'cited', why: refWhy(r) }).then((x) => useStore.getState().toast(`Saved ${shortLabel(x)}`, 'ok'))}>Save</button>}
                    {r.arxiv && <span className="muted" style={{ fontSize: 10 }}>arXiv</span>}
                    {r.doi && !r.arxiv && <span className="muted" style={{ fontSize: 10 }}>DOI</span>}
                  </div>
                )}
              </div>
            )
          })}
        {tab === 'notes' && (
          <>
            <div style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
              <textarea className="fld" rows={3} placeholder="Note on this paper…" value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && e.ctrlKey && draft.trim()) { onAnn({ ...ann, notes: [...ann.notes, { id: String(Date.now()), text: draft.trim(), created: new Date().toISOString() }] }); setDraft('') } }} />
              <button className="btn" disabled={!draft.trim()} onClick={() => { onAnn({ ...ann, notes: [...ann.notes, { id: String(Date.now()), text: draft.trim(), created: new Date().toISOString() }] }); setDraft('') }}>Add note <span className="muted" style={{ fontSize: 10 }}>Ctrl ↵</span></button>
            </div>
            {[...ann.notes].reverse().map((n) => (
              <div key={n.id} style={{ padding: '9px 12px', borderBottom: '1px solid var(--line-soft)', fontSize: 12, lineHeight: 1.5, display: 'flex', gap: 6 }}>
                <span className="grow" style={{ whiteSpace: 'pre-wrap', userSelect: 'text' }}>{n.text}</span>
                <button className="btn sm ghost" onClick={() => onAnn({ ...ann, notes: ann.notes.filter((x) => x.id !== n.id) })}>×</button>
              </div>
            ))}
            {ann.highlights.map((h) => (
              <div key={h.id} onClick={() => onGo(h.page)} style={{ padding: '8px 12px', borderBottom: '1px solid var(--line-soft)', fontSize: 11.5, lineHeight: 1.45, borderLeft: `3px solid ${h.colour}`, cursor: 'pointer', color: 'var(--text-2)', display: 'flex', gap: 6 }}>
                <span className="grow"><GroupChips groups={h.groups} /><span className="muted">p.{h.page}</span> {h.text.slice(0, 200)}</span>
                <button className="btn sm ghost" title="Remove highlight" onClick={(e) => { e.stopPropagation(); onAnn({ ...ann, highlights: ann.highlights.filter((x) => x.id !== h.id) }) }}>×</button>
              </div>
            ))}
            {ann.ink.length > 0 && <div className="muted" style={{ padding: 12, fontSize: 11 }}>{ann.ink.length} ink strokes from the iPad</div>}
          </>
        )}
      </div>
    </div>
  )
}
