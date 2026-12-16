// P10.5.14 · versions of a deck (.history\, one per editing burst, last 100, and theirs when a change made outside
// met edits not saved yet): list → preview (the deck as it presents) → Restore (Ctrl+Z goes back). Shares Stage's
// handlers and look (P10.6.10).
import { useEffect, useState, type ReactNode } from 'react'
import { api } from '@/state/data'
import { Icon } from '@/components/iconSet'

export function Versions({ name, base, onRestore, onClose }: { name: string; base: string; onRestore: (html: string) => void; onClose: () => void }): ReactNode {
  const [list, setList] = useState<{ ts: number; size: number }[] | null>(null)
  const [preview, setPreview] = useState<{ ts: number; html: string } | null>(null)
  useEffect(() => void api<{ ts: number; size: number }[]>('stage:versions', name).then(setList), [name])
  const show = async (ts: number): Promise<void> => {
    const h = await api<string>('stage:version', name, ts)
    setPreview({ ts, html: h.replace(/<head>/i, `<head><base href="${base}">`) })
  }
  return (
    <div className="stg-ver" data-spec-id="P10.5.14">
      <div className="stg-ver-list">
        <div className="row-flex" style={{ padding: '10px 12px' }}>
          <strong className="grow">Versions</strong>
          <button className="btn sm ghost" onClick={onClose} title="Close (Esc)" aria-label="Close">
            <Icon name="close" size={14} />
          </button>
        </div>
        {list?.length === 0 && <div className="muted" style={{ padding: 12, fontSize: 12 }}>None yet.</div>}
        {list?.map((v) => (
          <div key={v.ts} className={`stg-orow${preview?.ts === v.ts ? ' on' : ''}`} onClick={() => void show(v.ts)}>
            <span>{new Date(v.ts).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
            <span className="muted" style={{ marginLeft: 'auto' }}>{Math.round(v.size / 1024)} KB</span>
          </div>
        ))}
      </div>
      <div className="stg-ver-view">
        {preview ? (
          <>
            <iframe srcDoc={preview.html} title="Version" />
            <div className="row-flex" style={{ padding: 10, gap: 8, justifyContent: 'flex-end' }}>
              <button className="btn pri" onClick={() => onRestore(preview.html.replace(/<base href="[^"]*">/, ''))}>
                Restore this version
              </button>
            </div>
          </>
        ) : (
          <div className="muted" style={{ margin: 'auto' }} />
        )}
      </div>
    </div>
  )
}
