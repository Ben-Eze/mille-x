// DS.9 · ⋯ › Home Screen widget: how to put "what's pressing" on the Home Screen. Web apps can't have iOS widgets,
// so the free Scriptable app draws it from a script the laptop makes (its address and the pairing code filled in).
import { useEffect, useState, type ReactNode } from 'react'
import { authed, copyText, headers } from './state'
import { Sheet } from './ui'

export function WidgetSheet({ onClose }: { onClose: () => void }): ReactNode {
  const [script, setScript] = useState<string | null>(null)
  const [err, setErr] = useState('')
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    fetch('/api/widget.js', { headers: headers() })
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(`the laptop said ${r.status}`))))
      .then(setScript)
      .catch((e: Error) => setErr(`Couldn't get the script: ${e.message}. Is the laptop reachable?`))
  }, [])
  const step = (n: number, t: ReactNode): ReactNode => (
    <div className="row-flex" style={{ gap: 10, alignItems: 'flex-start' }}>
      <span className="mono muted" style={{ fontSize: 12, minWidth: 14 }}>{n}</span>
      <span style={{ fontSize: 14, lineHeight: 1.5 }}>{t}</span>
    </div>
  )
  return (
    <Sheet title="Home Screen widget" onClose={onClose}>
      <span data-spec-id="DS.9" className="muted" style={{ fontSize: 13, lineHeight: 1.5 }}>
        Your most pressing tickets (overdue, reminders, deadlines close, Doing, the top of To do) and what's due in the next two weeks, on the Home Screen or Lock Screen. Web apps can't make widgets on iOS, so the free Scriptable app draws it.
      </span>
      {step(1, <>Install <b>Scriptable</b> from the App Store (free).</>)}
      {step(2, <>Copy the script: <button className="btn" disabled={!script} onClick={() => setCopied(!!script && copyText(script))}>{copied ? 'Copied' : 'Copy script'}</button></>)}
      {step(3, <>In Scriptable, tap <b>+</b>, paste, and name it <b>mille-X</b>. Tap ▶ to preview.</>)}
      {step(4, <>Long-press the Home Screen › <b>Edit</b> › <b>Add Widget</b> › Scriptable (any size; Large shows the most). Long-press the new widget › <b>Edit Widget</b> › Script: <b>mille-X</b>.</>)}
      <span className="muted" style={{ fontSize: 12, lineHeight: 1.5 }}>
        It refreshes about every 15 minutes (iOS decides) and keeps the last copy when the laptop is away. Tapping a row opens that ticket in Safari (iOS can't open a Home Screen web app from a link). The script holds this laptop's address and pairing code: make it again after pairing again or moving to another address.
      </span>
      {err && <span style={{ color: 'var(--red)', fontSize: 13 }}>{err}</span>}
      {script && (
        <a className="muted" style={{ fontSize: 12 }} href={authed('/api/widget.js')} target="_blank" rel="noreferrer">
          Show the script
        </a>
      )}
    </Sheet>
  )
}
