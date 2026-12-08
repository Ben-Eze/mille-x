// Enter adds what a form makes (New ticket, Quick capture, a calendar event) wherever you are in it, not only in
// its title: on a field, a toggle, a picked type. Not in a box where Enter starts a new line (a description,
// notes), and not where something inside has its own Enter (a picker stops the key there).
import { useRef } from 'react'
import type { KeyboardEvent } from 'react'

export function isSubmitEnter(e: KeyboardEvent): boolean {
  if (e.key !== 'Enter' || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey || e.nativeEvent.isComposing) return false
  const t = e.target as HTMLElement | null
  return !t?.closest?.('textarea, select, [contenteditable="true"], .ticket-text')
}

/** A key handler for the form's outer element: Enter (see isSubmitEnter) runs `submit` once fields that commit on
 *  Enter (a time, a length) have done so. True when it took the key. */
export function useEnterSubmit(submit: () => void): (e: KeyboardEvent) => boolean {
  const latest = useRef(submit)
  latest.current = submit
  return (e) => {
    if (!isSubmitEnter(e)) return false
    e.preventDefault()
    setTimeout(() => latest.current(), 0)
    return true
  }
}
