// P4 · Reader: real PDFs via PDF.js. Toolbar (P4.1), page view with selectable text + citation hover (P4.2),
// strip with outline and your highlights (P4.3), status + progress (P4.4), references (P4.5), side notes (P4.6).
// Highlights and notes are sidecar files (annotations/<item>.json); the PDF is never modified.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import type { Annotations, Highlight, Item } from '@shared/types'
import { PaneHeader, usePaneCtx } from '../PaneFrame'
import { useStore } from '@/state/store'
import { api, itemById, saveCapture, shortLabel, useData } from '@/state/data'
import { openItem, openUrl } from '@/state/open'
import { pretty } from '@/state/env'
import { run, tooltip } from '@/commands/registry'
import { Seg } from '@/components/ui'
import { allText, loadPdf, pdfjs } from './pdf'
import { inLibrary, parseReferences, type Ref } from './refs'
import './reader.css'

const COLOURS = ['#F7D154', '#7FB8FF', '#7EE2A8', '#F59BB0']
const EMPTY: Annotations = { highlights: [], ink: [], notes: [] }

export function Reader(): ReactNode {
  const st = useStore((s) => s.panes.reader)
  const set = (patch: Partial<typeof st>): void => useStore.getState().setPane('reader', patch)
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
  const [colour, setColour] = useState(COLOURS[0])
  const [refs, setRefs] = useState<Ref[] | null>(null)
  const [outline, setOutline] = useState<{ title: string; page: number }[]>([])
  const scroller = useRef<HTMLDivElement>(null)
  // D1/P5.4: show the annotated copy exported from GoodNotes instead of the original.
  const [goodnotes, setGoodnotes] = useState(false)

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
    api<string | null>(goodnotes && it.annotated ? 'item:annotatedFile' : 'item:file', it.id).then(async (f) => {
      if (cancelled) return
      setFile(f)
      if (!f) return
      try {
        const d = await loadPdf(f)
        if (cancelled) return
        setDoc(d)
        setAnn(await api<Annotations>('ann:get', it.id))
        if (!it.pages || it.pages !== d.numPages) void api('item:update', it.id, { pages: d.numPages })
        allText(f, d)
          .then((pages) => !cancelled && setRefs(parseReferences(pages)))
          .catch(() => !cancelled && setRefs([]))
        // P4.3 outline
        const ol = await d.getOutline()
        if (ol) {
          const flat: { title: string; page: number }[] = []
          for (const o of ol.slice(0, 60)) {
            try {
              const dest = typeof o.dest === 'string' ? await d.getDestination(o.dest) : o.dest
              const idx = dest ? await d.getPageIndex(dest[0]) : -1
              if (idx >= 0) flat.push({ title: o.title, page: idx + 1 })
            } catch {
              /* skip unresolved */
            }
          }
          if (!cancelled) setOutline(flat)
        }
      } catch (e) {
        if (!cancelled) setErr((e as Error).message)
      }
    })
    return () => {
      cancelled = true
    }
  }, [it?.id, it?.file, goodnotes])

  const saveAnn = useCallback(
    (a: Annotations) => {
      setAnn(a)
      if (it) void api('ann:save', it.id, a)
    },
    [it?.id]
  )

  // Jump to a page when asked (e.g. a full-text search hit).
  useEffect(() => {
    if (!doc || !st.gotoPage) return
    const p = st.gotoPage
    set({ gotoPage: undefined })
    setTimeout(() => goto(p), 300)
  }, [doc, st.gotoPage])

  // iPad ink arrives live (D1.3 → DS.2).
  useEffect(() => {
    if (!it || !window.millex) return
    return window.millex.on<string>('ink:changed', (id) => {
      if (id === it.id) void api<Annotations>('ann:get', it.id).then(setAnn)
    })
  }, [it?.id])

  // Remember the page you're on (P4.4 progress), throttled.
  useEffect(() => {
    if (!it || !doc) return
    const t = setTimeout(() => void api('item:update', it.id, { page }), 1500)
    return () => clearTimeout(t)
  }, [page])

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
      if (!rects.length) return
      const h: Highlight = { id: String(Date.now()), page: Number(pageEl.dataset.page), rects, text: sel.toString().trim(), colour: c, created: new Date().toISOString() }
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

  const goto = (n: number): void => {
    const el = scroller.current?.querySelector<HTMLElement>(`[data-page="${n}"]`)
    if (el && scroller.current) scroller.current.scrollTo({ top: el.offsetTop - 16, behavior: 'smooth' })
  }

  // Provenance (O4): hovering a shelf clip from this item outlines the passage.
  const hoverClip = useStore((s) => s.hoverClip)
  const pulseHl = hoverClip?.srcItem === it?.id ? ann.highlights.find((h) => hoverClip?.text.includes(h.text.slice(0, 40)))?.id : undefined
  useEffect(() => {
    if (pulseHl) goto(ann.highlights.find((h) => h.id === pulseHl)!.page)
  }, [pulseHl])

  if (!it || !window.millex) return <NoDoc />
  const roomForSide = !ctx.tiny && !(ctx.reserve && ctx.width < 900)
  const showSide = st.side && roomForSide

  return (
    <>
      <PaneHeader
        title={shortLabel(it)}
        chip={file ? pretty(file) : it.url}
        spec="P4"
        more={[
          { label: 'Open in default PDF app', run: () => api('item:openExternal', it.id) },
          { label: 'Show in folder', run: () => api('item:showInFolder', it.id) },
          ...(it.url ? [{ label: 'Open web page', run: () => openUrl(it.url!, { from: it.id }) }] : [])
        ]}
      />
      <div className="toolbar" data-spec-id="P4.1">
        <div className="row-flex" style={{ gap: 4 }} title={`${tooltip('reader.highlight')} · select text first`}>
          <button className="btn" onClick={() => addHighlight()}>Highlight</button>
          {COLOURS.map((c) => (
            <span key={c} onClick={() => setColour(c)} style={{ width: 14, height: 14, borderRadius: 4, background: c, cursor: 'pointer', outline: c === colour ? '2px solid var(--text)' : undefined, outlineOffset: 1 }} />
          ))}
        </div>
        <button className="btn" title={tooltip('reader.note')} onClick={() => set({ tab: 'notes', side: true })}>Note</button>
        {findOpen ? (
          <input className="fld" autoFocus placeholder="Find in PDF" value={find} onChange={(e) => setFind(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && (setFindOpen(false), setFind(''))} style={{ width: 160, padding: '3px 8px' }} />
        ) : (
          <button className="btn" onClick={() => setFindOpen(true)}>Find</button>
        )}
        {!ctx.tbNarrow && (
          <>
            <button className="btn icon" onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.15).toFixed(2)))}>−</button>
            <span className="muted" style={{ fontSize: 11, width: 34, textAlign: 'center' }}>{Math.round(zoom * 100)}%</span>
            <button className="btn icon" onClick={() => setZoom((z) => Math.min(3, +(z + 0.15).toFixed(2)))}>+</button>
          </>
        )}
        {!ctx.tiny && <button className="btn" title={tooltip('send.ipad')} onClick={() => run('send.ipad')}>{ctx.narrow ? 'iPad' : 'Send to iPad'}</button>}
        {it.annotated && <Seg options={['original', 'goodnotes'] as const} value={goodnotes ? 'goodnotes' : 'original'} onChange={(v) => setGoodnotes(v === 'goodnotes')} labels={{ original: 'Original', goodnotes: 'GoodNotes' }} />}
        <button className={`btn${st.strip ? ' on' : ''}`} title="Outline · your highlights (P4.3)" onClick={() => set({ strip: st.strip ? null : 'outline' })}>☰</button>
        <span className="grow" />
        <div data-spec-id="P4.4" className="row-flex" style={{ gap: 6 }}>
          <Seg options={['unread', 'reading', 'read', 'key'] as const} value={it.status} onChange={(v) => api('item:update', it.id, { status: v })} labels={{ unread: 'Unread', reading: 'Reading', read: 'Read', key: 'Key' }} />
          {!ctx.narrow && doc && <span className="muted" style={{ fontSize: 11, whiteSpace: 'nowrap' }}>p.{page} / {doc.numPages}</span>}
        </div>
        {roomForSide && <button className={`btn${st.side ? ' on' : ''}`} title={`${tooltip('reader.side')} (P4.5/P4.6)`} onClick={() => set({ side: !st.side })}>◨</button>}
      </div>
      <div className="pane-body" style={{ flexDirection: 'row' }}>
        {st.strip && <Strip outline={outline} ann={ann} onGo={goto} onDelete={(id) => saveAnn({ ...ann, highlights: ann.highlights.filter((h) => h.id !== id) })} tab={st.strip === 'highlights' ? 'highlights' : 'outline'} onTab={(t) => set({ strip: t })} />}
        <div
          ref={scroller}
          data-reader-scroll
          data-spec-id="P4.2"
          className="grow scroll"
          style={{ background: '#1A1E23', padding: '20px 40px', position: 'relative' }}
          onScroll={(e) => {
            const el = e.currentTarget
            const pages = el.querySelectorAll<HTMLElement>('[data-page]')
            let cur = 1
            for (const p of pages) if (p.offsetTop - el.scrollTop < el.clientHeight / 2) cur = Number(p.dataset.page)
            if (cur !== page) setPage(cur)
          }}
        >
          {err && <div style={{ color: '#FF8A8A', padding: 20 }}>Couldn't open the PDF: {err}</div>}
          {!file && <NoFile it={it} />}
          {doc && <Pages doc={doc} zoom={zoom} ann={ann} find={find} refs={refs ?? []} pulse={pulseHl} onDeleteHl={(id) => saveAnn({ ...ann, highlights: ann.highlights.filter((h) => h.id !== id) })} onHighlight={addHighlight} item={it} />}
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
            <span className="tag" style={{ color: '#E58B6B' }}>PDF</span>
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

function Pages({ doc, zoom, ann, find, refs, pulse, onDeleteHl, onHighlight, item }: { doc: PDFDocumentProxy; zoom: number; ann: Annotations; find: string; refs: Ref[]; pulse?: string; onDeleteHl: (id: string) => void; onHighlight: (c?: string) => void; item: Item }): ReactNode {
  const wrap = useRef<HTMLDivElement>(null)
  const [base, setBase] = useState<{ w: number; h: number } | null>(null)
  const [width, setWidth] = useState(800)
  const [selBar, setSelBar] = useState<{ x: number; y: number } | null>(null)
  const [cite, setCite] = useState<{ x: number; y: number; nums: number[] } | null>(null)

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

  const scale = base ? Math.min(2.2, Math.max(0.4, ((width - 20) / base.w) * zoom)) : 1
  return (
    <div
      ref={wrap}
      onMouseUp={(e) => {
        const sel = window.getSelection()
        if (sel && !sel.isCollapsed && sel.toString().trim().length > 1) setSelBar({ x: e.clientX, y: e.clientY })
        else setSelBar(null)
      }}
      onMouseOver={(e) => {
        const t = e.target as HTMLElement
        if (t.tagName !== 'SPAN' || !t.closest('.textLayer')) return
        const m = t.textContent?.match(/\[(\d{1,3}(?:\s*[,–-]\s*\d{1,3})*)\]/)
        if (!m || !refs.length) return
        const nums = m[1].split(/\s*,\s*/).flatMap((p) => {
          const [a, b] = p.split(/\s*[–-]\s*/).map(Number)
          return b ? Array.from({ length: Math.min(b - a + 1, 6) }, (_, i) => a + i) : [a]
        })
        t.classList.add('cite-hot')
        const r = t.getBoundingClientRect()
        setCite({ x: r.left, y: r.bottom + 4, nums })
      }}
    >
      {base &&
        Array.from({ length: doc.numPages }, (_, i) => (
          <Page key={i} doc={doc} n={i + 1} scale={scale} w={base.w * scale} h={base.h * scale} hls={ann.highlights.filter((h) => h.page === i + 1)} ink={ann.ink.filter((s) => s.page === i + 1)} find={find} pulse={pulse} onDeleteHl={onDeleteHl} />
        ))}
      {selBar && (
        <div className="sel-bar fadein" style={{ left: selBar.x - 70, top: selBar.y + 12 }} onMouseDown={(e) => e.preventDefault()}>
          {COLOURS.map((c) => (
            <span key={c} className="sw" style={{ background: c }} title="Highlight" onClick={() => { onHighlight(c); setSelBar(null) }} />
          ))}
          <button className="btn sm" onClick={() => { run('clip', 'mouse'); setSelBar(null) }}>Clip</button>
          <button className="btn sm" onClick={async () => { const t = window.getSelection()?.toString().trim(); if (t) { const name = await api<string>('notes:create', `Notes · ${shortLabel(item)}`, `> ${t}\n> — @${item.key ?? ''}, p.\n\n`); useStore.getState().setPane('notes', { note: name, preview: false }); useStore.getState().openPane('notes', 'beside') } setSelBar(null) }}>Note</button>
        </div>
      )}
      {cite && <CiteCard cite={cite} refs={refs} item={item} onClose={() => setCite(null)} />}
    </div>
  )
}

function Page({ doc, n, scale, w, h, hls, ink, find, pulse, onDeleteHl }: { doc: PDFDocumentProxy; n: number; scale: number; w: number; h: number; hls: Highlight[]; ink: Annotations['ink']; find: string; pulse?: string; onDeleteHl: (id: string) => void }): ReactNode {
  const ref = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const text = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)
  const [rendered, setRendered] = useState(0)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setVisible(true), { rootMargin: '1200px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [])

  useEffect(() => {
    if (!visible || !canvas.current || !text.current) return
    let cancelled = false
    let task: { cancel: () => void } | null = null
    doc.getPage(n).then(async (page: PDFPageProxy) => {
      if (cancelled) return
      const vp = page.getViewport({ scale })
      const dpr = window.devicePixelRatio || 1
      const c = canvas.current!
      c.width = Math.floor(vp.width * dpr)
      c.height = Math.floor(vp.height * dpr)
      c.style.width = `${vp.width}px`
      c.style.height = `${vp.height}px`
      const rt = page.render({ canvas: c, viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined } as never)
      task = rt
      try {
        await rt.promise
      } catch {
        return
      }
      if (cancelled) return
      const tl = text.current!
      tl.innerHTML = ''
      tl.style.setProperty('--total-scale-factor', String(scale))
      await new pdfjs.TextLayer({ textContentSource: page.streamTextContent(), container: tl, viewport: vp }).render()
      if (!cancelled) setRendered((r) => r + 1)
    })
    return () => {
      cancelled = true
      task?.cancel()
    }
  }, [visible, scale, doc, n])

  useEffect(() => {
    if (!text.current) return
    const q = find.trim().toLowerCase()
    text.current.querySelectorAll('span').forEach((s) => s.classList.toggle('find-hit', q.length > 1 && (s.textContent ?? '').toLowerCase().includes(q)))
  }, [find, rendered])

  return (
    <div
      ref={ref}
      className="pdf-page"
      data-page={n}
      style={{ width: w, height: h }}
      onContextMenu={(e) => {
        // The text layer sits above the highlights (so text stays selectable), so hit-test highlights here.
        const r = e.currentTarget.getBoundingClientRect()
        const px = (e.clientX - r.left) / r.width
        const py = (e.clientY - r.top) / r.height
        const hit = [...hls].reverse().find((hl) => hl.rects.some(([x, y, rw, rh]) => px >= x && px <= x + rw && py >= y && py <= y + rh))
        if (!hit) return
        e.preventDefault()
        onDeleteHl(hit.id)
      }}
    >
      <canvas ref={canvas} />
      {!rendered && <div className="placeholder">p.{n}</div>}
      <div className="hl-layer">
        {hls.flatMap((hl) =>
          hl.rects.map(([x, y, rw, rh], i) => (
            <div key={hl.id + i} className={`hl-rect${pulse === hl.id ? ' pulse-hl' : ''}`} style={{ left: `${x * 100}%`, top: `${y * 100}%`, width: `${rw * 100}%`, height: `${rh * 100}%`, background: hl.colour, opacity: 0.55 }} />
          ))
        )}
      </div>
      {ink.length > 0 && (
        <svg className="ink-layer" viewBox="0 0 1 1" preserveAspectRatio="none">
          {ink.map((s) => (
            <path key={s.id} d={s.points.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join(' ')} fill="none" stroke={s.colour} strokeOpacity={s.tool === 'highlighter' ? 0.35 : 1} strokeWidth={s.tool === 'highlighter' ? 0.02 : 0.003} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" style={{ strokeWidth: s.tool === 'highlighter' ? 14 : 2.4 }} />
          ))}
        </svg>
      )}
      <div ref={text} className="textLayer" />
      <span className="pnum">{n}</span>
    </div>
  )
}

async function openRef(r: Ref, from: Item): Promise<void> {
  const s = useStore.getState()
  const id = r.arxiv ? `arXiv:${r.arxiv}` : r.doi ? `doi:${r.doi}` : null
  if (id) {
    s.toast('Fetching the reference…', 'info')
    try {
      const it = await saveCapture(id, { openedFrom: from.id, how: 'cited' })
      openItem(it, { from: from.id, how: 'cited' })
    } catch (e) {
      s.toast((e as Error).message, 'warn')
    }
  } else openUrl(r.url ?? `https://scholar.google.com/scholar?q=${encodeURIComponent(r.title ?? r.text.slice(0, 160))}`, { from: from.id })
}

function CiteCard({ cite, refs, item, onClose }: { cite: { x: number; y: number; nums: number[] }; refs: Ref[]; item: Item; onClose: () => void }): ReactNode {
  const data = useData((s) => s.data)
  const list = cite.nums.map((n) => refs.find((r) => r.n === n)).filter(Boolean) as Ref[]
  if (!list.length) return null
  return (
    <div className="overlay cite-card fadein" style={{ left: Math.min(cite.x, window.innerWidth - 400), top: Math.min(cite.y, window.innerHeight - 220) }} onMouseLeave={onClose}>
      {list.map((r) => {
        const lib = inLibrary(r, data?.allItems ?? [])
        return (
          <div key={r.n} className="col-flex" style={{ gap: 6 }}>
            <span className="label">Reference [{r.n}]</span>
            <span style={{ fontSize: 12.5, lineHeight: 1.4, userSelect: 'text' }}>{r.text.slice(0, 300)}</span>
            <span style={{ fontSize: 11, color: lib ? 'var(--green)' : 'var(--muted)' }}>{lib ? '✓ In library' : 'Not in library yet'}</span>
            <div className="row-flex">
              <button className="btn" onClick={() => (lib ? openItem(lib, { from: item.id, how: 'cited' }) : openRef(r, item))}>Open</button>
              {!lib && (r.arxiv || r.doi) && <button className="btn" onClick={() => saveCapture(r.arxiv ? `arXiv:${r.arxiv}` : `doi:${r.doi}`, { openedFrom: item.id, how: 'cited' }).then((x) => useStore.getState().toast(`Saved ${shortLabel(x)}`, 'ok'))}>Save</button>}
            </div>
          </div>
        )
      })}
    </div>
  )
}

// ------------------------------------------------------------------------------------------------ strip + side panel

function Strip({ outline, ann, onGo, onDelete, tab, onTab }: { outline: { title: string; page: number }[]; ann: Annotations; onGo: (n: number) => void; onDelete: (id: string) => void; tab: 'outline' | 'highlights'; onTab: (t: 'outline' | 'highlights') => void }): ReactNode {
  return (
    <div data-spec-id="P4.3" style={{ width: 200, borderRight: '1px solid var(--line)', display: 'flex', flexDirection: 'column', flexShrink: 0 }}>
      <div className="seg" style={{ margin: 8, display: 'flex' }}>
        {(['outline', 'highlights'] as const).map((s) => (
          <button key={s} className={s === tab ? 'on' : ''} style={{ flex: 1 }} onClick={() => onTab(s)}>{s === 'outline' ? 'Outline' : `Yours · ${ann.highlights.length}`}</button>
        ))}
      </div>
      <div className="scroll" style={{ padding: '0 8px 10px', display: 'flex', flexDirection: 'column', gap: 4 }}>
        {tab === 'outline' && (outline.length ? outline.map((o, i) => <div key={i} className="list-row" style={{ fontSize: 12, padding: '4px 6px' }} onClick={() => onGo(o.page)}><span className="grow">{o.title}</span><span className="muted" style={{ fontSize: 10 }}>{o.page}</span></div>) : <span className="muted" style={{ fontSize: 12, padding: 6 }}>This PDF has no outline.</span>)}
        {tab === 'highlights' &&
          (ann.highlights.length ? ann.highlights.map((h) => (
            <div key={h.id} onClick={() => onGo(h.page)} style={{ fontSize: 11.5, borderLeft: `3px solid ${h.colour}`, paddingLeft: 7, color: 'var(--text-2)', cursor: 'pointer', lineHeight: 1.4, display: 'flex', gap: 4 }}>
              <span className="grow">p.{h.page} · {h.text.slice(0, 140)}</span>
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
                  <span style={{ fontSize: 11, color: 'var(--green)', cursor: 'pointer' }} onClick={() => openItem(lib, { from: item.id, how: 'cited' })}>✓ In library · open</span>
                ) : (
                  <div className="row-flex">
                    <button className="btn sm" onClick={() => openRef(r, item)}>Open</button>
                    {(r.arxiv || r.doi) && <button className="btn sm" onClick={() => saveCapture(r.arxiv ? `arXiv:${r.arxiv}` : `doi:${r.doi}`, { openedFrom: item.id, how: 'cited' }).then((x) => useStore.getState().toast(`Saved ${shortLabel(x)}`, 'ok'))}>Save</button>}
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
                <span className="grow"><span className="muted">p.{h.page}</span> {h.text.slice(0, 200)}</span>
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
