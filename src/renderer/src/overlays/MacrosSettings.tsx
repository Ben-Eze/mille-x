// P5.6 · Settings › Macros: LaTeX macros for maths in notes ($…$, $$…$$), their preview and exports.
// Global macros live in the research root (macros.json: every project, every computer); a project's own in
// projects/<slug>/macros.json and win over global ones with the same name. Saved as you type.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import katex from 'katex'
import { macroName, mergeMacros, type Macros } from '@shared/macros'
import { api, useData } from '@/state/data'

type Row = { name: string; body: string }
type Scope = 'global' | 'project'

const toRows = (m: Macros): Row[] => Object.entries(m).map(([name, body]) => ({ name, body }))
const toMacros = (rows: Row[]): Macros => {
  const out: Macros = {}
  for (const r of rows) {
    const n = macroName(r.name)
    if (n && r.body.trim()) out[n] = r.body.trim()
  }
  return out
}

/** How many arguments an expansion takes (#1 … #9). */
const arity = (body: string): number => Math.max(0, ...[...body.matchAll(/#(\d)/g)].map((m) => Number(m[1])))

export function MacrosSettings(): ReactNode {
  const data = useData((d) => d.data)
  if (!data) return <span className="muted">Open a project first.</span>
  return (
    <div className="col-flex" style={{ gap: 14 }} data-spec-id="P5.6">
      <span className="muted" style={{ fontSize: 12, lineHeight: 1.5 }}>
        Shortcuts for maths in notes: write <code>\vec{'{x}'}</code> and it shows as <code>\mathbf{'{x}'}</code>. Use #1, #2 … for arguments. They work in $…$ and
        $$…$$, in Preview and in exported pages and PDFs.
      </span>
      <Section key={`g`} scope="global" title="Global · every project" where="macros.json in your research folder" initial={data.macros?.global ?? {}} />
      <Section key={`p-${data.project.slug}`} scope="project" title={`This project · ${data.project.name}`} where="macros.json in this project's folder · wins over a global macro with the same name" initial={data.macros?.project ?? {}} />
    </div>
  )
}

function Section({ scope, title, where, initial }: { scope: Scope; title: string; where: string; initial: Macros }): ReactNode {
  // Rows are edited locally (half-typed names included) and saved, valid ones only, shortly after typing stops.
  const [rows, setRows] = useState<Row[]>(() => toRows(initial))
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pending = useRef<Row[] | null>(null)
  const save = (): void => {
    if (timer.current) clearTimeout(timer.current)
    if (pending.current) void api('macros:save', scope, toMacros(pending.current))
    pending.current = null
  }
  useEffect(() => save, []) // closing Settings saves straight away
  const change = (next: Row[]): void => {
    setRows(next)
    pending.current = next
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(save, 500)
  }
  const data = useData((d) => d.data)
  const all = mergeMacros(data?.macros?.global ?? {}, data?.macros?.project ?? {})
  const names = rows.map((r) => macroName(r.name))

  return (
    <div className="col-flex" style={{ gap: 6 }}>
      <div className="row-flex" style={{ gap: 8, alignItems: 'baseline' }}>
        <span className="label">{title}</span>
        <span className="muted" style={{ fontSize: 11 }}>{where}</span>
      </div>
      {rows.length === 0 && <span className="muted" style={{ fontSize: 12 }}>None yet.</span>}
      {rows.map((r, i) => {
        const name = names[i]
        const dup = !!name && names.indexOf(name) !== i
        const bad = r.name.trim() !== '' && !name
        return (
          <div key={i} className="row-flex" style={{ gap: 6 }}>
            <input
              className="fld mono"
              style={{ width: 120, fontSize: 12, borderColor: bad || dup ? 'var(--bad)' : undefined }}
              placeholder="\vec"
              value={r.name}
              title={bad ? 'Letters only, e.g. \\vec (or one symbol)' : dup ? 'Defined twice here: the last one wins' : 'The macro you type'}
              onChange={(e) => change(rows.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
            />
            <span className="muted">→</span>
            <input
              className="fld mono grow"
              style={{ fontSize: 12 }}
              placeholder="\mathbf{#1}"
              value={r.body}
              onChange={(e) => change(rows.map((x, j) => (j === i ? { ...x, body: e.target.value } : x)))}
            />
            <Preview name={name} body={r.body} macros={all} />
            <button className="btn ghost sm" title="Remove" onClick={() => change(rows.filter((_, j) => j !== i))}>×</button>
          </div>
        )
      })}
      <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => change([...rows, { name: '', body: '' }])}>+ Add macro</button>
    </div>
  )
}

/** The macro used once, rendered: \vec{x} → 𝐱. */
function Preview({ name, body, macros }: { name: string | null; body: string; macros: Macros }): ReactNode {
  let html = ''
  let err = ''
  if (name && body.trim()) {
    const args = 'xyzabc'.slice(0, arity(body)).split('').map((c) => `{${c}}`).join('')
    try {
      html = katex.renderToString(`${name}${args}`, { throwOnError: true, strict: 'ignore', macros: { ...macros, [name]: body.trim() } })
    } catch (e) {
      err = String((e as Error).message).replace(/^KaTeX parse error: /, '')
    }
  }
  return (
    <span
      style={{ width: 90, flexShrink: 0, fontSize: 13, overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis', color: err ? 'var(--bad)' : undefined }}
      title={err || (name ? `${name}${'{x}'.repeat(Math.min(1, arity(body)))} preview` : '')}
      dangerouslySetInnerHTML={err ? undefined : { __html: html }}
    >
      {err ? '⚠ error' : undefined}
    </span>
  )
}
