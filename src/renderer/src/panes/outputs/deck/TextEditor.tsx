// P10.5.5 · a markdown text box being edited: the Notes editor (live preview, maths, chips, lists, tables, the Notes
// keys and right-click menu) laid over the box, at its size, font, colour and alignment, so typing looks like the slide.
// Esc or a click elsewhere puts it back (DeckEditor renders the markdown into the box); Ctrl+B and the rest are the
// Notes keys while it has focus (it's the active notes view).
import { useEffect, useMemo, useRef, type CSSProperties, type ReactNode } from 'react'
import { tooltips, type EditorView } from '@codemirror/view'
import type { CompletionSource } from '@codemirror/autocomplete'
import { CodeEditor } from '@/components/CodeEditor'
import { notesMarkdown, slashCompletions, slideText } from '@/components/notesLive'
import { NoteMenus } from '@/panes/notes/NoteMenus'
import { shortLabel, useData } from '@/state/data'

export interface TextLook {
  /** where the box is on the stage (CSS px) and its turn */
  left: number
  top: number
  width: number
  height: number
  rot: number
  style: CSSProperties
}

/** The layer the slide editor's popups are drawn in (one, in the window; light like the slide, deck.css). */
function tipLayer(): HTMLElement {
  let el = document.querySelector<HTMLElement>('body > .deck-tips')
  if (!el) {
    el = document.createElement('div')
    el.className = 'deck-tips'
    document.body.appendChild(el)
  }
  return el
}

export function TextEditor({ md, look, selectAll, caret, onChange, onDone }: { md: string; look: TextLook; selectAll?: boolean; caret?: number; onChange: (md: string) => void; onDone: (focus: boolean) => void }): ReactNode {
  const box = useRef<HTMLDivElement>(null)
  const done = useRef(onDone)
  done.current = onDone
  // its popups (the \ menu, @cites) go in the window, not in the slide: the stage would clip them to a few rows and give
  // them the slide's big text
  const ext = useMemo(() => [slideText(), tooltips({ parent: tipLayer() })], [])
  // @ cites from the library, / for the slash menu (as in a note)
  const complete: CompletionSource = (ctx) => {
    const slash = slashCompletions(ctx)
    if (slash) return slash
    const at = ctx.matchBefore(/@[\w-]*/)
    if (at && (at.from === 0 || /\s|\(/.test(ctx.state.sliceDoc(at.from - 1, at.from)))) {
      const items = useData.getState().data?.allItems ?? []
      return { from: at.from, validFor: /^@[\w-]*$/, options: items.filter((i) => i.key).map((i) => ({ label: `@${i.key}`, detail: shortLabel(i).slice(0, 48), apply: `@${i.key} ` })) }
    }
    return null
  }
  // a press anywhere else (the slide, the toolbar, another pane) ends the edit; menus and tooltips of the editor don't
  useEffect(() => {
    const down = (e: PointerEvent): void => {
      const t = e.target as Element | null
      if (!t || box.current?.contains(t) || t.closest('.popover, .cm-tooltip, .atd, .menu')) return
      done.current(false)
    }
    addEventListener('pointerdown', down, true)
    return () => removeEventListener('pointerdown', down, true)
  }, [])
  const ready = (v: EditorView | null): void => {
    if (!v) return
    v.focus()
    v.dispatch({ selection: selectAll ? { anchor: 0, head: v.state.doc.length } : { anchor: Math.min(caret ?? v.state.doc.length, v.state.doc.length) } })
  }
  return (
    <div
      ref={box}
      className="deck-mdedit"
      data-spec-id="P10.5.5"
      style={{ left: look.left, top: look.top, width: look.width, minHeight: look.height, transform: look.rot ? `rotate(${look.rot}deg)` : undefined, ...look.style }}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        // Esc (unless the editor used it: closing its completions, say) puts the text back on the slide
        if (e.key === 'Escape' && !e.defaultPrevented) {
          e.preventDefault()
          e.stopPropagation()
          done.current(true)
        }
      }}
    >
      <CodeEditor value={md} onChange={onChange} language={notesMarkdown} extensions={ext} gutter={false} completions={complete} onReady={ready} />
      <NoteMenus host={box} />
    </div>
  )
}
