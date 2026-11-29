// O2 · Quick capture (Ctrl+Shift+Space, also from other apps via the global shortcut).
// Detection is real; saving is mock until Phase 4 (fetch metadata, download the PDF to papers\, write the item).
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useStore } from '@/state/store'
import { Menu } from '@/components/ui'
import { SRC, TRAIL } from '@/mock/world'

export type Detected = 'Paper' | 'Web page' | 'Video' | 'Local PDF' | 'Repo' | 'Snippet'

export function detect(v: string): { type: Detected; id?: string; meta: [string, string] } | null {
  const s = v.trim()
  if (!s) return null
  const arxiv = s.match(/arxiv\.org\/(?:abs|pdf)\/(\d{4}\.\d{4,5})/i) ?? s.match(/^(?:arxiv:)?(\d{4}\.\d{4,5})(v\d+)?$/i)
  if (arxiv) {
    const known = Object.values(SRC).find((x) => x.arxiv === arxiv[1])
    return { type: 'Paper', id: `arXiv:${arxiv[1]}`, meta: known ? [known.t, `${known.authors} · ${known.venue} ${known.year} · key ${known.key}`] : [`arXiv:${arxiv[1]}`, 'Title, authors and PDF are fetched from arXiv on save'] }
  }
  const doi = s.match(/\b(10\.\d{4,9}\/[^\s"<>]+)/)
  if (doi) return { type: 'Paper', id: `doi:${doi[1]}`, meta: [`DOI ${doi[1]}`, 'Metadata from Crossref; PDF via your browser session'] }
  if (/(youtube\.com\/watch|youtu\.be\/)/i.test(s)) return { type: 'Video', meta: ['YouTube video', 'Title and channel via oEmbed · transcript when available'] }
  const gh = s.match(/github\.com\/([\w.-]+)\/([\w.-]+)/i)
  if (gh) return { type: 'Repo', meta: [`${gh[1]}/${gh[2]}`, 'GitHub repository · browse or clone into the code folder'] }
  if (/\.pdf$/i.test(s) || /^[a-z]:\\/i.test(s) || s.startsWith('file:')) return { type: 'Local PDF', meta: [s.split(/[\\/]/).pop() ?? s, 'Referenced by path, never copied'] }
  if (/^(https?:\/\/|www\.)/i.test(s) || /^[\w-]+\.[a-z]{2,}\//i.test(s)) return { type: 'Web page', meta: [s.replace(/^https?:\/\//, '').split('/')[0], 'Snapshot + readable text saved to web\\'] }
  return { type: 'Snippet', meta: [s.slice(0, 60) + (s.length > 60 ? '…' : ''), 'Text snippet'] }
}

export function QuickCapture(): ReactNode {
  const s = useStore()
  const [value, setValue] = useState(String(s.overlay?.props?.value ?? ''))
  const [from, setFrom] = useState<string>(TRAIL[TRAIL.length - 1].title)
  const [tags, setTags] = useState('')
  const [note, setNote] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const d = detect(value)
  useEffect(() => input.current?.focus(), [])

  const save = (openIt: boolean): void => {
    if (!d) return
    const tag = d.type === 'Video' ? 'VIDEO' : d.type === 'Snippet' ? 'TEXT' : 'LINK'
    s.addClip({ tag, text: d.meta[0], src: `Captured · ${d.type}${from !== 'None' ? ` · from ${from.split(' · ')[0]}` : ''}` })
    s.closeOverlay()
    s.toast(`Saved ${d.type.toLowerCase()} · ${d.meta[0].slice(0, 50)} (mock: real ingest arrives in Phase 4)`, 'ok')
    if (openIt) s.openPane(d.type === 'Paper' || d.type === 'Local PDF' ? 'reader' : d.type === 'Repo' ? 'code' : 'browser')
  }

  return (
    <>
      <div className="scrim" onMouseDown={s.closeOverlay} />
      <div
        className="overlay fadein"
        data-spec-id="O2"
        style={{ position: 'fixed', left: '50%', top: '14vh', transform: 'translateX(-50%)', width: 'min(680px, 92vw)', padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) save(true)
          else if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') save(false)
        }}
      >
        <div className="row-flex">
          <strong style={{ fontSize: 16 }}>Quick capture</strong>
          <span className="mono muted" style={{ fontSize: 11, marginLeft: 'auto' }}>Ctrl ⇧ Space · works from any app</span>
        </div>
        <span className="muted" style={{ fontSize: 11 }}>URL, DOI, arXiv id, text or file</span>
        <input ref={input} className="fld" style={{ fontSize: 15, padding: '10px 12px', borderColor: 'var(--accent)' }} value={value} onChange={(e) => setValue(e.target.value)} placeholder="https://arxiv.org/abs/2212.12794" />
        <div className="row-flex" style={{ flexWrap: 'wrap', fontSize: 12 }}>
          {(['Paper', 'Web page', 'Video', 'Local PDF', 'Repo', 'Snippet'] as const).map((t) => (
            <span key={t} className="chip" style={t === d?.type ? { color: 'var(--accent-ink)', background: 'var(--accent)', borderColor: 'var(--accent)' } : undefined}>
              {t}
            </span>
          ))}
          {d && <span className="muted">detected</span>}
        </div>
        {d && (
          <div style={{ background: 'var(--bg-raised)', border: '1px solid var(--line)', borderRadius: 10, padding: 12, display: 'flex', flexDirection: 'column', gap: 4 }}>
            <strong style={{ fontSize: 14 }}>{d.meta[0]}</strong>
            <span className="muted" style={{ fontSize: 12 }}>{d.meta[1]}</span>
          </div>
        )}
        <div className="row-flex" style={{ alignItems: 'flex-start' }}>
          <div className="col-flex grow" style={{ gap: 5 }}>
            <span className="muted" style={{ fontSize: 11 }}>Opened from</span>
            <Menu
              width={300}
              trigger={(open) => (
                <button className="btn" style={{ justifyContent: 'space-between', width: '100%' }} onClick={open}>
                  {from} ▾
                </button>
              )}
            >
              {(close) =>
                [...TRAIL.map((t) => t.title).reverse(), 'None (start a new trail)'].map((t) => (
                  <div key={t} className="menu-item" onClick={() => { setFrom(t.startsWith('None') ? 'None' : t); close() }}>
                    {t}
                  </div>
                ))
              }
            </Menu>
          </div>
          <div className="col-flex grow" style={{ gap: 5 }}>
            <span className="muted" style={{ fontSize: 11 }}>Tags</span>
            <input className="fld" style={{ padding: '5px 10px', fontSize: 12 }} value={tags} onChange={(e) => setTags(e.target.value)} placeholder="sparse-obs, benchmark" />
          </div>
        </div>
        <input className="fld" style={{ padding: '6px 10px', fontSize: 12 }} value={note} onChange={(e) => setNote(e.target.value)} placeholder="One-line note (optional)" />
        <div className="row-flex" style={{ justifyContent: 'flex-end' }}>
          <button className="btn ghost" onClick={s.closeOverlay}>Cancel</button>
          <button className="btn" disabled={!d} onClick={() => save(false)}>Save</button>
          <button className="btn pri" disabled={!d} onClick={() => save(true)}>
            Save &amp; open <span className="mono" style={{ fontSize: 10, opacity: 0.7 }}>Ctrl ↵</span>
          </button>
        </div>
      </div>
    </>
  )
}
