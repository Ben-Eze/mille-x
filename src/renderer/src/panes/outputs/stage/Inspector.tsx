// P10.6.4 · Inspector: the selected element (geometry, lifetime, effect, classes, style), the current beat (camera,
// transition, spotlight, script, state changes) or the talk (title, length, theme, cuts).
import { useEffect, useState, type ReactNode } from 'react'
import { FX, TRANSITIONS, aliveAt, beatOf, fmtTime, planned, viewLabel, words, type Beat, type Path, type StageEl, type StageModel } from './model'

interface Props {
  m: StageModel
  tab: 'el' | 'beat' | 'talk'
  setTab: (t: 'el' | 'beat' | 'talk') => void
  record: boolean
  send: (op: string, o?: Record<string, unknown>) => void
  patchPath: (fn: (p: Path) => void) => void
  patchBeat: (fn: (b: Beat) => void) => void
  setCamera: () => void
  ask: (q: string) => void
  onDelBeat: () => void
}

/** A text field that commits on blur / Enter (so typing isn't one undo step per key). */
function Field({ value, onCommit, placeholder, area, mono, rows }: { value: string; onCommit: (v: string) => void; placeholder?: string; area?: boolean; mono?: boolean; rows?: number }): ReactNode {
  const [v, setV] = useState(value)
  useEffect(() => setV(value), [value])
  const commit = (): void => {
    if (v !== value) onCommit(v)
  }
  const cls = `fld${mono ? ' mono' : ''}`
  return area ? (
    <textarea className={cls} rows={rows ?? 4} value={v} placeholder={placeholder} onChange={(e) => setV(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Escape' && setV(value)} />
  ) : (
    <input className={cls} value={v} placeholder={placeholder} onChange={(e) => setV(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') { commit(); (e.target as HTMLInputElement).blur() } else if (e.key === 'Escape') setV(value) }} />
  )
}

const px = (s: string, k: string): string => {
  const m = new RegExp(`(?:^|;)\\s*${k}\\s*:\\s*([^;]+)`).exec(s)
  return m ? m[1].trim() : ''
}

export function Inspector(p: Props): ReactNode {
  const { m, tab, setTab } = p
  const sel = m.els.filter((e) => m.sel.includes(e.id))
  const selFrame = m.frames.find((f) => m.sel.includes(f.id))
  return (
    <div className="sti" data-spec-id="P10.6.4">
      <div className="sti-tabs">
        <button className={tab === 'el' ? 'on' : ''} onClick={() => setTab('el')}>{sel.length > 1 ? `${sel.length} selected` : selFrame ? 'Frame' : 'Element'}</button>
        <button className={tab === 'beat' ? 'on' : ''} onClick={() => setTab('beat')}>Beat {m.beat ?? ''}</button>
        <button className={tab === 'talk' ? 'on' : ''} onClick={() => setTab('talk')}>Talk</button>
      </div>
      <div className="sti-body">
        {tab === 'el' && (sel.length || selFrame ? <ElementPanel {...p} sel={sel} frame={selFrame ?? null} /> : <div className="sti-empty">Click something on the canvas. Double-click edits text; drag moves; Alt-drag copies; handles resize. Shift-click adds to the selection.</div>)}
        {tab === 'beat' && <BeatPanel {...p} />}
        {tab === 'talk' && <TalkPanel {...p} />}
      </div>
    </div>
  )
}

function ElementPanel({ m, send, record, sel, frame, setCamera, ask }: Props & { sel: StageEl[]; frame: { id: string; label: string; rect: number[] } | null }): ReactNode {
  if (frame && !sel.length) {
    return (
      <div className="sti-sec">
        <label>Frame</label>
        <Field value={frame.label} onCommit={(v) => send('attr', { id: frame.id, name: 'data-label', value: v })} />
        <div className="sti-row muted">{frame.id} · {frame.rect.map(Math.round).join(' × ').replace(/^(\S+) × (\S+) × /, '$1, $2 · ')}</div>
        <div className="sti-btns">
          <button className="btn sm" onClick={setCamera} title="This beat looks at this frame (C)">Camera → this frame</button>
          <button className="btn sm" onClick={() => send('fly', { view: frame.id })}>Zoom to it</button>
          <button className="btn sm" onClick={() => send('dup', { ids: [frame.id] })}>Duplicate</button>
          <button className="btn sm danger" onClick={() => send('remove', { ids: [frame.id] })}>Delete</button>
        </div>
        <label>Background</label>
        <Field value={''} placeholder="e.g. #0d0f12 or linear-gradient(…)" onCommit={(v) => send('style', { id: frame.id, props: { background: v } })} />
        <label>Tilt (degrees)</label>
        <Field value={''} placeholder="e.g. -6" onCommit={(v) => send('attr', { id: frame.id, name: 'data-rot', value: v })} />
      </div>
    )
  }
  if (sel.length > 1) {
    return (
      <div className="sti-sec">
        <div className="sti-row">{sel.map((e) => e.id).join(', ')}</div>
        <div className="sti-btns">
          <button className="btn sm" onClick={() => sel.forEach((e) => send('attr', { id: e.id, name: 'data-in', value: m.beat }))} disabled={!m.beat}>Appear at {m.beat}</button>
          <button className="btn sm" onClick={() => sel.forEach((e) => send('attr', { id: e.id, name: 'data-out', value: m.beat }))} disabled={!m.beat}>Leave at {m.beat}</button>
          <button className="btn sm" onClick={() => sel.forEach((e) => send('attr', { id: e.id, name: 'data-fx', value: (e.fx ? e.fx + ' ' : '') + 'rise' }))}>Rise in</button>
          <button className="btn sm danger" onClick={() => send('remove', { ids: sel.map((e) => e.id) })}>Delete</button>
        </div>
        <div className="sti-hint">Tip: give several elements consecutive beats (2.1, 2.2, 2.3) for a build, or one beat for all at once.</div>
      </div>
    )
  }
  const e = sel[0]
  const fx = e.fx.split(/\s+/).filter(Boolean)
  const geo = (k: string, v: string): void => send('style', { id: e.id, props: { [k]: /^-?\d+(\.\d+)?$/.test(v) ? v + 'px' : v }, record })
  const alive = m.beat ? aliveAt(e, m.beat) : true
  return (
    <div className="sti-sec">
      <div className="sti-row"><b>{e.id}</b> <span className="muted">&lt;{e.tag}&gt;{e.frame ? ` in ${e.frame}` : ''}</span></div>
      {record && <div className="sti-rec">● Recording into beat {m.beat}: changes here are held from this beat on</div>}
      <label>Position and size {record ? '(this beat)' : '(base)'}</label>
      <div className="sti-grid4">
        {(['left', 'top', 'width', 'height'] as const).map((k) => (
          <div key={k}>
            <span>{k[0].toUpperCase()}</span>
            <Field value={px(e.style, k).replace(/px$/, '')} onCommit={(v) => geo(k, v)} />
          </div>
        ))}
      </div>
      <label>On screen</label>
      <div className="sti-life">
        <span>from</span>
        <Field value={e.in ?? ''} placeholder="start" onCommit={(v) => send('attr', { id: e.id, name: 'data-in', value: v || null })} />
        <span>until</span>
        <Field value={e.out ?? ''} placeholder="end" onCommit={(v) => send('attr', { id: e.id, name: 'data-out', value: v || null })} />
      </div>
      <div className="sti-btns">
        <button className="btn sm" disabled={!m.beat} onClick={() => send('attr', { id: e.id, name: 'data-in', value: m.beat })} title="Hidden before this beat">Appear at {m.beat}</button>
        <button className="btn sm" disabled={!m.beat} onClick={() => send('attr', { id: e.id, name: 'data-out', value: m.beat })} title="Gone from this beat on">Leave at {m.beat}</button>
        <button className="btn sm ghost" onClick={() => { send('attr', { id: e.id, name: 'data-in', value: null }); send('attr', { id: e.id, name: 'data-out', value: null }) }}>Always</button>
      </div>
      {!alive && <div className="sti-hint">Not visible at beat {m.beat} (shown as a ghost: G toggles ghosts).</div>}
      <label>Effect when it appears</label>
      <div className="sti-chips">
        {FX.map((f) => (
          <button
            key={f}
            className={fx.includes(f) ? 'on' : ''}
            onClick={() => send('attr', { id: e.id, name: 'data-fx', value: (fx.includes(f) ? fx.filter((x) => x !== f) : [...fx, f]).join(' ') || null })}
          >
            {f}
          </button>
        ))}
      </div>
      <label>Across places</label>
      <div className="sti-life" title="Same key on an element in another frame: it flies there with the camera (magic move)">
        <span>morph key</span>
        <Field value={e.morph ?? ''} placeholder="e.g. hero-figure" onCommit={(v) => send('attr', { id: e.id, name: 'data-morph', value: v || null })} />
      </div>
      <div className="sti-life" title="Semantic zoom: only shown when the camera is this close (0.6), or only this far out (-0.2)">
        <span>zoom detail</span>
        <Field value={e.lod ?? ''} placeholder="e.g. 0.6 or -0.2" onCommit={(v) => send('attr', { id: e.id, name: 'data-lod', value: v || null })} />
      </div>
      <div className="sti-life" title="Clicking it while presenting goes to this beat (Backspace returns); 'back' returns">
        <span>link to beat</span>
        <Field value={e.go ?? ''} placeholder="e.g. 7.2 or back" onCommit={(v) => send('attr', { id: e.id, name: 'data-go', value: v || null })} />
      </div>
      <label>Classes</label>
      <Field value={e.cls} mono onCommit={(v) => send('attr', { id: e.id, name: 'class', value: v.includes('el') || e.frame === null ? v : `el ${v}` })} />
      <label>Style (base)</label>
      <Field value={e.style} mono area rows={3} onCommit={(v) => send('attr', { id: e.id, name: 'style', value: v })} />
      <div className="sti-btns">
        <button className="btn sm" onClick={setCamera} title="This beat looks at this element (C)">Camera → this</button>
        <button className="btn sm" onClick={() => send('order', { id: e.id, dir: 'front' })}>To front</button>
        <button className="btn sm" onClick={() => send('order', { id: e.id, dir: 'back' })}>To back</button>
        <button className="btn sm" onClick={() => send('dup', { ids: [e.id] })}>Duplicate</button>
        {e.text && <button className="btn sm" onClick={() => send('edit', { id: e.id })}>Edit text</button>}
        <button className="btn sm danger" onClick={() => send('remove', { ids: [e.id] })}>Delete</button>
      </div>
      <div className="sti-btns">
        <button className="btn sm" onClick={() => ask(`Make the element ${e.id} live: `)} title="Claude turns it into live HTML/JS">Make it live…</button>
        <button className="btn sm" onClick={() => ask(`Improve how ${e.id} looks (keep the theme): `)}>Polish…</button>
      </div>
    </div>
  )
}

function BeatPanel({ m, patchBeat, setCamera, onDelBeat, send }: Props): ReactNode {
  const b = beatOf(m.path, m.beat)
  if (!b) return <div className="sti-empty">No beat yet. Ctrl+Enter adds one.</div>
  const setKV = (field: 'set' | 'css', text: string): void =>
    patchBeat((x) => {
      try {
        const v = text.trim() ? JSON.parse(text) : undefined
        if (v === undefined) delete x[field]
        else x[field] = v
      } catch {
        alert('That is not valid JSON')
      }
    })
  return (
    <div className="sti-sec">
      <div className="sti-row"><b style={{ fontSize: 18 }}>{b.n}</b> <span className="muted">{Math.round(planned(b))} s planned · {words(b.say)} words</span></div>
      <label>Name</label>
      <Field value={b.label ?? ''} placeholder="shown in the overview and jump list" onCommit={(v) => patchBeat((x) => (v ? (x.label = v) : delete x.label))} />
      <label>Script (what you say)</label>
      <Field value={b.say ?? ''} area rows={6} placeholder="What you say at this beat. Blank line = paragraph." onCommit={(v) => patchBeat((x) => (v ? (x.say = v) : delete x.say))} />
      <label>Camera</label>
      <div className="sti-row">{viewLabel(b.view, m)}</div>
      <div className="sti-btns">
        <button className="btn sm pri" onClick={setCamera} title="C">Set to view / selection</button>
        <button className="btn sm ghost" onClick={() => patchBeat((x) => void delete x.view)} title="This beat keeps the previous camera (a build)">Keep previous</button>
        {b.view != null && <button className="btn sm ghost" onClick={() => send('fly', { view: b.view, pad: b.pad })}>Look</button>}
      </div>
      <label>Transition into this beat</label>
      <div className="sti-chips">
        {TRANSITIONS.map((t) => (
          <button key={t.id} title={t.title} className={(b.t ?? '') === t.id ? 'on' : ''} onClick={() => patchBeat((x) => ((x.t ?? '') === t.id ? delete x.t : (x.t = t.id)))}>
            {t.glyph} {t.id}
          </button>
        ))}
      </div>
      <div className="sti-life">
        <span>ms</span>
        <Field value={b.ms != null ? String(b.ms) : ''} placeholder="auto" onCommit={(v) => patchBeat((x) => (v ? (x.ms = +v) : delete x.ms))} />
        <span>pad</span>
        <Field value={b.pad != null ? String(b.pad) : ''} placeholder="auto" onCommit={(v) => patchBeat((x) => (v ? (x.pad = +v) : delete x.pad))} />
        <span>tilt</span>
        <Field value={b.rot != null ? String(b.rot) : ''} placeholder="0" onCommit={(v) => patchBeat((x) => (v ? (x.rot = +v) : delete x.rot))} />
      </div>
      <div className="sti-life">
        <span>seconds</span>
        <Field value={b.dur != null ? String(b.dur) : ''} placeholder={`${Math.round(planned(b))} (from script)`} onCommit={(v) => patchBeat((x) => (v ? (x.dur = +v) : delete x.dur))} />
        <span>auto-next</span>
        <Field value={b.auto != null ? String(b.auto) : ''} placeholder="off" onCommit={(v) => patchBeat((x) => (v ? (x.auto = +v) : delete x.auto))} />
      </div>
      <div className="sti-chips">
        <button className={b.dim === true ? 'on' : ''} onClick={() => patchBeat((x) => (x.dim === true ? delete x.dim : (x.dim = true)))} title="Fade every [data-dim] element except the one in view">Spotlight on</button>
        <button className={b.dim === false ? 'on' : ''} onClick={() => patchBeat((x) => (x.dim === false ? delete x.dim : (x.dim = false)))}>Spotlight off</button>
      </div>
      <label>State changes from this beat (classes)</label>
      <Field mono area rows={2} value={b.set ? JSON.stringify(b.set) : ''} placeholder='{"fig":"+big -faded"}' onCommit={(v) => setKV('set', v)} />
      <label>Styles from this beat (recorded with R)</label>
      <Field mono area rows={2} value={b.css ? JSON.stringify(b.css) : ''} placeholder='{"bar-3":"height:420px"}' onCommit={(v) => setKV('css', v)} />
      <div className="sti-btns">
        <button className="btn sm danger" onClick={onDelBeat}>Delete beat</button>
      </div>
    </div>
  )
}

function TalkPanel({ m, patchPath, send }: Props): ReactNode {
  const p = m.path
  const total = p.beats.reduce((a, b) => a + planned(b), 0)
  return (
    <div className="sti-sec">
      <label>Title</label>
      <Field value={p.title ?? m.title ?? ''} onCommit={(v) => { patchPath((x) => void (x.title = v)); send('title', { title: v }) }} />
      <label>Subtitle</label>
      <Field value={(p.subtitle as string) ?? ''} onCommit={(v) => patchPath((x) => (v ? (x.subtitle = v) : delete x.subtitle))} />
      <label>Target length (minutes)</label>
      <Field value={p.target ? String(Math.round((p.target as number) / 60)) : ''} placeholder={`now ${fmtTime(total)}`} onCommit={(v) => patchPath((x) => (v ? (x.target = Math.round(+v * 60)) : delete x.target))} />
      <label>Theme</label>
      <div className="sti-theme">
        {Object.entries(m.theme).map(([k, v]) => (
          <div key={k} className="sti-tv">
            {/^#[0-9a-f]{3,8}$/i.test(v) ? <input type="color" value={v.length === 4 ? '#' + [...v.slice(1)].map((c) => c + c).join('') : v.slice(0, 7)} onChange={(e) => send('theme', { name: k, value: e.target.value })} /> : <span className="sw" />}
            <span className="k">{k.replace(/^--/, '')}</span>
            <Field value={v} mono onCommit={(nv) => send('theme', { name: k, value: nv })} />
          </div>
        ))}
        {!Object.keys(m.theme).length && <div className="sti-hint">No theme variables (a &lt;style id="mx-theme"&gt; with :root{'{…}'}).</div>}
      </div>
      <label>Cuts</label>
      {Object.entries(p.cuts ?? {}).map(([k, v]) => (
        <div key={k} className="sti-life">
          <Field value={k} onCommit={(nk) => patchPath((x) => { if (!nk || nk === k) return; x.cuts[nk] = x.cuts[k]; delete x.cuts[k] })} />
          <span className="muted">{Array.isArray(v) ? v.length : 'all'} beats</span>
          <button className="btn sm ghost danger" onClick={() => patchPath((x) => void delete x.cuts[k])}>×</button>
        </div>
      ))}
      <div className="sti-hint">A cut is another path through the same world. Make one from the timeline (+ cut), then right-click beats to drop or add them.</div>
    </div>
  )
}
