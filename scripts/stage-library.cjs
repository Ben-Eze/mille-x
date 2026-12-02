// P10.6 · Stage library: example talks and tutorials live on the `stage-library` branch of this repo (not in the app,
// not in main), so nobody carries them around until they load one (Outputs → + New → Examples & tutorials).
//
//   node scripts/stage-library.cjs publish <talk folder>...   copy talk folders (.deck) in, rebuild index.json, commit, push
//   node scripts/stage-library.cjs remove <id>...             take talks out, commit, push
//   node scripts/stage-library.cjs list                       what's on the branch
//
// Works in a git worktree at .stage-library\ (git-ignored). A talk's kind is "tutorial" when its folder name starts
// with "tutorial" or it has <meta name="mx-library" content="tutorial">; otherwise "example".
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')

const repo = path.join(__dirname, '..')
const wt = path.join(repo, '.stage-library')
const BRANCH = 'stage-library'
const git = (args, cwd = repo, opts = {}) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: opts.quiet ? 'pipe' : ['ignore', 'pipe', 'inherit'] }).trim()
const tryGit = (args, cwd = repo) => {
  try {
    return git(args, cwd, { quiet: true })
  } catch {
    return null
  }
}

function worktree() {
  if (fs.existsSync(path.join(wt, '.git'))) {
    tryGit(['pull', '--ff-only', 'origin', BRANCH], wt)
    return
  }
  tryGit(['fetch', 'origin', `${BRANCH}:${BRANCH}`])
  if (tryGit(['rev-parse', '--verify', BRANCH])) git(['worktree', 'add', wt, BRANCH])
  else {
    // first time: an empty orphan branch
    git(['worktree', 'add', '--detach', wt])
    git(['switch', '--orphan', BRANCH], wt)
  }
}

const sizeOf = (p) => (fs.statSync(p).isDirectory() ? fs.readdirSync(p).reduce((a, f) => a + sizeOf(path.join(p, f)), 0) : fs.statSync(p).size)
const filesOf = (dir, base = dir) =>
  fs.readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f)
    if (f === '.history' || f === 'rehearsal.json' || f === 'stage.js') return []
    return fs.statSync(p).isDirectory() ? filesOf(p, base) : [path.relative(base, p).replace(/\\/g, '/')]
  })

function index() {
  const items = fs
    .readdirSync(wt)
    .filter((f) => f.endsWith('.deck') && fs.existsSync(path.join(wt, f, 'index.html')))
    .map((id) => {
      const html = fs.readFileSync(path.join(wt, id, 'index.html'), 'utf8')
      const title = (/<title>([^<]*)<\/title>/.exec(html) || [])[1] || id
      const subtitle = (/"subtitle"\s*:\s*"([^"]*)"/.exec(html) || [])[1] || ''
      const kind = id.startsWith('tutorial') || /<meta\s+name="mx-library"\s+content="tutorial"/.test(html) ? 'tutorial' : 'example'
      const beats = (html.match(/"n"\s*:\s*"[0-9.]+"/g) || []).length
      return { id, title, subtitle, kind, beats, bytes: sizeOf(path.join(wt, id)), files: filesOf(path.join(wt, id)) }
    })
    .sort((a, b) => (a.kind === b.kind ? a.title.localeCompare(b.title) : a.kind === 'tutorial' ? -1 : 1))
  fs.writeFileSync(path.join(wt, 'index.json'), JSON.stringify({ version: 1, updated: new Date().toISOString(), items }, null, 1))
  fs.writeFileSync(
    path.join(wt, 'README.md'),
    `# Stage library\n\nExample talks and tutorials for mille-X Stage (P10.6). Load them from the app: Outputs → + New → Examples & tutorials.\nPublish with \`node scripts/stage-library.cjs publish <talk folder>\` on a main checkout.\n\n${items.map((i) => `- **${i.title}** (${i.kind}, ${i.beats} beats, ${Math.round(i.bytes / 1024)} KB) — \`${i.id}\``).join('\n')}\n`
  )
  return items
}

function commitPush(msg) {
  git(['add', '-A'], wt)
  if (!tryGit(['diff', '--cached', '--quiet'], wt) && tryGit(['diff', '--cached', '--name-only'], wt)) {
    git(['commit', '-q', '-m', msg], wt)
  }
  git(['push', '-u', 'origin', BRANCH], wt)
}

const [cmd, ...args] = process.argv.slice(2)
if (cmd === 'publish') {
  if (!args.length) throw new Error('publish: which talk folders?')
  worktree()
  for (const a of args) {
    const from = path.resolve(a)
    if (!fs.existsSync(path.join(from, 'index.html'))) throw new Error(`Not a talk folder: ${from}`)
    const id = path.basename(from)
    const to = path.join(wt, id)
    fs.rmSync(to, { recursive: true, force: true })
    fs.cpSync(from, to, { recursive: true, filter: (s) => !/[\\/](\.history|_shots)([\\/]|$)|[\\/](stage\.js|rehearsal\.json)$/.test(s) })
    console.log(`+ ${id}`)
  }
  const items = index()
  commitPush(`Stage library: publish ${args.map((a) => path.basename(path.resolve(a))).join(', ')}`)
  console.log(`${items.length} talks on ${BRANCH}`)
} else if (cmd === 'remove') {
  worktree()
  for (const id of args) fs.rmSync(path.join(wt, id), { recursive: true, force: true })
  index()
  commitPush(`Stage library: remove ${args.join(', ')}`)
} else if (cmd === 'list') {
  worktree()
  for (const i of index()) console.log(`${i.kind.padEnd(8)} ${i.id.padEnd(32)} ${i.title}`)
} else {
  console.log('usage: node scripts/stage-library.cjs publish <talk folder>... | remove <id>... | list')
}
