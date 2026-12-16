// P10.5.17 · a look at where an object came from, before going there: the paper's page with the region it was cut
// from outlined, the note's first lines, the ticket, the file (as it is now) and the script that names it, the web
// address. Shown beside the right-click menu's Source item and under the image toolbar's source button.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { api, itemById } from '@/state/data'
import { ticketByKey } from '@/state/tickets'
import { loadPdf, fileUrl } from '@/panes/reader/pdf'
import { Icon, type IconName } from '@/components/iconSet'
import { useCtxMenu } from '@/components/ContextMenu'
import { goToSource, liveFile, madeBy, openInCode, type Source } from './sources'

const W = 280
const ICON: Record<Source['kind'], IconName> = { paper: 'page', note: 'notepad', ticket: 'kanban', live: 'image', file: 'image', url: 'link' }
const short = (p: string, n = 52): string => (p.length > n ? `…${p.slice(-(n - 1))}` : p)

/** The page of a paper, drawn small, the region outlined. */
function PageThumb({ itemId, page, region }: { itemId: string; page: number; region?: number[] }): ReactNode {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [h, setH] = useState(W * 1.3)
  const [err, setErr] = useState(false)
  useEffect(() => {
    let live = true
    void (async () => {
      try {
        const f = await api<string | null>('item:file', itemId)
        if (!f) throw new Error('no file')
        const doc = await loadPdf(f)
        const pg = await doc.getPage(Math.min(Math.max(1, page), doc.numPages))
        const v0 = pg.getViewport({ scale: 1 })
        const k = (W * devicePixelRatio) / v0.width
        const vp = pg.getViewport({ scale: k })
        const c = canvas.current
        if (!c || !live) return
        c.width = vp.width
        c.height = vp.height
        setH((W * vp.height) / vp.width)
        await pg.render({ canvasContext: c.getContext('2d')!, viewport: vp, canvas: c }).promise
      } catch {
        if (live) setErr(true)
      }
    })()
    return () => {
      live = false
    }
  }, [itemId, page])
  if (err) return null
  return (
    <div className="src-page" style={{ width: W, height: Math.min(h, 300) }}>
      {/* a tall page scrolls to the region */}
      <div style={{ position: 'relative', width: W, height: h, transform: region && h > 300 ? `translateY(${-Math.max(0, Math.min(h - 300, (region[1] + region[3] / 2) * h - 150))}px)` : undefined }}>
        <canvas ref={canvas} style={{ width: W, height: h, display: 'block' }} />
        {region && <div className="src-region" style={{ left: region[0] * W, top: region[1] * h, width: region[2] * W, height: region[3] * h }} />}
      </div>
    </div>
  )
}

export function SourcePreview({ s, img }: { s: Source; img?: string }): ReactNode {
  const v = s.open.slice(s.open.indexOf(':') + 1)
  const [text, setText] = useState<string | null>(null)
  const [file, setFile] = useState<string | null>(null)
  const [made, setMade] = useState<{ file: string; line: number; text: string }[] | null>(null)
  useEffect(() => {
    let live = true
    if (s.kind === 'note')
      void api<string>('notes:read', v)
        .then((t) => live && setText(t.split('\n').filter((l) => l.trim()).slice(0, 7).join('\n')))
        .catch(() => live && setText(null))
    if (s.kind === 'live') {
      void liveFile(s.open).then((f) => live && setFile(f))
      void madeBy(s.open).then((m) => live && setMade(m))
    }
    return () => {
      live = false
    }
  }, [s.open])

  let head: ReactNode = s.label
  let body: ReactNode = null
  let where = ''
  if (s.kind === 'paper') {
    const [id, page] = v.split('#')
    const it = itemById(id)
    head = it?.title ?? s.label
    where = [it?.authors.slice(0, 3).join(', ') + (it && it.authors.length > 3 ? ' et al.' : ''), it?.year, page ? `p. ${page}` : ''].filter(Boolean).join(' · ')
    body = it ? <PageThumb itemId={id} page={Number(page) || 1} region={s.region} /> : <div className="muted">That paper is no longer in the library</div>
  } else if (s.kind === 'note') {
    where = `Note · ${v}`
    body = text !== null ? <pre className="src-text">{text}</pre> : null
  } else if (s.kind === 'ticket') {
    const t = ticketByKey(v)
    head = t ? `${t.key} ${t.title}` : s.label
    where = t ? `Ticket · ${t.status}` : 'Ticket (no longer on the board)'
  } else if (s.kind === 'live') {
    where = `${s.frozen ? 'Copied in from' : 'Live from'} ${file ? short(file) : v}`
    body = (
      <>
        {file && <img className="src-img" src={fileUrl(file)} alt="" />}
        {made && made.length > 0 && (
          <button
            className="src-made"
            title="Open this script at that line"
            onClick={() => {
              useCtxMenu.setState({ at: null })
              openInCode(made[0].file, made[0].line)
            }}
          >
            <span><Icon name="code" size={12} /> Made by <b>{made[0].file.split(/[\\/]/).pop()}</b>:{made[0].line}</span>
            <code>{made[0].text}</code>
          </button>
        )}
      </>
    )
  } else if (s.kind === 'file') {
    where = `Copied in from ${short(v)}`
    body = img ? <img className="src-img" src={img} alt="" /> : null
  } else if (s.kind === 'url') {
    where = short(v, 70)
  }
  return (
    <div className="src-pv" data-spec-id="P10.5.17">
      <div className="src-head">
        <Icon name={ICON[s.kind]} size={14} />
        <b>{head}</b>
      </div>
      {where && <div className="src-where">{where}</div>}
      {body}
    </div>
  )
}

/** The selection toolbar's source button: hover shows where it came from, a click goes there. */
export function SourceButton({ s, img, hint }: { s: Source; img?: string; hint?: string }): ReactNode {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null)
  const t = useRef<ReturnType<typeof setTimeout> | null>(null)
  const clear = (): void => {
    if (t.current) clearTimeout(t.current)
    t.current = null
  }
  useEffect(() => clear, [])
  return (
    <span
      className="src-btn"
      onMouseEnter={(e) => {
        const r = e.currentTarget.getBoundingClientRect()
        clear()
        t.current = setTimeout(() => setAt({ x: Math.min(r.left, innerWidth - 300), y: r.bottom + 6 }), 250)
      }}
      onMouseLeave={() => {
        clear()
        t.current = setTimeout(() => setAt(null), 150)
      }}
    >
      <button className="btn sm ghost deck-ib" aria-label={`Source: ${s.label}`} title={at ? undefined : `Source: ${s.label}${hint ? `  (${hint})` : ''}`} onClick={() => { setAt(null); void goToSource(s) }} data-spec-id="P10.5.17">
        <Icon name="source" size={16} />
      </button>
      {at && (
        <div className="popover fadein ctx-preview src-float" style={{ position: 'fixed', zIndex: 97, left: at.x, top: at.y }} onMouseEnter={clear} onMouseLeave={() => setAt(null)}>
          <SourcePreview s={s} img={img} />
        </div>
      )}
    </span>
  )
}
