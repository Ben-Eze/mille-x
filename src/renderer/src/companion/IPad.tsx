// D1 · the iPad app. First: read and annotate with the Pencil; then the phone's set with more room
// (board, calendar, notes, library, Claude). docs/05-companion.md says why. Sidebar: Read · Board · Calendar · Notes ·
// Library · Claude.
import { useEffect, useState, type ReactNode } from 'react'
import { headers, sync, useCmp } from './state'
import { useTrack } from './track'
import { Unpaired } from './Phone'
import { RI, Reader } from './reader'
import { Board } from './board'
import { Notes } from './notes'
import { Library } from './library'
import { Claude } from './claude'
import { Calendar } from './calendar'
import { CaptureSheet } from './capture'
import { DeviceMenu } from './menu'
import { Empty, I, paneMeta, SyncDot, type CIcon } from './ui'

type Section = 'read' | 'board' | 'calendar' | 'notes' | 'library' | 'claude'
const SECTIONS: [Section, string, CIcon][] = [
  ['read', 'Read', 'read'],
  ['board', 'Board', 'board'],
  ['calendar', 'Calendar', 'calendar'],
  ['notes', 'Notes', 'notes'],
  ['library', 'Library', 'library'],
  ['claude', 'Claude', 'claude']
]

export function IPad(): ReactNode {
  const { remote, follow, set, paired, toast } = useCmp()
  const [section, setSection] = useState<Section>(() => (['board', 'calendar'].includes(new URLSearchParams(location.search).get('section') ?? '') ? (new URLSearchParams(location.search).get('section') as Section) : (localStorage.getItem('millex.section') as Section | null)) ?? 'read')
  const [doc, setDoc] = useState<{ id: string } | null>(() => {
    const id = localStorage.getItem('millex.doc')
    return id ? { id } : null
  })
  // With a paper open the sidebar starts closed (it slides over the paper when opened)
  const [side, setSide] = useState(() => !(localStorage.getItem('millex.doc') && (localStorage.getItem('millex.section') ?? 'read') === 'read'))
  const [menu, setMenu] = useState(false)
  const [adding, setAdding] = useState(false)
  // P2.6 · Add iPad note: new paper (blank, lined, squared) made on the laptop, in the Library, opened here to write on
  const [paper, setPaper] = useState(false)
  const newPaper = async (style: 'blank' | 'lined' | 'grid'): Promise<void> => {
    setPaper(false)
    try {
      const r = await fetch('/api/blank', { method: 'POST', headers: { ...headers(), 'Content-Type': 'application/json' }, body: JSON.stringify({ style }) })
      const b = (await r.json()) as { id?: string; error?: string }
      if (!b.id) throw new Error(b.error ?? String(r.status))
      void sync()
      read(b.id)
      set({ follow: false })
    } catch {
      useCmp.getState().say('Can’t reach the laptop: a new note needs it on')
    }
  }
  const go = (s: Section): void => {
    setSection(s)
    localStorage.setItem('millex.section', s)
  }
  const read = (id: string): void => {
    setDoc({ id })
    localStorage.setItem('millex.doc', id)
    go('read')
    setSide(false)
  }
  // D1.5 Follow laptop: what the laptop's Reader opens, opens here
  const current = remote?.current
  useEffect(() => {
    if (follow && current && current !== doc?.id && remote?.library.some((i) => i.id === current && i.pdf)) read(current)
  }, [follow, current])

  // D1.7 · the laptop's "show this on the iPad": open the paper there, once per request (and only a fresh one)
  const goto = remote?.goto
  const [place, setPlace] = useState<{ page: number; fy: number; id: string } | undefined>()
  useEffect(() => {
    if (!goto || localStorage.getItem('millex.gotoSeen') === goto.id || Date.now() - Date.parse(goto.at) > 120000) return
    localStorage.setItem('millex.gotoSeen', goto.id)
    if (doc?.id !== goto.item) read(goto.item)
    else go('read')
    setPlace({ page: goto.page, fy: goto.fy, id: goto.id })
  }, [goto?.id])

  // D1.8 · live follow: when the laptop leads, its paper opens here (and stays open as it switches papers)
  const track = useTrack((s) => s.track)
  useEffect(() => {
    if (track?.primary !== 'laptop') return
    if (doc?.id !== track.item) read(track.item)
    else if (section !== 'read') go('read')
  }, [track?.id, track?.item])

  // Reading: the sidebar slides over the paper instead of narrowing it, so the paper keeps its size and its place
  const over = section === 'read' && !!doc

  if (!paired) return <div className="cmp ipad" style={{ position: 'relative' }}><Unpaired />{toast && <div className="m-toast fadein">{toast}</div>}</div>
  const reading = remote?.reading ?? []
  return (
    <div className="cmp ipad" data-spec-id="D1" style={{ position: 'relative', flexDirection: 'row' }}>
      {side && over && <div className="ip-scrim" onPointerDown={() => setSide(false)} />}
      {side && (
        <aside className={`ip-nav safe-top${over ? ' over' : ''}`}>
          <div className="row-flex" style={{ padding: '4px 8px 10px', gap: 8 }}>
            <strong className="grow">mille-X</strong>
            <SyncDot />
          </div>
          {SECTIONS.map(([s, label, icon]) => (
            <button key={s} className={`ip-nav-row${section === s ? ' on' : ''}`} onClick={() => go(s)}>
              <span style={{ color: paneMeta(s === 'read' ? 'reader' : s).color, display: 'grid' }}><I n={icon} s={24} /></span>
              <span className="grow">{label}</span>
              {s === 'board' && <span className="muted" style={{ fontSize: 12 }}>{remote?.tickets.filter((t) => t.status === 'doing').length || ''}</span>}
            </button>
          ))}
          {section === 'read' && (
            <div className="ip-nav-list">
              <span className="label" style={{ padding: '12px 8px 4px' }}>Reading list</span>
              {reading.length === 0 && <span className="muted" style={{ fontSize: 12, padding: 8 }}>Send papers from the laptop (Ctrl+I), mark them Reading, or open one there with Follow laptop on. All PDFs are in Library.</span>}
              {reading.map((r) => (
                <button key={r.id} className={`ip-doc${doc?.id === r.id ? ' on' : ''}`} onClick={() => { read(r.id); set({ follow: false }) }}>
                  <span className="ellipsis">{r.title}</span>
                  <span className="muted" style={{ fontSize: 11 }}>{r.short}{r.id === current ? ' · open on laptop' : ''}</span>
                </button>
              ))}
            </div>
          )}
          <span className="grow" />
          <button className={`ip-nav-row${paper ? ' on' : ''}`} data-spec-id="P2.6" onClick={() => setPaper(!paper)}>
            <I n="pen" s={22} />
            <span className="grow">Add iPad note</span>
          </button>
          {paper && (
            <div className="row-flex" style={{ gap: 6, padding: '0 6px 8px' }}>
              {(['blank', 'lined', 'grid'] as const).map((s) => (
                <button key={s} className="btn grow" style={{ flexDirection: 'column', gap: 2, padding: '8px 0' }} onClick={() => void newPaper(s)} aria-label={s === 'grid' ? 'Squared' : s === 'lined' ? 'Lined' : 'Blank'}>
                  <RI n={s === 'grid' ? 'paperGrid' : s === 'lined' ? 'paperLined' : 'paperBlank'} s={30} />
                </button>
              ))}
            </div>
          )}
          <label className="ip-nav-row" data-spec-id="D1.5">
            <I n="follow" />
            <span className="grow">Follow laptop</span>
            <input type="checkbox" checked={follow} onChange={(e) => set({ follow: e.target.checked })} />
          </label>
          <div className="row-flex" style={{ gap: 6, padding: '6px 4px' }}>
            <button className="btn grow" onClick={() => setAdding(true)}><I n="plus" s={16} /> Capture</button>
            <button className="c-icon" onClick={() => setMenu(true)} aria-label="More"><I n="more" /></button>
          </div>
        </aside>
      )}
      <main className="ip-main">
        {section === 'read' ? (
          doc ? <Reader key={doc.id} id={doc.id} onSide={() => setSide(!side)} place={place} /> : (
            <div className="c-view">
              {!side && <button className="c-icon" style={{ margin: 12 }} onClick={() => setSide(true)}><I n="side" /></button>}
              <Empty>Choose a paper from the reading list, or from Library.</Empty>
            </div>
          )
        ) : (
          <div className="c-view">
            {!side && <button className="c-icon ip-side-btn" onClick={() => setSide(true)} aria-label="Sidebar"><I n="side" /></button>}
            {section === 'board' ? <Board /> : section === 'calendar' ? <Calendar /> : section === 'notes' ? <Notes /> : section === 'library' ? <Library onRead={read} /> : <Claude />}
          </div>
        )}
      </main>
      {toast && <div className="m-toast fadein">{toast}</div>}
      {menu && <DeviceMenu onClose={() => setMenu(false)} />}
      {adding && <CaptureSheet onClose={() => setAdding(false)} />}
    </div>
  )
}
