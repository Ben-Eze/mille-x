// P10 · Outputs: list (P10.1), new (P10.2), preview + Present (P10.3), build/copy (P10.4).
import type { CSSProperties, ReactNode } from 'react'
import { PaneHeader, usePaneCtx } from '../PaneFrame'
import { useStore } from '@/state/store'
import { Menu } from '@/components/ui'
import { OUTPUTS, SLIDES, l96Png, type Slide } from '@/mock/world'

export function Outputs(): ReactNode {
  const st = useStore((s) => s.panes.outputs)
  const set = (patch: Partial<typeof st>): void => useStore.getState().setPane('outputs', patch)
  const ctx = usePaneCtx()
  const toast = useStore.getState().toast
  const out = OUTPUTS.find((o) => o.id === st.sel) ?? OUTPUTS[0]
  return (
    <>
      <PaneHeader
        title="Outputs"
        chip={`${OUTPUTS.length} outputs`}
        research={false}
        spec="P10"
        actions={
          <Menu
            align="right"
            width={220}
            trigger={(open) => (
              <button className="btn pri" data-spec-id="P10.2" onClick={open}>
                + New ▾
              </button>
            )}
          >
            {(close) =>
              ['From thread…', 'From note…', 'Blank web page', 'Blank LaTeX'].map((m) => (
                <div key={m} className="menu-item" onClick={() => { toast(`${m.replace('…', '')}: outline with one section per thread step + references (Phase 10)`, 'info'); close() }}>
                  {m}
                </div>
              ))
            }
          </Menu>
        }
      />
      <div className="pane-body" style={{ flexDirection: ctx.narrow ? 'column' : 'row' }}>
        <div data-spec-id="P10.1" style={{ width: ctx.narrow ? 'auto' : 270, maxHeight: ctx.narrow ? 170 : undefined, borderRight: ctx.narrow ? 0 : '1px solid var(--line)', borderBottom: ctx.narrow ? '1px solid var(--line)' : 0, overflow: 'auto', flexShrink: 0 }}>
          {OUTPUTS.map((o) => (
            <div key={o.id} className="list-row" style={{ borderRadius: 0, borderBottom: '1px solid var(--line-soft)', padding: '10px 12px', ...(o.id === st.sel ? { background: '#1E2630' } : {}) }} onClick={() => set({ sel: o.id })}>
              <span className="tag" style={{ color: o.c }}>{o.tag}</span>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 }}>
                <span>{o.t}</span>
                <span className="muted" style={{ fontSize: 11, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{o.s}</span>
              </div>
            </div>
          ))}
        </div>
        <div data-spec-id="P10.3" className="grow" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10, minHeight: 0 }}>
          <div className="row-flex" style={{ flexWrap: 'wrap' }}>
            <span className="chip">{out.kind === 'Web' ? 'localhost:4321/ml-weather-sparse' : out.t}</span>
            <span className="grow" />
            {out.kind === 'Web' && <button className="btn pri" onClick={() => useStore.setState({ presenting: 0 })}>Present</button>}
            <button className="btn" data-spec-id="P10.4" onClick={() => toast('Build PDF (printToPDF) · placeholder', 'info')}>Build PDF</button>
            {!ctx.tiny && <button className="btn" onClick={() => toast('Copy to portfolio repo · placeholder', 'info')}>Copy to portfolio</button>}
            {!ctx.narrow && <button className="btn" onClick={() => toast('Open folder · outputs\\', 'info')}>Open folder</button>}
          </div>
          {out.kind === 'Web' ? (
            <div className="scroll" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {SLIDES.map((s, i) => (
                <div key={i} style={{ aspectRatio: '16 / 9', flexShrink: 0, display: 'flex', cursor: 'pointer' }} onClick={() => useStore.setState({ presenting: i })}>
                  <SlideView s={s} scale={Math.min(0.55, (ctx.width - (ctx.narrow ? 40 : 320)) / 1700)} />
                </div>
              ))}
            </div>
          ) : (
            <div style={{ flex: 1, border: '1px dashed var(--line)', borderRadius: 8, display: 'flex', alignItems: 'center', justifyContent: 'center' }} className="muted">
              Preview of {out.t} · placeholder
            </div>
          )}
        </div>
      </div>
    </>
  )
}

export function SlideView({ s, scale }: { s: Slide; scale: number }): ReactNode {
  const sz = (v: number): number => Math.max(5, Math.round(v * scale))
  const st = s as Slide & { sub?: string; img?: boolean; refs?: string; refList?: readonly string[]; big?: boolean; bullets?: readonly string[] }
  const wrap: CSSProperties = { flex: 1, background: '#F7F5F0', borderRadius: sz(14), padding: `${sz(56)}px ${sz(70)}px`, display: 'flex', flexDirection: 'column', gap: sz(18), justifyContent: st.big ? 'center' : undefined, color: '#1B1B1B', overflow: 'hidden' }
  return (
    <div style={wrap}>
      <span style={{ font: `600 ${sz(15)}px var(--font)`, color: '#8A6A2E', letterSpacing: '.08em' }}>{st.kicker}</span>
      <span style={{ font: `700 ${sz(st.big ? 56 : 40)}px/1.15 var(--font)` }}>{st.title}</span>
      {st.sub && <span style={{ font: `400 ${sz(22)}px/1.45 var(--font)`, color: '#4A4A4A' }}>{st.sub}</span>}
      <div style={{ display: 'flex', gap: sz(36), flex: 1, minHeight: 0 }}>
        {st.bullets && (
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: sz(14), font: `400 ${sz(23)}px/1.45 var(--font)` }}>
            {st.bullets.map((b) => (
              <div key={b} style={{ display: 'flex', gap: sz(12) }}>
                <span style={{ color: '#C7832E' }}>●</span>
                <span>{b}</span>
              </div>
            ))}
          </div>
        )}
        {st.img && (
          <div style={{ flex: 1.9, display: 'flex', alignItems: 'center' }}>
            <img src={l96Png} style={{ width: '100%', borderRadius: sz(10) }} />
          </div>
        )}
        {st.refList && (
          <div style={{ flex: 1.3, display: 'flex', flexDirection: 'column', gap: sz(10), font: `400 ${sz(14)}px/1.35 var(--font)`, color: '#3A3833', borderLeft: '2px solid #DDD7CA', paddingLeft: sz(24) }}>
            <span style={{ font: `600 ${sz(12)}px var(--font)`, color: '#8A6A2E', letterSpacing: '.08em' }}>REFERENCES</span>
            {st.refList.map((r) => (
              <span key={r}>{r}</span>
            ))}
          </div>
        )}
      </div>
      {st.refs && <div style={{ borderTop: '1px solid #DDD7CA', paddingTop: sz(12), font: `400 ${sz(14)}px/1.5 var(--font)`, color: '#6A665E' }}>{st.refs}</div>}
    </div>
  )
}
