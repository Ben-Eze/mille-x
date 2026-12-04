// DV.5 · npm run promote: build this repo and install it as the stable mille-X you use for research.
// Stable lives in %LOCALAPPDATA%\Programs\mille-X (the previous version is kept for `npm run rollback`), with
// Start-menu and desktop shortcuts. Dev (npm run dev) and stable keep separate settings but share your folders.
const { execSync, spawnSync } = require('node:child_process')
const { existsSync, rmSync, renameSync, cpSync, mkdirSync } = require('node:fs')
const { join } = require('node:path')

const root = join(__dirname, '..')
const local = process.env.LOCALAPPDATA ?? join(require('node:os').homedir(), 'AppData', 'Local')
const target = join(local, 'Programs', 'mille-X')
const previous = target + '.previous'
const exe = join(target, 'mille-X.exe')

function running() {
  if (process.platform !== 'win32') return false
  const out = spawnSync('tasklist', ['/FI', 'IMAGENAME eq mille-X.exe', '/NH'], { encoding: 'utf8' }).stdout ?? ''
  return out.toLowerCase().includes('mille-x.exe')
}

function shortcuts() {
  if (process.platform !== 'win32') return
  const ps = `$s=New-Object -ComObject WScript.Shell;
foreach($p in @([Environment]::GetFolderPath('Programs'),[Environment]::GetFolderPath('Desktop'))){
  $l=$s.CreateShortcut((Join-Path $p 'mille-X.lnk'));$l.TargetPath='${exe.replace(/'/g, "''")}';$l.WorkingDirectory='${target.replace(/'/g, "''")}';$l.Description='mille-X research environment';$l.IconLocation='${join(target, 'resources', 'icon.ico').replace(/'/g, "''")},0';$l.Save()}`
  spawnSync('powershell.exe', ['-NoProfile', '-Command', ps], { stdio: 'inherit' })
}

if (running()) {
  console.error('\nmille-X (stable) is running. Close it, then run this again.\n')
  process.exit(1)
}

if (process.argv.includes('--rollback')) {
  if (!existsSync(previous)) {
    console.error('No previous version to roll back to.')
    process.exit(1)
  }
  const tmp = target + '.rollback'
  if (existsSync(target)) renameSync(target, tmp)
  renameSync(previous, target)
  if (existsSync(tmp)) renameSync(tmp, previous)
  console.log(`Rolled back. Stable is now the previous version (${target}).`)
  process.exit(0)
}

console.log('Building…')
execSync('npm run package', { cwd: root, stdio: 'inherit' })
const built = join(root, 'release', process.platform === 'win32' ? 'win-unpacked' : 'mac')
if (!existsSync(built)) {
  console.error(`Build output not found at ${built}`)
  process.exit(1)
}
mkdirSync(join(local, 'Programs'), { recursive: true })
if (existsSync(previous)) rmSync(previous, { recursive: true, force: true })
if (existsSync(target)) renameSync(target, previous)
// Keep symlinks as they are: a Mac app's frameworks link Versions/Current -> A, and a plain copy rewrites those as
// absolute links back into release/, so the helpers can't find icudtl.dat and every one of them crashes at launch.
if (process.platform === 'darwin') execSync(`ditto "${built}" "${target}"`)
else cpSync(built, target, { recursive: true, verbatimSymlinks: true })
shortcuts()
const commit = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8' }).stdout.trim()
console.log(`\nPromoted ${commit} to stable: ${target}\nStart it from the Start menu or the desktop shortcut “mille-X”. Undo with: npm run rollback\n`)
