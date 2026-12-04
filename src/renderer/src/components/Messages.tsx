// DV.6 · Messages from Claude Code ("feature implemented, ready to merge"): a card at the top right that stays until
// you dismiss it. Written by scripts/notify.mjs into mille-X's messages folder (src/main/messages.ts).
import { useEffect, useState, type ReactNode } from 'react'
import type { DevMessage } from '@shared/api'
import { Icon } from './icons'

const ago = (at: string): string => {
  const m = Math.round((Date.now() - Date.parse(at)) / 60000)
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 24 * 60 ? `${Math.round(m / 60)} h ago` : new Date(at).toLocaleDateString()
}

export function Messages(): ReactNode {
  const [list, setList] = useState<DevMessage[]>([])
  const [, tick] = useState(0)
  useEffect(() => {
    if (!window.millex) return
    void window.millex.invoke<DevMessage[]>('messages:list').then(setList).catch(() => undefined)
    const off = window.millex.on<DevMessage[]>('messages:changed', setList)
    const t = setInterval(() => tick((n) => n + 1), 60000)
    return () => {
      off()
      clearInterval(t)
    }
  }, [])
  if (!list.length) return null
  const dismiss = (id: string): void => void window.millex?.invoke('messages:dismiss', id)
  return (
    <div className="dev-msgs" data-spec-id="DV.6">
      {list.slice(-4).map((m) => (
        <div key={m.id} className="dev-msg fadein">
          <span className="dev-msg-icon"><Icon name="claude" size={16} /></span>
          <div className="grow" style={{ minWidth: 0 }}>
            <div className="dev-msg-head">
              <strong>{m.from || 'Claude Code'}</strong>
              <span className="muted">{ago(m.at)}{m.branch ? ` · ${m.branch}` : ''}</span>
            </div>
            <div className="dev-msg-text">{m.text}</div>
            {m.repo && (
              <div className="row-flex" style={{ gap: 6, marginTop: 8 }}>
                <button className="btn sm" title={m.repo} onClick={() => void window.millex?.invoke('messages:openVSCode', m.repo).then(() => dismiss(m.id))}>Open VS Code</button>
              </div>
            )}
          </div>
          <button className="btn icon sm" title="Dismiss" onClick={() => dismiss(m.id)}><Icon name="close" size={12} /></button>
        </div>
      ))}
      {list.length > 1 && <button className="btn sm ghost dev-msg-all" onClick={() => list.forEach((m) => dismiss(m.id))}>Dismiss all {list.length}</button>}
    </div>
  )
}
