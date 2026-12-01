// PreToolUse hook: all changes happen on branches, never directly on main.
// - Edit / Write / NotebookEdit on a file inside a git checkout whose branch is main (or master) → denied.
// - `git commit` while the current checkout is on main → denied.
// Allowed on main: merging a branch in (`git merge`), pushing, and finishing a merge (edits and the commit while
// MERGE_HEAD exists, i.e. resolving conflicts). Files outside a git checkout (memory, scratchpad) are never blocked.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

const PROTECTED = new Set(['main', 'master'])

function git(cwd, ...args) {
  try {
    return execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return null
  }
}

/** Branch of the checkout containing `dir`, or null when it isn't in one. Also says whether a merge is under way. */
function checkout(dir) {
  let d = dir
  while (d && !existsSync(d)) d = dirname(d) === d ? '' : dirname(d) // a new file's folder may not exist yet
  if (!d) return null
  const branch = git(d, 'rev-parse', '--abbrev-ref', 'HEAD')
  if (!branch) return null
  const gitDir = git(d, 'rev-parse', '--absolute-git-dir')
  const merging = !!gitDir && existsSync(join(gitDir, 'MERGE_HEAD'))
  return { branch, merging, top: git(d, 'rev-parse', '--show-toplevel') }
}

function deny(reason) {
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } }))
  process.exit(0)
}

const input = JSON.parse(readFileSync(0, 'utf8') || '{}')
const tool = input.tool_name
const ti = input.tool_input ?? {}
const cwd = input.cwd || process.cwd()
const howTo = 'Project rule (CLAUDE.md "Branches"): make every change on a branch. Run `git switch -c <type>/<short-name>` (e.g. feat/notes-images, fix/split-divider) and retry; merge into main only when the user asks.'

if (tool === 'Edit' || tool === 'Write' || tool === 'NotebookEdit') {
  const file = ti.file_path ?? ti.notebook_path
  if (!file) process.exit(0)
  const c = checkout(dirname(resolve(cwd, file)))
  if (c && PROTECTED.has(c.branch) && !c.merging) deny(`${file} is in ${c.top}, which is on ${c.branch}. ${howTo}`)
  process.exit(0)
}

if (tool === 'Bash' || tool === 'PowerShell') {
  const cmd = String(ti.command ?? '')
  // `git commit`, also with options before the subcommand (git -c x=y commit, git -C path commit).
  const m = /\bgit(?:\s+(?:-C\s+("[^"]+"|'[^']+'|\S+)|-c\s+\S+|--\S+))*\s+commit\b/.exec(cmd)
  if (!m) process.exit(0)
  const dir = m[1] ? resolve(cwd, m[1].replace(/^["']|["']$/g, '')) : cwd
  const c = checkout(dir)
  if (c && PROTECTED.has(c.branch) && !c.merging) deny(`This would commit straight to ${c.branch} in ${c.top}. ${howTo}`)
  process.exit(0)
}
