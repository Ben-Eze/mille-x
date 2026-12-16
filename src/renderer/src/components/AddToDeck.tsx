// P10.8 · Add to deck ▸: pick a deck (last used first and pre-selected, so right-click › Add to deck › Enter is the fast
// path; type to narrow; + New deck…), then an optional note for the deck (Enter adds; Esc adds without one).
// Mounted once in the app; anything opens it with addToDeck(draft, x, y) (state/tray.ts).
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { api, useData } from '@/state/data'
import { useStore } from '@/state/store'
import { lastDeck, setLastDeck, useAddToDeck } from '@/state/tray'
import { Icon } from './iconSet'

interface DeckRow {
  name: string
  title: string
  updated: string
  tray: number
}

const ago = (iso: string): string => {
  const m = (Date.now() - Date.parse(iso)) / 60000
  if (m < 60) return `${Math.max(1, Math.round(m))} min`
  if (m < 60 * 24) return `${Math.round(m / 60)} h`
  const d = new Date(iso)
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

export function AddToDeck(): ReactNode {
  const req = useAddToDeck((s) => s.req)
  const [decks, setDecks] = useState<DeckRow[] | null>(null)
  const [q, setQ] = useState('')
  const [at, setAt] = useState(0)
  const [step, setStep] = useState<'pick' | 'name' | 'note'>('pick')
  const [deck, setDeck] = useState<DeckRow | null>(null)
  const [text, setText] = useState('')
  const box = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const busy = useRef(false)

  useEffect(() => {
    if (!req) return
    setQ('')
    setAt(0)
    setStep('pick')
    setDeck(null)
    setText('')
    setDecks(null)
    busy.current = false
    void api<DeckRow[]>('tray:decks').then((ds) => {
      const last = lastDeck()
      const i = ds.findIndex((d) => d.name === last)
      setDecks(i > 0 ? [ds[i], ...ds.slice(0, i), ...ds.slice(i + 1)] : ds)
    })
  }, [req])

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase()
    return (decks ?? []).filter((d) => !t || d.title.toLowerCase().includes(t) || d.name.toLowerCase().includes(t))
  }, [decks, q])
  const rows = shown.length + 1 // + New deck…

  // one input for every step (swapping it would drop the focus, and the note under the menu would take it back)
  useEffect(
    () =>
      void setTimeout(() => {
        input.current?.focus()
        if (step !== 'pick') input.current?.select()
      }, 0),
    [step, req]
  )
  useEffect(() => list.current?.querySelector('.on')?.scrollIntoView({ block: 'nearest' }), [at])

  const close = (): void => useAddToDeck.setState({ req: null })
  const add = async (note: string): Promise<void> => {
    if (!req || !deck || busy.current) return
    busy.current = true
    const s = useStore.getState()
    try {
      await api('tray:add', deck.name, { ...req.draft, note })
      setLastDeck(deck.name)
      close()
      const open = (): void => {
        s.setPane('outputs', { sel: deck.name, deck: deck.name })
        s.openPane('outputs')
      }
      s.toast(`Added to ${deck.title}`, 'ok', { label: 'Open deck', run: open })
    } catch (e) {
      busy.current = false
      s.toast(String((e as Error).message), 'warn')
    }
  }
  const choose = (i: number): void => {
    if (i >= shown.length) {
      setStep('name')
      setText(q.trim() || `Group meeting ${new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`)
      return
    }
    setDeck(shown[i])
    setStep('note')
    setText(req?.draft.note ?? '')
  }
  const create = async (): Promise<void> => {
    const title = text.trim()
    if (!title || busy.current) return
    busy.current = true
    const proj = useData.getState().data?.project.slug
    const name = await api<string>('deck:new', title, proj ? [proj] : undefined)
    busy.current = false
    setDeck({ name, title, updated: new Date().toISOString(), tray: 0 })
    setStep('note')
    setText(req?.draft.note ?? '')
  }

  // a click outside: nothing on the first step; once a deck is chosen, it's added without a note
  useEffect(() => {
    if (!req) return
    const down = (e: MouseEvent): void => {
      if (box.current?.contains(e.target as Node)) return
      if (step === 'note') void add('')
      else close()
    }
    window.addEventListener('mousedown', down, true)
    return () => window.removeEventListener('mousedown', down, true)
  })

  if (!req) return null
  const onKey = (e: KeyboardEvent): void => {
    e.stopPropagation()
    if (step === 'pick') {
      if (e.key === 'ArrowDown') setAt((a) => Math.min(rows - 1, a + 1))
      else if (e.key === 'ArrowUp') setAt((a) => Math.max(0, a - 1))
      else if (e.key === 'Enter') choose(Math.min(at, rows - 1))
      else if (e.key === 'Escape') close()
      else return
    } else if (step === 'name') {
      if (e.key === 'Enter') void create()
      else if (e.key === 'Escape') setStep('pick')
      else return
    } else {
      if (e.key === 'Enter') void add(text)
      else if (e.key === 'Escape') void add('')
      else return
    }
    e.preventDefault()
  }
  const left = Math.max(6, Math.min(req.x, window.innerWidth - 330))
  const top = Math.max(6, Math.min(req.y, window.innerHeight - 380))
  return (
    <div ref={box} className="popover fadein atd" data-spec-id="P10.8" style={{ left, top }} onKeyDown={onKey} onContextMenu={(e) => e.preventDefault()}>
      {step === 'note' && deck && <div className="atd-head"><Icon name="slide" size={13} /> {deck.title}</div>}
      <label
        className="atd-filter"
        title={step === 'pick' ? 'Add to deck: type to narrow · ↑ ↓ · Enter' : step === 'name' ? "The new deck's name · Enter makes it (linked to this project) · Esc back" : 'A note for the deck (optional) · Enter adds · Esc adds without one'}
      >
        <Icon name={step === 'pick' ? 'slide' : step === 'name' ? 'plus' : 'pencil'} size={14} />
        <input
          ref={input}
          className="fld"
          value={step === 'pick' ? q : text}
          spellCheck={step !== 'pick'}
          onChange={(e) => (step === 'pick' ? (setQ(e.target.value), setAt(0)) : setText(e.target.value))}
        />
      </label>
      {step === 'pick' && (
        <>
          <div ref={list} className="atd-list">
            {decks === null && <div className="atd-row muted">…</div>}
            {shown.map((d, i) => (
              <div key={d.name} className={`atd-row menu-item${i === at ? ' on' : ''}`} onMouseEnter={() => setAt(i)} onClick={() => choose(i)}>
                <span className="atd-title">{d.title}</span>
                {d.tray > 0 && <span className="atd-count" title={`${d.tray} in its tray`}>{d.tray}</span>}
                <span className="atd-when">{ago(d.updated)}</span>
              </div>
            ))}
            <div className={`atd-row menu-item atd-new${at === shown.length ? ' on' : ''}`} onMouseEnter={() => setAt(shown.length)} onClick={() => choose(shown.length)}>
              <Icon name="plus" size={13} /> New deck…
            </div>
          </div>
        </>
      )}
    </div>
  )
}
