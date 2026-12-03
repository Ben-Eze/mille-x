// P5.2 · Live preview for the notes editor (CodeMirror 6). While you type, markdown renders in place and the source
// comes back wherever the cursor is:
//   - bullets: "-", "*", "+" show as • / ◦ / ▪ by depth; "- [ ]" / "- [x]" show as a clickable checkbox
//   - code: fenced blocks get a code background, a mono font and syntax highlighting (python, js/ts, json, …);
//     `inline code` is mono with a tint
//   - maths: $x^2$ renders inline and $$…$$ on its own lines renders as a display block (KaTeX); while the cursor is
//     inside a block, a live preview sits under it
// Formatting commands (bullets, tasks, code, maths) are exported for the Notes toolbar and the command registry.
//   - *bold* (single asterisks) is bold, like **bold**; _underscores_ are italic
//   - images: ![alt](path) shows the picture; paste or drop an image to save it next to the note and embed it
// Keys (Windows): Ctrl+L selects the line; Alt+←/→ go to the start/end of the line (Shift extends the selection).
import { EditorSelection, Prec, StateEffect, StateField, type EditorState, type Extension, type Range, type Transaction } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, WidgetType, keymap, type DecorationSet } from '@codemirror/view'
import { cursorLineBoundaryBackward, cursorLineBoundaryForward, selectLine, selectLineBoundaryBackward, selectLineBoundaryForward } from '@codemirror/commands'
import { LanguageDescription, syntaxTree } from '@codemirror/language'
import type { CompletionContext, CompletionResult } from '@codemirror/autocomplete'
import type { SyntaxNode } from '@lezer/common'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { python } from '@codemirror/lang-python'
import { javascript } from '@codemirror/lang-javascript'
import { json } from '@codemirror/lang-json'
import katex from 'katex'
import 'katex/dist/katex.min.css'
import { macrosVersion, onMacrosChange, texMacros } from './texMacros'
import { LIST_LINE, listKeys, markerFor } from './notesLists'

// ------------------------------------------------------------------ language

const codeLanguages = [
  LanguageDescription.of({ name: 'python', alias: ['py', 'python3'], support: python() }),
  LanguageDescription.of({ name: 'javascript', alias: ['js', 'jsx', 'mjs', 'node'], support: javascript({ jsx: true }) }),
  LanguageDescription.of({ name: 'typescript', alias: ['ts', 'tsx'], support: javascript({ jsx: true, typescript: true }) }),
  LanguageDescription.of({ name: 'json', alias: ['jsonc'], support: json() })
]

/** Markdown (GFM) with syntax highlighting inside fenced code blocks. Enter continues lists; Backspace undents. */
export const notesMarkdown = markdown({ base: markdownLanguage, codeLanguages })

// ------------------------------------------------------------------ KaTeX

const katexCache = new Map<string, string>()
let cacheVersion = -1
function renderTex(tex: string, display: boolean): string {
  // P5.6: rendered with the project's LaTeX macros; a change of macros empties the cache.
  if (cacheVersion !== macrosVersion()) {
    katexCache.clear()
    cacheVersion = macrosVersion()
  }
  const key = `${display ? 'D' : 'I'}${tex}`
  let html = katexCache.get(key)
  if (html === undefined) {
    try {
      html = katex.renderToString(tex, { displayMode: display, throwOnError: false, strict: 'ignore', macros: texMacros() })
    } catch {
      html = `<code>${tex.replace(/[<&]/g, (c) => (c === '<' ? '&lt;' : '&amp;'))}</code>`
    }
    if (katexCache.size > 500) katexCache.clear()
    katexCache.set(key, html)
  }
  return html
}

class MathWidget extends WidgetType {
  readonly macros = macrosVersion()
  constructor(readonly tex: string, readonly display: boolean, readonly preview = false) {
    super()
  }
  eq(o: MathWidget): boolean {
    return o.tex === this.tex && o.display === this.display && o.preview === this.preview && o.macros === this.macros
  }
  toDOM(): HTMLElement {
    const el = document.createElement(this.display ? 'div' : 'span')
    el.className = this.display ? `cm-md-math-block${this.preview ? ' preview' : ''}` : 'cm-md-math'
    el.innerHTML = renderTex(this.tex, this.display)
    if (!this.preview) el.title = 'Click to edit'
    return el
  }
  // Let clicks through so CodeMirror moves the cursor into the source, which reveals it.
  ignoreEvent(): boolean {
    return false
  }
}

// ------------------------------------------------------------------ bullets and checkboxes

const BULLETS = ['•', '◦', '▪']

class BulletWidget extends WidgetType {
  constructor(readonly depth: number) {
    super()
  }
  eq(o: BulletWidget): boolean {
    return o.depth === this.depth
  }
  toDOM(): HTMLElement {
    const el = document.createElement('span')
    el.className = 'cm-md-bullet'
    el.textContent = BULLETS[this.depth % BULLETS.length]
    return el
  }
  ignoreEvent(): boolean {
    return false
  }
}

class TaskWidget extends WidgetType {
  constructor(readonly done: boolean) {
    super()
  }
  eq(o: TaskWidget): boolean {
    return o.done === this.done
  }
  toDOM(view: EditorView): HTMLElement {
    const el = document.createElement('span')
    el.className = `cm-md-task${this.done ? ' on' : ''}`
    el.textContent = this.done ? '✓' : ''
    el.title = this.done ? 'Done · click to untick' : 'Click to tick'
    el.addEventListener('mousedown', (e) => {
      e.preventDefault()
      e.stopPropagation()
      const pos = view.posAtDOM(el)
      const line = view.state.doc.lineAt(pos)
      const m = /\[( |x|X)\]/.exec(line.text)
      if (!m) return
      const at = line.from + m.index + 1
      view.dispatch({ changes: { from: at, to: at + 1, insert: this.done ? ' ' : 'x' } })
    })
    return el
  }
  ignoreEvent(): boolean {
    return true
  }
}

// ------------------------------------------------------------------ images

/** Set by the Notes pane: turns a path written in the note into a URL, and saves pasted/dropped image bytes. */
interface NoteImages {
  resolve: (path: string) => string
  save: (bytes: Uint8Array, ext: string) => Promise<string>
}
let images: NoteImages | null = null
export const setNoteImages = (h: NoteImages | null): void => {
  images = h
}

class ImageWidget extends WidgetType {
  constructor(readonly src: string, readonly alt: string, readonly raw: string) {
    super()
  }
  eq(o: ImageWidget): boolean {
    return o.src === this.src && o.alt === this.alt && o.raw === this.raw
  }
  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('div')
    wrap.className = 'cm-md-img'
    const box = document.createElement('span')
    box.className = 'cm-md-img-box'
    const img = document.createElement('img')
    img.src = this.src
    img.alt = this.alt
    img.title = 'Click to edit the link'
    img.onload = img.onerror = () => view.requestMeasure()
    box.appendChild(img)
    wrap.appendChild(box)
    // P5.7: if the model reads this picture as maths, it shines now and then, and offers its LaTeX on hover.
    void import('./mathocr/ocr').then(({ detect }) =>
      detect(this.src).then((d) => {
        if (!d || !wrap.isConnected) return
        box.classList.add('has-tex')
        box.style.setProperty('--shine-delay', `${(Math.random() * 6).toFixed(1)}s`)
        const bar = document.createElement('span')
        bar.className = 'cm-md-img-tex'
        const btn = (label: string, title: string, how: 'above' | 'replace' | 'below'): void => {
          const b = document.createElement('button')
          b.textContent = label
          b.title = title
          b.onmousedown = (e) => {
            // Keep the cursor where it is (moving it onto the line would show the link instead of the picture).
            e.preventDefault()
            e.stopPropagation()
            placeTex(view, wrap, this.raw, d.latex, how)
          }
          bar.appendChild(b)
        }
        btn('LaTeX above', `Add the maths above the picture:\n${d.latex}`, 'above')
        btn('Convert to LaTeX', `Replace the picture with:\n${d.latex}`, 'replace')
        btn('LaTeX below', `Add the maths below the picture:\n${d.latex}`, 'below')
        box.appendChild(bar)
      })
    )
    return wrap
  }
  ignoreEvent(): boolean {
    return false
  }
}

/** Put the LaTeX read from a picture above it, below it, or in its place ($$ block, or $…$ if the picture sits in a line). */
function placeTex(view: EditorView, dom: HTMLElement, raw: string, tex: string, how: 'above' | 'replace' | 'below'): void {
  const { doc } = view.state
  const line = doc.lineAt(view.posAtDOM(dom))
  const at = line.text.indexOf(raw)
  if (at < 0) return
  const block = `$$\n${tex}\n$$`
  const alone = line.text.trim() === raw
  const change =
    how === 'above'
      ? { from: line.from, insert: `${block}\n` }
      : how === 'below'
        ? { from: line.to, insert: `\n${block}` }
        : alone
          ? { from: line.from, to: line.to, insert: block }
          : { from: line.from + at, to: line.from + at + raw.length, insert: `$${tex}$` }
  view.dispatch({ changes: change, userEvent: 'input' })
}

const IMAGE = /!\[([^\]\n]*)\]\(([^)\s]+)\)/g

const imageFiles = (dt: DataTransfer | null): File[] => (dt ? [...dt.files].filter((f) => f.type.startsWith('image/')) : [])

async function insertImages(view: EditorView, files: File[], at: number | null): Promise<void> {
  if (!images) return
  const links: string[] = []
  for (const f of files) {
    const ext = (f.type.split('/')[1] ?? 'png').replace('jpeg', 'jpg').replace('svg+xml', 'svg')
    try {
      const rel = await images.save(new Uint8Array(await f.arrayBuffer()), ext)
      const alt = f.name && !/^image\.\w+$/i.test(f.name) ? f.name.replace(/\.\w+$/, '').replace(/[[\]]/g, '') : 'image'
      links.push(`![${alt}](${rel})`)
    } catch (e) {
      console.error('saving pasted image failed', e)
    }
  }
  if (!links.length) return
  const { state } = view
  const r = at === null ? state.selection.main : EditorSelection.cursor(Math.min(at, state.doc.length))
  const line = state.doc.lineAt(r.from)
  const lead = state.sliceDoc(line.from, r.from).trim() ? '\n' : ''
  const insert = `${lead}${links.join('\n')}\n`
  view.dispatch({ changes: { from: r.from, to: r.to, insert }, selection: EditorSelection.cursor(r.from + insert.length), scrollIntoView: true, userEvent: 'input.paste' })
}

const imageInput = EditorView.domEventHandlers({
  paste(e, view) {
    const files = imageFiles(e.clipboardData)
    // Office apps put a picture of copied text on the clipboard too: when there's text, paste the text.
    if (!files.length || e.clipboardData?.getData('text/plain').trim()) return false
    e.preventDefault()
    void insertImages(view, files, null)
    return true
  },
  drop(e, view) {
    const files = imageFiles(e.dataTransfer)
    if (!files.length) return false
    e.preventDefault()
    void insertImages(view, files, view.posAtCoords({ x: e.clientX, y: e.clientY }))
    return true
  }
})

// ------------------------------------------------------------------ keys

const notesKeys = Prec.high(
  keymap.of([
    { key: 'Mod-l', run: selectLine, preventDefault: true },
    { key: 'Alt-ArrowLeft', run: cursorLineBoundaryBackward, shift: selectLineBoundaryBackward, preventDefault: true },
    { key: 'Alt-ArrowRight', run: cursorLineBoundaryForward, shift: selectLineBoundaryForward, preventDefault: true }
  ])
)

// ------------------------------------------------------------------ decorations

const touches = (state: EditorState, from: number, to: number): boolean =>
  state.selection.ranges.some((r) => r.from <= to && r.to >= from)

const lineDeco = (cls: string): Decoration => Decoration.line({ class: cls })
const inlineCodeMark = Decoration.mark({ class: 'cm-md-icode' })
const doneMark = Decoration.mark({ class: 'cm-md-done' })
const boldMark = Decoration.mark({ class: 'cm-md-bold' })

// $x^2$ · not "$5 and $10": no space just inside the dollars, no digit straight after the closing one.
const INLINE_MATH = /(?<![\\$])\$(?=[^\s$])([^$\n]*?[^\s\\$])\$(?![$\d])|(?<![\\$])\$([^\s$\\])\$(?![$\d])/g
const BLOCK_MATH = /(?<!\\)\$\$([\s\S]+?)\$\$/g

function build(state: EditorState): DecorationSet {
  const doc = state.doc
  const text = doc.toString()
  const out: Range<Decoration>[] = []
  const skip: [number, number][] = [] // code: no maths or bullets inside

  syntaxTree(state).iterate({
    enter: (n) => {
      // An "indented code block" that starts with a list marker is a nested a) / i) list, not code.
      if (n.name === 'CodeBlock' && LIST_LINE.test(doc.lineAt(n.from).text)) return false
      if (n.name === 'FencedCode' || n.name === 'CodeBlock') {
        skip.push([n.from, n.to])
        const first = doc.lineAt(n.from).number
        const last = doc.lineAt(n.to).number
        for (let l = first; l <= last; l++) {
          const fence = n.name === 'FencedCode' && (l === first || l === last)
          const cls = ['cm-md-code', l === first ? 'first' : '', l === last ? 'last' : '', fence ? 'fence' : ''].filter(Boolean).join(' ')
          out.push(lineDeco(cls).range(doc.line(l).from))
        }
        return false
      }
      if (n.name === 'InlineCode') {
        skip.push([n.from, n.to])
        out.push(inlineCodeMark.range(n.from, n.to))
        return false
      }
      // *single asterisks* are bold here (markdown would make them italic); _underscores_ stay italic.
      if (n.name === 'Emphasis' && doc.sliceString(n.from, n.from + 1) === '*') out.push(boldMark.range(n.from, n.to))
      if (n.name === 'ListMark' && n.node.parent?.parent?.name === 'BulletList') {
        const item = n.node.parent
        let depth = 0
        for (let p = item.parent; p; p = p.parent) if (p.name === 'BulletList' || p.name === 'OrderedList') depth++
        const task = item.getChild('Task')
        const marker = task?.getChild('TaskMarker')
        if (marker) {
          const end = Math.min(marker.to + 1, doc.lineAt(marker.to).to)
          if (!touches(state, n.from, end)) {
            const done = /x/i.test(doc.sliceString(marker.from, marker.to))
            out.push(Decoration.replace({ widget: new TaskWidget(done) }).range(n.from, end))
            if (done && task && end < task.to) out.push(doneMark.range(end, Math.min(task.to, doc.lineAt(end).to)))
          }
        } else if (!touches(state, n.from, n.to)) {
          out.push(Decoration.replace({ widget: new BulletWidget(depth - 1) }).range(n.from, n.to))
        }
      }
    }
  })

  const inSkip = (a: number, b: number): boolean => skip.some(([f, t]) => a < t && b > f)
  const blocks: [number, number][] = []

  for (const m of text.matchAll(BLOCK_MATH)) {
    const from = m.index!
    const to = from + m[0].length
    if (inSkip(from, to)) continue
    blocks.push([from, to])
    const tex = m[1].trim()
    if (!tex) continue
    const a = doc.lineAt(from)
    const b = doc.lineAt(to)
    const ownLines = text.slice(a.from, from).trim() === '' && text.slice(to, b.to).trim() === ''
    if (touches(state, from, to)) {
      // Editing: keep the source and show a live preview underneath.
      if (ownLines) out.push(Decoration.widget({ widget: new MathWidget(tex, true, true), block: true, side: 1 }).range(b.to))
    } else if (ownLines) {
      out.push(Decoration.replace({ widget: new MathWidget(tex, true), block: true }).range(a.from, b.to))
    } else if (a.number === b.number) {
      out.push(Decoration.replace({ widget: new MathWidget(tex, true) }).range(from, to))
    }
  }

  for (const m of text.matchAll(INLINE_MATH)) {
    const from = m.index!
    const to = from + m[0].length
    if (inSkip(from, to) || blocks.some(([f, t]) => from < t && to > f) || touches(state, from, to)) continue
    out.push(Decoration.replace({ widget: new MathWidget(m[1] ?? m[2], false) }).range(from, to))
  }

  if (images) {
    for (const m of text.matchAll(IMAGE)) {
      const from = m.index!
      const to = from + m[0].length
      if (inSkip(from, to)) continue
      const line = doc.lineAt(from)
      const w = new ImageWidget(images.resolve(m[2]), m[1], m[0])
      // An image on its own line replaces the line until the cursor goes there; otherwise it shows under the line.
      if (line.text.trim() === m[0] && !touches(state, line.from, line.to)) out.push(Decoration.replace({ widget: w, block: true }).range(line.from, line.to))
      else out.push(Decoration.widget({ widget: w, block: true, side: 1 }).range(line.to))
    }
  }

  return Decoration.set(out, true)
}

/** Macros changed (Settings › Macros): re-render the maths in every open notes editor. */
const macrosChanged = StateEffect.define<null>()
const macrosWatch = ViewPlugin.define((view) => {
  const off = onMacrosChange(() => view.dispatch({ effects: macrosChanged.of(null) }))
  return { destroy: off }
})

const livePreview = StateField.define<DecorationSet>({
  create: build,
  update: (deco, tr: Transaction) =>
    tr.docChanged || tr.selection || syntaxTree(tr.state) !== syntaxTree(tr.startState) || tr.effects.some((e) => e.is(macrosChanged)) ? build(tr.state) : deco,
  provide: (f) => EditorView.decorations.from(f)
})

const liveTheme = EditorView.theme({
  '.cm-scroller': { fontFamily: "Inter, 'Segoe UI', sans-serif", lineHeight: '1.7' },
  '.cm-content': { fontSize: '14px', maxWidth: '820px' },
  '.cm-md-code': { fontFamily: "'JetBrains Mono', Consolas, monospace", fontSize: '12.5px', backgroundColor: 'rgba(255,255,255,.045)', padding: '0 14px !important', lineHeight: '1.6' },
  '.cm-md-code.first': { borderTopLeftRadius: '7px', borderTopRightRadius: '7px', paddingTop: '4px !important' },
  '.cm-md-code.last': { borderBottomLeftRadius: '7px', borderBottomRightRadius: '7px', paddingBottom: '4px !important' },
  '.cm-md-code.fence': { color: '#5A636E', fontSize: '11.5px' },
  '.cm-md-icode': { fontFamily: "'JetBrains Mono', Consolas, monospace", fontSize: '0.88em', color: '#F2A541', backgroundColor: 'rgba(242,165,65,.09)', borderRadius: '4px', padding: '1px 3px' },
  '.cm-md-bullet': { display: 'inline-block', width: '0.9em', color: '#F2A541', fontWeight: '700', textAlign: 'center' },
  '.cm-md-task': {
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '14px', height: '14px', marginRight: '6px',
    verticalAlign: '-2px', border: '1.5px solid #5A636E', borderRadius: '4px', fontSize: '10px', fontWeight: '800', color: '#0E1114', cursor: 'pointer'
  },
  '.cm-md-task.on': { backgroundColor: '#7FD48A', borderColor: '#7FD48A' },
  '.cm-md-done': { color: '#7D8794', textDecoration: 'line-through' },
  '.cm-md-bold': { fontWeight: '700', fontStyle: 'normal', color: '#E6E8EB' },
  '.cm-md-bold span': { fontStyle: 'normal' },
  '.cm-md-img': { padding: '6px 0' },
  '.cm-md-img img': { maxWidth: '100%', maxHeight: '480px', borderRadius: '8px', border: '1px solid #2A3038', display: 'block', cursor: 'text' },
  // P5.7: a picture the model reads as maths. Now and then a glossy, faintly holographic sheen sweeps across it (like
  // a sticker catching the light); on hover, three buttons put its LaTeX above, in place of, or below it.
  '.cm-md-img-box': { position: 'relative', display: 'inline-block', maxWidth: '100%', verticalAlign: 'top', borderRadius: '8px' },
  '.cm-md-img-box.has-tex::after': {
    content: '""', position: 'absolute', top: '0', left: '0', right: '0', bottom: '0', pointerEvents: 'none', borderRadius: '8px',
    background: 'linear-gradient(115deg, transparent 30%, rgba(140,190,255,.28) 42%, rgba(255,255,255,.85) 50%, rgba(255,170,225,.28) 58%, transparent 70%)',
    backgroundSize: '300% 100%', backgroundRepeat: 'no-repeat', backgroundPosition: '150% 0',
    animation: 'millex-shine 9s ease-in-out infinite', animationDelay: 'var(--shine-delay, 0s)'
  },
  '.cm-md-img-box.has-tex img': { animation: 'millex-lift 9s ease-in-out infinite', animationDelay: 'var(--shine-delay, 0s)' },
  '.cm-md-img-tex': {
    // Just under the picture, so it never hides the maths you're checking it against.
    position: 'absolute', top: 'calc(100% + 4px)', left: '50%', transform: 'translateX(-50%)', display: 'flex', gap: '4px', padding: '4px',
    background: 'rgba(14,17,20,.88)', border: '1px solid #3A424D', borderRadius: '8px', opacity: '0', pointerEvents: 'none',
    transition: 'opacity .15s', whiteSpace: 'nowrap', zIndex: '2'
  },
  '.cm-md-img-box:hover .cm-md-img-tex': { opacity: '1', pointerEvents: 'auto' },
  // a bridge over the gap, so moving the mouse down to the buttons doesn't lose the hover
  '.cm-md-img-tex::before': { content: '""', position: 'absolute', left: '0', right: '0', top: '-8px', height: '8px' },
  '.cm-md-img-tex button': {
    font: "500 12px Inter, 'Segoe UI', sans-serif", color: '#E6E8EB', background: 'transparent', border: '0', borderRadius: '5px',
    padding: '4px 9px', cursor: 'pointer'
  },
  '.cm-md-img-tex button:hover': { background: 'rgba(242,165,65,.18)', color: '#F2A541' },
  '.cm-md-math': { cursor: 'text', padding: '0 1px' },
  '.cm-md-math .katex': { fontSize: '1.08em' },
  '.cm-md-math-block': { cursor: 'text', padding: '6px 0', overflowX: 'auto', overflowY: 'hidden' },
  '.cm-md-math-block .katex-display': { margin: '0' },
  '.cm-md-math-block.preview': { opacity: '0.75', borderLeft: '2px solid #3A424D', paddingLeft: '10px', margin: '2px 0 6px' }
})

/** Everything the notes editor adds on top of the plain markdown editor. */
export function notesLive(): Extension {
  // Prec.high so the notes look (proportional prose) beats the shared code-editor theme.
  return [livePreview, macrosWatch, Prec.high(liveTheme), notesKeys, listKeys, imageInput, EditorView.domEventHandlers({ focus: (_e, view) => void (activeNotes = view) })]
}

// ------------------------------------------------------------------ formatting commands

/** Toggle a line prefix ("- ", "- [ ] ", "1. ", "a) ", "i) ") on every line of the selection. */
function toggleLines(view: EditorView, kind: 'bullet' | 'task' | 'number' | 'alpha' | 'roman'): boolean {
  const { state } = view
  const lines = new Set<number>()
  for (const r of state.selection.ranges) for (let l = state.doc.lineAt(r.from).number; l <= state.doc.lineAt(r.to).number; l++) lines.add(l)
  const has = { bullet: /^(\s*)[-*+] (?!\[[ xX]\] )/, task: /^(\s*)[-*+] \[[ xX]\] /, number: /^(\s*)\d+[.)] /, alpha: /^(\s*)[a-z]\) /i, roman: /^(\s*)[ivxlcdm]+\) /i }[kind]
  const any = /^(\s*)([-*+] (\[[ xX]\] )?|\d+[.)] |[a-zA-Z]\) |[ivxlcdmIVXLCDM]+\) )/
  const all = [...lines].every((n) => has.test(state.doc.line(n).text))
  let i = 1
  const changes = [...lines].map((n) => {
    const line = state.doc.line(n)
    const m = any.exec(line.text)
    const indent = /^\s*/.exec(line.text)![0]
    const prefix = kind === 'bullet' ? '- ' : kind === 'task' ? '- [ ] ' : `${markerFor(kind === 'number' ? 'num' : kind, i++)} `
    const from = line.from + indent.length
    const to = m ? line.from + m[0].length : from
    return { from, to, insert: all ? '' : prefix }
  })
  dispatchKeepingText(view, changes)
  return true
}

/** Apply line-prefix changes with the cursor staying with the text: a cursor at the start of the line (or inside
 *  the old prefix) ends up after the new prefix, not before it. */
function dispatchKeepingText(view: EditorView, changes: { from: number; to: number; insert: string }[]): void {
  const set = view.state.changes(changes)
  view.dispatch({ changes: set, selection: view.state.selection.map(set, 1), scrollIntoView: true, userEvent: 'input.format' })
}

export const toggleBullet = (v: EditorView): boolean => toggleLines(v, 'bullet')
export const toggleTask = (v: EditorView): boolean => toggleLines(v, 'task')
export const toggleNumbered = (v: EditorView): boolean => toggleLines(v, 'number')
export const toggleLettered = (v: EditorView): boolean => toggleLines(v, 'alpha')
export const toggleRoman = (v: EditorView): boolean => toggleLines(v, 'roman')

/** Wrap each selection in `open`…`close`, or insert the pair with the cursor between. */
function wrap(view: EditorView, open: string, close: string): boolean {
  view.dispatch(
    view.state.changeByRange((r) => {
      const sel = view.state.sliceDoc(r.from, r.to)
      if (sel.startsWith(open) && sel.endsWith(close) && sel.length >= open.length + close.length) {
        const inner = sel.slice(open.length, sel.length - close.length)
        return { changes: { from: r.from, to: r.to, insert: inner }, range: EditorSelection.range(r.from, r.from + inner.length) }
      }
      // The markers sit just outside the selection (e.g. select a bold word and press Ctrl+B again): remove them.
      const doc = view.state.doc
      if (!r.empty && r.from >= open.length && r.to + close.length <= doc.length && view.state.sliceDoc(r.from - open.length, r.from) === open && view.state.sliceDoc(r.to, r.to + close.length) === close) {
        return {
          changes: [{ from: r.from - open.length, to: r.from }, { from: r.to, to: r.to + close.length }],
          range: EditorSelection.range(r.from - open.length, r.to - open.length)
        }
      }
      return {
        changes: [{ from: r.from, insert: open }, { from: r.to, insert: close }],
        range: r.empty ? EditorSelection.cursor(r.from + open.length) : EditorSelection.range(r.from + open.length, r.to + open.length)
      }
    }),
    { scrollIntoView: true, userEvent: 'input.format' }
  )
  return true
}

/** Insert a block on its own lines with the cursor inside: wraps a multi-line selection, fills an empty line, or
 *  goes below the current line. */
function block(view: EditorView, open: string, close: string): boolean {
  const { state } = view
  const r = state.selection.main
  const a = state.doc.lineAt(r.from)
  const b = state.doc.lineAt(r.to)
  let from: number, to: number, lead: string, body: string, tail: string
  if (!r.empty && a.number !== b.number) [from, to, lead, body, tail] = [a.from, b.to, '', state.sliceDoc(a.from, b.to), '']
  else if (!r.empty) [from, to, lead, body, tail] = [r.from, r.to, '\n', state.sliceDoc(r.from, r.to), '\n']
  else if (!a.text.trim()) [from, to, lead, body, tail] = [a.from, a.to, '', '', '']
  else [from, to, lead, body, tail] = [a.to, a.to, '\n\n', '', '']
  const insert = `${lead}${open}\n${body}\n${close}${tail}`
  view.dispatch({
    changes: { from, to, insert },
    selection: EditorSelection.cursor(from + lead.length + open.length + 1 + body.length),
    scrollIntoView: true,
    userEvent: 'input.format'
  })
  return true
}

export const insertInlineCode = (v: EditorView): boolean => wrap(v, '`', '`')
export const insertInlineMath = (v: EditorView): boolean => wrap(v, '$', '$')
export const insertCodeBlock = (v: EditorView): boolean => {
  const r = v.state.selection.main
  // A selection inside one line becomes inline code; otherwise a fenced block.
  if (!r.empty && v.state.doc.lineAt(r.from).number === v.state.doc.lineAt(r.to).number) return wrap(v, '`', '`')
  return block(v, '```python', '```')
}
export const insertMathBlock = (v: EditorView): boolean => block(v, '$$', '$$')
/** Ctrl+B / Ctrl+I: *bold* (single asterisks are bold in mille-X) and _italic_; again to remove. */
export const toggleBold = (v: EditorView): boolean => wrap(v, '*', '*')
export const toggleItalic = (v: EditorView): boolean => wrap(v, '_', '_')

/** Ctrl+Alt+1/2/3: make the selected lines # / ## / ### headings (the same level again, or 0, makes them plain). */
export function setHeading(view: EditorView, level: number): boolean {
  const { state } = view
  const lines = new Set<number>()
  for (const r of state.selection.ranges) for (let l = state.doc.lineAt(r.from).number; l <= state.doc.lineAt(r.to).number; l++) lines.add(l)
  const all = level > 0 && [...lines].every((n) => new RegExp(`^#{${level}}\\s`).test(state.doc.line(n).text))
  const changes = [...lines].map((n) => {
    const line = state.doc.line(n)
    const m = /^#{1,6}\s+/.exec(line.text)
    return { from: line.from, to: line.from + (m ? m[0].length : 0), insert: all || level === 0 ? '' : '#'.repeat(level) + ' ' }
  })
  dispatchKeepingText(view, changes)
  return true
}

const prefixLine = (prefix: string) => (view: EditorView): boolean => {
  const line = view.state.doc.lineAt(view.state.selection.main.head)
  view.dispatch({ changes: { from: line.from, insert: prefix }, userEvent: 'input.format' })
  return true
}
const insertText = (text: string) => (view: EditorView): boolean => {
  const r = view.state.selection.main
  view.dispatch({ changes: { from: r.from, to: r.to, insert: text }, selection: EditorSelection.cursor(r.from + text.length), userEvent: 'input' })
  return true
}

// ------------------------------------------------------------------ \ commands

/** Type \ and a few letters, Enter: \codeblock, \inline (maths), \maths (block), \code, \h1, \bullet, \task, … */
const SLASH: { name: string; detail: string; run: (v: EditorView) => boolean }[] = [
  { name: 'codeblock', detail: '``` code block', run: insertCodeBlockFenced },
  { name: 'code', detail: '`inline code`', run: insertInlineCode },
  { name: 'inline', detail: '$ inline maths $', run: insertInlineMath },
  { name: 'maths', detail: '$$ maths block $$', run: insertMathBlock },
  { name: 'h1', detail: '# Heading 1', run: (v) => setHeading(v, 1) },
  { name: 'h2', detail: '## Heading 2', run: (v) => setHeading(v, 2) },
  { name: 'h3', detail: '### Heading 3', run: (v) => setHeading(v, 3) },
  { name: 'bullet', detail: '• bullet list', run: toggleBullet },
  { name: 'numbered', detail: '1. numbered list', run: toggleNumbered },
  { name: 'lettered', detail: 'a) lettered list', run: toggleLettered },
  { name: 'roman', detail: 'i) roman-numeral list', run: toggleRoman },
  { name: 'task', detail: '☐ checklist', run: toggleTask },
  { name: 'quote', detail: '> quote', run: prefixLine('> ') },
  { name: 'bold', detail: '*bold*', run: toggleBold },
  { name: 'italic', detail: '_italic_', run: toggleItalic },
  { name: 'divider', detail: '--- line', run: insertText('\n---\n') },
  { name: 'imglatex', detail: 'image → LaTeX…', run: () => (void import('@/commands/registry').then((m) => m.run('notes.imgLatex', 'key')), true) },
  { name: 'today', detail: 'today’s date', run: (v) => insertText(new Date().toISOString().slice(0, 10))(v) }
]

function insertCodeBlockFenced(v: EditorView): boolean {
  return block(v, '```python', '```')
}

/** True inside code or maths, where a backslash is LaTeX or code, not a command. */
function inCodeOrMaths(state: EditorState, pos: number): boolean {
  for (let n: SyntaxNode | null = syntaxTree(state).resolveInner(pos, -1); n; n = n.parent) {
    if (['FencedCode', 'CodeBlock', 'InlineCode', 'CodeText'].includes(n.name)) return true
  }
  const before = state.sliceDoc(0, pos)
  if (((before.match(/(?<!\\)\$\$/g) ?? []).length & 1) === 1) return true // inside a $$ … $$ block
  const line = state.doc.lineAt(pos)
  const onLine = state.sliceDoc(line.from, pos).replace(/(?<!\\)\$\$/g, '')
  return ((onLine.match(/(?<!\\)\$/g) ?? []).length & 1) === 1 // inside $ … $
}

/** Completion source for \ commands (used by the Notes editor alongside @cite and [[links). */
export function slashCompletions(ctx: CompletionContext): CompletionResult | null {
  const m = ctx.matchBefore(/\\[a-z0-9]*/i)
  if (!m) return null
  if (m.from > 0 && !/\s/.test(ctx.state.sliceDoc(m.from - 1, m.from))) return null
  if (inCodeOrMaths(ctx.state, m.from)) return null
  return {
    from: m.from,
    validFor: /^\\[a-z0-9]*$/i,
    options: SLASH.map((c) => ({
      label: `\\${c.name}`,
      detail: c.detail,
      apply: (view: EditorView, _c: unknown, from: number, to: number) => {
        view.dispatch({ changes: { from, to, insert: '' } })
        c.run(view)
      }
    }))
  }
}

// ------------------------------------------------------------------ the editor the commands act on

let activeNotes: EditorView | null = null
export const setActiveNotesView = (v: EditorView | null): void => {
  activeNotes = v
}
export const activeNotesView = (): EditorView | null => (activeNotes && activeNotes.dom.isConnected ? activeNotes : null)
