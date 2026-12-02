// P10.6.6 · Script view: the whole talk as one text, beat by beat. Write what you'll say; the timing follows (150 wpm).
// Beats in the current cut are marked; click a number to see it on the canvas.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { between, beatOf, cutOrder, fmtTime, planned, viewLabel, words, type Path, type StageModel } from './model'

interface Props {
  m: StageModel
  cut: string
  thumbs: Record<string, string>
  patchPath: (fn: (p: Path) => void) => void
  onGo: (n: string) => void
  ask: (q: string) => void
}

function SayBox({ value, onCommit, onFocus }: { value: string; onCommit: (v: string) => void; onFocus: () => void }): ReactNode {
  const [v, setV] = useState(value)
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => setV(value), [value])
  useEffect(() => {
    const t = ref.current
    if (t) {
      t.style.height = 'auto'
      t.style.height = t.scrollHeight + 2 + 'px'
    }
  }, [v])
  return (
    <textarea
      ref={ref}
      className="sts-say"
      value={v}
      placeholder="What you say here…"
      onFocus={onFocus}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => v !== value && onCommit(v)}
    />
  )
}

export function ScriptView({ m, cut, thumbs, patchPath, onGo, ask }: Props): ReactNode {
  const p = m.path
  const inCut = new Set(cutOrder(p, cut).map(String))
  const total = cutOrder(p, cut).reduce((a, n) => a + planned(beatOf(p, n)!), 0)
  const target = typeof p.target === 'number' ? p.target : null
  const missing = p.beats.filter((b) => !b.say).length
  let lastScene = -1
  return (
    <div className="sts" data-spec-id="P10.6.6">
      <div className="sts-head">
        <h2>{p.title || m.title}</h2>
        <span className="muted">
          {p.beats.length} beats · {p.beats.reduce((a, b) => a + words(b.say), 0)} words · {cut}: {fmtTime(total)}
          {target ? ` of ${fmtTime(target)}` : ''}
        </span>
        <span className="grow" />
        {missing > 0 && (
          <button className="btn sm" onClick={() => ask(`Draft the script ("say") for the ${missing} beats that have none, in my voice, from what each beat shows and the beats around it. Keep each to what can be said in the time the visuals need.`)}>
            Draft {missing} missing with Claude…
          </button>
        )}
        <button className="btn sm" onClick={() => ask('Read the whole script and tighten it: cut filler, make each beat say one thing, keep my voice. Edit the "say" fields only.')}>Tighten with Claude…</button>
      </div>
      {p.beats.map((b, i) => {
        const scene = Math.floor(+b.n)
        const head = scene !== lastScene
        lastScene = scene
        const next = p.beats[i + 1]
        return (
          <div key={b.n}>
            {head && <div className="sts-scene">Scene {scene}{b.label ? ` · ${b.label}` : ''}</div>}
            <div className={`sts-row${m.beat != null && +m.beat === +b.n ? ' on' : ''}${inCut.has(b.n) ? '' : ' out'}`}>
              <button className="sts-n" onClick={() => onGo(b.n)} title={`${viewLabel(b.view, m)} · click to see it`}>
                {thumbs[b.n] ? <img src={thumbs[b.n]} alt="" /> : null}
                <b>{b.n}</b>
              </button>
              <div className="sts-main">
                <SayBox value={b.say ?? ''} onFocus={() => onGo(b.n)} onCommit={(v) => patchPath((x) => { const t = x.beats.find((y) => +y.n === +b.n); if (t) { if (v) t.say = v; else delete t.say } })} />
                <div className="sts-meta">
                  <span>{Math.round(planned(b))} s</span>
                  {b.label && <span>{b.label}</span>}
                  {!inCut.has(b.n) && <span className="tag">not in {cut}</span>}
                  {cut !== 'Full' && (
                    <button className="btn sm ghost" onClick={() => patchPath((x) => {
                      const list = cutOrder(x, cut)
                      x.cuts[cut] = inCut.has(b.n) ? list.filter((n) => +n !== +b.n) : [...list, b.n].sort((a, c) => +a - +c)
                    })}>{inCut.has(b.n) ? `drop from ${cut}` : `add to ${cut}`}</button>
                  )}
                </div>
              </div>
            </div>
            <button
              className="sts-insert"
              title={`Insert a beat between ${b.n} and ${next?.n ?? 'the end'}`}
              onClick={() => {
                const n = between(b.n, next?.n ?? null)
                patchPath((x) => {
                  x.beats.push({ n, say: '' })
                  if (cut !== 'Full' && Array.isArray(x.cuts[cut])) x.cuts[cut] = [...(x.cuts[cut] as string[]), n].sort((a, c) => +a - +c)
                })
                setTimeout(() => onGo(n), 60)
              }}
            >
              + {between(b.n, next?.n ?? null)}
            </button>
          </div>
        )
      })}
    </div>
  )
}
