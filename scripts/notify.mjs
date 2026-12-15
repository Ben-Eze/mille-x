#!/usr/bin/env node
// DV.6 · Tell the person in mille-X that something is ready (or needs them), so VS Code can stay closed.
//   node scripts/notify.mjs "Feature implemented: …, ready to merge/build"
//   options: --to=stable (default, the mille-X you research in) | dev | sandbox · --from="Claude Code"
//            --merge: the message gets a Merge & build button (this branch into main, typechecked, built and staged;
//            mille-X then offers Restart). Use it when merging and building is the natural next step.
// Writes one JSON file into that mille-X's messages folder (src/main/messages.ts shows it until dismissed).
import { execFileSync } from 'node:child_process'
import { mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { homedir, platform, tmpdir } from 'node:os'
import { join } from 'node:path'

const args = process.argv.slice(2)
const opt = (k, d) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d
const text = args.filter((a) => !a.startsWith('--')).join(' ').trim()
if (!text) {
  console.error('usage: node scripts/notify.mjs "message" [--to=stable|dev|sandbox] [--from=…]')
  process.exit(1)
}
const appData = platform() === 'win32' ? (process.env.APPDATA ?? join(homedir(), 'AppData', 'Roaming')) : platform() === 'darwin' ? join(homedir(), 'Library', 'Application Support') : (process.env.XDG_CONFIG_HOME ?? join(homedir(), '.config'))
const to = opt('to', 'stable')
const settings = to === 'sandbox' ? join(tmpdir(), 'millex-sandbox') : join(appData, to === 'dev' ? 'mille-x-dev' : 'mille-X')
const git = (...a) => {
  try {
    return execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || undefined
  } catch {
    return undefined
  }
}
const at = new Date().toISOString()
const id = `${at.replace(/[:.]/g, '-')}-${Math.random().toString(36).slice(2, 6)}`
const branch = git('branch', '--show-current')
const msg = { id, at, from: opt('from', 'Claude Code'), text, branch, repo: git('rev-parse', '--show-toplevel') ?? process.cwd() }
if (args.includes('--merge')) {
  // where main is checked out (often another worktree): the merge happens there
  const wt = (git('worktree', 'list', '--porcelain') ?? '').split(/\r?\n\r?\n/).map((b) => ({ path: b.match(/^worktree (.+)$/m)?.[1], branch: b.match(/^branch refs\/heads\/(.+)$/m)?.[1] }))
  const main = wt.find((w) => w.branch === 'main')?.path
  if (!branch || branch === 'main' || !main) {
    console.error(`--merge: needs a feature branch and main checked out somewhere (branch ${branch ?? '?'}, main ${main ?? 'not checked out'})`)
    process.exit(1)
  }
  msg.action = { kind: 'merge-build', branch, repo: main }
}
const dir = join(settings, 'messages')
mkdirSync(dir, { recursive: true })
// Atomic: the app never reads half a message
writeFileSync(join(dir, `${id}.tmp`), JSON.stringify(msg, null, 2))
renameSync(join(dir, `${id}.tmp`), join(dir, `${id}.json`))
console.log(`sent to mille-X (${to}): ${text}`)
