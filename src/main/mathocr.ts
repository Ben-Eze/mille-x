// P5.7 · Image → LaTeX for notes. Two readers:
//   - local: Pix2Text-MFR (MIT; a TrOCR model trained on maths), run in the renderer with ONNX Runtime (WebAssembly).
//     Not part of the install: downloaded once, on first use, into a per-computer folder (never OneDrive), pinned to
//     one revision and checked against its SHA-256.
//   - Claude: the `claude` CLI in print mode with your Claude plan (no API key; non-negotiable 3), allowed only to
//     read the one image, in a throwaway folder. Used when you press Ask Claude.
import { createHash } from 'node:crypto'
import { spawn, spawnSync } from 'node:child_process'
import { createWriteStream, existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { app, BrowserWindow, clipboard, ipcMain } from 'electron'
import { allowReadDir } from './data'
import { log } from './logger'

// ------------------------------------------------------------------------------------------------ the local model

const REPO = 'breezedeus/pix2text-mfr'
const REVISION = 'bea257edb2653f2ae413b084f2ac0e8299d08df0'
const FILES: { name: string; size: number; sha256?: string }[] = [
  { name: 'encoder_model.onnx', size: 87496990, sha256: 'bd8d5c322792e9ec45793af5569e9748f82a3d728a9e00213dbfc56c1486f37d' },
  { name: 'decoder_model.onnx', size: 30114937, sha256: 'fd0f92d7a012f3dae41e1ac79421aea0ea888b5a66cb3f9a004e424f82f3daed' },
  { name: 'tokenizer.json', size: 39161 }
]
export const MODEL_BYTES = FILES.reduce((a, f) => a + f.size, 0)

/** Shared by the stable and Dev builds on this computer; a cache, so never in the research root. */
export const modelDir = (): string => join(app.getPath('appData'), 'mille-x-models', 'pix2text-mfr')

const ready = (): boolean => FILES.every((f) => existsSync(join(modelDir(), f.name)) && statSync(join(modelDir(), f.name)).size === f.size)

let download: AbortController | null = null

function progress(done: number): void {
  for (const w of BrowserWindow.getAllWindows()) w.webContents.send('mathocr:progress', { done, total: MODEL_BYTES })
}

async function fetchModel(): Promise<void> {
  if (download) throw new Error('Already downloading')
  download = new AbortController()
  const dir = modelDir()
  mkdirSync(dir, { recursive: true })
  let before = 0
  try {
    for (const f of FILES) {
      const dest = join(dir, f.name)
      if (existsSync(dest) && statSync(dest).size === f.size) {
        before += f.size
        progress(before)
        continue
      }
      const res = await fetch(`https://huggingface.co/${REPO}/resolve/${REVISION}/${f.name}`, { signal: download.signal })
      if (!res.ok || !res.body) throw new Error(`Download failed (${res.status}) for ${f.name}`)
      const part = `${dest}.part`
      const out = createWriteStream(part)
      const hash = createHash('sha256')
      let got = 0
      let last = 0
      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        hash.update(chunk)
        got += chunk.length
        if (!out.write(chunk)) await new Promise((r) => out.once('drain', r))
        if (got - last > 512 * 1024) (last = got), progress(before + got)
      }
      await new Promise<void>((r, j) => out.end((e?: Error | null) => (e ? j(e) : r())))
      if (got !== f.size || (f.sha256 && hash.digest('hex') !== f.sha256)) {
        rmSync(part, { force: true })
        throw new Error(`${f.name} didn't match what was expected; nothing was kept. Try again.`)
      }
      renameSync(part, dest)
      before += f.size
      progress(before)
    }
    log('info', 'P5.7', `maths-reading model downloaded to ${dir}`)
  } catch (e) {
    for (const f of FILES) rmSync(join(dir, `${f.name}.part`), { force: true })
    if (download?.signal.aborted) throw new Error('Download cancelled')
    throw e
  } finally {
    download = null
  }
}

// ------------------------------------------------------------------------------------------------ Ask Claude

/** The `claude` CLI: on PATH (as your login shell sees it), else the usual install places, else the copy inside the
 *  Claude Code extension for VS Code. */
function findClaude(): string | null {
  const exe = process.platform === 'win32' ? 'claude.exe' : 'claude'
  if (process.platform === 'win32') {
    const r = spawnSync('where.exe', ['claude'], { encoding: 'utf8' })
    const hit = r.stdout?.split(/\r?\n/).map((s) => s.trim()).find((s) => /\.(exe|cmd)$/i.test(s))
    if (hit) return hit
  } else {
    const r = spawnSync(process.env.SHELL || '/bin/zsh', ['-l', '-c', 'command -v claude'], { encoding: 'utf8', timeout: 8000 })
    const hit = r.stdout?.trim().split('\n').pop()
    if (hit && existsSync(hit)) return hit
  }
  const home = homedir()
  for (const p of [join(home, '.claude', 'local', exe), join(home, '.local', 'bin', exe), join(home, '.claude', 'bin', exe)]) if (existsSync(p)) return p
  for (const root of ['.vscode', '.vscode-insiders', '.cursor'].map((d) => join(home, d, 'extensions'))) {
    if (!existsSync(root)) continue
    const ext = readdirSync(root).filter((d) => d.startsWith('anthropic.claude-code-')).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
    for (const d of ext) {
      const p = join(root, d, 'resources', 'native-binary', exe)
      if (existsSync(p)) return p
    }
  }
  return null
}

const PROMPT = (hint: string): string =>
  [
    'The image file equation.png in the current folder shows mathematics, cut from a paper or a screen.',
    'Look at it with the Read tool and transcribe the mathematics as LaTeX that KaTeX can render.',
    'Give only the maths: no $ signs, no \\[ \\], no equation environment. For several lines use \\begin{aligned} … \\end{aligned}.',
    hint ? `A smaller model read it as: ${hint}  (it may be wrong; check it against the image).` : '',
    'Reply with only one JSON object and nothing else:',
    '{"ok": true, "latex": "<the LaTeX>"}',
    'or, if there is no mathematics in the image or you cannot read it with confidence,',
    '{"ok": false, "reason": "<one short sentence saying what you can\'t read>"}'
  ]
    .filter(Boolean)
    .join('\n')

export interface ClaudeRead {
  ok: boolean
  latex?: string
  reason?: string
}

async function askClaude(bytes: Uint8Array, hint: string): Promise<ClaudeRead> {
  const bin = findClaude()
  if (!bin) return { ok: false, reason: 'Claude Code isn’t installed on this computer (npm install -g @anthropic-ai/claude-code, then run claude once to log in).' }
  const dir = mkdtempSync(join(tmpdir(), 'millex-imgtex-'))
  try {
    writeFileSync(join(dir, 'equation.png'), bytes)
    const env = { ...process.env } as Record<string, string>
    delete env.ANTHROPIC_API_KEY // your Claude plan only, never an API key
    const args = ['-p', PROMPT(hint), '--output-format', 'json', '--tools', 'Read', '--allowedTools', 'Read', '--no-session-persistence', '--strict-mcp-config']
    const out = await new Promise<string>((resolve, reject) => {
      const p = spawn(bin, args, { cwd: dir, env, shell: /\.cmd$/i.test(bin), windowsHide: true })
      let so = ''
      let se = ''
      const timer = setTimeout(() => (p.kill(), reject(new Error('Claude took too long (over 2 minutes).'))), 120_000)
      p.stdout.on('data', (d) => (so += d))
      p.stderr.on('data', (d) => (se += d))
      p.on('error', (e) => (clearTimeout(timer), reject(e)))
      p.on('close', (code) => (clearTimeout(timer), code === 0 || so ? resolve(so) : reject(new Error(se.trim().split('\n').pop() || `claude exited with ${code}`))))
    })
    let result = out
    try {
      const j = JSON.parse(out) as { result?: string; is_error?: boolean }
      if (j.is_error) return { ok: false, reason: loginHint(j.result ?? 'Claude returned an error.') }
      result = j.result ?? ''
    } catch {
      /* plain text */
    }
    const m = /\{[\s\S]*\}/.exec(result)
    if (!m) return { ok: false, reason: 'Claude’s answer didn’t contain LaTeX.' }
    const r = JSON.parse(m[0]) as ClaudeRead
    return r.ok && r.latex?.trim() ? { ok: true, latex: r.latex.trim() } : { ok: false, reason: r.reason || 'Claude couldn’t read it.' }
  } catch (e) {
    return { ok: false, reason: loginHint((e as Error).message) }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const loginHint = (msg: string): string =>
  /log ?in|auth|credential|unauthori/i.test(msg) ? 'Claude Code isn’t logged in on this computer: open a terminal, run claude and log in with your Claude plan.' : msg

// ------------------------------------------------------------------------------------------------ IPC

export function registerMathOcr(): void {
  allowReadDir(modelDir())
  ipcMain.handle('mathocr:status', () => ({ ready: ready(), bytes: MODEL_BYTES, dir: modelDir(), downloading: !!download }))
  ipcMain.handle('mathocr:download', async () => {
    await fetchModel()
    return { ready: ready(), dir: modelDir() }
  })
  ipcMain.handle('mathocr:cancel', () => download?.abort())
  ipcMain.handle('mathocr:remove', () => rmSync(modelDir(), { recursive: true, force: true }))
  // The image on the clipboard (if any) as PNG, so the panel can offer it and start reading before you confirm.
  ipcMain.handle('mathocr:clipboard', async () => {
    for (const item of await clipboard.read()) {
      const type = item.types.find((t) => t.startsWith('image/'))
      if (type) return new Uint8Array(await ((await item.getType(type)) as Blob).arrayBuffer())
    }
    return null
  })
  ipcMain.handle('mathocr:claude', (_e, bytes: Uint8Array, hint: string) => askClaude(bytes, hint ?? ''))
}
