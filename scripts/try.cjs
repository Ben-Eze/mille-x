// npm run try -- <branch> [--real]
// Try a feature branch on purpose, without touching your main checkout or your normal settings.
// The branch is checked out in ..\mille-x-try (a git worktree), built, and opened as "mille-X · trying <branch>".
//   default  throwaway sandbox data (temp folder), nothing of yours is touched
//   --real   your real research/code folders, but separate app settings (layout, tabs) from main
// When you're happy, ask for the branch to be merged into main.
const { execSync, spawn } = require('node:child_process')
const { existsSync, cpSync } = require('node:fs')
const { join, resolve } = require('node:path')

const args = process.argv.slice(2)
const branch = args.find((a) => !a.startsWith('--'))
const real = args.includes('--real')
if (!branch) {
  console.log('Usage: npm run try -- <branch> [--real]\nBranches on GitHub:')
  execSync('git fetch -q origin && git branch -r --sort=-committerdate', { stdio: 'inherit' })
  process.exit(1)
}

const main = resolve(__dirname, '..')
const dir = resolve(main, '..', 'mille-x-try')
const sh = (cmd, cwd = dir) => execSync(cmd, { cwd, stdio: 'inherit' })

sh('git fetch -q origin', main)
// Which commit to try: the GitHub copy, or the local branch when it isn't pushed yet (or is ahead of GitHub).
const has = (ref) => { try { execSync(`git rev-parse -q --verify "${ref}^{commit}"`, { cwd: main, stdio: 'ignore' }); return true } catch { return false } }
const ahead = () => { try { execSync(`git merge-base --is-ancestor origin/${branch} ${branch}`, { cwd: main, stdio: 'ignore' }); return true } catch { return false } }
const ref = has(`refs/heads/${branch}`) && (!has(`refs/remotes/origin/${branch}`) || ahead()) ? branch : `origin/${branch}`
if (!has(ref)) { console.log(`No branch called ${branch}, here or on GitHub.`); process.exit(1) }
if (!existsSync(dir)) sh(`git worktree add --detach "${dir}" ${ref}`, main)
else sh(`git checkout -q --detach ${ref}`)
console.log(`\nTrying ${branch} (${execSync('git log --oneline -1', { cwd: dir, encoding: 'utf8' }).trim()})`)

// Dependencies: reuse main's node_modules when package.json is unchanged, otherwise install.
try {
  execSync(`git diff --quiet HEAD ${ref} -- package.json package-lock.json`, { cwd: main, stdio: 'ignore' })
  if (!existsSync(join(dir, 'node_modules')) || !existsSync(join(dir, 'node_modules', '.package-lock.json'))) {
    console.log('Copying dependencies from main…')
    cpSync(join(main, 'node_modules'), join(dir, 'node_modules'), { recursive: true })
  }
} catch {
  console.log('Dependencies changed on this branch: installing…')
  sh('npm install')
}
sh('npx electron-vite build')
const flags = ['.', '--try', `--try-branch=${branch}`, ...(real ? [] : ['--sandbox'])]
console.log(`\nOpening mille-X · trying ${branch} ${real ? '(your real folders, separate settings)' : '(sandbox data)'}…\n`)
if (process.env.TRY_NO_LAUNCH) process.exit(0) // used by tests
spawn(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['electron', ...flags], { cwd: dir, stdio: 'inherit', shell: process.platform === 'win32' })
