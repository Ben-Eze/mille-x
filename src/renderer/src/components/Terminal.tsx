// xterm.js view onto a main-process pty session. The session outlives this component (pane moves, focus mode),
// and its recent output is replayed when the terminal is shown again.
import { useEffect, useRef, type ReactNode } from 'react'
import { Terminal as XTerm } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'

export const ptyWrite = (id: string, data: string): void => window.millex?.send('pty:write', id, data)

export function Terminal({ id, onCwd, restartKey }: { id: string; onCwd?: (cwd: string) => void; restartKey?: number }): ReactNode {
  const host = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!host.current || !window.millex) return
    const term = new XTerm({
      fontFamily: "'JetBrains Mono', Consolas, monospace",
      fontSize: 13,
      lineHeight: 1.25,
      cursorBlink: true,
      allowProposedApi: true,
      scrollback: 5000,
      theme: { background: '#0B0D10', foreground: '#C9CED4', cursor: '#C9CED4', selectionBackground: 'rgba(127,184,255,.35)', black: '#1C2128', brightBlack: '#5A636E', yellow: '#F2A541', blue: '#7FB8FF', green: '#5FD39A', red: '#FF7A7A', magenta: '#B59CFF', cyan: '#7FD4E0' }
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.open(host.current)
    try {
      fit.fit()
    } catch {
      /* not laid out yet */
    }
    let alive = true
    const channel = restartKey ? 'pty:restart' : 'pty:ensure'
    window.millex.invoke<{ cwd: string; buffer: string }>(channel, id, term.cols, term.rows).then((r) => {
      if (!alive) return
      if (r.buffer) term.write(r.buffer)
      onCwd?.(r.cwd)
    })
    const offData = window.millex.on<{ id: string; data: string }>('pty:data', (m) => m.id === id && term.write(m.data))
    const offExit = window.millex.on<{ id: string; code: number }>('pty:exit', (m) => m.id === id && term.write(`\r\n\x1b[90m[process exited ${m.code}] · New session restarts it\x1b[0m\r\n`))
    const input = term.onData((d) => ptyWrite(id, d))
    // Ctrl+V pastes; Ctrl+C copies when there's a selection (otherwise it's an interrupt, as usual).
    term.attachCustomKeyEventHandler((e) => {
      if (e.type !== 'keydown') return true
      if (e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === 'v') {
        navigator.clipboard.readText().then((t) => ptyWrite(id, t))
        return false
      }
      if (e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === 'c' && term.hasSelection()) {
        navigator.clipboard.writeText(term.getSelection())
        term.clearSelection()
        return false
      }
      return true
    })
    const ro = new ResizeObserver(() => {
      try {
        fit.fit()
        window.millex?.send('pty:resize', id, term.cols, term.rows)
      } catch {
        /* hidden */
      }
    })
    ro.observe(host.current)
    term.focus()
    return () => {
      alive = false
      offData()
      offExit()
      input.dispose()
      ro.disconnect()
      term.dispose()
    }
  }, [id, restartKey])

  return <div ref={host} className="term-host" style={{ flex: '1 1 0', minHeight: 0, overflow: 'hidden', position: 'relative', background: '#0B0D10', padding: '8px 4px 4px 12px' }} />
}
