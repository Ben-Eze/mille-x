// P5.6 · LaTeX macros for notes: \vec{x} → \mathbf{x}. Global ones live in the research root (macros.json, so every
// project and every computer sees them); a project's own in projects/<slug>/macros.json and win over global ones.
// Each file is a plain map from macro name to its expansion, in KaTeX's form: { "\\vec": "\\mathbf{#1}" }.

export type Macros = Record<string, string>

/** "vec", "\vec" or "\vec{#1}" → "\vec"; null if it isn't a valid macro name. */
export function macroName(raw: string): string | null {
  const m = /^\s*\\?([a-zA-Z]+|[^a-zA-Z\s{}])(\{#?\d*\})*\s*$/.exec(raw)
  return m ? `\\${m[1]}` : null
}

/** Valid entries only, names normalised, empty expansions dropped. */
export function cleanMacros(m: unknown): Macros {
  const out: Macros = {}
  if (!m || typeof m !== 'object') return out
  for (const [k, v] of Object.entries(m as Record<string, unknown>)) {
    const name = macroName(k)
    if (name && typeof v === 'string' && v.trim()) out[name] = v.trim()
  }
  return out
}

/** Global and project macros together; the project's win. A fresh object each time (KaTeX writes into it). */
export const mergeMacros = (global: Macros, project: Macros): Macros => ({ ...global, ...project })
