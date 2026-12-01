// DV · developer panel: logs (DV.1), report to Claude (DV.2), report-this-now (DV.3), spec-ID view (DV.4).
// These are real, not mocks: reports are written to .millex/dev/reports/ in the repo so Claude Code can read them.
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import specMap from 'virtual:spec-map'
import type { EnvInfo, LogEvent } from '@shared/api'
import { useStore } from '@/state/store'
import { useLogs } from '@/state/logs'
import { focusPanes } from '@/state/layout'
import { META, paneLabel, typeOf } from '@/panes/registry'
import { Check, Seg } from '@/components/ui'

const LEVEL_COLOUR: Record<string, string> = { error: '#FF7A7A', warn: '#F2A541', info: '#7FB8FF', action: '#B59CFF', debug: '#5A636E' }
const time = (t: number): string => new Date(t).toTimeString().slice(0, 8)

export function DevPanel(): ReactNode {
  const s = useStore()
  const events = useLogs((l) => l.events)
  const actions = useLogs((l) => l.actions)
  const markSeen = useLogs((l) => l.markSeen)
  const [filter, setFilter] = useState<'All' | 'Errors' | 'Warnings' | 'Actions'>('All')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<number | null>(null)
  const [kind, setKind] = useState<'Bug' | 'Feature' | 'Tweak'>('Tweak')
  const [text, setText] = useState('')
  const [ctx, setCtx] = useState({ shot: true, where: true, picked: true, state: true, actions: true, errors: true, spec: true, env: true })
  const [env, setEnv] = useState<EnvInfo | null>(null)
  const [written, setWritten] = useState<string | null>(null)

  useEffect(() => {
    markSeen()
    window.millex?.env().then(setEnv)
  }, [markSeen])

  const errors = events.filter((e) => e.level === 'error')
  const shown = events.filter((e) => (filter === 'All' || (filter === 'Errors' && e.level === 'error') || (filter === 'Warnings' && e.level === 'warn') || (filter === 'Actions' && e.level === 'action')) && (!q || `${e.source} ${e.msg}`.toLowerCase().includes(q.toLowerCase())))

  const report = useMemo(() => buildReport({ kind, text, ctx, env, actions, errors, picked: s.picked, snapshot: s.reportSnapshot }), [kind, text, ctx, env, actions, errors, s.picked, s.reportSnapshot])

  const copy = (): void => {
    navigator.clipboard?.writeText(report)
    s.toast('Report copied as markdown · paste into Claude', 'ok')
  }
  const send = async (later = false): Promise<void> => {
    const slug = (text.split(/\s+/).slice(0, 5).join('-') || kind).toLowerCase().replace(/[^a-z0-9-]/g, '') || 'report'
    if (!window.millex) return copy()
    const r = await window.millex.writeReport(slug, report, ctx.shot ? s.reportSnapshot ?? undefined : undefined)
    setWritten(r.path)
    s.toast(later ? `Saved for later · ${r.path}` : `Report written · ${r.path}`, 'ok')
    if (!later) {
      s.openPane('claude', 'beside')
      s.setPane('claude', { tab: 'code' })
    }
  }

  return (
    <div data-spec-id="DV" style={{ height: 'min(470px, 46vh)', flexShrink: 0, background: 'var(--bg-chrome)', borderTop: '1px solid var(--accent)', display: 'flex', flexDirection: 'column' }}>
      <div className="row-flex" style={{ padding: '6px 12px', borderBottom: '1px solid var(--line)', fontSize: 12, flexShrink: 0 }}>
        <strong>Developer</strong>
        <span className="muted mono" style={{ fontSize: 11 }}>
          mille-X {env?.build ?? 'Web'} · v{env?.version ?? '0.1.0'} · {env?.commit ?? 'n/a'} · {env?.os ?? navigator.platform} · {window.innerWidth}×{window.innerHeight}
        </span>
        <span className="grow" />
        <button className={`btn${s.specIds ? ' on' : ''}`} data-spec-id="DV.4" onClick={() => useStore.setState({ specIds: !s.specIds })}>Show spec IDs</button>
        <button className="btn" onClick={() => location.reload()}>Reload Dev build</button>
        <button className="btn icon ghost" onClick={() => s.setDev(false)}>×</button>
      </div>
      <div style={{ flex: 1, display: 'flex', minHeight: 0 }}>
        <div data-spec-id="DV.1" style={{ flex: 1.3, display: 'flex', flexDirection: 'column', minWidth: 0, borderRight: '1px solid var(--line)' }}>
          <div className="toolbar">
            <Seg options={['All', 'Errors', 'Warnings', 'Actions'] as const} value={filter} onChange={setFilter} labels={{ Errors: `Errors · ${errors.length}`, Warnings: `Warnings · ${events.filter((e) => e.level === 'warn').length}` }} />
            <input className="fld" style={{ padding: '4px 8px', maxWidth: 200 }} placeholder="Search logs" value={q} onChange={(e) => setQ(e.target.value)} />
            <span className="grow" />
            <button className="btn" onClick={() => { navigator.clipboard?.writeText(errors.map(fmtLog).join('\n\n') || 'No errors.'); s.toast(`Copied ${errors.length} errors`, 'ok') }}>Copy errors</button>
          </div>
          <div className="scroll mono" style={{ flex: 1, fontSize: 11.5, lineHeight: '18px', padding: '4px 0', userSelect: 'text' }}>
            {shown.length === 0 && <div className="muted" style={{ padding: 12 }}>No log lines yet.</div>}
            {shown.slice(-400).map((e, i) => (
              <div key={i} onClick={() => setOpen(open === i ? null : i)} style={{ padding: '1px 12px', cursor: e.stack ? 'pointer' : 'default', background: e.level === 'error' ? 'rgba(255,92,92,.06)' : undefined }}>
                <div style={{ display: 'grid', gridTemplateColumns: '64px 50px 90px 1fr', gap: 8 }}>
                  <span className="muted">{time(e.t)}</span>
                  <span style={{ color: LEVEL_COLOUR[e.level] }}>{e.level.toUpperCase()}</span>
                  <span style={{ color: 'var(--text-2)', overflow: 'hidden', textOverflow: 'ellipsis' }}>{e.source}</span>
                  <span style={{ color: 'var(--text-2)', wordBreak: 'break-word' }}>{e.msg}</span>
                </div>
                {open === i && e.stack && <pre style={{ margin: '4px 0 6px 212px', color: 'var(--muted)', whiteSpace: 'pre-wrap' }}>{e.stack}</pre>}
              </div>
            ))}
          </div>
        </div>
        <div data-spec-id="DV.2" className="scroll" style={{ flex: 1, padding: 12, display: 'flex', flexDirection: 'column', gap: 9, minWidth: 320 }}>
          <div className="row-flex">
            <strong style={{ fontSize: 13 }}>Report to Claude</strong>
            <span className="muted" style={{ fontSize: 11 }} data-spec-id="DV.3">Ctrl Alt R anywhere</span>
            <span className="grow" />
            <Seg options={['Bug', 'Feature', 'Tweak'] as const} value={kind} onChange={setKind} />
          </div>
          <textarea className="fld" rows={3} placeholder={kind === 'Bug' ? 'What went wrong?' : kind === 'Feature' ? 'What should it do?' : 'What should look or feel different?'} value={text} onChange={(e) => setText(e.target.value)} />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
            <Check on={ctx.shot} onChange={(v) => setCtx({ ...ctx, shot: v })}>Screenshot {s.reportSnapshot ? '(taken)' : '(none yet)'}</Check>
            <Check on={ctx.where} onChange={(v) => setCtx({ ...ctx, where: v })}>Where I am (layout, panes)</Check>
            <Check on={ctx.picked} onChange={(v) => setCtx({ ...ctx, picked: v })}>Picked elements · {s.picked.length}</Check>
            <Check on={ctx.state} onChange={(v) => setCtx({ ...ctx, state: v })}>Pane state</Check>
            <Check on={ctx.actions} onChange={(v) => setCtx({ ...ctx, actions: v })}>Last {actions.length} actions</Check>
            <Check on={ctx.errors} onChange={(v) => setCtx({ ...ctx, errors: v })}>{errors.length} errors + stacks</Check>
            <Check on={ctx.spec} onChange={(v) => setCtx({ ...ctx, spec: v })}>Spec IDs → source files</Check>
            <Check on={ctx.env} onChange={(v) => setCtx({ ...ctx, env: v })}>Version, commit, OS, screen</Check>
          </div>
          <div className="row-flex" style={{ flexWrap: 'wrap' }}>
            <button className={`btn${s.picking ? ' on' : ''}`} onClick={() => useStore.setState({ picking: !s.picking })}>{s.picking ? 'Picking… (Esc)' : 'Pick element'}</button>
            {s.picked.map((p) => (
              <span key={p.id} className="chip" style={{ color: 'var(--pink)', cursor: 'pointer' }} title="Remove" onClick={() => useStore.setState({ picked: s.picked.filter((x) => x.id !== p.id) })}>
                {p.id} ×
              </span>
            ))}
            <button className="btn" onClick={async () => useStore.setState({ reportSnapshot: (await snap()) ?? null })}>Retake screenshot</button>
          </div>
          <div className="row-flex" style={{ flexWrap: 'wrap' }}>
            <button className="btn" onClick={copy}>Copy for Claude</button>
            <button className="btn pri" onClick={() => send(false)}>Send to Claude Code</button>
            <button className="btn" onClick={() => send(true)}>Save for later</button>
          </div>
          <span className="muted mono" style={{ fontSize: 11 }}>{written ? `→ ${written}` : '→ .millex/dev/reports/<date>-<slug>.md (+ .png) in the mille-X repo'}</span>
        </div>
      </div>
    </div>
  )
}

const fmtLog = (e: LogEvent): string => `${new Date(e.t).toISOString()} ${e.level.toUpperCase()} [${e.source}] ${e.msg}${e.stack ? '\n' + e.stack : ''}`

/** Screenshot of the window as it is now (taken before the drawer opens when triggered via Ctrl+Alt+R). */
export async function snap(): Promise<string | undefined> {
  return window.millex?.captureScreenshot()
}

function visibleSpecIds(): string[] {
  const ids = new Set<string>()
  document.querySelectorAll<HTMLElement>('[data-spec-id]').forEach((el) => {
    const r = el.getBoundingClientRect()
    if (r.width > 0 && r.height > 0 && !el.closest('[data-spec-id="DV"]')) ids.add(el.dataset.specId!)
  })
  return [...ids]
}

function buildReport(o: { kind: string; text: string; ctx: Record<string, boolean>; env: EnvInfo | null; actions: LogEvent[]; errors: LogEvent[]; picked: { id: string; label: string }[]; snapshot: string | null }): string {
  const s = useStore.getState()
  const f = s.layout.focus
  const lines: string[] = [`# ${o.kind}: ${o.text.split('\n')[0] || '(no title)'}`, '', o.text || '_No description._', '']
  if (o.ctx.shot && o.snapshot) lines.push('## Screenshot', '', '![screenshot]({{SCREENSHOT}})', '')
  if (o.ctx.where) {
    lines.push('## Where I am', '', `- Layout: ${f.preset}${s.focusMode ? ' (focus mode)' : ''}${s.scene ? ` · scene ${s.scene}` : ''}`)
    lines.push(`- Focus: ${focusPanes(f).map((p) => `${paneLabel(p)} (${META[typeOf(p)].spec})${p === f.active ? ' ← active' : ''}`).join(', ')}`)
    lines.push(`- Left column: ${s.layout.left.map((p) => paneLabel(p)).join(', ') || '—'} · Right column: ${s.layout.right.map((p) => paneLabel(p)).join(', ') || '—'}`)
    lines.push(`- Overlay: ${s.overlay?.id ?? 'none'} · shelf ${s.shelfOpen ? 'open' : 'closed'}`)
    lines.push(`- Spec IDs on screen: ${visibleSpecIds().join(', ')}`, '')
  }
  if (o.ctx.picked && o.picked.length) {
    lines.push('## Picked elements', '')
    for (const p of o.picked) lines.push(`- **${p.id}** — ${p.label}${specMap[p.id] ? ` — ${specMap[p.id].slice(0, 3).join(', ')}` : ''}`)
    lines.push('')
  }
  if (o.ctx.state) {
    const st: Record<string, unknown> = {}
    for (const p of focusPanes(f)) st[p] = (s.panes as Record<string, unknown>)[p]
    lines.push('## Pane state', '', '```json', JSON.stringify(st, null, 2), '```', '')
  }
  if (o.ctx.actions && o.actions.length) lines.push('## Last actions', '', ...o.actions.map((a) => `- ${time(a.t)} [${a.source}] ${a.msg}`), '')
  if (o.ctx.errors && o.errors.length) lines.push('## Errors', '', '```', ...o.errors.slice(-10).map(fmtLog), '```', '')
  if (o.ctx.spec) {
    const ids = [...new Set([...o.picked.map((p) => p.id), ...focusPanes(f).map((p) => META[typeOf(p)].spec)])]
    lines.push('## Spec sections and source files', '', ...ids.map((id) => `- ${id}: docs/01-interface.md (search “${id}”) · ${(specMap[id] ?? ['no component found']).slice(0, 4).join(', ')}`), '')
  }
  if (o.ctx.env) lines.push('## Environment', '', `mille-X ${o.env?.build ?? 'Web'} v${o.env?.version ?? '?'} · commit ${o.env?.commit ?? '?'} · ${o.env?.os ?? navigator.userAgent} · window ${window.innerWidth}×${window.innerHeight} @${window.devicePixelRatio}x`, '')
  return lines.join('\n')
}
