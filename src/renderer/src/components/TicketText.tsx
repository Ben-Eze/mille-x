// P11.3 · A ticket's description as you write it: notes' formatting with fewer features (- bullets, - [ ] checkboxes,
// 1. lists, $inline maths$, [links](…), `inline code`); Tab indents a list item, so Esc leaves the box first (a
// second Esc closes the ticket or New ticket).
import type { ReactNode } from 'react'
import { CodeEditor } from './CodeEditor'
import { notesMarkdown, ticketText } from './notesLive'

const lite = ticketText()

export function TicketText({ value, onChange, onBlur, placeholder, autoFocus, minHeight = 90, maxHeight }: { value: string; onChange: (v: string) => void; onBlur?: () => void; placeholder?: string; autoFocus?: boolean; minHeight?: number; maxHeight?: string }): ReactNode {
  return (
    <div className="ticket-text fld" data-esc-blur data-spec-id="P11.3" style={{ minHeight, maxHeight }} onBlur={onBlur}>
      <CodeEditor value={value} onChange={onChange} language={notesMarkdown} extensions={lite} gutter={false} placeholder={placeholder} autoFocus={autoFocus} />
    </div>
  )
}
