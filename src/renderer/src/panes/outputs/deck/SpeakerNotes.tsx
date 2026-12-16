// P10.5.11 · speaker notes under the slide, written with the Notes editor (markdown: lists, bold, maths, chips), kept in
// the slide's <aside class="notes"> (source and rendering) and shown in the presenter view. Collapsible (the head
// toggles it; its height is dragged at the top edge and remembered).
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { tooltips } from '@codemirror/view'
import { CodeEditor } from '@/components/CodeEditor'
import { notesLive, notesMarkdown } from '@/components/notesLive'
import { Icon } from '@/components/iconSet'

export function SpeakerNotes({ md, open, hint, onToggle, onCommit, onFocus, onEsc }: {
  md: string
  open: boolean
  hint?: string
  onToggle: () => void
  /** what's typed, a moment after typing stops (and when leaving the editor) */
  onCommit: (md: string) => void
  onFocus: () => void
  onEsc: () => void
}): ReactNode {
  const [v, setV] = useState(md)
  const typed = useRef(md)
  const focused = useRef(false)
  const t = useRef<ReturnType<typeof setTimeout> | null>(null)
  const commit = useRef(onCommit)
  commit.current = onCommit
  const now = useRef(md)
  now.current = md
  // changed from outside (undo, another slide's notes moved here…) while not typing in it: shown
  useEffect(() => {
    if (!focused.current && md !== typed.current) {
      typed.current = md
      setV(md)
    }
  }, [md])
  const flush = (): void => {
    if (t.current) clearTimeout(t.current)
    t.current = null
    if (typed.current !== now.current) commit.current(typed.current)
  }
  useEffect(() => () => {
    if (t.current) {
      clearTimeout(t.current)
      commit.current(typed.current)
    }
  }, [])
  const [h, setH] = useState(() => Number(localStorage.getItem('millex.deck.notesH')) || 120)
  useEffect(() => localStorage.setItem('millex.deck.notesH', String(h)), [h])
  // as a note looks and behaves (live preview, the Notes keys)
  const ext = useMemo(() => [notesLive(), tooltips({ parent: document.body })], [])
  const first = md.split('\n').find((l) => l.trim())?.replace(/[#*_>`-]/g, '').trim() ?? ''
  return (
    <div className={`deck-notes${open ? ' open' : ''}`} data-spec-id="P10.5.11">
      {open && (
        <div
          className="deck-notes-grip"
          onPointerDown={(e) => {
            const y0 = e.clientY
            const h0 = h
            const move = (ev: PointerEvent): void => setH(Math.max(60, Math.min(420, h0 + (y0 - ev.clientY))))
            const up = (): void => {
              removeEventListener('pointermove', move)
              removeEventListener('pointerup', up)
            }
            addEventListener('pointermove', move)
            addEventListener('pointerup', up)
          }}
        />
      )}
      <button className="deck-notes-head" onClick={onToggle} title={`Speaker notes${hint ? `  (${hint})` : ''}`} aria-label="Speaker notes">
        <Icon name="spknotes" size={14} />
        {!open && first && <span className="deck-notes-peek">{first}</span>}
        <span className="grow" />
        <Icon name={open ? 'down' : 'up'} size={12} />
      </button>
      {open && (
        <div
          className="deck-notes-ed"
          style={{ height: h }}
          onFocus={() => {
            focused.current = true
            onFocus()
          }}
          onBlur={(e) => {
            if (e.currentTarget.contains(e.relatedTarget as Node)) return
            focused.current = false
            flush()
          }}
          onKeyDown={(e) => {
            e.stopPropagation()
            if (e.key === 'Escape' && !e.defaultPrevented) {
              flush()
              onEsc()
            }
          }}
        >
          <CodeEditor
            value={v}
            language={notesMarkdown}
            gutter={false}
            extensions={ext}
            onChange={(x) => {
              typed.current = x
              if (t.current) clearTimeout(t.current)
              t.current = setTimeout(flush, 500)
            }}
          />
        </div>
      )}
    </div>
  )
}
