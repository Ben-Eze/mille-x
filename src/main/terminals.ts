// P8.2 Claude Code terminal + P6 code files. The terminal runs your normal shell (node-pty) in the project's code
// folder; you start `claude` in it, logged in with your Claude plan. No API keys are ever set here.
import { execFile, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, extname, join, normalize, sep } from 'node:path'
import { BrowserWindow, ipcMain, shell } from 'electron'
import * as pty from '@lydell/node-pty'
import { codeRoot, currentProject, listProjects, researchRoot } from './data'
import { log } from './logger'
import { guardedShellArgs, writeGuard } from './claudeGuard'

interface Session {
  proc: pty.IPty
  buffer: string
  cwd: string
  /** Claude Code was started here by claude:ask (P10.5) */
  claude?: boolean
}
const sessions = new Map<string, Session>()
const MAX_BUFFER = 300_000

function send(ch: string, v: unknown): void {
  for (const w of BrowserWindow.getAllWindows()) w.webContents.send(ch, v)
}

/** The project's code folder (first linked folder, or <code root>\<project slug>), created if missing. */
export function projectCodeFolder(): string {
  const p = currentProject()
  const dir = p.codeFolders[0] ?? join(codeRoot(), p.slug)
  mkdirSync(dir, { recursive: true })
  return dir
}

function shellCmd(): { file: string; args: string[] } {
  if (process.platform === 'win32') {
    const pwsh = ['C:\\Program Files\\PowerShell\\7\\pwsh.exe'].find(existsSync)
    return { file: pwsh ?? 'powershell.exe', args: ['-NoLogo'] }
  }
  return { file: process.env.SHELL || '/bin/zsh', args: ['-l'] }
}

function spawnSession(id: string, cwd: string, cols: number, rows: number): Session {
  const { file, args: base } = shellCmd()
  // P8.6: `claude` started here always runs with the guard (it can't change mille-X itself).
  const args = /powershell|pwsh/i.test(file) ? guardedShellArgs(writeGuard()) : base
  const env = { ...process.env } as Record<string, string>
  delete env.ANTHROPIC_API_KEY // subscription only (non-negotiable 3)
  const proc = pty.spawn(file, args, { name: 'xterm-256color', cols, rows, cwd, env })
  const s: Session = { proc, buffer: '', cwd }
  proc.onData((d) => {
    s.buffer = (s.buffer + d).slice(-MAX_BUFFER)
    send('pty:data', { id, data: d })
  })
  proc.onExit(({ exitCode }) => {
    send('pty:exit', { id, code: exitCode })
    sessions.delete(id)
  })
  sessions.set(id, s)
  log('info', 'P8.2', `terminal ${id} started in ${basename(cwd)}`)
  return s
}

// ------------------------------------------------------------------------------------------------ code files

const SKIP = new Set(['node_modules', '.git', '__pycache__', '.venv', 'venv', '.mypy_cache', '.pytest_cache', 'dist', 'out', 'build', '.next', '.idea'])

export interface TreeNode {
  name: string
  path: string
  dir: boolean
  children?: TreeNode[]
}

function tree(dir: string, depth = 0, budget = { n: 3000 }): TreeNode[] {
  if (depth > 6 || budget.n <= 0) return []
  let names: string[]
  try {
    names = readdirSync(dir)
  } catch {
    return []
  }
  const out: TreeNode[] = []
  for (const name of names.sort((a, b) => a.localeCompare(b))) {
    if (SKIP.has(name) || name.startsWith('.') && name !== '.github') continue
    const p = join(dir, name)
    let st
    try {
      st = statSync(p)
    } catch {
      continue
    }
    budget.n--
    out.push(st.isDirectory() ? { name, path: p, dir: true, children: tree(p, depth + 1, budget) } : { name, path: p, dir: false })
  }
  return out.sort((a, b) => Number(b.dir) - Number(a.dir))
}

function allowedCode(p: string): boolean {
  const a = normalize(p).toLowerCase()
  const roots = [codeRoot(), researchRoot(), ...listProjects().flatMap((x) => x.codeFolders)]
  return roots.some((r) => a.startsWith(normalize(r).toLowerCase() + sep) || a === normalize(r).toLowerCase())
}

/** Ask Claude Code something in terminal `id` (P10.5 "Ask Claude", ready to use; D2 from the phone): if Claude isn't
 *  running there, wait for the shell and start it with the request (claude '<request>'); if it is, type the request
 *  and press Enter. */
export function askClaude(id: string, request: string): 'sent' | 'started' {
  let s = sessions.get(id)
  if (!s) s = spawnSession(id, projectCodeFolder(), 120, 32)
  const one = request.replace(/[\r\n]+/g, ' ').trim()
  const plain = (): string => plainText(s!.buffer)
  const atShell = (): boolean => (process.platform === 'win32' ? /PS [^\r\n]*>$/ : /[$%#]$/).test(plain())
  if (s.claude && !atShell()) {
    s.proc.write(one)
    setTimeout(() => s!.proc.write('\r'), 80)
    return 'sent'
  }
  const ps = /powershell|pwsh/i.test(shellCmd().file)
  // Windows PowerShell mangles double quotes inside arguments to native programs, so the request uses single quotes.
  const q = ps ? `'${one.replace(/"/g, "'").replace(/'/g, "''")}'` : `'${one.replace(/'/g, "'\\''")}'`
  const start = Date.now()
  const go = (): void => {
    if (!atShell() && Date.now() - start < 6000) return void setTimeout(go, 120) // the shell is still starting
    s!.claude = true
    s!.proc.write(ps ? `claude ${q}\r` : `claude --settings '${writeGuard()}' ${q}\r`)
  }
  go()
  return 'started'
}

/** A terminal's text without colour and cursor codes. */
const plainText = (b: string): string =>
  b.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\x1b\][^\x07]*\x07/g, '').replace(/\x1b[()][0-9A-B]/g, '').trimEnd()

/** D2: the last lines of terminal `id` as plain text (what Claude Code shows now), or null when it isn't open. */
export function terminalTail(id: string, lines = 60): { text: string; claude: boolean } | null {
  const s = sessions.get(id)
  if (!s) return null
  // A carriage return redraws a line in place: keep what's after the last one on each line; drop runs of blank lines.
  const all = plainText(s.buffer.slice(-60000))
    .split('\n')
    .map((l) => l.split('\r').filter(Boolean).pop() ?? '')
  const kept = all.filter((l, i) => l.trim() || (all[i - 1] ?? '').trim())
  return { text: kept.slice(-lines).join('\n'), claude: !!s.claude }
}

// ------------------------------------------------------------------------------------------------ IPC

export function registerTerminals(): void {
  ipcMain.handle('pty:ensure', (_e, id: string, cols: number, rows: number) => {
    let s = sessions.get(id)
    if (!s) s = spawnSession(id, projectCodeFolder(), cols, rows)
    return { cwd: s.cwd, buffer: s.buffer }
  })
  ipcMain.on('pty:write', (_e, id: string, data: string) => sessions.get(id)?.proc.write(data))
  ipcMain.handle('claude:ask', (_e, id: string, request: string) => askClaude(id, request))
  // D3 · the Claude side card: what the terminal shows now (plain text), without the terminal being on screen
  ipcMain.handle('pty:tail', (_e, id: string, lines: number) => terminalTail(id, lines))
  // ST.5: closing an extra Claude copy ends its terminal.
  ipcMain.on('pty:kill', (_e, id: string) => {
    sessions.get(id)?.proc.kill()
    sessions.delete(id)
  })
  ipcMain.on('pty:resize', (_e, id: string, cols: number, rows: number) => {
    try {
      sessions.get(id)?.proc.resize(Math.max(10, cols), Math.max(4, rows))
    } catch {
      /* exited */
    }
  })
  ipcMain.handle('pty:restart', (_e, id: string, cols: number, rows: number) => {
    sessions.get(id)?.proc.kill()
    sessions.delete(id)
    const s = spawnSession(id, projectCodeFolder(), cols, rows)
    return { cwd: s.cwd, buffer: '' }
  })

  ipcMain.handle('claude:writeContext', (_e, md: string) => {
    const dir = projectCodeFolder()
    const p = join(dir, 'CONTEXT.md')
    writeFileSync(p, md)
    // Keep it out of git by default.
    const gi = join(dir, '.gitignore')
    if (existsSync(join(dir, '.git'))) {
      const cur = existsSync(gi) ? readFileSync(gi, 'utf8') : ''
      if (!/^CONTEXT\.md$/m.test(cur)) writeFileSync(gi, `${cur}${cur && !cur.endsWith('\n') ? '\n' : ''}CONTEXT.md\n`)
    }
    log('info', 'P8.4', 'CONTEXT.md written')
    return p
  })

  ipcMain.handle('code:folders', () => {
    const p = currentProject()
    const folders = p.codeFolders.length ? p.codeFolders : [projectCodeFolder()]
    const snippets = join(codeRoot(), 'snippets')
    mkdirSync(snippets, { recursive: true })
    return { folders, snippets }
  })
  ipcMain.handle('code:tree', (_e, dir: string) => (allowedCode(dir) ? tree(dir) : []))
  ipcMain.handle('code:read', (_e, p: string) => {
    if (!allowedCode(p)) throw new Error('Outside your code folders')
    if (statSync(p).size > 2_000_000) throw new Error('File too large to show (over 2 MB)')
    return readFileSync(p, 'utf8')
  })
  ipcMain.handle('code:write', (_e, p: string, text: string) => {
    if (!allowedCode(p)) throw new Error('Outside your code folders')
    writeFileSync(p, text)
    return true
  })
  ipcMain.handle('code:newSnippet', (_e, name: string, text: string) => {
    const dir = join(codeRoot(), 'snippets')
    mkdirSync(dir, { recursive: true })
    const p = join(dir, name.replace(/[<>:"/\\|?*]/g, '') || `snippet-${Date.now()}.txt`)
    writeFileSync(p, text)
    return p
  })
  ipcMain.handle('code:openVSCode', (_e, p: string, line?: number) => {
    // P6.3: real VS Code at file:line (the `code` launcher must be on PATH).
    const target = line ? `${p}:${line}` : p
    const child = spawn(process.platform === 'win32' ? 'code.cmd' : 'code', ['-g', target], { shell: process.platform === 'win32', detached: true, stdio: 'ignore' })
    child.on('error', () => shell.openPath(p))
    child.unref()
    return true
  })
  ipcMain.handle('code:clone', (_e, url: string) =>
    new Promise<string>((resolve, reject) => {
      const name = basename(url.replace(/\.git$/, '').replace(/\/$/, ''))
      const dest = join(projectCodeFolder(), name)
      if (existsSync(dest)) return resolve(dest)
      execFile('git', ['clone', '--depth', '1', url, dest], { timeout: 300000 }, (err) => (err ? reject(new Error(`git clone failed: ${err.message}`)) : resolve(dest)))
    })
  )
  ipcMain.handle('code:lang', (_e, p: string) => extname(p).slice(1))
}
