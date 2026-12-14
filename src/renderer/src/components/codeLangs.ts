// P5.16 / P6.2 · Syntax highlighting by language: the code files beside notes (JSON, YAML, HTML, Python, C++,
// JavaScript, Overleaf/LaTeX), the Code pane, and fenced code blocks in notes (```yaml, ```cpp, ```latex…).
import type { Extension } from '@codemirror/state'
import { LanguageDescription, LanguageSupport, StreamLanguage } from '@codemirror/language'
import { python } from '@codemirror/lang-python'
import { javascript } from '@codemirror/lang-javascript'
import { json } from '@codemirror/lang-json'
import { html } from '@codemirror/lang-html'
import { yaml } from '@codemirror/legacy-modes/mode/yaml'
import { cpp } from '@codemirror/legacy-modes/mode/clike'
import { stex } from '@codemirror/legacy-modes/mode/stex'

const yamlLang = new LanguageSupport(StreamLanguage.define(yaml))
const cppLang = new LanguageSupport(StreamLanguage.define(cpp))
const texLang = new LanguageSupport(StreamLanguage.define(stex))

/** The highlighting for a language id (shared/noteFiles CODE_LANGS, plus typescript). */
export function langSupport(lang: string): Extension {
  switch (lang) {
    case 'python': return python()
    case 'javascript': return javascript({ jsx: true })
    case 'typescript': return javascript({ jsx: true, typescript: true })
    case 'json': return json()
    case 'html': return html()
    case 'yaml': return yamlLang
    case 'cpp': return cppLang
    case 'latex': return texLang
    default: return []
  }
}

/** For fenced code blocks in notes: ```<name or alias> */
export const codeLanguages = [
  LanguageDescription.of({ name: 'python', alias: ['py', 'python3'], support: python() }),
  LanguageDescription.of({ name: 'javascript', alias: ['js', 'jsx', 'mjs', 'node'], support: javascript({ jsx: true }) }),
  LanguageDescription.of({ name: 'typescript', alias: ['ts', 'tsx'], support: javascript({ jsx: true, typescript: true }) }),
  LanguageDescription.of({ name: 'json', alias: ['jsonc'], support: json() }),
  LanguageDescription.of({ name: 'html', alias: ['htm', 'xml', 'svg'], support: html() }),
  LanguageDescription.of({ name: 'yaml', alias: ['yml'], support: yamlLang }),
  LanguageDescription.of({ name: 'cpp', alias: ['c++', 'c', 'h', 'hpp', 'cc'], support: cppLang }),
  LanguageDescription.of({ name: 'latex', alias: ['tex', 'overleaf', 'bib'], support: texLang })
]
