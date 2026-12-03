// P5.6 · The LaTeX macros notes use right now (global + this project's), shared by the notes editor, the notes
// preview and anything else that renders maths. Kept in step with the project data (data.ts).
import type { Macros } from '@shared/macros'

let current: Macros = {}
let key = '{}'
let version = 0
const listeners = new Set<() => void>()

/** A fresh copy for KaTeX (which writes into the object it's given). */
export const texMacros = (): Macros => ({ ...current })
/** Changes whenever the macros do: part of any cache key for rendered maths. */
export const macrosVersion = (): number => version

export function setTexMacros(m: Macros): void {
  const k = JSON.stringify(m)
  if (k === key) return
  current = m
  key = k
  version++
  for (const f of listeners) f()
}

export function onMacrosChange(f: () => void): () => void {
  listeners.add(f)
  return () => void listeners.delete(f)
}
