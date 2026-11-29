// P4 · Reader: toolbar (P4.1), page view with citation hover (P4.2), left strip (P4.3), status (P4.4),
// references (P4.5) and side notes (P4.6). Phase 5 swaps the mock page for PDF.js.
import { useState, type ReactNode } from 'react'
import { PaneHeader, Placeholder, usePaneCtx } from '../PaneFrame'
import { useStore } from '@/state/store'
import { run, tooltip } from '@/commands/registry'
import { Lines, Seg } from '@/components/ui'
import { AARD_QUOTE, GRAPHCAST_REFS, SRC } from '@/mock/world'

const DOCS = ['graphcast', 'wb2', 'aardvark', 'lu', 'era5'] as const

export function Reader(): ReactNode {
  const st = useStore((s) => s.panes.reader)
  const hoverClip = useStore((s) => s.hoverClip)
  const set = (patch: Partial<typeof st>): void => useStore.getState().setPane('reader', patch)
  const ctx = usePaneCtx()
  const src = SRC[st.doc] ?? SRC.graphcast
  const refs = st.doc === 'aardvark' ? [] : GRAPHCAST_REFS
  const outline = hoverClip?.srcPane === 'reader' || st.hlOutline
  const showSide = !ctx.tiny && !(ctx.reserve && ctx.width < 900)
  const [hover, setHover] = useState(st.hover)

  return (
    <>
      <PaneHeader
        title={src.short}
        chip={src.file ?? `${src.key}.pdf`}
        spec="P4"
        more={[
          { label: 'Open externally', run: () => useStore.getState().toast('Opens in your default PDF app · placeholder', 'info') },
          { label: 'Show in folder', run: () => useStore.getState().toast(`${src.file ?? ''}`, 'info') },
          ...DOCS.filter((d) => d !== st.doc).map((d) => ({ label: `Open ${SRC[d].short}`, run: () => set({ doc: d }) }))
        ]}
      />
      <div className="toolbar" data-spec-id="P4.1">
        <button className="btn" title={tooltip('reader.highlight')} onClick={() => run('reader.highlight')}>
          Highlight <span className="dot" style={{ background: '#F2A541' }} />
          <span className="dot" style={{ background: '#7FB8FF' }} />
          {!ctx.narrow && <span className="dot" style={{ background: '#5FD39A' }} />}
        </button>
        <button className="btn" title={tooltip('reader.note')} onClick={() => run('reader.note')}>Note</button>
        {!ctx.narrow && <button className="btn" onClick={() => useStore.getState().toast('Ink from the iPad appears here live (D1) · placeholder', 'info')}>Ink</button>}
        <button className="btn">Find</button>
        {!ctx.tiny && (
          <button className="btn" title={tooltip('send.ipad')} onClick={() => run('send.ipad')}>
            {ctx.narrow ? 'iPad' : 'Send to iPad'}
          </button>
        )}
        <button className={`btn${st.strip ? ' on' : ''}`} title="Pages · outline · your highlights (P4.3)" onClick={() => set({ strip: st.strip ? null : 'pages' })}>
          ☰
        </button>
        <span className="grow" />
        <div data-spec-id="P4.4" className="row-flex" style={{ gap: 6 }}>
          <Seg options={['Unread', 'Reading', 'Read', 'Key'] as const} value={st.status} onChange={(v) => set({ status: v })} />
          {!ctx.narrow && <span className="muted" style={{ fontSize: 11 }}>p.3 / 21</span>}
        </div>
      </div>
      <div className="pane-body" style={{ flexDirection: 'row' }}>
        {st.strip && <LeftStrip strip={st.strip} onStrip={(s) => set({ strip: s })} />}
        <div data-reader-scroll data-spec-id="P4.2" className="grow scroll" style={{ background: '#1A1E23', padding: 20, display: 'flex', justifyContent: 'center', alignItems: 'flex-start' }}>
          <div className="paper" style={{ width: '100%', maxWidth: 760, padding: '32px 42px', display: 'flex', flexDirection: 'column', gap: 11, position: 'relative', flexShrink: 0 }}>
            {ctx.reserve && !ctx.reserve.corner.endsWith('l') && ctx.reserve.corner !== 'strip' && <div className="reserve-float" style={{ width: Math.max(0, ctx.reserve.w - 60), height: ctx.reserve.h - 80 }} />}
            <div style={{ font: '600 20px/1.3 var(--serif)' }}>{src.t}</div>
            <div style={{ font: '13px var(--serif)', color: '#55524B' }}>{src.authors} · {src.venue}, {src.year}</div>
            <div style={{ font: '600 12px var(--serif)', marginTop: 8 }}>Abstract</div>
            <Lines n={4} w={[100, 98, 100, 85]} paper />
            {st.doc === 'aardvark' ? (
              <div
                className="hl"
                style={{ font: '14px/1.5 var(--serif)', padding: '2px 4px', borderRadius: 2, userSelect: 'text', ...(outline ? { outline: '2.5px solid #F2A541', boxShadow: '0 0 0 8px rgba(242,165,65,.22)' } : {}) }}
              >
                {AARD_QUOTE}
              </div>
            ) : (
              <div className="hl" style={{ height: 26, borderRadius: 2 }} />
            )}
            <Lines n={4} w={[100, 92, 100, 60]} paper />
            <div style={{ height: 170, background: '#E6E1D6', borderRadius: 3, display: 'flex', alignItems: 'center', justifyContent: 'center', font: '12px var(--serif)', color: '#8A857B', flexShrink: 0 }}>
              Figure 1 · {st.doc === 'aardvark' ? 'the Aardvark pipeline' : 'model schematic'}
            </div>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center', position: 'relative' }}>
              <div className="pl" style={{ flex: 1 }} />
              <span
                style={{ font: '600 12px var(--serif)', color: '#2B5DA8', background: '#DCE7F7', borderRadius: 3, padding: '0 4px', cursor: 'pointer' }}
                onMouseEnter={() => setHover(true)}
                title="Citation · hover to preview"
              >
                [45]
              </span>
              <div className="pl" style={{ width: '30%' }} />
              {hover && (
                <div className="overlay fadein" onMouseLeave={() => setHover(false)} style={{ position: 'absolute', left: '30%', top: 22, width: 340, padding: 12, display: 'flex', flexDirection: 'column', gap: 8, color: 'var(--text)', zIndex: 10 }}>
                  <span className="label">Reference [45]</span>
                  <span style={{ fontSize: 13, fontWeight: 600, lineHeight: 1.35 }}>Rasp 2024 · WeatherBench 2: a benchmark for data-driven global weather models</span>
                  <span style={{ fontSize: 11, color: 'var(--green)' }}>✓ In library</span>
                  <div className="row-flex">
                    <button className="btn" onClick={() => { set({ doc: 'wb2' }); setHover(false); useStore.getState().toast('Opened Rasp 2024 · trail: Lam 2023 › Rasp 2024', 'ok') }}>Open in new tab</button>
                    <button className="btn">Save</button>
                  </div>
                </div>
              )}
            </div>
            <Lines n={6} w={[100, 95, 100, 80, 100, 70]} paper />
            <Lines n={8} w={[100, 97, 100, 90, 100, 85, 60, 100]} paper />
            <Placeholder style={{ color: '#6A665E', borderColor: '#CFC9BC', background: 'transparent' }}>Phase 5: PDF.js renders the real paper here; highlights are saved as sidecar files, the PDF stays untouched.</Placeholder>
          </div>
        </div>
        {showSide && <SidePanel tab={st.tab} onTab={(t) => set({ tab: t })} refs={refs} />}
      </div>
    </>
  )
}

function LeftStrip({ strip, onStrip }: { strip: 'pages' | 'outline' | 'highlights'; onStrip: (s: 'pages' | 'outline' | 'highlights') => void }): ReactNode {
  return (
    <div data-spec-id="P4.3" style={{ width: 150, borderRight: '1px solid var(--line)', display: 'flex', flexDirection: 'column', flexShrink: 0 }}>
      <div className="seg" style={{ margin: 8, display: 'flex' }}>
        {(['pages', 'outline', 'highlights'] as const).map((s) => (
          <button key={s} className={s === strip ? 'on' : ''} style={{ flex: 1, padding: '4px 2px', fontSize: 10 }} onClick={() => onStrip(s)}>
            {s === 'highlights' ? 'Yours' : s[0].toUpperCase() + s.slice(1)}
          </button>
        ))}
      </div>
      <div className="scroll" style={{ padding: '0 10px 10px', display: 'flex', flexDirection: 'column', gap: 10 }}>
        {strip === 'pages' &&
          Array.from({ length: 6 }, (_, i) => (
            <div key={i} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, fontSize: 10 }} className="muted">
              <div className="paper" style={{ width: 90, height: 116, padding: 8, outline: i === 2 ? '2px solid var(--accent)' : undefined }}>
                <Lines n={7} paper gap={5} />
              </div>
              {i + 1}
            </div>
          ))}
        {strip === 'outline' && ['Abstract', '1 Introduction', '2 GraphCast', '2.1 Encoder', '2.2 Processor', '3 Results', '4 Discussion', 'References'].map((o) => <div key={o} className="list-row" style={{ fontSize: 12, padding: '4px 6px' }}>{o}</div>)}
        {strip === 'highlights' && ['p.1 · “trained on ERA5…”', 'p.3 · “0.25° resolution”', 'p.7 · “10-day forecasts in under a minute”'].map((h) => <div key={h} style={{ fontSize: 11, borderLeft: '3px solid var(--accent)', paddingLeft: 6, color: 'var(--text-2)' }}>{h}</div>)}
      </div>
    </div>
  )
}

function SidePanel({ tab, onTab, refs }: { tab: 'refs' | 'notes'; onTab: (t: 'refs' | 'notes') => void; refs: typeof GRAPHCAST_REFS }): ReactNode {
  const ctx = usePaneCtx()
  const notes = ['p.1 · Learns from raw observations, not an analysis.', 'Ink · “try thinned ERA5?” (iPad, 11:48)', 'Q: what resolution are the station forecasts?']
  return (
    <div style={{ width: ctx.narrow ? 220 : 280, borderLeft: '1px solid var(--line)', display: 'flex', flexDirection: 'column', overflow: 'hidden', flexShrink: 0 }}>
      <div style={{ display: 'flex', borderBottom: '1px solid var(--line)', flexShrink: 0 }}>
        <button className="btn ghost" data-spec-id="P4.5" style={{ flex: 1, borderRadius: 0, justifyContent: 'center', ...(tab === 'refs' ? { background: 'var(--line)', color: 'var(--text)' } : {}) }} onClick={() => onTab('refs')}>
          References · {refs.length}
        </button>
        <button className="btn ghost" data-spec-id="P4.6" style={{ flex: 1, borderRadius: 0, justifyContent: 'center', ...(tab === 'notes' ? { background: 'var(--line)', color: 'var(--text)' } : {}) }} onClick={() => onTab('notes')}>
          Notes · {notes.length}
        </button>
      </div>
      <div className="scroll">
        {tab === 'refs' &&
          (refs.length ? (
            refs.map((r) => (
              <div key={r.t} style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: '9px 12px', borderBottom: '1px solid var(--line-soft)', fontSize: 12 }}>
                <span>{r.t}</span>
                {r.inlib ? (
                  <span style={{ fontSize: 11, color: 'var(--green)' }}>✓ In library</span>
                ) : (
                  <div className="row-flex">
                    <button className="btn sm" onClick={() => useStore.getState().toast(`Opened ${r.t.split(' · ')[0]} · opened from this paper`, 'ok')}>Open</button>
                    <button className="btn sm" onClick={() => useStore.getState().toast('Saved to library', 'ok')}>Save</button>
                  </div>
                )}
              </div>
            ))
          ) : (
            <div style={{ padding: 14, fontSize: 12, display: 'flex', flexDirection: 'column', gap: 8 }} className="muted">
              No references found for this PDF.
              <span style={{ fontSize: 11 }}>Nature-style papers list references without a heading (known case, docs/02 P4). Report it from the developer panel to see the flow.</span>
            </div>
          ))}
        {tab === 'notes' && (
          <>
            {notes.map((n, i) => (
              <div key={n} style={{ padding: '10px 12px', borderBottom: '1px solid var(--line-soft)', fontSize: 12, lineHeight: 1.5, ...(i === 1 ? { borderLeft: '3px solid var(--green)' } : {}) }}>
                {n}
              </div>
            ))}
            <div style={{ padding: 10 }}>
              <button className="btn" style={{ width: '100%', justifyContent: 'center' }} onClick={() => run('note.onItem')}>+ Note on selection</button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
