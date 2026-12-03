// D2 · Claude on the phone and iPad (P8): bring a conversation from the Claude app into the project (a note, a
// ticket, or a job for Claude Code on the laptop), and talk to that Claude Code from here, watching its last lines.
// (Store selectors return stored values, never new arrays: a new array each call re-renders forever.)
// claude.ai itself can't be embedded in a web app; the Claude app is where the chat happens, this is where it lands.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { authed, copyText, send, shareUrl, useCmp } from './state'
import { NoteView } from './notes'
import { Bar, Check, Empty, I, Sheet, SyncDot } from './ui'

const DEFAULT_ASK = 'Read this conversation and fold what matters into the project: update the relevant notes or the plan, and add Backlog tickets for any tasks.'

export function Claude(): ReactNode {
  const allNotes = useCmp((s) => s.remote?.notes)
  const notes = (allNotes ?? []).filter((n) => n.claude)
  const [open, setOpen] = useState<string | null>(null)
  const [help, setHelp] = useState(false)
  if (open) return <NoteView name={open} onBack={() => setOpen(null)} />
  return (
    <div className="c-view" data-spec-id="D2.9">
      <Bar pane="claude" title="Claude" right={<SyncDot text={false} />} />
      <div className="c-scroll c-pad col-flex" style={{ gap: 18 }}>
        <SaveChat />
        <AskClaudeCode />
        <div className="col-flex" style={{ gap: 6 }}>
          <span className="label">Saved chats</span>
          {notes.length === 0 && <span className="muted" style={{ fontSize: 13 }}>None yet. They're notes named claude-… in the project, so Claude Code on the laptop can read them too.</span>}
          <div className="c-list" style={{ margin: 0 }}>
            {notes.slice(0, 12).map((n) => (
              <button key={n.name} className="c-row" onClick={() => setOpen(n.name)}>
                <span className="grow ellipsis">{n.title}</span>
                <span className="muted" style={{ fontSize: 12 }}>{new Date(n.updated).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span>
              </button>
            ))}
          </div>
        </div>
        <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={() => setHelp(true)}>Send from the Claude app in one tap…</button>
      </div>
      {help && <ShortcutHelp onClose={() => setHelp(false)} />}
    </div>
  )
}

function SaveChat(): ReactNode {
  const [text, setText] = useState('')
  const [title, setTitle] = useState('')
  const [ticket, setTicket] = useState(false)
  const [ask, setAsk] = useState(false)
  const [prompt, setPrompt] = useState(DEFAULT_ASK)
  const say = useCmp((s) => s.say)
  const link = text.match(/https:\/\/claude\.ai\/(share|chat)\/\S+/)?.[0]
  const paste = async (): Promise<void> => {
    try {
      const t = await navigator.clipboard.readText()
      if (t) setText(t)
    } catch {
      say('Long-press the box and choose Paste')
    }
  }
  const save = (): void => {
    if (!text.trim()) return say('Paste the conversation (or a reply, or its share link) first')
    send({ kind: 'claude.save', title: title.trim() || text.trim().split('\n')[0].replace(/^#+\s*/, '').slice(0, 70), text, link, ticket: ticket || undefined, ask: ask ? prompt.trim() || DEFAULT_ASK : undefined })
    say(useCmp.getState().online ? `Saved in the project${ticket ? ' + ticket' : ''}${ask ? ' · Claude Code is on it' : ''}` : 'Queued · saved when the laptop is reachable')
    setText('')
    setTitle('')
    setTicket(false)
    setAsk(false)
  }
  return (
    <div className="col-flex" style={{ gap: 8 }}>
      <span className="label">Bring a chat into the project</span>
      <textarea className="c-fld" style={{ minHeight: 140 }} placeholder="Paste a Claude reply, a whole conversation, or its share link" value={text} onChange={(e) => setText(e.target.value)} />
      <div className="row-flex" style={{ gap: 8 }}>
        <button className="btn grow" onClick={paste}><I n="copy" s={16} /> Paste</button>
        <input className="c-fld grow" style={{ flex: 2 }} placeholder="Title (optional)" value={title} onChange={(e) => setTitle(e.target.value)} />
      </div>
      {link && <span className="muted" style={{ fontSize: 12 }}>Share link found: it's kept with the note (open it in the laptop's claude.ai pane).</span>}
      <Check on={ticket} onChange={setTicket}>Also make a Backlog ticket from it</Check>
      <Check on={ask} onChange={setAsk}>Then ask Claude Code on the laptop to act on it</Check>
      {ask && <textarea className="c-fld" style={{ minHeight: 70, fontSize: 14 }} value={prompt} onChange={(e) => setPrompt(e.target.value)} />}
      <button className="btn big pri" onClick={save}>Save to the project</button>
    </div>
  )
}

/** The laptop's Claude Code: send it a message, see its last lines (only while the laptop is reachable). */
function AskClaudeCode(): ReactNode {
  const online = useCmp((s) => s.online)
  const running = useCmp((s) => s.remote?.claude)
  const [prompt, setPrompt] = useState('')
  const [tail, setTail] = useState<string | null>(null)
  const [watch, setWatch] = useState(false)
  const box = useRef<HTMLPreElement>(null)
  const say = useCmp((s) => s.say)
  useEffect(() => {
    if (!watch || !online) return
    let stop = false
    const tick = async (): Promise<void> => {
      try {
        const r = await fetch(authed('/api/claude/tail'))
        const j = (await r.json()) as { text: string } | null
        if (!stop) setTail(j?.text ?? null)
      } catch {
        /* next tick */
      }
    }
    void tick()
    const t = setInterval(() => document.visibilityState === 'visible' && void tick(), 2000)
    return () => {
      stop = true
      clearInterval(t)
    }
  }, [watch, online])
  useEffect(() => box.current?.scrollTo(0, box.current.scrollHeight), [tail])
  const go = (): void => {
    if (!prompt.trim()) return
    if (!online) return say('The laptop isn’t reachable: Claude Code runs there')
    send({ kind: 'claude.ask', prompt: prompt.trim() })
    setPrompt('')
    setWatch(true)
    say('Sent to Claude Code on the laptop')
  }
  return (
    <div className="col-flex" style={{ gap: 8 }}>
      <span className="label">Claude Code on the laptop · {online ? (running ? 'running' : 'starts when you send') : 'laptop away'}</span>
      <div className="row-flex" style={{ gap: 8 }}>
        <input className="c-fld grow" placeholder="Ask Claude Code…" value={prompt} onChange={(e) => setPrompt(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && go()} />
        <button className="btn pri" disabled={!online} onClick={go} aria-label="Send"><I n="send" s={18} /></button>
      </div>
      {online && !watch && <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={() => setWatch(true)}>Show what it's doing</button>}
      {watch && (tail ? <pre ref={box} className="c-term">{tail}</pre> : <Empty>{online ? 'Claude Code isn’t open on the laptop yet.' : 'Laptop away.'}</Empty>)}
      <span className="muted" style={{ fontSize: 12 }}>It works in the project's code folder and asks before changing things, as on the laptop. Answer its questions there, or type “yes” here.</span>
    </div>
  )
}

function ShortcutHelp({ onClose }: { onClose: () => void }): ReactNode {
  const say = useCmp((s) => s.say)
  const url = shareUrl('claude')
  return (
    <Sheet title="Send to mille-X from the Claude app" onClose={onClose}>
      <span className="muted" style={{ fontSize: 13, lineHeight: 1.5 }}>A Shortcut puts “Send to mille-X” in the share sheet, so a reply or conversation goes into the project in one tap. Set it up once:</span>
      <ol className="c-steps">
        <li>Open the <b>Shortcuts</b> app › <b>+</b> › name it <b>Send to mille-X</b>.</li>
        <li>Tap <b>ⓘ</b> › turn on <b>Show in Share Sheet</b> (it receives Text and URLs).</li>
        <li>Add the action <b>Get Contents of URL</b>. URL: the address below. Method: <b>POST</b>. Request Body: <b>JSON</b>, add a field <b>text</b> = <b>Shortcut Input</b>.</li>
        <li>Optional: add <b>Show Notification</b> “Saved to mille-X”.</li>
      </ol>
      <div className="row-flex" style={{ gap: 8 }}>
        <span className="mono ellipsis grow" style={{ fontSize: 11 }}>{url}</span>
        <button className="btn" onClick={() => say(copyText(url) ? 'Address copied' : 'Copy failed')}>Copy</button>
      </div>
      <span className="muted" style={{ fontSize: 12, lineHeight: 1.5 }}>Then in the Claude app: long-press a reply › Share (or share the chat) › Send to mille-X. It works where this app works (the laptop's Wi-Fi, or anywhere with the secure address). Use kind=note or kind=ticket in the address for a plain note or a ticket instead.</span>
    </Sheet>
  )
}
