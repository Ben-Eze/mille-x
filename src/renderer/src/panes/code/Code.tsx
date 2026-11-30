// P6 · Code: your project's code folders and snippets (P6.1), a viewer/editor (P6.2), Open in VS Code at the line
// (P6.3), snippets / clone / run (P6.4) and links to papers (P6.5). Heavy editing happens in real VS Code.
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Item } from '@shared/types'
import { PaneHeader, usePaneCtx } from '../PaneFrame'
import { useStore } from '@/state/store'
import { api, shortLabel, useData } from '@/state/data'
import { pretty } from '@/state/env'
import { Seg } from '@/components/ui'
import { ptyWrite } from '@/components/Terminal'
import { run } from '@/commands/registry'
import { VSCodePane, useVSCodeWeb } from './VSCodePane'

interface TreeNode {
  name: string
  path: string
  dir: boolean
  children?: TreeNode[]
}

const KEYWORDS: Record<string, RegExp> = {
  py: /\b(import|from|as|def|class|return|for|in|if|else|elif|while|with|lambda|None|True|False|not|and|or|try|except|finally|raise|yield|pass|break|continue|global|self)\b/,
  js: /\b(import|from|export|default|const|let|var|function|return|if|else|for|while|of|in|new|class|extends|async|await|try|catch|throw|null|undefined|true|false|this|interface|type)\b/
}
const COMMENT: Record<string, RegExp> = { py: /^\s*#|^\s*"""/, js: /^\s*\/\// }

function highlight(line: string, lang: string): ReactNode {
  const l = lang === 'py' ? 'py' : ['js', 'ts', 'tsx', 'jsx', 'mjs'].includes(lang) ? 'js' : ''
  if (!l) return line
  if (COMMENT[l].test(line)) return <span className="cc">{line}</span>
  const out: ReactNode[] = []
  const re = new RegExp(`("[^"]*"|'[^']*'|\`[^\`]*\`|${l === 'py' ? '#' : '//'}.*$|\\b\\d+\\.?\\d*(?:e-?\\d+)?\\b|${KEYWORDS[l].source}|\\b[A-Za-z_]\\w*(?=\\())`, 'g')
  let last = 0
  let m: RegExpExecArray | null
  let k = 0
  while ((m = re.exec(line))) {
    if (m.index > last) out.push(line.slice(last, m.index))
    const t = m[0]
    const cls = t.startsWith('#') || t.startsWith('//') ? 'cc' : /^["'`]/.test(t) ? 'cs' : /^\d/.test(t) ? 'cn' : KEYWORDS[l].test(t) ? 'ck' : 'cf'
    out.push(<span key={k++} className={cls}>{t}</span>)
    last = m.index + t.length
    if (t.length === 0) re.lastIndex++
  }
  out.push(line.slice(last))
  return out
}

export function Code(): ReactNode {
  const st = useStore((s) => s.panes.code)
  const set = (patch: Partial<typeof st>): void => useStore.getState().setPane('code', patch)
  const data = useData((s) => s.data)
  const ctx = usePaneCtx()
  const toast = useStore.getState().toast
  const [roots, setRoots] = useState<{ folders: string[]; snippets: string } | null>(null)
  const [trees, setTrees] = useState<Record<string, TreeNode[]>>({})
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [text, setText] = useState('')
  const [draft, setDraft] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [drag, setDrag] = useState<number | null>(null)
  const [vs, setVs] = useState<{ workspace: string; relative?: string; at: string } | null>(null)
  useEffect(() => {
    if (!window.millex) return
    void api<typeof vs>('vscode:status').then(setVs)
    return window.millex.on<typeof vs>('vscode:active', setVs)
  }, [])
  const vsLive = vs && Date.now() - Date.parse(vs.at) < 60_000
  const web = useVSCodeWeb()
  // P6.6: VS Code inside the pane when it's installed; the simple editor otherwise or by choice.
  const mode = st.mode ?? (web && !web.available ? 'simple' : 'vscode')
  const modeSwitch = window.millex && web?.available ? <Seg options={['vscode', 'simple'] as const} value={mode} onChange={(v) => set({ mode: v })} labels={{ vscode: 'VS Code', simple: 'Simple' }} /> : null

  const loadTrees = async (): Promise<void> => {
    if (!window.millex) return
    const r = await api<{ folders: string[]; snippets: string }>('code:folders')
    setRoots(r)
    const t: Record<string, TreeNode[]> = {}
    for (const f of [...r.folders, r.snippets]) t[f] = await api<TreeNode[]>('code:tree', f)
    setTrees(t)
  }
  useEffect(() => {
    void loadTrees()
  }, [data?.project.slug])

  useEffect(() => {
    setErr(null)
    setDraft(null)
    if (!st.file || !window.millex) return setText('')
    api<string>('code:read', st.file).then(setText).catch((e) => setErr((e as Error).message))
  }, [st.file])

  useEffect(() => {
    const onSave = (): void => void save()
    window.addEventListener('millex:code-save', onSave)
    return () => window.removeEventListener('millex:code-save', onSave)
  })

  const save = async (): Promise<void> => {
    if (draft === null || !st.file) return
    await api('code:write', st.file, draft)
    setText(draft)
    setDraft(null)
    toast(`Saved ${st.file.split(/[\\/]/).pop()}`, 'ok')
  }

  const lines = useMemo(() => text.split('\n'), [text])
  const lang = st.file.split('.').pop()?.toLowerCase() ?? ''
  const sel = st.sel
  const repos = (data?.items ?? []).filter((i) => i.type === 'repo')
  const showSide = ctx.width > 420

  const runFile = (): void => {
    if (!st.file) return
    const cmd = lang === 'py' ? `python "${st.file}"` : ['js', 'mjs'].includes(lang) ? `node "${st.file}"` : lang === 'ps1' ? `& "${st.file}"` : `"${st.file}"`
    useStore.getState().openPane('claude', 'beside')
    useStore.getState().setPane('claude', { tab: 'code' })
    setTimeout(() => ptyWrite('claude-code', cmd + '\r'), 400)
  }

  const renderTree = (nodes: TreeNode[], depth: number): ReactNode =>
    nodes.map((n) => (
      <div key={n.path}>
        <div
          className={`list-row mono${n.path === st.file ? ' sel' : ''}`}
          style={{ fontSize: 12, padding: `3px 6px 3px ${8 + depth * 12}px`, whiteSpace: 'nowrap' }}
          onClick={() => (n.dir ? setOpen({ ...open, [n.path]: !open[n.path] }) : set({ file: n.path, sel: null }))}
          title={pretty(n.path)}
        >
          <span className="muted" style={{ width: 10 }}>{n.dir ? (open[n.path] ? '▾' : '▸') : ''}</span>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{n.name}</span>
        </div>
        {n.dir && open[n.path] && n.children && renderTree(n.children, depth + 1)}
      </div>
    ))

  if (mode === 'vscode')
    return (
      <>
        <PaneHeader
          title="Code"
          chip={vsLive && vs?.relative ? vs.relative : roots ? pretty(roots.folders[0]) : undefined}
          research={false}
          spec="P6.6"
          actions={modeSwitch}
          more={[
            { label: 'Open in the VS Code app', run: () => void api('code:openVSCode', vs?.workspace || roots?.folders[0] || '') },
            { label: 'Restart VS Code in this pane', run: async () => { await api('vscodeWeb:stop'); await api('vscodeWeb:start') } },
            { label: 'Stop VS Code (frees memory)', run: () => void api('vscodeWeb:stop') },
            { label: 'Link another code folder…', run: async () => { await api('project:linkCode'); await api('vscodeWeb:stop'); await api('vscodeWeb:start') } }
          ]}
        />
        <div className="pane-body" data-spec-id="P6.6" style={{ flexDirection: 'column' }}>
          <VSCodePane status={web} onSimple={() => set({ mode: 'simple' })} />
        </div>
      </>
    )

  return (
    <>
      <PaneHeader
        title="Code"
        chip={st.file ? pretty(st.file) : roots ? pretty(roots.folders[0]) : undefined}
        research={false}
        spec="P6"
        actions={
          <>
            {modeSwitch}
            {!ctx.narrow && <button className="btn" data-spec-id="P6.4" onClick={async () => { const name = prompt('Snippet file name', 'snippet.py'); if (!name) return; const p = await api<string>('code:newSnippet', name, window.getSelection()?.toString() ?? ''); await loadTrees(); set({ file: p, side: 'Snippets' }) }}>+ Snippet</button>}
            {st.file && <button className="btn" onClick={runFile} title="Runs in the Claude Code terminal">Run ▸</button>}
            <button className="btn pri" data-spec-id="P6.3" disabled={!st.file && !roots} onClick={() => api('code:openVSCode', st.file || roots!.folders[0], sel?.[0])}>{ctx.tiny ? 'VS Code' : 'Open in VS Code'}</button>
          </>
        }
        more={[{ label: 'Link another code folder…', run: async () => { await api('project:linkCode'); void loadTrees() } }, { label: 'Refresh file tree', run: () => void loadTrees() }]}
      />
      <div className="pane-body" style={{ flexDirection: 'row' }}>
        {showSide && (
          <div data-spec-id="P6.1" style={{ width: ctx.width > 700 ? 210 : 170, borderRight: '1px solid var(--line)', padding: '8px 6px', display: 'flex', flexDirection: 'column', gap: 2, fontSize: 12, flexShrink: 0, overflow: 'auto' }}>
            <Seg options={['Projects', 'Repos', 'Snippets'] as const} value={st.side} onChange={(v) => set({ side: v })} />
            <div style={{ height: 6 }} />
            {st.side === 'Projects' &&
              roots?.folders.map((f) => (
                <div key={f}>
                  <div className="label" style={{ padding: '4px 6px' }} title={pretty(f)}>{f.split(/[\\/]/).pop()}</div>
                  {(trees[f] ?? []).length === 0 ? <div className="muted" style={{ padding: '4px 8px', fontSize: 11 }}>Empty folder · {pretty(f)}</div> : renderTree(trees[f], 0)}
                </div>
              ))}
            {st.side === 'Snippets' && roots && ((trees[roots.snippets] ?? []).length ? renderTree(trees[roots.snippets], 0) : <div className="muted" style={{ padding: 8, fontSize: 11 }}>No snippets yet · + Snippet saves the current selection</div>)}
            {st.side === 'Repos' && (
              <>
                {repos.length === 0 && <div className="muted" style={{ padding: 8, fontSize: 11 }}>Repositories you save from GitHub appear here.</div>}
                {repos.map((r: Item) => (
                  <div key={r.id} className="list-row" style={{ fontSize: 11, padding: '5px 8px', flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
                    <span className="mono">{r.title}</span>
                    <button className="btn sm" onClick={async () => { toast(`Cloning ${r.title}…`, 'info'); try { const dest = await api<string>('code:clone', r.url); toast(`Cloned into ${pretty(dest)}`, 'ok'); await loadTrees(); set({ side: 'Projects' }) } catch (e) { toast((e as Error).message, 'warn') } }}>Clone into code folder</button>
                  </div>
                ))}
              </>
            )}
          </div>
        )}
        <div className="grow" data-spec-id="P6.2" style={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}>
          {st.file && (
            <div className="row-flex" style={{ padding: '5px 8px', background: 'var(--bg-canvas)', flexShrink: 0 }}>
              <span className="mono" style={{ fontSize: 12 }}>{st.file.split(/[\\/]/).pop()}{draft !== null && draft !== text ? ' •' : ''}</span>
              <span className="grow" />
              {draft === null ? <button className="btn sm" onClick={() => setDraft(text)}>Edit</button> : <><button className="btn sm pri" onClick={save}>Save (Ctrl+S)</button><button className="btn sm" onClick={() => setDraft(null)}>Cancel</button></>}
            </div>
          )}
          {!st.file && <div className="muted" style={{ padding: 24, lineHeight: 1.6 }}>Pick a file on the left. New code for this project goes in {roots ? pretty(roots.folders[0]) : 'its code folder'} (local, never OneDrive).</div>}
          {err && <div style={{ color: '#FF8A8A', padding: 16 }}>{err}</div>}
          {st.file && !err && draft !== null && (
            <textarea className="mono" value={draft} onChange={(e) => setDraft(e.target.value)} spellCheck={false} style={{ flex: 1, background: 'transparent', color: '#D4D8DD', border: 0, outline: 'none', font: '13px/22px var(--mono)', padding: '10px 14px', resize: 'none', whiteSpace: 'pre', tabSize: 4 }} onKeyDown={(e) => { if (e.key === 'Tab') { e.preventDefault(); const t = e.currentTarget; const s = t.selectionStart; setDraft(draft.slice(0, s) + '    ' + draft.slice(t.selectionEnd)); requestAnimationFrame(() => { t.selectionStart = t.selectionEnd = s + 4 }) } }} />
          )}
          {st.file && !err && draft === null && (
            <div className="scroll" style={{ flex: 1, position: 'relative', padding: '10px 0', userSelect: 'none' }} onMouseUp={() => setDrag(null)}>
              {lines.map((l, i) => {
                const n = i + 1
                const inSel = sel && n >= sel[0] && n <= sel[1]
                return (
                  <div key={i} style={{ display: 'flex', font: '13px/22px var(--mono)', whiteSpace: 'pre', background: inSel ? 'rgba(242,165,65,.13)' : undefined, borderLeft: `3px solid ${inSel ? '#F2A541' : 'transparent'}`, cursor: 'text' }} onMouseDown={() => { setDrag(n); set({ sel: [n, n] }) }} onMouseEnter={() => drag !== null && set({ sel: [Math.min(drag, n), Math.max(drag, n)] })}>
                    <span style={{ width: 48, textAlign: 'right', paddingRight: 14, color: 'var(--faint)', flexShrink: 0 }}>{n}</span>
                    <span style={{ color: '#D4D8DD' }}>{highlight(l, lang)}</span>
                  </div>
                )
              })}
              {sel && drag === null && (
                <div style={{ position: 'absolute', left: 70, top: sel[1] * 22 + 14, display: 'flex', gap: 6, background: 'var(--bg-pane)', border: '1px solid var(--line-strong)', borderRadius: 8, padding: 5, boxShadow: '0 8px 24px rgba(0,0,0,.4)', zIndex: 3 }}>
                  <button className="btn" onClick={() => { const code = lines.slice(sel[0] - 1, sel[1]).join('\n'); useStore.getState().addClip({ tag: 'CODE', text: code, src: `${st.file.split(/[\\/]/).pop()}:${sel[0]}${sel[1] > sel[0] ? '-' + sel[1] : ''}`, locator: `${st.file}:${sel[0]}`, srcPane: 'code' }); toast('Lines clipped to the shelf', 'ok'); set({ sel: null }) }}>Clip → shelf</button>
                  <button className="btn" onClick={() => api('code:openVSCode', st.file, sel[0])}>VS Code at line {sel[0]}</button>
                  <button className="btn" onClick={() => { void api('clipboard:write', lines.slice(sel[0] - 1, sel[1]).join('\n')); set({ sel: null }) }}>Copy</button>
                </div>
              )}
            </div>
          )}
          <div data-spec-id="P6.5" className="row-flex muted" style={{ borderTop: '1px solid var(--line)', padding: '6px 12px', fontSize: 12, flexShrink: 0 }}>
            {data && <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Project: {data.project.name}{!ctx.narrow && data.items.length ? ` · cites ${data.items.filter((i) => i.key).slice(0, 2).map((i) => shortLabel(i).split(' · ')[0]).join(', ')}…` : ''}</span>}
            <span className="grow" />
            {vsLive ? (
              <span title={vs!.workspace} style={{ whiteSpace: 'nowrap' }}>VS Code: {vs!.relative ?? vs!.workspace.split(/[\\/]/).pop()} <span className="dot" style={{ background: 'var(--green)' }} /></span>
            ) : (
              <button className="btn sm ghost" onClick={() => run('vscode.install')} title="Clip from VS Code to the shelf (Ctrl+Alt+Shift+C there) and see your active file here">VS Code extension: not connected · Install</button>
            )}
          </div>
        </div>
      </div>
    </>
  )
}
