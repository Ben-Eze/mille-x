// P5 · Notes: list (P5.1), editor (P5.2), backlinks (P5.3), ink pages (P5.4), export (P5.5).
// Notes are markdown text; Phase 7 swaps the textarea for CodeMirror 6 + KaTeX and saves to notes\*.md.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { PaneHeader, usePaneCtx } from '../PaneFrame'
import { useStore } from '@/state/store'
import { Menu } from '@/components/ui'
import { AARD_QUOTE, BIB, NOTES, type Clip } from '@/mock/world'

const INITIAL: Record<string, string> = {
  toy: `# Toy test: L96, half sensors

Question from the Aardvark thread: can a learned model infer variables that aren't observed? @allen2025aardvark

> [!clip] Claude · claude.ai · toy test
> Try Lorenz-96 with 40 variables… observe only every other variable and train a reservoir observer.

$$ \\frac{dx_i}{dt} = (x_{i+1} - x_{i-2})\\,x_{i-1} - x_i + F $$

Method after @pathak2018model (local ESN) and @lu2017reservoir (reservoir observer).

- [x] Implement l96_sparse.py
- [x] Score by valid time in Lyapunov times
- [ ] Thin ERA5 to West African station density
`,
  aard: `# Aardvark reading notes

Learns straight from raw observations @allen2025aardvark.

> [!clip] Allen 2025 · abstract
> ${AARD_QUOTE}

Compare with [[GraphCast reading notes]]: GraphCast starts from an analysis.
`,
  gc: `# GraphCast reading notes

Trained on ERA5 @hersbach2020era5, runs from an analysis. 0.25° resolution, 10-day forecasts.

> [!clip] DeepMind blog · 14 Nov 2023
> GraphCast makes forecasts at the high resolution of 0.25 degrees longitude/latitude
`,
  daily: `# Daily · 29 Nov\n\n- Read Aardvark, ran the L96 toy test\n- Lab meeting deck for 1 Dec\n`,
  free: `# Questions for supervisor\n\n- Which station-density dataset for West Africa?\n- Is WeatherBench 2 the right yardstick for sparse inputs?\n`,
  ink1: ''
}

export function Notes(): ReactNode {
  const st = useStore((s) => s.panes.notes)
  const noteClips: { src: string; text: string }[] = []
  const set = (patch: Partial<typeof st>): void => useStore.getState().setPane('notes', patch)
  const ctx = usePaneCtx()
  const [docs, setDocs] = useState(INITIAL)
  const note = NOTES.find((n) => n.id === st.note) ?? NOTES[0]
  const kinds = ['All', 'Item', 'Thread', 'Free', 'Ink', 'Daily']
  const list = NOTES.filter((n) => st.kind === 'All' || n.kind === st.kind)
  const showList = ctx.width > 620 && !ctx.inCutout
  const showBacklinks = ctx.width > 980 && !ctx.reserve

  const text = docs[note.id] + noteClips.map((c) => `\n> [!clip] ${c.src}\n> ${c.text}\n`).join('')

  return (
    <>
      <PaneHeader
        title="Notes"
        chip={note.title}
        research={false}
        spec="P5"
        actions={
          <>
            <button className={`btn${st.preview ? '' : ' on'}`} onClick={() => set({ preview: !st.preview })} title="Toggle markdown source / preview">
              {st.preview ? 'Edit' : 'Preview'}
            </button>
            {!ctx.tiny && (
              <Menu
                align="right"
                width={220}
                trigger={(open) => (
                  <button className="btn" data-spec-id="P5.5" onClick={open}>
                    Export ▾
                  </button>
                )}
              >
                {(close) =>
                  ['Markdown (.md)', 'PDF', 'Web page → Outputs'].map((x) => (
                    <div key={x} className="menu-item" onClick={() => { useStore.getState().toast(`Exported “${note.title}” as ${x} (mock)`, 'ok'); close() }}>
                      {x}
                    </div>
                  ))
                }
              </Menu>
            )}
          </>
        }
      />
      <div className="pane-body" style={{ flexDirection: 'row' }}>
        {showList && (
          <div data-spec-id="P5.1" style={{ width: 200, borderRight: '1px solid var(--line)', padding: '10px 8px', display: 'flex', flexDirection: 'column', gap: 2, fontSize: 13, flexShrink: 0, overflow: 'auto' }}>
            <div style={{ display: 'flex', gap: 4, marginBottom: 8, flexWrap: 'wrap' }}>
              {kinds.map((k) => (
                <span key={k} className="chip" onClick={() => set({ kind: k })} style={{ cursor: 'pointer', ...(st.kind === k ? { background: 'var(--line)', color: 'var(--text)' } : {}) }}>
                  {k}
                </span>
              ))}
            </div>
            {list.map((n) => (
              <div key={n.id} className={`list-row${n.id === note.id ? ' sel' : ''}`} style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 2, padding: '6px 9px' }} onClick={() => set({ note: n.id })}>
                <span style={{ fontSize: 13 }}>{n.title}</span>
                <span className="muted" style={{ fontSize: 10 }}>{n.kind} · {n.updated}</span>
              </div>
            ))}
            <button className="btn ghost" style={{ marginTop: 6 }} onClick={() => set({ note: 'free' })}>+ New note</button>
          </div>
        )}
        <div className="grow scroll" data-spec-id="P5.2" style={{ padding: ctx.inCutout ? '14px 16px' : '24px 34px', position: 'relative' }}>
          {ctx.reserve && ctx.reserve.corner !== 'strip' && <div className="reserve-float" style={{ width: Math.max(0, ctx.reserve.w - (showList ? 220 : 20)), height: ctx.reserve.h - 70 }} />}
          {note.kind === 'Ink' ? (
            <InkPage />
          ) : st.preview ? (
            <Rendered md={text} />
          ) : (
            <Source value={docs[note.id]} onChange={(v) => setDocs({ ...docs, [note.id]: v })} />
          )}
        </div>
        {showBacklinks && (
          <div data-spec-id="P5.3" style={{ width: 210, borderLeft: '1px solid var(--line)', padding: 14, display: 'flex', flexDirection: 'column', gap: 8, fontSize: 12, flexShrink: 0 }}>
            <strong>Backlinks · 3</strong>
            {['Map · Toy models', 'Allen 2025 · side note', 'ml-weather-sparse (deck)'].map((b) => (
              <span key={b} className="chip" style={{ color: 'var(--text)', whiteSpace: 'normal' }}>{b}</span>
            ))}
            <strong style={{ marginTop: 8 }}>On the map</strong>
            <span className="muted">Toy models › Toy test: L96, half sensors</span>
            <button className="btn" onClick={() => useStore.getState().openPane('map')}>Show on map</button>
          </div>
        )}
      </div>
    </>
  )
}

function Source({ value, onChange }: { value: string; onChange: (v: string) => void }): ReactNode {
  const ref = useRef<HTMLTextAreaElement>(null)
  const [at, setAt] = useState<string | null>(null)
  const keys = BIB.map((b) => b.key).filter((k) => at !== null && k.includes(at))
  const insert = (k: string): void => {
    const el = ref.current!
    const i = el.selectionStart
    const before = value.slice(0, i).replace(/@\w*$/, `@${k} `)
    onChange(before + value.slice(i))
    setAt(null)
    requestAnimationFrame(() => el.focus())
  }
  useEffect(() => ref.current?.focus(), [])
  return (
    <div style={{ position: 'relative', height: '100%' }}>
      <textarea
        ref={ref}
        className="mono"
        value={value}
        spellCheck={false}
        onChange={(e) => {
          onChange(e.target.value)
          const m = e.target.value.slice(0, e.target.selectionStart).match(/@(\w*)$/)
          setAt(m ? m[1] : null)
        }}
        onKeyDown={(e) => {
          if (at !== null && e.key === 'Enter' && keys[0]) {
            e.preventDefault()
            insert(keys[0])
          }
          if (e.key === 'Escape') setAt(null)
        }}
        style={{ width: '100%', height: '100%', minHeight: 400, background: 'transparent', border: 0, outline: 'none', color: 'var(--text-2)', font: '13.5px/1.7 var(--mono)', resize: 'none' }}
      />
      {at !== null && keys.length > 0 && (
        <div className="popover" style={{ position: 'absolute', left: 30, top: 60, width: 380 }}>
          <div className="grp">@ cite · from your library</div>
          {keys.slice(0, 6).map((k, i) => (
            <div key={k} className={`menu-item${i === 0 ? ' sel' : ''}`} onMouseDown={(e) => { e.preventDefault(); insert(k) }}>
              {BIB.find((b) => b.key === k)!.title.slice(0, 38)}…
              <span className="mono" style={{ fontSize: 11, color: 'var(--accent)', marginLeft: 'auto' }}>{k}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

const cite = (k: string, i: number): ReactNode => (
  <span key={i} className="mono" style={{ fontSize: 12, color: 'var(--accent)', background: '#2A2116', borderRadius: 4, padding: '1px 5px', cursor: 'pointer' }} title="Citation · hover shows the source">
    @{k}
  </span>
)

function inline(s: string): ReactNode[] {
  return s.split(/(@[a-z]+\d{4}\w*|\[\[[^\]]+\]\])/g).map((part, i) => {
    if (part.startsWith('@')) return cite(part.slice(1), i)
    if (part.startsWith('[[')) return <span key={i} style={{ color: 'var(--blue)', textDecoration: 'underline', cursor: 'pointer' }}>{part.slice(2, -2)}</span>
    return part
  })
}

/** Tiny markdown renderer for the mock (headings, paragraphs, clips, maths, tasks, lists). */
function Rendered({ md }: { md: string }): ReactNode {
  const hoverClip = (c: Clip | null): void => useStore.setState({ hoverClip: c })
  const blocks: ReactNode[] = []
  const lines = md.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    if (!l.trim()) continue
    if (l.startsWith('# ')) blocks.push(<div key={i} style={{ fontSize: 24, fontWeight: 700, color: 'var(--text)', marginBottom: 4 }}>{l.slice(2)}</div>)
    else if (l.startsWith('> [!clip]')) {
      const src = l.slice(9).trim()
      const body: string[] = []
      while (lines[i + 1]?.startsWith('> ')) body.push(lines[++i].slice(2))
      blocks.push(
        <div
          key={i}
          onMouseEnter={() => hoverClip({ id: 'n' + i, tag: 'TEXT', text: body.join(' '), src, srcPane: src.startsWith('Allen') ? 'reader' : src.startsWith('Claude') ? 'claude' : 'browser', srcNode: src.startsWith('Allen') ? 'aa' : 'blog', created: '' })}
          onMouseLeave={() => hoverClip(null)}
          style={{ border: '1px solid #2F4C70', background: '#151D27', borderRadius: 10, padding: '10px 12px', fontSize: 13, display: 'flex', flexDirection: 'column', gap: 4, cursor: 'default' }}
        >
          <span className="mono" style={{ fontSize: 10, fontWeight: 700, color: src.startsWith('Claude') ? '#D97757' : '#7FB8FF' }}>{src.startsWith('Claude') ? 'CLAUDE' : 'CLIP'}</span>
          <span style={{ color: 'var(--text)' }}>{body.join(' ')}</span>
          <span className="muted" style={{ fontSize: 12 }}>{src} ↗</span>
        </div>
      )
    } else if (l.startsWith('$$')) blocks.push(<div key={i} style={{ fontFamily: 'var(--serif)', fontStyle: 'italic', fontSize: 18, textAlign: 'center', color: 'var(--text)' }}>dx<sub>i</sub>/dt = (x<sub>i+1</sub> − x<sub>i−2</sub>) x<sub>i−1</sub> − x<sub>i</sub> + F</div>)
    else if (/^- \[( |x)\]/.test(l))
      blocks.push(
        <div key={i} className="row-flex">
          <span style={{ width: 15, height: 15, border: '1.5px solid var(--muted)', borderRadius: 3, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, background: l[3] === 'x' ? 'var(--green)' : 'transparent', color: '#0E1013', borderColor: l[3] === 'x' ? 'var(--green)' : undefined }}>{l[3] === 'x' ? '✓' : ''}</span>
          <span style={{ textDecoration: l[3] === 'x' ? 'line-through' : undefined, color: l[3] === 'x' ? 'var(--muted)' : undefined }}>{l.slice(6)}</span>
        </div>
      )
    else if (l.startsWith('- ')) blocks.push(<div key={i}>• {inline(l.slice(2))}</div>)
    else blocks.push(<div key={i}>{inline(l)}</div>)
  }
  return <div style={{ display: 'flex', flexDirection: 'column', gap: 14, fontSize: 15, lineHeight: 1.65, color: 'var(--text-2)', userSelect: 'text' }}>{blocks}</div>
}

function InkPage(): ReactNode {
  return (
    <div data-spec-id="P5.4" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div className="row-flex muted" style={{ fontSize: 12 }}>
        Ink page from the iPad · attached to Allen 2025 p.1 · handwriting search arrives with OCR
      </div>
      <div className="paper" style={{ height: 460, position: 'relative', backgroundImage: 'linear-gradient(#e7e2d6 1px, transparent 1px)', backgroundSize: '100% 28px' }}>
        <svg width="100%" height="100%" viewBox="0 0 600 460">
          <path d="M40 80 C 120 70, 200 90, 260 76" stroke="#C0392B" strokeWidth="3" fill="none" strokeLinecap="round" />
          <path d="M380 140 c 40 -20 70 10 40 40 c -20 20 -40 30 -30 60" stroke="#2B5DA8" strokeWidth="3" fill="none" strokeLinecap="round" />
          <text x="330" y="290" fontFamily="Georgia" fontStyle="italic" fontSize="24" fill="#2B5DA8">try thinned ERA5?</text>
          <path d="M60 200 L 200 200 M 60 240 L 160 240" stroke="#333" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </div>
    </div>
  )
}
