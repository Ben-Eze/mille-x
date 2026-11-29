// Small live previews of panes for the side columns (D3). Phase 1: simplified renderings of the mock state.
import type { ReactNode } from 'react'
import type { PaneType } from './registry'
import { useStore } from '@/state/store'
import { CODE_FILES, LIB_ROWS, NOTES, OUTPUTS, SRC } from '@/mock/world'
import { BROWSER_GROUPS } from './browser/data'
import { Lines } from '@/components/ui'

export function paneSubtitle(t: PaneType): string {
  const p = useStore.getState().panes
  switch (t) {
    case 'reader': return SRC[p.reader.doc]?.short.split(' · ')[0] ?? ''
    case 'browser': return BROWSER_GROUPS[p.browser.group]?.tabs[p.browser.tab]?.site ?? ''
    case 'notes': return NOTES.find((n) => n.id === p.notes.note)?.title ?? ''
    case 'code': return p.code.file
    case 'claude': return p.claude.tab === 'code' ? 'Claude Code' : 'claude.ai'
    case 'library': return `${LIB_ROWS.filter((r) => r.usedIn.includes('PhD thesis')).length} items`
    case 'bib': return '7 entries'
    case 'outputs': return OUTPUTS.find((o) => o.id === p.outputs.sel)?.t ?? ''
    case 'write': return 'lab-report'
    case 'map': return p.map.zoom
  }
}

export function MiniBody({ type }: { type: PaneType }): ReactNode {
  const p = useStore((s) => s.panes)
  switch (type) {
    case 'reader': {
      const src = SRC[p.reader.doc]
      return (
        <div className="paper" style={{ position: 'absolute', inset: 8, padding: 10, display: 'flex', flexDirection: 'column', gap: 6, overflow: 'hidden' }}>
          <div style={{ font: '600 11px/1.3 var(--serif)' }}>{src?.t}</div>
          <Lines n={3} paper gap={5} />
          <div className="hlb" style={{ height: 8, flexShrink: 0 }} />
          <Lines n={3} w={[100, 70, 90]} paper gap={5} />
          <div style={{ height: 46, background: '#E6E1D6', flexShrink: 0 }} />
          <Lines n={6} paper gap={5} />
        </div>
      )
    }
    case 'browser': {
      const tab = BROWSER_GROUPS[p.browser.group]?.tabs[p.browser.tab]
      return (
        <div style={{ padding: 8, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <span className="chip" style={{ fontSize: 10 }}>{tab?.url}</span>
          {tab?.kind === 'youtube' ? (
            <div style={{ height: 90, background: '#232931', borderRadius: 6, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--muted)' }}>▶</div>
          ) : (
            <div style={{ height: 14, width: '80%', background: 'var(--line)', borderRadius: 3 }} />
          )}
          <Lines n={6} w={[100, 60, 90, 80]} gap={6} />
        </div>
      )
    }
    case 'claude':
      return p.claude.tab === 'code' ? (
        <div className="mono" style={{ background: '#0B0D10', position: 'absolute', inset: 0, padding: 8, fontSize: 9.5, lineHeight: '14px', color: 'var(--text-2)', whiteSpace: 'pre-wrap' }}>
          {'D:\\mille-x\\…\\l96-sparse> claude\n\n'}
          <span className="muted">Claude Code · your Claude plan</span>
          {'\n\n> Read CONTEXT.md. Add a plot…\n'}
          <span style={{ color: 'var(--accent)' }}>●</span>
          {' Edit plot.py\n\n> _'}
        </div>
      ) : (
        <div style={{ position: 'absolute', inset: 0, background: '#1F1E1D', padding: 8, display: 'flex', flexDirection: 'column', gap: 6, justifyContent: 'flex-end' }}>
          <div style={{ alignSelf: 'flex-end', background: '#393937', borderRadius: 8, height: 22, width: '70%' }} />
          <Lines n={4} w={[100, 95, 90, 60]} gap={5} />
          <div style={{ background: '#30302E', borderRadius: 8, height: 22 }} />
        </div>
      )
    case 'map':
      return (
        <div style={{ position: 'absolute', inset: 0, background: 'var(--bg-canvas)' }}>
          <svg width="100%" height="100%" viewBox="0 0 220 200" preserveAspectRatio="xMidYMid slice">
            <line x1="50" y1="30" x2="60" y2="120" stroke="#F2A541" strokeWidth="1.5" />
            <line x1="60" y1="120" x2="160" y2="40" stroke="#F2A541" strokeWidth="1.5" />
            <line x1="160" y1="40" x2="170" y2="130" stroke="#3A424D" />
            <line x1="50" y1="30" x2="120" y2="80" stroke="#3A424D" />
            {[[50, 30, '#F2A541'], [60, 120, '#5FD39A'], [160, 40, '#F2A541'], [120, 80, '#5FD39A'], [170, 130, '#F2A541'], [130, 170, '#7FB8FF'], [30, 170, '#7D8794']].map(([x, y, c], i) => (
              <g key={i}>
                <rect x={(x as number) - 22} y={(y as number) - 7} width="44" height="14" rx="4" fill="#1C2128" stroke={i < 3 ? '#F2A541' : '#2A3038'} />
                <circle cx={(x as number) - 15} cy={y as number} r="2.5" fill={c as string} />
              </g>
            ))}
          </svg>
        </div>
      )
    case 'code':
      return (
        <div className="mono" style={{ padding: 8, fontSize: 9.5, lineHeight: '14px', color: 'var(--muted)', whiteSpace: 'pre', overflow: 'hidden' }}>
          {CODE_FILES[p.code.file]?.split('\n').slice(17, 34).join('\n')}
        </div>
      )
    case 'notes': {
      const n = NOTES.find((x) => x.id === p.notes.note)
      return (
        <div style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ fontSize: 12, fontWeight: 600 }}>{n?.title}</div>
          <Lines n={3} w={[100, 80, 95]} gap={6} />
          <div style={{ border: '1px solid #2F4C70', background: '#151D27', borderRadius: 6, height: 30 }} />
          <Lines n={3} w={[60, 90, 70]} gap={6} />
        </div>
      )
    }
    case 'library':
      return (
        <div style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 7 }}>
          {LIB_ROWS.slice(0, 8).map((r) => (
            <div key={r.id} className="row-flex" style={{ gap: 6, fontSize: 10, color: 'var(--text-2)', whiteSpace: 'nowrap', overflow: 'hidden' }}>
              <span className="dot" style={{ width: 6, height: 6, background: { key: '#F2A541', read: '#5FD39A', unread: '#7D8794', reading: '#7FB8FF' }[r.s] }} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.t}</span>
            </div>
          ))}
        </div>
      )
    case 'bib':
      return (
        <div style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 7 }} className="mono">
          {['lam2023graphcast', 'allen2025aardvark', 'rasp2024weatherbench', 'lu2017reservoir', 'pathak2018model', 'bi2023pangu'].map((k) => (
            <span key={k} style={{ fontSize: 10, color: 'var(--accent)' }}>{k}</span>
          ))}
        </div>
      )
    case 'outputs':
      return (
        <div style={{ position: 'absolute', inset: 8, background: '#F7F5F0', borderRadius: 6, padding: 10, color: '#1B1B1B', display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span style={{ font: '600 8px var(--font)', color: '#8A6A2E', letterSpacing: '.08em' }}>LAB MEETING · 1 DEC</span>
          <span style={{ font: '700 13px/1.2 var(--font)' }}>Can ML weather models work where stations are sparse?</span>
        </div>
      )
    case 'write':
      return (
        <div style={{ position: 'absolute', inset: 0, display: 'flex' }}>
          <div className="mono" style={{ flex: 1, background: '#0F1216', padding: 8, fontSize: 9, lineHeight: '13px', color: '#82AAFF', whiteSpace: 'pre', overflow: 'hidden' }}>{'\\section{Related work}\n\nGlobal ML emulators\n~\\cite{lam2023graphcast}'}</div>
          <div style={{ width: '40%', background: '#2A2F36', padding: 6 }}>
            <div style={{ background: '#fff', height: '100%', borderRadius: 2 }} />
          </div>
        </div>
      )
  }
}
