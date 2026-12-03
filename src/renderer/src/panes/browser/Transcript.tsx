// P3.5 · video transcript beside a YouTube tab: follows playback, click a line to seek, clip a moment (timestamped
// link) or add a note at that time. Saved with the item (web\<item>\transcript.json) so it works offline later.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useStore } from '@/state/store'
import { Icon, IconText } from '@/components/icons'
import { api } from '@/state/data'

interface Line {
  t: number
  text: string
}

const fmt = (s: number): string => {
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = Math.floor(s % 60)
  return `${h ? h + ':' + String(m).padStart(2, '0') : m}:${String(sec).padStart(2, '0')}`
}

export const atTime = (url: string, t: number): string => {
  try {
    const u = new URL(url)
    u.searchParams.set('t', `${Math.floor(t)}s`)
    return u.toString()
  } catch {
    return url
  }
}

export function Transcript({ tabId, url, title, itemId, onClose }: { tabId: string; url: string; title: string; itemId?: string; onClose: () => void }): ReactNode {
  const [lines, setLines] = useState<Line[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [now, setNow] = useState(0)
  const [q, setQ] = useState('')
  const [follow, setFollow] = useState(true)
  const list = useRef<HTMLDivElement>(null)
  const toast = useStore.getState().toast

  useEffect(() => {
    let cancelled = false
    setLines(null)
    setErr(null)
    ;(async () => {
      if (itemId) {
        const saved = await api<Line[] | null>('item:transcript:get', itemId).catch(() => null)
        if (saved?.length && !cancelled) return setLines(saved)
      }
      const r = await window.millex?.invoke<{ lines?: Line[]; error?: string } | undefined>('view:transcript', tabId)
      if (cancelled) return
      if (r?.lines?.length) setLines(r.lines)
      else setErr(r?.error ?? 'No transcript found for this video.')
    })()
    return () => {
      cancelled = true
    }
  }, [tabId, url])

  // Keep a copy with the library item once the video is saved.
  useEffect(() => {
    if (itemId && lines?.length) void api('item:transcript:save', itemId, lines)
  }, [itemId, lines?.length])

  // Follow playback.
  useEffect(() => {
    const t = setInterval(async () => {
      const v = Number(await window.millex?.invoke('view:exec', tabId, 'document.querySelector("video")?.currentTime ?? 0').catch(() => 0))
      if (Number.isFinite(v)) setNow(v)
    }, 1000)
    return () => clearInterval(t)
  }, [tabId])

  const current = lines ? lines.findLastIndex((l) => l.t <= now) : -1
  useEffect(() => {
    if (!follow || q) return
    list.current?.querySelector(`[data-i="${current}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [current, follow, q])

  const seek = (t: number): void => void window.millex?.invoke('view:exec', tabId, `(() => { const v = document.querySelector('video'); if (v) { v.currentTime = ${t}; v.play() } })()`)

  const clip = (l: Line): void => {
    useStore.getState().addClip({ tag: 'VIDEO', text: `${fmt(l.t)} · ${l.text}`, src: title, url: atTime(url, l.t), locator: String(l.t), srcPane: 'browser', srcItem: itemId })
    toast('Moment clipped (timestamped link)', 'ok')
  }

  const noteAt = async (l: Line): Promise<void> => {
    const noteTitle = `Video notes · ${title.replace(/ - YouTube$/, '').slice(0, 60)}`
    const notes = (await api<{ name: string; title: string }[]>('notes:all')) ?? []
    let name = notes.find((n) => n.title === noteTitle)?.name
    if (!name) name = await api<string>('notes:create', noteTitle, `Source: ${url}\n\n`)
    const text = await api<string>('notes:read', name)
    await api('notes:write', name, `${text.trimEnd()}\n- [${fmt(l.t)}](${atTime(url, l.t)}) ${l.text}\n`)
    toast(`Added to “${noteTitle}” · the timestamp link opens the video there`, 'ok')
  }

  const shown = (lines ?? []).map((l, i) => ({ ...l, i })).filter((l) => !q || l.text.toLowerCase().includes(q.toLowerCase()))

  return (
    <div data-spec-id="P3.5" style={{ width: 320, borderLeft: '1px solid var(--line)', display: 'flex', flexDirection: 'column', flexShrink: 0, background: 'var(--bg-pane)' }}>
      <div className="row-flex" style={{ padding: '8px 10px', borderBottom: '1px solid var(--line)' }}>
        <strong style={{ fontSize: 13 }}>Transcript</strong>
        <span className="muted" style={{ fontSize: 11 }}>{lines ? `${lines.length} lines · follows playback` : ''}</span>
        <span className="grow" />
        <button className="btn sm ghost" onClick={onClose}>×</button>
      </div>
      <div className="row-flex" style={{ padding: '6px 10px' }}>
        <input className="fld" placeholder="Search transcript" value={q} onChange={(e) => setQ(e.target.value)} style={{ padding: '4px 8px' }} />
        <button className={`btn sm${follow ? ' on' : ''}`} title="Follow playback: scroll with the video" onClick={() => setFollow(!follow)}><IconText icon="follow" label="Follow" size={13} /></button>
      </div>
      <div ref={list} className="scroll" style={{ flex: 1, padding: '0 6px 10px' }}>
        {!lines && !err && <div className="muted" style={{ padding: 12, fontSize: 12 }}>Reading YouTube's transcript…</div>}
        {err && <div className="muted" style={{ padding: 12, fontSize: 12, lineHeight: 1.5 }}>{err}</div>}
        {shown.map((l) => (
          <div key={l.i} data-i={l.i} className="list-row tr-line" style={{ alignItems: 'flex-start', padding: '5px 6px', fontSize: 12.5, lineHeight: 1.45, ...(l.i === current ? { background: 'var(--bg-sel)' } : {}) }} onClick={() => seek(l.t)}>
            <span className="mono" style={{ fontSize: 11, color: '#3EA6FF', minWidth: 38 }}>{fmt(l.t)}</span>
            <span className="grow" style={{ color: l.i === current ? 'var(--text)' : 'var(--text-2)', userSelect: 'text' }}>{l.text}</span>
            <span className="tr-acts" style={{ display: 'flex', gap: 2 }} onClick={(e) => e.stopPropagation()}>
              <button className="btn sm ghost" title="Clip this moment" onClick={() => clip(l)}><Icon name="scissors" size={13} /></button>
              <button className="btn sm ghost" title="Note at this time" onClick={() => noteAt(l)}><Icon name="pencil" size={13} /></button>
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}
