// P5.7 · Image → LaTeX: drop, paste or pick a picture of maths; it's read on this computer (Pix2Text-MFR, downloaded
// on first use) and shown as editable LaTeX with a live preview. It says when it isn't sure or can't read it; Ask
// Claude reads it with your Claude plan instead. Insert puts it in the note at the cursor, as $…$ or a $$ block.
// P5.7.1 · While it's reading, the panel can go to the background (its ⇲ button, Ctrl+Alt+T, or clicking away): it
// shrinks into a chip at the cursor in the note and you keep writing. The chip moves with the text; when the reading
// is done the maths replaces it, or the chip says what went wrong and opens the panel again when clicked.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import katex from 'katex'
import { EditorSelection, type EditorState } from '@codemirror/state'
import { Modal, Title } from './Popover'
import { useStore } from '@/state/store'
import { api } from '@/state/data'
import { modelReady, readLocally, renders, type LocalRead } from '@/components/mathocr/ocr'
import { chipEl, clickChip, getChip, onChipClick, removeChip, replaceChip, setChip, updateChip } from '@/components/mathocr/bgChip'
import { cornerRect, fly } from '@/components/mathocr/fly'
import { activeNotesView } from '@/components/notesLive'
import { endJob, onBackgroundRequest, reopen, setJobChip, toBackground, useImgLatexJobs, type ChipLook, type Job } from '@/state/imgLatexJobs'
import { texMacros } from '@/components/texMacros'
import { Keys } from '@/components/ui'
import { keysFor } from '@/commands/registry'

type Status = { ready: boolean; bytes: number; dir: string; downloading: boolean }
type Phase = 'offer' | 'empty' | 'needModel' | 'downloading' | 'reading' | 'done' | 'claude'

const mb = (b: number): string => `${Math.round(b / 1e6)} MB`

/** Where the maths goes: inline $…$ in place of the selection, or a $$ block (on its empty line, or after the line). */
function placement(state: EditorState, from: number, to: number, tex: string, display: boolean): { from: number; to: number; insert: string } {
  const line = state.doc.lineAt(from)
  if (!display) {
    // Keep it off the words around it ("is $x$ and", not "is$x$and"): you may have kept writing right after it.
    const before = from > 0 && /\S/.test(state.sliceDoc(from - 1, from)) ? ' ' : ''
    const after = /[\p{L}\p{N}]/u.test(state.sliceDoc(to, to + 1)) ? ' ' : ''
    return { from, to, insert: `${before}$${tex}$${after}` }
  }
  if (!line.text.trim()) return { from: line.from, to: line.to, insert: `$$\n${tex}\n$$` }
  return { from: line.to, to: line.to, insert: `\n\n$$\n${tex}\n$$\n` }
}
/** From the background there's no button to choose: a block when the chip ends its line (or the line is empty),
 *  inline when there's text after it. */
const blockAt = (state: EditorState, pos: number): boolean => !state.sliceDoc(pos, state.doc.lineAt(pos).to).trim()

const BUSY: Partial<Record<Phase, string>> = { reading: 'Converting to LaTeX', claude: 'Claude is reading it', downloading: 'Getting the maths reader' }

/** All the Image → LaTeX panels: the one showing, and those reading in the background (plus their corner chips
 *  when they've lost their place in a note). */
export function ImgLatexJobs(): ReactNode {
  const jobs = useImgLatexJobs((s) => s.jobs)
  return (
    <>
      {jobs.map((j) => <ImgLatex key={j.key} job={j} />)}
      <FloatingChips jobs={jobs} />
    </>
  )
}

/** Chips whose note isn't on screen any more (another note opened in that editor, or the editor closed): they wait in
 *  the bottom-right corner, so a reading in the background is never lost from sight. */
function FloatingChips({ jobs }: { jobs: Job[] }): ReactNode {
  const [, tick] = useState(0)
  useEffect(() => {
    if (!jobs.some((j) => j.bg)) return
    const t = setInterval(() => tick((n) => n + 1), 600)
    return () => clearInterval(t)
  }, [jobs])
  const lost = jobs.filter((j) => j.bg && j.chip && !getChip(j.view, j.key))
  if (!lost.length) return null
  return (
    <div className="ilx-float-stack">
      {lost.map((j) => (
        <FloatChip key={j.key} k={j.key} look={j.chip as ChipLook} />
      ))}
    </div>
  )
}
function FloatChip({ k, look }: { k: string; look: ChipLook }): ReactNode {
  return (
    <span
      className="ilx-chip ilx-float"
      data-spec-id="P5.7.1"
      data-ilx={k}
      data-state={look.state}
      role="button"
      title={look.state === 'busy' ? 'Reading the maths in the background. Click to open the panel.' : 'Click to open the panel'}
      onMouseDown={(e) => {
        e.preventDefault()
        clickChip(k, e.currentTarget, (e.target as HTMLElement).classList.contains('ilx-x') ? 'dismiss' : 'open')
      }}
    >
      <span className="ilx-mark">{look.state === 'busy' ? (<><i /><i /><i /></>) : look.state === 'error' ? '!' : look.state === 'check' ? '?' : '✓'}</span>
      <span className="ilx-label">{look.label}</span>
      <span className="ilx-x" title={look.state === 'busy' ? 'Stop reading it' : 'Dismiss'}>×</span>
    </span>
  )
}

function ImgLatex({ job }: { job: Job }): ReactNode {
  const key = job.key
  const view = job.view
  const shown = useStore((s) => s.overlay?.id === 'imgLatex' && s.overlay.props?.job === key)
  const shownRef = useRef(shown)
  shownRef.current = shown
  const close = useStore((s) => s.closeOverlay)
  const toast = useStore((s) => s.toast)
  const [img, setImg] = useState<{ blob: Blob; url: string } | null>(null)
  const [phase, setPhase] = useState<Phase>('empty')
  const [status, setStatus] = useState<Status | null>(null)
  const [got, setGot] = useState(0)
  const [latex, setLatex] = useState('')
  const [local, setLocal] = useState<LocalRead | null>(null)
  const [source, setSource] = useState<'local' | 'claude' | null>(null)
  const [claudeNote, setClaudeNote] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const file = useRef<HTMLInputElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const scrim = useRef<HTMLDivElement>(null)
  /** Where the chip was, when the panel was opened again from it: the maths goes there, not at the cursor. */
  const anchor = useRef<number | null>(null)

  // An image already on the clipboard: offer it (✓ or Enter), and start reading it now, so by the time you confirm
  // the answer is usually there.
  const clip = useRef<{ blob: Blob; url: string; read: Promise<LocalRead> | null } | null>(null)
  const [offer, setOffer] = useState<string | null>(null)
  useEffect(() => {
    void (async () => {
      const st = await api<Status>('mathocr:status')
      setStatus(st)
      const png = await api<Uint8Array | null>('mathocr:clipboard').catch(() => null)
      if (!png?.length) return
      const blob = new Blob([png as Uint8Array<ArrayBuffer>], { type: 'image/png' })
      const read = st.ready ? readLocally(blob, st.dir) : null
      read?.catch(() => {}) // looked at when you confirm
      clip.current = { blob, url: URL.createObjectURL(blob), read }
      setOffer(clip.current.url)
      setPhase((p) => (p === 'empty' ? 'offer' : p))
    })()
    return () => void (clip.current && URL.revokeObjectURL(clip.current.url))
  }, [])
  useEffect(() => window.millex?.on<{ done: number }>('mathocr:progress', (p) => setGot(p.done)), [])
  useEffect(() => () => void (img && URL.revokeObjectURL(img.url)), [img])

  const readHere = async (blob: Blob, dir: string, started?: Promise<LocalRead> | null): Promise<void> => {
    setPhase('reading')
    setErr(null)
    try {
      const r = await (started ?? readLocally(blob, dir))
      setLocal(r)
      setLatex(r.reason === 'text' ? '' : r.latex) // prose read as \mathrm{…} is no use as a starting point
      setSource('local')
    } catch (e) {
      setErr(`Couldn't run the maths reader: ${(e as Error).message}`)
    }
    setPhase('done')
  }

  const take = async (blob: Blob, started?: Promise<LocalRead> | null): Promise<void> => {
    if (!blob.type.startsWith('image/')) return setErr('That isn’t an image.')
    setOffer(null)
    setImg({ blob, url: URL.createObjectURL(blob) })
    setLocal(null)
    setLatex('')
    setSource(null)
    setClaudeNote(null)
    const st = await api<Status>('mathocr:status')
    setStatus(st)
    if (st.ready) await readHere(blob, st.dir, started)
    else setPhase('needModel')
  }
  const useClipboard = (): void => void (clip.current && take(clip.current.blob, clip.current.read))

  // Paste anywhere while the panel is open. Caught first (capture) and stopped, so the note underneath, which still
  // has the cursor, doesn't paste the picture as well. While the clipboard image is on offer, pasting = using it.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent): void => {
      if (!shownRef.current) return
      const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith('image/'))
      if (!f) return
      e.preventDefault()
      e.stopPropagation()
      if (phase === 'offer' && clip.current) useClipboard()
      else void take(f)
    }
    window.addEventListener('paste', onPaste, true)
    return () => window.removeEventListener('paste', onPaste, true)
  })

  const download = async (): Promise<void> => {
    setPhase('downloading')
    setGot(0)
    try {
      const st = await api<Status>('mathocr:download')
      setStatus({ ...(status as Status), ...st })
      modelReady(st.dir)
      if (img) await readHere(img.blob, st.dir)
      else setPhase('empty')
    } catch (e) {
      setErr((e as Error).message)
      setPhase(img ? 'needModel' : 'empty')
    }
  }

  const askClaude = async (): Promise<void> => {
    if (!img) return
    const prev = phase
    setPhase('claude')
    setClaudeNote(null)
    const r = await api<{ ok: boolean; latex?: string; reason?: string }>('mathocr:claude', new Uint8Array(await img.blob.arrayBuffer()), local?.latex ?? '')
    if (r.ok && r.latex) {
      setLatex(r.latex)
      setSource('claude')
    } else setClaudeNote(r.reason ?? 'Claude couldn’t read it.')
    setPhase(prev === 'needModel' && !(r.ok && r.latex) ? 'needModel' : 'done')
  }

  const busy = phase === 'reading' || phase === 'claude' || phase === 'downloading'

  const insert = (display: boolean): void => {
    const tex = latex.trim()
    if (!tex || !renders(tex) || phase !== 'done') return
    if (!view || !view.dom.isConnected) return void toast('Open a note in Edit mode to insert it', 'info')
    const { state } = view
    const r = state.selection.main
    const at = anchor.current !== null && anchor.current <= state.doc.length ? { from: anchor.current, to: anchor.current } : r
    const c = placement(state, at.from, at.to, tex, display)
    view.dispatch({ changes: c, selection: EditorSelection.cursor(c.from + c.insert.length), scrollIntoView: true, userEvent: 'input' })
    close()
    view.focus()
  }

  // ---------------------------------------------------------------- P5.7.1: reading in the background
  const look = (l: ChipLook): void => {
    setJobChip(key, l)
    if (view && getChip(view, key)) updateChip(view, key, l)
  }

  /** Shrink into a chip at the cursor (or where the chip was) and give the note back. Only while it's reading. */
  const goBackground = (): boolean => {
    if (!busy || !shownRef.current) return false
    const from = panel.current?.getBoundingClientRect()
    const l: ChipLook = { state: 'busy', label: BUSY[phase] ?? 'Converting to LaTeX' }
    let to: DOMRect | null = null
    const v = view?.dom.isConnected ? view : null
    if (v) {
      const pos = anchor.current !== null && anchor.current <= v.state.doc.length ? anchor.current : v.state.selection.main.head
      setChip(v, { key, pos, ...l })
      const el = chipEl(key)
      const r = el?.getBoundingClientRect()
      if (el && r && r.width && r.bottom > 0 && r.top < innerHeight) (to = r), el.classList.add('ilx-landing')
    }
    anchor.current = null
    setJobChip(key, l)
    toBackground(key)
    if (from) void fly(from, to ?? cornerRect(), true, img?.url).then(() => chipEl(key)?.classList.remove('ilx-landing'))
    v?.focus()
    return true
  }
  const bgRef = useRef(goBackground)
  bgRef.current = goBackground
  useEffect(() => {
    onBackgroundRequest(key, () => bgRef.current())
    return () => onBackgroundRequest(key, null)
  }, [key])

  // The chip: click it to open the panel again (it grows back out of the chip), × to stop or dismiss.
  useEffect(() => {
    onChipClick(key, (el, a) => {
      const st = useImgLatexJobs.getState().jobs.find((j) => j.key === key)
      if (a === 'dismiss') return endJob(key)
      const v = st?.view
      const c = getChip(v, key)
      anchor.current = c ? c.pos : null
      const r = el.getBoundingClientRect()
      if (v && c) removeChip(v, key)
      reopen(key, r, c ? undefined : (activeNotesView() ?? undefined))
    })
    return () => {
      onChipClick(key, null)
      const v = useImgLatexJobs.getState().jobs.find((j) => j.key === key)?.view ?? view
      if (v) removeChip(v, key)
    }
  }, [key])

  // Opening again from the chip: the panel grows out of where the chip was.
  useLayoutEffect(() => {
    if (!shown || !job.from) return
    const b = panel.current
    const sc = scrim.current
    if (!b) return
    b.classList.remove('fadein')
    b.style.visibility = 'hidden'
    if (sc) sc.style.visibility = 'hidden'
    void fly(job.from, b.getBoundingClientRect(), false, img?.url).then(() => {
      b.style.visibility = ''
      if (sc) sc.style.visibility = ''
    })
  }, [shown])

  // In the background, follow the reading: the chip says what it's doing; when it's done the maths goes in, or the
  // chip says what went wrong (click it to see, fix or Ask Claude).
  useEffect(() => {
    if (!job.bg) return
    if (busy) return look({ state: 'busy', label: BUSY[phase] ?? 'Converting to LaTeX' })
    const tex = latex.trim()
    const reads = !!tex && renders(tex) && phase === 'done'
    if (reads && (source === 'claude' || local?.verdict === 'ok')) {
      const el = chipEl(key)
      const r = el?.getBoundingClientRect()
      const onScreen = !!r && r.width > 0 && r.bottom > 0 && r.top < innerHeight
      if (view && replaceChip(view, key, (pos, state) => placement(state, pos, pos, tex, blockAt(state, pos)))) {
        if (!onScreen) toast('The maths from your image is in the note', 'ok')
        return endJob(key)
      }
      return look({ state: 'done', label: 'LaTeX ready · click to insert' })
    }
    if (reads) return look({ state: 'check', label: 'Read, but not sure · check it' })
    const why =
      err ? 'Couldn’t run the maths reader'
      : source !== 'claude' && claudeNote ? 'Claude couldn’t read it'
      : local?.reason === 'text' ? 'That looks like text, not maths'
      : local?.reason === 'empty' ? 'No maths found in the image'
      : 'Couldn’t read the maths'
    look({ state: 'error', label: why })
  }, [job.bg, phase, busy])

  // A result is in: the LaTeX box takes the keyboard (to fix it, or Ctrl+Enter to insert).
  useEffect(() => {
    if (phase === 'done' && shown) box.current?.focus()
  }, [phase, source, shown])
  // Ctrl+Enter inserts a $$ block, Ctrl+Shift+Enter inline $…$, from anywhere in the panel.
  // Enter (no keys held) takes the clipboard image while it's on offer.
  const insertRef = useRef(insert)
  insertRef.current = insert
  const offerRef = useRef<(() => void) | null>(null)
  offerRef.current = phase === 'offer' ? useClipboard : null
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (!shownRef.current) return
      if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && offerRef.current) {
        e.preventDefault()
        e.stopPropagation()
        return offerRef.current()
      }
      if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey)) return
      e.preventDefault()
      e.stopPropagation()
      insertRef.current(!e.shiftKey)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  // Preview with the user's macros; the source stays editable whatever the reader said.
  let html = ''
  let texErr = ''
  if (latex.trim()) {
    try {
      html = katex.renderToString(latex, { displayMode: true, throwOnError: true, strict: 'ignore', macros: texMacros() })
    } catch (e) {
      texErr = String((e as Error).message).replace(/^KaTeX parse error: /, '')
    }
  }
  if (!shown) return null
  const bgKey = keysFor('notes.imgLatexBackground')[0]
  return (
    <Modal width={720} spec="P5.7" top="8vh" boxRef={panel} scrimRef={scrim} onClickAway={() => goBackground() || close()}>
      <Title
        sub="Drop or paste a picture of maths (a screenshot from a paper, a slide…). It's read on this computer; Ask Claude if it isn't sure."
        actions={
          busy && (
            <button className="btn ghost sm ilx-bg-btn" data-spec-id="P5.7.1" onClick={goBackground} title={`Keep writing while it reads: it waits in the note at the cursor and goes in when it's done${bgKey ? ` (${bgKey}, or click outside)` : ''}`}>
              <span className="ilx-bg-icon" aria-hidden="true" /> Keep writing
            </button>
          )
        }
      >
        Image → LaTeX
      </Title>

      {/* The image, or where to put one */}
      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          const f = [...e.dataTransfer.files].find((x) => x.type.startsWith('image/'))
          if (f) void take(f)
        }}
        onClick={() => !img && !offer && file.current?.click()}
        style={{ border: `1.5px dashed ${img ? 'var(--line)' : 'var(--line-strong)'}`, borderRadius: 10, padding: img ? 10 : offer ? 14 : 26, textAlign: 'center', cursor: img ? 'default' : 'pointer', background: img ? '#fff' : 'transparent' }}
      >
        {!img && offer && phase === 'offer' ? (
          <div className="col-flex" style={{ gap: 10, alignItems: 'center' }}>
            <span className="muted" style={{ fontSize: 12.5 }}>There's an image on the clipboard:</span>
            <img src={offer} alt="" style={{ maxWidth: '100%', maxHeight: 130, objectFit: 'contain', background: '#fff', borderRadius: 6, padding: 6 }} />
            <div className="row-flex" style={{ gap: 8 }}>
              <button className="btn pri" autoFocus onClick={(e) => (e.stopPropagation(), useClipboard())} title="Use the clipboard image (Enter)">✓ Use clipboard <Keys k="Enter" style={{ marginLeft: 6 }} /></button>
              <button className="btn ghost" onClick={(e) => (e.stopPropagation(), file.current?.click())}>Choose a file…</button>
            </div>
            <span className="muted" style={{ fontSize: 11 }}>or drop another image here</span>
          </div>
        ) : img ? (
          <img src={img.url} alt="" style={{ maxWidth: '100%', maxHeight: 170, objectFit: 'contain', display: 'block', margin: '0 auto' }} />
        ) : (
          <span className="muted">Drop an image here, paste it (Ctrl+V), or <span style={{ color: 'var(--accent)' }}>choose a file…</span></span>
        )}
      </div>
      <input ref={file} type="file" accept="image/*" style={{ display: 'none' }} onChange={(e) => e.target.files?.[0] && void take(e.target.files[0])} />
      {img && !busy && (
        <div className="row-flex" style={{ gap: 6, marginTop: -6 }}>
          <button className="btn ghost sm" onClick={() => file.current?.click()}>Use another image…</button>
          <span className="muted" style={{ fontSize: 11 }}>or paste / drop a new one</span>
        </div>
      )}

      {/* First use: the model isn't here yet */}
      {(phase === 'needModel' || (phase === 'empty' && status && !status.ready)) && (
        <div className="col-flex" style={{ gap: 8, padding: '10px 12px', border: '1px solid var(--line-strong)', borderRadius: 9, background: 'var(--bg-hover)' }}>
          <span style={{ fontSize: 13, lineHeight: 1.5 }}>
            Reading maths on this computer needs a one-time download: the Pix2Text maths model, {mb(status?.bytes ?? 117_651_088)} (MIT licence). It's kept on this
            computer only, not in OneDrive, and works offline after that.
          </span>
          <div className="row-flex" style={{ gap: 8 }}>
            <button className="btn pri" onClick={() => void download()}>Download ({mb(status?.bytes ?? 117_651_088)})</button>
            {img && <button className="btn" onClick={() => void askClaude()}>Ask Claude instead</button>}
          </div>
        </div>
      )}
      {phase === 'downloading' && (
        <div className="col-flex" style={{ gap: 6 }}>
          <span style={{ fontSize: 12.5 }}>Downloading the maths model… {mb(got)} of {mb(status?.bytes ?? 117_651_088)}</span>
          <div className="row-flex" style={{ gap: 8 }}>
            <div className="grow" style={{ height: 6, borderRadius: 3, background: 'var(--line)' }}>
              <div style={{ height: 6, borderRadius: 3, background: 'var(--accent)', width: `${Math.min(100, (got / (status?.bytes ?? 1)) * 100)}%`, transition: 'width .2s' }} />
            </div>
            <button className="btn ghost sm" onClick={() => void api('mathocr:cancel')}>Cancel</button>
          </div>
        </div>
      )}

      {(phase === 'reading' || phase === 'claude') && (
        <div className="row-flex" style={{ gap: 10 }}>
          <span className="muted breathe">{phase === 'reading' ? 'Reading the maths…' : 'Asking Claude… (a few seconds)'}</span>
          <span className="grow" />
          <span className="muted" style={{ fontSize: 11.5 }}>Long one? <a className="ilx-link" onClick={goBackground}>Keep writing</a>; it goes in when it's ready.</span>
        </div>
      )}
      {err && <span style={{ color: 'var(--bad)', fontSize: 12.5 }}>{err}</span>}

      {/* What the reader made of it */}
      {(phase === 'done' || (phase === 'claude' && latex)) && <Verdict local={local} source={source} />}
      {claudeNote && <span style={{ fontSize: 12.5, color: 'var(--accent)' }}>Claude: {claudeNote}</span>}

      {(phase === 'done' || latex) && img && (
        <>
          <textarea
            ref={box}
            className="fld mono"
            rows={Math.min(6, Math.max(2, Math.ceil(latex.length / 70)))}
            value={latex}
            placeholder="Type or fix the LaTeX here"
            onChange={(e) => setLatex(e.target.value)}
            style={{ fontSize: 12.5, resize: 'vertical' }}
          />
          <div style={{ minHeight: 48, padding: '8px 12px', border: '1px solid var(--line)', borderRadius: 9, overflowX: 'auto' }}>
            {html ? <div dangerouslySetInnerHTML={{ __html: html }} /> : texErr ? <span style={{ color: 'var(--bad)', fontSize: 12.5 }}>Doesn't render yet: {texErr}</span> : <span className="muted">The preview appears here.</span>}
          </div>
          <div className="row-flex" style={{ gap: 8, flexWrap: 'wrap' }}>
            <button className={`btn${source !== 'claude' && local && local.verdict !== 'ok' ? ' pri' : ''}`} disabled={busy} onClick={() => void askClaude()} title="Read the image with Claude (your Claude plan, via Claude Code)">
              {source === 'claude' ? 'Ask Claude again' : 'Ask Claude'}
            </button>
            <span className="grow" />
            <button className="btn" disabled={busy || !latex.trim() || !renders(latex)} onClick={() => insert(false)} title="Insert as inline maths (Ctrl+Shift+Enter)">Insert $…$</button>
            <button className={`btn${source === 'claude' || local?.verdict === 'ok' ? ' pri' : ''}`} disabled={busy || !latex.trim() || !renders(latex)} onClick={() => insert(true)} title="Insert as a maths block (Ctrl+Enter)">Insert $$ block $$</button>
          </div>
        </>
      )}
    </Modal>
  )
}

function Verdict({ local, source }: { local: LocalRead | null; source: 'local' | 'claude' | null }): ReactNode {
  if (source === 'claude') return <span style={{ fontSize: 12.5, color: 'var(--ok)' }}>✓ Read by Claude. Check it against the image; edit if needed.</span>
  if (!local) return null
  const secs = (local.ms / 1000).toFixed(1)
  if (local.verdict === 'ok') return <span style={{ fontSize: 12.5, color: 'var(--ok)' }}>✓ Read on this computer in {secs} s. Check it against the image; edit if needed.</span>
  if (local.verdict === 'unsure')
    return (
      <span style={{ fontSize: 12.5, color: 'var(--accent)' }}>
        Read, but not sure about {local.unsure.map((u, i) => <code key={i} style={{ margin: '0 2px' }}>{u}</code>)}. Check those bits, or Ask Claude.
      </span>
    )
  const why = {
    text: 'This looks like text, not maths.',
    unreadable: 'Couldn’t read this confidently: it may be too small, blurry or unusual. Below is its best guess.',
    invalid: 'Couldn’t read all of it (is part of the maths cut off?). Below is what it got.',
    empty: 'Couldn’t find any maths in this image.'
  }[local.reason ?? 'unreadable']
  return <span style={{ fontSize: 12.5, color: 'var(--bad)' }}>{why} Ask Claude, or type the LaTeX yourself.</span>
}
