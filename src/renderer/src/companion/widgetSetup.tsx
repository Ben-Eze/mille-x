// DS.9 · ⋯ › Home Screen widget: how to put "what's pressing" on the Home Screen. Web apps can't have iOS widgets,
// so the free Scriptable app draws it from a script the laptop makes (its address and the pairing code filled in).
// One button copies the script; the sheet stays open (the Home Screen app has no back button, so nothing here
// leaves the app).
import { useEffect, useState, type ReactNode } from 'react'
import { copyText, headers } from './state'
import { I, Sheet } from './ui'

export function WidgetSheet({ onClose }: { onClose: () => void }): ReactNode {
  const [script, setScript] = useState<string | null>(null)
  const [err, setErr] = useState('')
  const [copied, setCopied] = useState<boolean | null>(null)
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
        Your most pressing tickets and what's due, or your calendar's next two weeks, on the Home Screen or Lock Screen, drawn by the free Scriptable app.
      </span>
      <button className="btn pri big" disabled={!script} onClick={() => setCopied(!!script && copyText(script))}>
        <I n="copy" s={16} /> {!script && !err ? 'Getting the script…' : copied ? 'Copied: paste it into Scriptable' : 'Copy script'}
      </button>
      {copied === false && <span style={{ color: 'var(--red)', fontSize: 13 }}>This iPad didn't let mille-X copy. Tap Copy script again; if it still fails, use the secure address (Devices on the laptop).</span>}
      {err && <span style={{ color: 'var(--red)', fontSize: 13 }}>{err}</span>}
      {step(1, <>Install <b>Scriptable</b> from the App Store (free).</>)}
      {step(2, <>Tap <b>Copy script</b> above.</>)}
      {step(3, <>In Scriptable, tap <b>+</b>, paste, and name it <b>mille-X</b>. Tap ▶ to preview.</>)}
      {step(4, <>Long-press the Home Screen › <b>Edit</b> › <b>Add Widget</b> › Scriptable (Large shows the most). Long-press the new widget › <b>Edit Widget</b> › Script: <b>mille-X</b>.</>)}
      {step(5, <>For the <b>calendar</b> (the next two weeks), add another Scriptable widget the same way and type calendar (no quotes needed) in its <b>Parameter</b> box. Already have the widget from before? Copy the script again once, over the old one.</>)}
      <span className="muted" style={{ fontSize: 12, lineHeight: 1.5 }}>
        It refreshes about every 15 minutes and keeps the last copy when the laptop is away. Tapping a row opens that ticket in Safari. The script holds this laptop's address and pairing code: copy it again after pairing again. It updates itself when mille-X has a newer one.
      </span>
    </Sheet>
  )
}
