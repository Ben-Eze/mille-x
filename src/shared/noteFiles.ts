// P5.16 · Files beside notes: code (JSON, YAML, HTML, Python, C++, JavaScript, Overleaf/LaTeX), CSV tables and images
// (PNG, SVG, JPG) kept in a project's notes\ folder with the notes, so notes can show and link them. A file is either a
// copy there, or linked: <file>.link, a small JSON pointing at the file on disk (followed as it changes; edits go
// to it only when allowed).

export type NoteKind = 'note' | 'code' | 'csv' | 'image'

export interface CodeLang {
  id: string
  label: string
  /** the extension a new file of this language gets */
  ext: string
}

/** The code languages offered for a new or pasted file, in the menu's order. */
export const CODE_LANGS: CodeLang[] = [
  { id: 'json', label: 'JSON', ext: 'json' },
  { id: 'yaml', label: 'YAML', ext: 'yaml' },
  { id: 'html', label: 'HTML', ext: 'html' },
  { id: 'python', label: 'Python', ext: 'py' },
  { id: 'cpp', label: 'C++', ext: 'cpp' },
  { id: 'javascript', label: 'JavaScript', ext: 'js' },
  { id: 'latex', label: 'Overleaf', ext: 'tex' }
]

const EXT: Record<string, { kind: NoteKind; lang?: string }> = {
  md: { kind: 'note' },
  json: { kind: 'code', lang: 'json' },
  yaml: { kind: 'code', lang: 'yaml' },
  yml: { kind: 'code', lang: 'yaml' },
  html: { kind: 'code', lang: 'html' },
  htm: { kind: 'code', lang: 'html' },
  py: { kind: 'code', lang: 'python' },
  cpp: { kind: 'code', lang: 'cpp' },
  cc: { kind: 'code', lang: 'cpp' },
  cxx: { kind: 'code', lang: 'cpp' },
  hpp: { kind: 'code', lang: 'cpp' },
  h: { kind: 'code', lang: 'cpp' },
  js: { kind: 'code', lang: 'javascript' },
  mjs: { kind: 'code', lang: 'javascript' },
  cjs: { kind: 'code', lang: 'javascript' },
  tex: { kind: 'code', lang: 'latex' },
  bib: { kind: 'code', lang: 'latex' },
  csv: { kind: 'csv' },
  tsv: { kind: 'csv' },
  png: { kind: 'image' },
  svg: { kind: 'image' },
  jpg: { kind: 'image' },
  jpeg: { kind: 'image' }
}

/** Every extension notes\ lists (for the file picker). */
export const NOTE_EXTS = Object.keys(EXT)

export const LINK = '.link'
export const isLink = (name: string): boolean => name.toLowerCase().endsWith(LINK)
/** The file's own name: a linked file's without .link ("methods/fit.py.link" → "fit.py"). */
export const fileTitle = (name: string): string => name.slice(name.lastIndexOf('/') + 1).replace(/\.link$/i, '')

/** What a file in notes\ is (null: not one the list shows). */
export function kindOf(name: string): { kind: NoteKind; lang?: string } | null {
  const ext = /\.([a-z0-9]+)$/i.exec(fileTitle(name))?.[1]?.toLowerCase()
  return (ext && EXT[ext]) || null
}

/** A file name's stem and extension(s): "fit.py.link" → ["fit", ".py.link"]. */
export function splitName(file: string): [string, string] {
  const m = /^(.*?)((\.[a-z0-9]+)?(\.link)?)$/i.exec(file)!
  return m[1] ? [m[1], m[2]] : [file, '']
}

/** A name typed for a file, keeping its type: no extension (or one the list doesn't show) gets the old one back. */
export function renamed(old: string, typed: string): string {
  const t = typed.trim().replace(/[<>:"/\\|?*]/g, '')
  if (!t) return ''
  const link = isLink(old)
  const bare = t.replace(/\.link$/i, '')
  const withExt = kindOf(bare) ? bare : `${bare}${splitName(fileTitle(old))[1]}`
  return link ? `${withExt}${LINK}` : withExt
}

/** P5.16 · Paste from clipboard: what text looks like (null: ask which language). */
export function guessType(text: string): string | null {
  const t = text.trim()
  if (!t) return null
  if (/^<svg[\s>]|^<\?xml[^>]*>\s*<svg/i.test(t)) return 'svg'
  if (/^[[{]/.test(t)) {
    try {
      JSON.parse(t)
      return 'json'
    } catch {
      /* not JSON */
    }
  }
  if (/^<(!doctype html|html|head|body|div|p|table|span|section|h[1-6])[\s>]/i.test(t)) return 'html'
  if (/\\(documentclass|begin\{|section\{|usepackage)/.test(t)) return 'latex'
  if (/^\s*#include\s*[<"]/m.test(t)) return 'cpp'
  if (/^\s*(def |class \w+(\(.*\))?:|import \w+|from \w+(\.\w+)* import )/m.test(t)) return 'python'
  if (/^\s*(const |let |function |export |import .* from ['"])|=>/m.test(t)) return 'javascript'
  const lines = t.split(/\r?\n/).filter((l) => l.trim())
  if (lines.length >= 2) {
    for (const sep of ['\t', ',', ';']) {
      const n = lines[0].split(sep).length
      if (n > 1 && lines.every((l) => l.split(sep).length === n)) return 'csv'
    }
  }
  if (lines.length >= 2 && lines.every((l) => /^\s*(- |#|[\w"'-]+\s*:(\s|$))/.test(l))) return 'yaml'
  return null
}

/** The extension for a language id or a guessed type. */
export const extFor = (lang: string): string => (lang === 'csv' ? 'csv' : lang === 'svg' ? 'svg' : CODE_LANGS.find((l) => l.id === lang)?.ext ?? 'txt')

/** P5.1 · a note's sub-notes live in the folder of its name beside it ("plan.md" → "plan/"), as pages do in a wiki;
 *  a folder with no note of its name is a plain folder. Not a note (a file beside notes): null. */
export const subNotesOf = (name: string): string | null => (/\.md$/i.test(name) && !isLink(name) ? name.slice(0, -3) : null)

/** The page a note is a sub-note of ("plan/step-1.md" → "plan.md"), if `has` says there's such a note. */
export function pageOf(name: string, has: (n: string) => boolean): string | null {
  const i = name.lastIndexOf('/')
  if (i < 0) return null
  const page = `${name.slice(0, i)}.md`
  return has(page) ? page : null
}

// P5.1 · Renaming a note: its title is its first line, so that line changes (a heading stays a heading of the same
// level); [[links]] to it in other notes follow, so they keep working.

/** The note's text with `title` as its first line. */
export function retitle(text: string, title: string): string {
  const t = title.replace(/\s+/g, ' ').trim()
  if (!t) return text
  const lines = text.split('\n')
  const i = lines.findIndex((l) => l.trim())
  if (i < 0) return `# ${t}\n`
  const h = /^(\s*#{1,6}\s+)/.exec(lines[i])
  lines[i] = h ? `${h[1]}${t}` : t
  return lines.join('\n')
}

/** The text with [[from]] (and [[from|shown as]]) pointing at `to`; null when nothing links to it. Not in code. */
export function relinkNote(text: string, from: string, to: string): string | null {
  const esc = from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re = new RegExp(`\\[\\[\\s*${esc}\\s*(\\|[^\\]]*)?\\]\\]`, 'gi')
  let fence = false
  let changed = false
  const out = text.split('\n').map((l) => {
    if (/^\s*```/.test(l)) fence = !fence
    if (fence || !re.test(l)) return l
    re.lastIndex = 0
    changed = true
    return l.replace(re, (_m, alias?: string) => `[[${to}${alias ?? ''}]]`)
  })
  return changed ? out.join('\n') : null
}
