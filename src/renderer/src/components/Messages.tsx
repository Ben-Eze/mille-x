// DV.6 · Messages from Claude Code ("feature implemented, ready to merge"): a card at the top right that stays until
// you dismiss it. Several stack into one card's space (older ones peek out under it); the bin clears them all. Written by scripts/notify.mjs into mille-X's messages folder (src/main/messages.ts).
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
  const [back, setBack] = useState(0) // 0 = the newest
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
  // One card's worth of space: the newest on top, older ones peek out under it (up to two edges). The count steps
  // through the older ones; the bin clears them all.
  const newestFirst = [...list].reverse()
  const i = Math.min(back, newestFirst.length - 1)
  const m = newestFirst[i]
  const behind = Math.min(2, newestFirst.length - 1)
  return (
    <div className="dev-msgs" data-spec-id="DV.6" style={{ paddingBottom: behind * 6 }}>
      {Array.from({ length: behind }, (_, k) => (
        <div key={k} className="dev-msg-peek" style={{ bottom: (behind - 1 - k) * 6, transform: `scaleX(${0.94 - 0.03 * (behind - 1 - k)})`, opacity: 0.9 - 0.25 * (behind - 1 - k) }} />
      ))}
      <div key={m.id} className="dev-msg fadein">
        <span className="dev-msg-icon"><Icon name="claude" size={16} /></span>
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="dev-msg-head">
            <strong>{m.from || 'Claude Code'}</strong>
            <span className="muted">{ago(m.at)}{m.branch ? ` · ${m.branch}` : ''}</span>
          </div>
          <div className="dev-msg-text">{m.text}</div>
          {m.progress && (
            <div className="dev-msg-progress"><span className="dev-msg-spin" />{m.progress}</div>
          )}
          {m.error && <div className="dev-msg-error">{m.error}</div>}
          {(m.repo || m.action) && (
            <div className="row-flex" style={{ gap: 6, marginTop: 8 }}>
              {m.action?.kind === 'merge-build' && (
                <button className="btn sm pri" disabled={!!m.progress} title={`Merge ${m.action.branch} into main, check it and build it; mille-X keeps running`} onClick={() => void window.millex?.invoke('messages:run', m.id)}>
                  {m.error ? 'Try again' : 'Merge & build'}
                </button>
              )}
              {m.action?.kind === 'restart' && (
                <button className="btn sm pri" title="Close and reopen mille-X on the new version (a few seconds)" onClick={() => void window.millex?.invoke('messages:run', m.id)}>Restart</button>
              )}
              {m.repo && <button className="btn sm" title={m.repo} onClick={() => void window.millex?.invoke('messages:openVSCode', m.repo).then(() => dismiss(m.id))}>Open VS Code</button>}
            </div>
          )}
        </div>
        <div className="dev-msg-tools">
          <button className="btn icon sm" title="Dismiss" onClick={() => dismiss(m.id)}><Icon name="close" size={12} /></button>
          {list.length > 1 && (
            <>
              <button className="btn sm ghost dev-msg-count" title={i === newestFirst.length - 1 ? 'Back to the newest' : 'Show the next older message'} onClick={() => setBack(i === newestFirst.length - 1 ? 0 : i + 1)}>
                {i + 1}/{list.length}
              </button>
              <button className="btn icon sm" title={`Clear all ${list.length}`} onClick={() => { setBack(0); list.forEach((x) => dismiss(x.id)) }}><Icon name="bin" size={12} /></button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
