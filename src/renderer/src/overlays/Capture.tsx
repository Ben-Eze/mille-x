// O2 · Quick capture (Ctrl+Shift+Space, also from other apps via the global shortcut).
// Detection runs in main; Save fetches metadata, downloads the PDF to papers\ and adds the item to this project.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { DetectResult, Item } from '@shared/types'
import { useStore } from '@/state/store'
import { api, itemById, saveCapture, shortLabel, useData } from '@/state/data'
import { byLastOpened, openedTimes } from '@shared/opened'
import { openItem } from '@/state/open'
import { Menu } from '@/components/ui'
import { useEnterSubmit } from '@/components/enterSubmits'

export function QuickCapture(): ReactNode {
  const s = useStore()
  const data = useData((d) => d.data)
  const current = useData((d) => d.current)
  const [value, setValue] = useState(String(s.overlay?.props?.value ?? ''))
  // links-v2: linked to nothing unless you captured text selected in a paper (quoted) or pick an item yourself
  const quoted = s.overlay?.props?.quoted as { item: string; page?: number } | undefined
  const [from, setFrom] = useState<string | null>(quoted?.item ?? null)
  const [tags, setTags] = useState('')
  const [note, setNote] = useState('')
  const [d, setD] = useState<DetectResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => input.current?.focus(), [])
  useEffect(() => {
    if (!value.trim()) return setD(null)
    const t = setTimeout(() => {
      if (window.millex) api<DetectResult | null>('ingest:detect', value).then(setD).catch(() => setD(null))
    }, 120)
    return () => clearTimeout(t)
  }, [value])

  // Paste from the clipboard on open if it looks like something worth capturing.
  useEffect(() => {
    if (value || !window.millex) return
    api<string>('clipboard:read').then((t) => {
      if (t && t.length < 500 && /^(https?:\/\/|10\.\d{4,}|arxiv:|\d{4}\.\d{4,5})/i.test(t.trim())) setValue(t.trim())
    })
  }, [])

  const recent = data ? [...data.items].sort(byLastOpened(openedTimes(data.items, data.trails))).slice(0, 8).map((i) => i.id) : []
  const fromOptions = [...new Set([...(quoted ? [quoted.item] : []), ...(current ? [current] : []), ...recent])].map((id) => itemById(id)).filter(Boolean) as Item[]
  const link = (): { openedFrom?: string; how?: 'quoted' | 'picked'; why?: { page?: number } } =>
    !from ? {} : from === quoted?.item ? { openedFrom: from, how: 'quoted', why: quoted.page ? { page: quoted.page } : {} } : { openedFrom: from, how: 'picked', why: {} }

  const save = async (openIt: boolean): Promise<void> => {
    if (!d || busy) return
    setBusy(true)
    setErr(null)
    try {
      const l = link()
      const it = await saveCapture(d.input, { ...l, tags: tags.split(',').map((t) => t.trim()).filter(Boolean), note: note || undefined })
      s.closeOverlay()
      s.toast(`Saved · ${shortLabel(it)}${it.file ? ' · PDF in papers\\' : ''}`, 'ok')
      if (openIt) openItem(it, l.openedFrom ? { from: l.openedFrom, how: l.how, why: l.why } : {})
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const enter = useEnterSubmit(() => save(false)) // Enter anywhere in it saves (not in a text box)
  return (
    <>
      <div className="scrim" onMouseDown={s.closeOverlay} />
      <div
        className="overlay fadein"
        data-spec-id="O2"
        style={{ position: 'fixed', left: '50%', top: '14vh', transform: 'translateX(-50%)', width: 'min(680px, 92vw)', padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) save(true)
          else enter(e)
        }}
      >
        <div className="row-flex">
          <strong style={{ fontSize: 16 }}>Quick capture</strong>
          <span className="mono muted" style={{ fontSize: 11, marginLeft: 'auto' }}>Ctrl ⇧ Space · works from any app</span>
        </div>
        <span className="muted" style={{ fontSize: 11 }}>URL, DOI, arXiv id, file path or text</span>
        <input ref={input} className="fld" style={{ fontSize: 15, padding: '10px 12px', borderColor: 'var(--accent)' }} value={value} onChange={(e) => setValue(e.target.value)} placeholder="https://arxiv.org/abs/2212.12794" />
        <div className="row-flex" style={{ flexWrap: 'wrap', fontSize: 12 }}>
          {(['Paper', 'Web page', 'Video', 'Local PDF', 'Repo', 'Snippet'] as const).map((t) => (
            <span key={t} className="chip" style={t === d?.type ? { color: 'var(--accent-ink)', background: 'var(--accent)', borderColor: 'var(--accent)' } : undefined}>{t}</span>
          ))}
          {d && <span className="muted">detected</span>}
        </div>
        {d && (
          <div style={{ background: 'var(--bg-raised)', border: '1px solid var(--line)', borderRadius: 10, padding: 12, display: 'flex', flexDirection: 'column', gap: 4 }}>
            <strong style={{ fontSize: 14 }}>{d.title}</strong>
            <span className="muted" style={{ fontSize: 12 }}>{d.sub}</span>
          </div>
        )}
        <div className="row-flex" style={{ alignItems: 'flex-start' }}>
          <div className="col-flex grow" style={{ gap: 5 }}>
            <span className="muted" style={{ fontSize: 11 }}>{from && from === quoted?.item ? 'Quoted from' : 'Linked to'}</span>
            <Menu
              width={340}
              trigger={(open) => (
                <button className="btn" style={{ justifyContent: 'space-between', width: '100%', overflow: 'hidden' }} onClick={open}>
                  {from ? shortLabel(itemById(from)!) : 'Nothing'} ▾
                </button>
              )}
            >
              {(close) => (
                <>
                  {fromOptions.map((it) => (
                    <div key={it.id} className="menu-item" onClick={() => { setFrom(it.id); close() }}>{shortLabel(it)}</div>
                  ))}
                  <div className="menu-item" onClick={() => { setFrom(null); close() }}>Nothing</div>
                </>
              )}
            </Menu>
          </div>
          <div className="col-flex grow" style={{ gap: 5 }}>
            <span className="muted" style={{ fontSize: 11 }}>Tags</span>
            <input className="fld" style={{ padding: '5px 10px', fontSize: 12 }} value={tags} onChange={(e) => setTags(e.target.value)} placeholder="comma separated" />
          </div>
        </div>
        <input className="fld" style={{ padding: '6px 10px', fontSize: 12 }} value={note} onChange={(e) => setNote(e.target.value)} placeholder="One-line note (optional)" />
        {err && <div style={{ color: 'var(--bad)', fontSize: 12 }}>✕ {err}</div>}
        <div className="row-flex" style={{ justifyContent: 'flex-end' }}>
          {busy && <span className="muted" style={{ fontSize: 12, marginRight: 'auto' }}>Fetching metadata and PDF…</span>}
          <button className="btn ghost" onClick={s.closeOverlay}>Cancel</button>
          <button
            className="btn"
            title="Make it a Backlog ticket instead (O9)"
            disabled={!value.trim() || busy}
            onClick={() => {
              const v = value.trim()
              const isUrl = /^https?:\/\//.test(v)
              const it = from ? itemById(from) : undefined
              s.open({ id: 'newTicket', props: { draft: { title: note, body: isUrl ? '' : `${v}\n`, refs: [...(isUrl ? [{ kind: 'url' as const, label: d?.title?.slice(0, 50) || v, url: v }] : []), ...(it ? [{ kind: 'item' as const, label: shortLabel(it).split(' · ')[0], item: it.id }] : [])], from: 'Quick capture' } } })
            }}
          >
            → Ticket
          </button>
          <button className="btn" disabled={!d || busy} onClick={() => save(false)}>Save</button>
          <button className="btn pri" disabled={!d || busy} onClick={() => save(true)}>
            Save &amp; open <span className="mono" style={{ fontSize: 10, opacity: 0.7 }}>Ctrl ↵</span>
          </button>
        </div>
      </div>
    </>
  )
}
