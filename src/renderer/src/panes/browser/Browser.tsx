// P3 · Browser: tab groups (TG), address bar, mille-X bar (P3.3), opened-from row, page mocks, YouTube video mode (P3.5).
// Phase 5 replaces the page mocks with a real WebContentsView in the persistent partition.
import { useState, type ReactNode } from 'react'
import { PaneHeader, Placeholder, usePaneCtx } from '../PaneFrame'
import { useStore } from '@/state/store'
import { run, tooltip } from '@/commands/registry'
import { Menu, Seg } from '@/components/ui'
import { BLOG, SRC, YT } from '@/mock/world'
import { BROWSER_GROUPS, SEARCH_RESULTS, type Tab } from './data'

export function Browser(): ReactNode {
  const st = useStore((s) => s.panes.browser)
  const set = (patch: Partial<typeof st>): void => useStore.getState().setPane('browser', patch)
  const ctx = usePaneCtx()
  const group = BROWSER_GROUPS[st.group]
  const tab = group.tabs[st.tab] ?? group.tabs[0]
  const saved = st.saved.includes(`${st.group}:${st.tab}`) || tab.status.tone === 'ok'
  const [fromCleared, setFromCleared] = useState<string[]>([])
  const from = fromCleared.includes(tab.url) ? null : tab.from
  const maxTabs = ctx.width < 700 ? 3 : 6
  const visible = group.tabs.slice(0, maxTabs)
  const folded = group.tabs.length - visible.length

  return (
    <>
      <PaneHeader title="Browser" chip={tab.site} research={!ctx.narrow} spec="P3" />
      <div className="toolbar" data-spec-id="TG.1" style={{ background: 'var(--bg-canvas)', borderBottom: '1px solid var(--line-soft)' }}>
        {BROWSER_GROUPS.map((g, i) => (
          <button key={g.name} className={`btn${i === st.group ? ' on' : ''}`} style={i === st.group ? undefined : { color: 'var(--text-2)' }} onClick={() => set({ group: i, tab: 0 })} title={`Tab group · ${tooltip('group.next')}`}>
            <span className="dot" style={{ background: g.c }} />
            {g.name} · {g.tabs.length}
          </button>
        ))}
        <button className="btn ghost">+ Group</button>
        <span className="grow" />
        {!ctx.narrow && <span className="muted" style={{ fontSize: 11 }}>Group by</span>}
        <Menu
          align="right"
          width={160}
          trigger={(open) => (
            <button className="btn" data-spec-id="TG.3" onClick={open}>
              {st.groupBy} ▾
            </button>
          )}
        >
          {(close) =>
            (['Trail', 'Type', 'Site', 'Manual'] as const).map((g) => (
              <div key={g} className={`menu-item${g === st.groupBy ? ' sel' : ''}`} onClick={() => { set({ groupBy: g }); close() }}>
                {g}
              </div>
            ))
          }
        </Menu>
        <button className={`btn${st.tree ? ' on' : ''}`} data-spec-id="TG.4" onClick={() => run('group.tree')}>
          Tree
        </button>
      </div>
      <div data-spec-id="TG.2" style={{ display: 'flex', gap: 3, padding: '5px 8px 0', background: 'var(--bg-canvas)', flexShrink: 0, overflow: 'hidden' }}>
        {visible.map((t, i) => (
          <div
            key={t.url}
            onClick={() => set({ tab: i })}
            style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12, padding: '6px 10px', borderRadius: '8px 8px 0 0', flex: '0 1 220px', minWidth: 80, whiteSpace: 'nowrap', overflow: 'hidden', cursor: 'pointer', ...(i === st.tab ? { background: 'var(--bg-pane)', color: 'var(--text)' } : { color: 'var(--muted)' }) }}
            title={`${t.t}${t.from ? ` · opened from ${t.from}` : ''}`}
          >
            <span className="dot" style={{ background: t.kind === 'youtube' ? '#FF5C5C' : t.status.tone === 'ok' ? '#5FD39A' : '#7D8794' }} />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.t}</span>
          </div>
        ))}
        {folded > 0 && <div className="muted" style={{ padding: '6px 10px', fontSize: 12 }} title="Older tabs fold into +N (TG rules)">+{folded}</div>}
        <div className="muted" style={{ padding: '6px 10px', cursor: 'pointer' }} title={tooltip('tab.new')} onClick={() => run('tab.new')}>
          +
        </div>
      </div>
      <div className="toolbar" data-spec-id="P3.2">
        <button className="btn icon">←</button>
        <button className="btn icon">→</button>
        <button className="btn icon">↻</button>
        <div className="grow" style={{ background: 'var(--bg)', border: '1px solid var(--line)', borderRadius: 7, padding: '5px 10px', fontSize: 12.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{tab.url}</div>
        <div className="row-flex" data-spec-id="P3.3" style={{ gap: 6, paddingLeft: 8, borderLeft: '1px solid var(--line)' }}>
          {!ctx.tiny && (
            <span className="chip" style={{ color: saved ? 'var(--green)' : 'var(--accent)', borderColor: saved ? '#24533A' : '#5A4520' }}>
              ● {saved && tab.status.tone !== 'ok' ? 'In library' : tab.status.text}
            </span>
          )}
          <button className="btn pri" title={tooltip('item.save')} onClick={() => run('item.save')}>
            {saved ? '✓ Saved' : 'Save'}
          </button>
          <button className="btn" title={tooltip('clip')} onClick={() => run('clip')}>
            {tab.kind === 'youtube' ? 'Clip moment' : ctx.narrow ? 'Clip' : 'Clip selection'}
          </button>
          {!ctx.narrow && <button className="btn">Highlight</button>}
        </div>
      </div>
      {from && (
        <div className="row-flex muted" style={{ padding: '5px 12px', borderBottom: '1px solid var(--line)', fontSize: 11, flexShrink: 0 }}>
          Opened from:
          <span className="chip" style={{ color: 'var(--text)', cursor: 'pointer' }} onClick={() => setFromCleared([...fromCleared, tab.url])} title="Clear for a fresh trail">
            {from} ×
          </span>
          {!ctx.narrow && 'New tabs from this page inherit it.'}
        </div>
      )}
      <div className="pane-body" style={{ flexDirection: 'row' }}>
        {st.tree && <TabTree />}
        <div className="grow" style={{ position: 'relative', overflow: 'auto', background: tab.kind === 'youtube' ? '#0F0F0F' : '#FFFFFF' }}>
          <Page tab={tab} />
        </div>
      </div>
      <DownloadCatch />
    </>
  )
}

function TabTree(): ReactNode {
  return (
    <div data-spec-id="TG.4" style={{ width: 230, borderRight: '1px solid var(--line)', padding: 10, fontSize: 12, overflow: 'auto', flexShrink: 0 }}>
      <div className="label" style={{ marginBottom: 8 }}>Opened-from tree</div>
      {[
        ['Lam 2023 · GraphCast (PDF)', 0],
        ['arXiv · GraphCast', 1],
        ['DeepMind blog · GraphCast', 2],
        ['CMCC lecture · Remi Lam', 2],
        ['google-deepmind/graphcast', 1],
        ['Rasp 2024 · WeatherBench 2', 1],
        ['arXiv · Aardvark Weather', 2],
        ['Scholar · end-to-end weather', 3],
        ['Claude chat · toy test', 0],
        ['Lorenz 96 model · Wikipedia', 1]
      ].map(([t, d], i) => (
        <div key={i} className="list-row" style={{ paddingLeft: 6 + (d as number) * 14, fontSize: 12, padding: '4px 6px 4px ' + (6 + (d as number) * 14) + 'px' }}>
          {(d as number) > 0 && <span className="muted">└</span>}
          {t}
        </div>
      ))}
    </div>
  )
}

function DownloadCatch(): ReactNode {
  const [show, setShow] = useState(false)
  if (!show)
    return (
      <div style={{ position: 'absolute', right: 12, bottom: 10, zIndex: 3 }}>
        <button className="btn sm ghost" onClick={() => setShow(true)} title="Simulate a PDF download (P3.4)">
          simulate download ↓
        </button>
      </div>
    )
  return (
    <div data-spec-id="P3.4" className="fadein" style={{ position: 'absolute', left: 12, right: 12, bottom: 12, zIndex: 3, display: 'flex', alignItems: 'center', gap: 10, background: 'var(--bg-raised)', border: '1px solid var(--line-strong)', borderRadius: 10, padding: '9px 12px', fontSize: 13, boxShadow: '0 10px 30px rgba(0,0,0,.4)' }}>
      <span className="tag" style={{ color: '#E58B6B' }}>PDF</span>
      <span className="grow">hersbach2020era5.pdf downloaded · ERA5 global reanalysis (DOI detected)</span>
      <button className="btn" onClick={() => { setShow(false); useStore.getState().toast('Added from Downloads · file stays in Downloads', 'ok') }}>Add from Downloads</button>
      <button className="btn pri" onClick={() => { setShow(false); useStore.getState().toast('Moved to …\\papers\\hersbach2020era5.pdf and added', 'ok') }}>Move to papers &amp; add</button>
      <button className="btn icon ghost" onClick={() => setShow(false)}>×</button>
    </div>
  )
}

const grey = { background: '#E3E5E8' }
const GreyLines = ({ n, w }: { n: number; w?: number[] }): ReactNode => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
    {Array.from({ length: n }, (_, i) => (
      <div key={i} className="pl" style={{ ...grey, width: `${(w && w[i % w.length]) || 100}%` }} />
    ))}
  </div>
)

function Page({ tab }: { tab: Tab }): ReactNode {
  const ctx = usePaneCtx()
  if (tab.kind === 'arxiv') {
    const s = SRC[tab.src ?? 'graphcast']
    return (
      <div style={{ padding: '30px 44px', color: '#222', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ font: '600 12px var(--font)', color: '#B31B1B' }}>arXiv:{s.arxiv} · {s.cat}</div>
        <div style={{ font: '700 26px/1.25 var(--serif)', color: '#111' }}>{s.t}</div>
        <div style={{ font: '14px var(--font)', color: '#2B5DA8' }}>{s.authors}</div>
        <div style={{ display: 'flex', gap: 30, marginTop: 8 }}>
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 11 }}>
            <div style={{ font: '600 14px var(--font)' }}>Abstract</div>
            <GreyLines n={7} w={[100, 97, 100, 94, 100, 98, 55]} />
          </div>
          {!ctx.narrow && (
            <div style={{ width: 180, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ background: '#B31B1B', color: '#fff', font: '600 13px var(--font)', padding: 8, borderRadius: 4, textAlign: 'center' }}>View PDF</div>
              <div style={{ font: '12px var(--font)', color: '#555' }}>HTML (experimental)</div>
              <div style={{ font: '12px var(--font)', color: '#555' }}>TeX source</div>
            </div>
          )}
        </div>
        <Placeholder style={{ color: '#666', borderColor: '#ccc', background: '#fafafa' }}>Phase 5: a real Chromium view (persistent sign-ins) replaces this mock page.</Placeholder>
      </div>
    )
  }
  if (tab.kind === 'blog')
    return (
      <div style={{ padding: '28px 56px', color: '#222', display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 900 }}>
        <div style={{ font: '600 12px var(--font)', color: '#666' }}>{BLOG.site} · {BLOG.date}</div>
        <div style={{ font: '700 28px/1.25 var(--font)', color: '#111' }}>{BLOG.title}</div>
        <div style={{ font: '13px var(--font)', color: '#666' }}>{BLOG.by}</div>
        <div style={{ height: 180, borderRadius: 10, background: 'linear-gradient(135deg,#3B2D8F,#1E6091 50%,#2A9D8F)', flexShrink: 0 }} />
        <GreyLines n={3} w={[100, 96, 90]} />
        <div style={{ background: 'rgba(127,184,255,.35)', padding: '3px 5px', borderRadius: 2, font: '15px/1.5 var(--font)', userSelect: 'text' }}>{BLOG.quote}</div>
        <GreyLines n={5} w={[100, 88, 100, 70, 94]} />
      </div>
    )
  if (tab.kind === 'youtube') return <VideoMode />
  if (tab.kind === 'github')
    return (
      <div style={{ padding: '22px 36px', color: '#1F2328', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ font: '600 20px var(--font)' }}>
          <span style={{ color: '#0969DA' }}>google-deepmind</span> / <b>graphcast</b>
        </div>
        <div style={{ font: '13px var(--font)', color: '#59636E' }}>GraphCast and GenCast: weather forecasting models</div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn pri" onClick={() => useStore.getState().toast('Clone into D:\\mille-x\\phd-thesis\\graphcast · placeholder', 'info')}>Clone to code folder</button>
          <button className="btn" onClick={() => useStore.getState().openPane('code')}>Browse in Code pane</button>
        </div>
        <div style={{ border: '1px solid #D1D9E0', borderRadius: 8 }}>
          {['/graphcast', '/docs', 'README.md', 'setup.py', 'graphcast_demo.ipynb'].map((f) => (
            <div key={f} style={{ padding: '8px 14px', borderBottom: '1px solid #D1D9E0', font: '13px var(--font)', display: 'flex', gap: 10 }}>
              <span>{f[0] === '/' ? '📁' : '📄'}</span>
              {f.replace('/', '')}
            </div>
          ))}
        </div>
        <div style={{ font: '600 15px var(--font)' }}>README.md</div>
        <GreyLines n={4} w={[100, 90, 80, 60]} />
      </div>
    )
  if (tab.kind === 'search')
    return (
      <div style={{ padding: '24px 40px', color: '#222', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ font: '600 18px var(--font)' }}>Search results for “end-to-end data-driven weather”</div>
        {SEARCH_RESULTS.map((r) => (
          <div key={r.t} style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: 12, border: `1px solid ${r.hot ? '#F2A541' : '#E3E5E8'}`, borderRadius: 8 }}>
            <span style={{ font: '600 15px var(--font)', color: '#1A0DAB' }}>{r.t}</span>
            <span style={{ font: '12px var(--font)', color: '#006621' }}>{r.u}</span>
            <span style={{ font: '13px var(--font)', color: '#555' }}>{r.d}</span>
          </div>
        ))}
      </div>
    )
  return (
    <div style={{ padding: '28px 48px', color: '#222', display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ font: '700 26px var(--font)' }}>{tab.t}</div>
      <div style={{ font: '13px var(--font)', color: '#666' }}>{tab.url}</div>
      <GreyLines n={10} w={[100, 92, 97, 85, 100, 70]} />
    </div>
  )
}

function VideoMode(): ReactNode {
  const ctx = usePaneCtx()
  const [t, setT] = useState(1122)
  const [speed, setSpeed] = useState('1×')
  const [marks, setMarks] = useState([42])
  const dur = 2700
  const fmt = (s: number): string => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
  const lines = Array.from({ length: 14 }, (_, i) => 1020 + i * 17)
  const cur = lines.findLastIndex((x) => x <= t)
  return (
    <div data-spec-id="P3.5" style={{ display: 'flex', height: '100%', color: '#F1F1F1' }}>
      <div style={{ flex: 1, padding: '18px 22px', display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
        <div style={{ aspectRatio: '16/9', maxHeight: 420, background: '#1B1B1B', borderRadius: 12, position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ width: 64, height: 46, borderRadius: 12, background: '#FF0000', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20 }}>▶</div>
          <div
            style={{ position: 'absolute', left: 16, right: 16, bottom: 14, height: 5, background: '#444', borderRadius: 3, cursor: 'pointer' }}
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect()
              setT(Math.round(((e.clientX - r.left) / r.width) * dur))
            }}
          >
            <div style={{ width: `${(t / dur) * 100}%`, height: '100%', background: '#FF0000', borderRadius: 3 }} />
            {marks.map((m) => (
              <div key={m} title="Clip / note mark" style={{ position: 'absolute', left: `${m}%`, top: -5, width: 4, height: 15, background: '#F2A541', borderRadius: 2 }} />
            ))}
          </div>
          <span style={{ position: 'absolute', left: 16, bottom: 26, font: '12px var(--font)', color: '#ddd' }}>{fmt(t)} / {fmt(dur)}</span>
        </div>
        <div className="row-flex" style={{ flexWrap: 'wrap' }}>
          <button
            className="btn pri"
            onClick={() => {
              setMarks([...marks, (t / dur) * 100])
              useStore.getState().addClip({ tag: 'VIDEO', text: `${fmt(t)} · ${YT.title.slice(0, 30)}…`, src: `CMCC lecture · ${YT.url}&t=${t}s`, srcPane: 'browser', srcNode: 'yt' })
            }}
          >
            Clip moment
          </button>
          <button className="btn" onClick={() => useStore.getState().toast(`Note anchored at ${fmt(t)} · clicking it seeks the video`, 'ok')}>
            Note at time <span className="k">N</span>
          </button>
          <span className="keys muted" style={{ fontSize: 11 }}>
            <span className="k">J</span>
            <span className="k">K</span>
            <span className="k">L</span> back / pause / forward
          </span>
          <Seg options={['0.75×', '1×', '1.25×', '1.5×', '2×'] as const} value={speed as '1×'} onChange={setSpeed} />
        </div>
        <div style={{ font: '700 18px var(--font)' }}>{YT.title}</div>
        <div style={{ font: '13px var(--font)', color: '#AAA' }}>{YT.channel}</div>
        <div style={{ font: '12px var(--font)', color: '#AAA' }}>Cite as: CMCC Lectures (2024) “GraphCast…”, YouTube, youtu.be/lZlm1YSdQ9E</div>
      </div>
      {!ctx.narrow && (
        <div style={{ width: 300, borderLeft: '1px solid #272727', padding: 14, display: 'flex', flexDirection: 'column', gap: 8, background: '#121212', overflow: 'auto' }}>
          <div style={{ font: '600 13px var(--font)' }}>
            Transcript <span style={{ fontWeight: 400, color: '#AAA' }}>· follows playback</span>
          </div>
          {lines.map((x, i) => (
            <div key={x} onClick={() => setT(x)} style={{ display: 'flex', gap: 10, alignItems: 'center', cursor: 'pointer', padding: 4, borderRadius: 6, ...(i === cur ? { background: '#2A2A2A' } : {}) }}>
              <span className="mono" style={{ fontSize: 12, color: '#3EA6FF' }}>{fmt(x)}</span>
              <div style={{ height: 7, flex: 1, borderRadius: 3, background: i === cur ? '#777' : '#333' }} />
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

