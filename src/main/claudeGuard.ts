// P8.6 · Claude Code inside mille-X may change your content (research root, code folders) freely, but never mille-X
// itself: the app, its dev repo, its settings and its index. Every `claude` started in a mille-X terminal gets
// `--settings <guard>`: deny rules for the file tools plus a PreToolUse hook that also stops shell commands writing
// there. Written on each terminal start, so changed roots are picked up.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { app } from 'electron'
import { roots } from './data'

/** Where this dev build's repo is remembered, so stable builds protect it too. */
const repoNote = (): string => join(app.getPath('appData'), 'mille-x-dev', 'repo-path.txt')

export function rememberDevRepo(): void {
  if (app.isPackaged) return
  try {
    mkdirSync(dirname(repoNote()), { recursive: true })
    writeFileSync(repoNote(), app.getAppPath())
  } catch {
    /* best effort */
  }
}

/** mille-X itself: everything Claude in mille-X must not change. */
export function protectedRoots(): string[] {
  const appData = app.getPath('appData')
  const local = process.env.LOCALAPPDATA ?? join(app.getPath('home'), 'AppData', 'Local')
  const out = [
    app.getAppPath(),
    app.getPath('userData'),
    join(appData, 'mille-x'),
    join(appData, 'mille-X'),
    join(appData, 'mille-x-dev'),
    join(appData, 'mille-x-try'),
    join(local, 'Programs', 'mille-X'),
    join(local, 'Programs', 'mille-X.previous'),
    join(local, 'mille-x'),
    join(local, 'mille-x-dev'),
    join(local, 'mille-x-try')
  ]
  if (app.isPackaged) out.push(dirname(process.execPath))
  try {
    if (existsSync(repoNote())) out.push(readFileSync(repoNote(), 'utf8').trim())
  } catch {
    /* none */
  }
  // app.asar → its folder
  const clean = out.filter(Boolean).map((p) => resolve(p.replace(/[\\/]app\.asar$/i, '')))
  return [...new Set(clean.map((p) => p.toLowerCase()))].map((l) => clean.find((p) => p.toLowerCase() === l)!)
}

const inside = (p: string, root: string): boolean => p.toLowerCase().startsWith(root.toLowerCase().replace(/[\\/]$/, '') + sep)

/** A protected folder that holds a content root (the sandbox: its research root is in its own user-data folder) is
 *  protected as its other entries, so the content inside it stays Claude's to change. */
export function carveOut(prot: string[], content: string[], list = (d: string): string[] => readdirSync(d)): string[] {
  const out: string[] = []
  const walk = (p: string): void => {
    const holds = content.filter((c) => inside(c, p))
    if (!holds.length) return void out.push(p)
    let names: string[] = []
    try {
      names = list(p)
    } catch {
      return
    }
    for (const n of names) {
      const q = join(p, n)
      if (content.some((c) => c.toLowerCase() === q.toLowerCase())) continue
      walk(q)
    }
  }
  for (const p of prot) walk(p)
  return out
}

/** Claude Code's path form for permission rules: C:\a\b → //c/a/b */
const rulePath = (p: string): string => (process.platform === 'win32' ? '//' + p.replace(/^([A-Za-z]):/, (_m, d: string) => d.toLowerCase()).replace(/\\/g, '/') : '/' + p)

const HOOK = String.raw`// mille-X guard (P8.6): Claude in mille-X can't change mille-X itself. Generated; edits are overwritten.
import { resolve } from 'node:path'
const P = __ROOTS__
const norm = (s) => s.replace(/\\/g, '/').toLowerCase().replace(/(^|[\s"'=(;,])\/([a-z])\//g, '$1$2:/')
const inside = (abs) => P.some((r) => abs === r || abs.startsWith(r + '/'))
const READ_ONLY = /^\s*(git\s+(status|log|diff|show|blame|branch|rev-parse|ls-files)\b|ls|dir|cat|type|gc|get-content|get-childitem|rg|grep|select-string|head|tail|wc|find|tree|pwd|echo)\b/i
let raw = ''
process.stdin.on('data', (d) => (raw += d))
process.stdin.on('end', () => {
  let input = {}
  try { input = JSON.parse(raw) } catch { process.exit(0) }
  const t = input.tool_input || {}
  const cwd = input.cwd || process.cwd()
  const stop = (what) => {
    process.stderr.write('mille-X guard: Claude inside mille-X may change your research and code freely, but not mille-X itself (' + what + '). Reading it is fine. To change mille-X, use its Dev build outside mille-X.')
    process.exit(2)
  }
  const file = t.file_path || t.notebook_path || t.path
  if (file && /^(Edit|Write|MultiEdit|NotebookEdit)$/.test(input.tool_name || '')) {
    if (inside(norm(resolve(cwd, file)))) stop(file)
    process.exit(0)
  }
  const cmd = t.command
  if (typeof cmd === 'string') {
    const c = norm(cmd)
    const readOnly = READ_ONLY.test(cmd) && !/(^|[^-])>|\|\s*(set-content|out-file|add-content|tee)\b/i.test(cmd) && !/[;&|]\s*(rm|del|mv|cp|move|copy|remove-item|set-content|new-item)\b/i.test(cmd)
    const hit = P.find((r) => c.includes(r))
    if (hit && !readOnly) stop(hit)
    if (inside(norm(cwd)) && !readOnly) stop('working folder ' + cwd)
  }
  process.exit(0)
})
`

/** Writes the guard (settings + hook) into the user-data folder and returns the settings file. */
export function writeGuard(): string {
  const dir = join(app.getPath('userData'), 'claude-guard')
  mkdirSync(dir, { recursive: true })
  const r = roots()
  const content = [r.research, r.code].filter(Boolean).map((p) => resolve(p))
  const prot = carveOut(protectedRoots(), content)
  const hook = join(dir, 'guard.mjs')
  writeFileSync(hook, HOOK.replace('__ROOTS__', JSON.stringify(prot.map((p) => p.replace(/\\/g, '/').toLowerCase()))))
  const settings = {
    permissions: {
      deny: prot.flatMap((p) => [`Edit(${rulePath(p)})`, `Edit(${rulePath(p)}/**)`]),
      allow: content.map((p) => `Edit(${rulePath(p)}/**)`),
      additionalDirectories: content
    },
    hooks: {
      PreToolUse: [
        {
          matcher: 'Edit|Write|MultiEdit|NotebookEdit|Bash|PowerShell',
          hooks: [{ type: 'command', command: `node "${hook.replace(/\\/g, '/')}"`, timeout: 10 }]
        }
      ]
    }
  }
  const file = join(dir, 'settings.json')
  writeFileSync(file, JSON.stringify(settings, null, 2))
  return file
}

/** PowerShell start-up: `claude` (typed, buttons, Ask Claude) always runs with the guard. */
export function guardedShellArgs(settings: string): string[] {
  const s = settings.replace(/'/g, "''")
  const fn =
    `function global:claude { $c = Get-Command claude -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1; ` +
    `if (-not $c) { Write-Host 'Claude Code is not installed: npm i -g @anthropic-ai/claude-code'; return }; ` +
    `& $c.Source --settings '${s}' @args }`
  return ['-NoLogo', '-NoExit', '-Command', fn]
}
