// CodeMirror 6 editor used by Notes (P5.2, markdown) and Code (P6.2): highlighting, undo, search (Ctrl+F),
// bracket matching, and app-provided autocomplete (e.g. @cite and [[links]] in notes).
import { useEffect, useRef, type ReactNode } from 'react'
import { EditorState, Compartment, type Extension } from '@codemirror/state'
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection, placeholder as cmPlaceholder } from '@codemirror/view'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { bracketMatching, indentOnInput, syntaxHighlighting, HighlightStyle, foldGutter } from '@codemirror/language'
import { autocompletion, closeBrackets, completionKeymap, type CompletionSource } from '@codemirror/autocomplete'
import { searchKeymap, highlightSelectionMatches } from '@codemirror/search'
import { markdown } from '@codemirror/lang-markdown'
import { langSupport } from './codeLangs'
import { kindOf } from '@shared/noteFiles'
import { tags as t } from '@lezer/highlight'

const theme = EditorView.theme(
  {
    '&': { height: '100%', color: 'var(--code-text)', backgroundColor: 'transparent', fontSize: '13.5px' },
    '.cm-scroller': { fontFamily: "'JetBrains Mono', Consolas, monospace", lineHeight: '1.65' },
    '.cm-content': { caretColor: 'var(--accent)', padding: '10px 0' },
    '.cm-cursor': { borderLeftColor: 'var(--accent)', borderLeftWidth: '2px' },
    '&.cm-focused': { outline: 'none' },
    '.cm-selectionBackground, &.cm-focused .cm-selectionBackground, ::selection': { backgroundColor: 'rgba(127,184,255,.28) !important' },
    '.cm-activeLine': { backgroundColor: 'var(--line-veil)' },
    '.cm-gutters': { backgroundColor: 'transparent', color: 'var(--faint)', border: 'none' },
    '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--muted)' },
    '.cm-tooltip': { backgroundColor: 'var(--bg-pane)', border: '1px solid var(--line-strong)', borderRadius: '8px', overflow: 'hidden' },
    // (its own colour: the editor's is the code colour, which on the light theme is for a dark code background)
    '.cm-tooltip-autocomplete > ul': { maxWidth: 'min(620px, 92vw) !important' },
    '.cm-tooltip-autocomplete > ul > li': { padding: '4px 10px !important', fontFamily: 'Inter, sans-serif', fontSize: '12.5px', color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis' },
    '.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: 'var(--bg-sel)', color: 'var(--text)' },
    '.cm-completionDetail': { color: 'var(--accent)', fontFamily: "'JetBrains Mono', monospace", fontStyle: 'normal', marginLeft: '10px' },
    '.cm-panels': { backgroundColor: 'var(--bg-canvas)', color: 'var(--text)', borderTop: '1px solid var(--line)' },
    '.cm-panels input, .cm-panels button': { fontSize: '12px' },
    '.cm-searchMatch': { backgroundColor: 'rgba(242,165,65,.3)' },
    '.cm-foldPlaceholder': { backgroundColor: 'var(--bg-sel)', border: 'none', color: 'var(--muted)' }
  },
  { dark: true }
)

const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.controlKeyword, t.moduleKeyword, t.operatorKeyword], color: 'var(--tok-kw)' },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: 'var(--tok-prop)' },
  { tag: [t.string, t.special(t.string)], color: 'var(--tok-str)' },
  { tag: [t.number, t.bool, t.null], color: 'var(--tok-num)' },
  { tag: [t.comment, t.lineComment, t.blockComment], color: 'var(--tok-com)', fontStyle: 'italic' },
  { tag: [t.className, t.typeName], color: 'var(--tok-type)' },
  { tag: t.heading1, color: 'var(--text)', fontWeight: '700', fontSize: '1.35em' },
  { tag: t.heading2, color: 'var(--text)', fontWeight: '700', fontSize: '1.15em' },
  { tag: [t.heading3, t.heading4], color: 'var(--text)', fontWeight: '700' },
  { tag: t.strong, fontWeight: '700', color: 'var(--text)' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: [t.link, t.url], color: 'var(--blue)' },
  { tag: t.quote, color: 'var(--muted)' },
  // Inline code in notes is styled by notesLive (.cm-md-icode); colouring t.monospace here would also tint every
  // identifier inside fenced code blocks, which have their own language highlighting.
  { tag: [t.processingInstruction, t.meta], color: 'var(--tok-com)' }
])

export function languageFor(file: string): Extension {
  const ext = file.split('.').pop()?.toLowerCase() ?? ''
  if (ext === 'md' || ext === 'markdown') return markdown()
  if (['ts', 'tsx'].includes(ext)) return langSupport('typescript')
  const k = kindOf(file)
  return k?.lang ? langSupport(k.lang) : []
}

interface Props {
  value: string
  onChange?: (v: string) => void
  language?: Extension
  readOnly?: boolean
  gutter?: boolean
  completions?: CompletionSource
  placeholder?: string
  /** Called with 1-based [from, to] lines when the selection changes */
  onSelectLines?: (lines: [number, number] | null) => void
  /** Scroll to and highlight this line once */
  gotoLine?: number
  autoFocus?: boolean
  /** Extra extensions, fixed when the editor is created (e.g. notesLive) */
  extensions?: Extension
  /** Gets the EditorView once created (and null when destroyed), e.g. for toolbar commands */
  onReady?: (view: EditorView | null) => void
}

export function CodeEditor({ value, onChange, language, readOnly, gutter = true, completions, placeholder, onSelectLines, gotoLine, autoFocus, extensions, onReady }: Props): ReactNode {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const cb = useRef({ onChange, onSelectLines, completions })
  cb.current = { onChange, onSelectLines, completions }
  const langComp = useRef(new Compartment())

  useEffect(() => {
    if (!host.current) return
    const exts: Extension[] = [
      theme,
      syntaxHighlighting(highlight),
      history(),
      drawSelection(),
      highlightActiveLine(),
      highlightSelectionMatches(),
      bracketMatching(),
      closeBrackets(),
      indentOnInput(),
      EditorView.lineWrapping,
      keymap.of([...completionKeymap, ...searchKeymap, ...historyKeymap, indentWithTab, ...defaultKeymap]),
      langComp.current.of(language ?? []),
      EditorState.readOnly.of(!!readOnly),
      EditorView.updateListener.of((u) => {
        if (u.docChanged) cb.current.onChange?.(u.state.doc.toString())
        if (u.selectionSet && cb.current.onSelectLines) {
          const r = u.state.selection.main
          cb.current.onSelectLines(r.empty ? null : [u.state.doc.lineAt(r.from).number, u.state.doc.lineAt(r.to).number])
        }
      }),
      autocompletion({ override: [(ctx) => cb.current.completions?.(ctx) ?? null], icons: false })
    ]
    if (gutter) exts.push(lineNumbers(), highlightActiveLineGutter(), foldGutter())
    if (placeholder) exts.push(cmPlaceholder(placeholder))
    if (extensions) exts.push(extensions)
    const v = new EditorView({ state: EditorState.create({ doc: value, extensions: exts }), parent: host.current })
    view.current = v
    onReady?.(v)
    if (autoFocus) v.focus()
    return () => {
      onReady?.(null)
      v.destroy()
      view.current = null
    }
  }, [readOnly, gutter])

  // Replace the document when the value changes from outside (switching files), keeping edits otherwise.
  useEffect(() => {
    const v = view.current
    if (v && v.state.doc.toString() !== value) v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: value } })
  }, [value])

  useEffect(() => {
    view.current?.dispatch({ effects: langComp.current.reconfigure(language ?? []) })
  }, [language])

  useEffect(() => {
    const v = view.current
    if (!v || !gotoLine || gotoLine > v.state.doc.lines) return
    const line = v.state.doc.line(gotoLine)
    v.dispatch({ selection: { anchor: line.from, head: line.to }, effects: EditorView.scrollIntoView(line.from, { y: 'center' }) })
  }, [gotoLine])

  return <div ref={host} style={{ flex: 1, minHeight: 0, height: '100%', overflow: 'hidden' }} />
}
