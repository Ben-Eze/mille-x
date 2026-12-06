// P5.11 / P5.12 · Smart paste for plain text boxes (a ticket's description): a passage copied from a paper goes in
// as a quote with its citation, a ticket copied on the board as its key (both show as chips once rendered).
import type { ClipboardEvent } from 'react'
import { smartPasteText } from '@/state/clips'

export function smartPaste(e: ClipboardEvent<HTMLTextAreaElement>, set: (v: string) => void): void {
  const el = e.currentTarget
  const pasted = e.clipboardData.getData('text/plain')
  const before = el.value.slice(0, el.selectionStart)
  const after = el.value.slice(el.selectionEnd)
  const ins = smartPasteText(pasted, before, after)
  if (ins === null) return
  e.preventDefault()
  const v = before + ins + after
  set(v)
  const at = before.length + ins.length
  requestAnimationFrame(() => el.setSelectionRange(at, at))
}
