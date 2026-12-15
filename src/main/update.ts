// DV.5 / DV.6 · Updating stable without closing it first.
//
// `npm run promote` while stable runs builds into <install>.next (scripts/promote.cjs) and leaves a message with
// Restart. Restart (or simply closing mille-X) swaps it in: a small detached PowerShell waits for this app to exit,
// renames <install> → <install>.previous (kept for `npm run rollback`) and <install>.next → <install>, and for Restart
// starts it again. If the folder stays locked, the old version is left (and restarted), the update still waiting.
//
// Merge & build (a message from Claude Code sent with `notify.mjs --merge`): in the worktree where main is checked
// out, merge the branch (--no-ff), typecheck, then promote (which stages, as above). A conflict or a type error
// undoes the merge and says so on the message; nothing half-done is left on main.
import { execFile, spawn } from 'node:child_process'
import { appendFileSync, existsSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { app } from 'electron'
import { log } from './logger'
import { swapScript } from './swapScript'

const installDir = (): string | null => (app.isPackaged && process.platform === 'win32' ? dirname(app.getPath('exe')) : null)

/** An update built and waiting beside this install. */
export const stagedUpdate = (): boolean => {
  const d = installDir()
  return !!d && existsSync(`${d}.next`)
}

let swapping = false
/** Is the swap already arranged (so quitting can go ahead)? */
export const swapArranged = (): boolean => swapping
/** Swap the waiting update in once this app has exited (and start it again, with the same arguments, when
 *  `relaunch`). Resolves when the swap is safely on its own: false if there's nothing waiting or it couldn't start.
 *  The script goes in a file and is started through `cmd /c start`: a process Electron starts itself (even detached)
 *  is ended with it when it quits, so the swap never ran. It starts in userData, not in mille-X's working folder (the
 *  shortcut's is the install folder, which would then be in use and couldn't be renamed). Quit only once this resolves. */
export function swapOnExit(relaunch: boolean): Promise<boolean> {
  const dir = installDir()
  if (!dir || swapping || !existsSync(`${dir}.next`)) return Promise.resolve(false)
  swapping = true
  const script = join(app.getPath('userData'), 'update-swap.ps1')
  const args = process.argv.slice(1).filter((a) => !a.startsWith('--type=') && !a.startsWith('--original-process-start-time'))
  return new Promise((resolve) => {
    const fail = (why: string): void => {
      swapping = false
      log('error', 'DV.5', `update: couldn't start the swap: ${why}`)
      resolve(false)
    }
    try {
      writeFileSync(script, `\ufeff${swapScript({ dir, pid: process.pid, exe: basename(app.getPath('exe')), logFile: join(app.getPath('userData'), 'update.log'), relaunch, args })}`, 'utf8')
      const c = spawn('cmd.exe', ['/d', '/s', '/c', `"start "" /b powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File "${script}""`], { cwd: dirname(script), detached: true, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true })
      c.on('error', (e) => fail(e.message))
      c.on('exit', () => {
        log('info', 'DV.5', `update: swapping in on exit${relaunch ? ' and restarting' : ''}`)
        resolve(true)
      })
    } catch (e) {
      fail((e as Error).message)
    }
  })
}

/** Restart into the waiting update (or just restart). */
export function restartIntoUpdate(): void {
  void swapOnExit(true).then((ok) => {
    if (!ok) app.relaunch()
    app.quit()
  })
}

const run = (cmd: string, args: string[], cwd: string): Promise<string> =>
  new Promise((resolve, reject) =>
    execFile(cmd, args, { cwd, windowsHide: true, maxBuffer: 64 * 1024 * 1024, env: process.env }, (err, stdout, stderr) => {
      if (err) reject(Object.assign(err, { out: `${stdout}\n${stderr}`.trim() }))
      else resolve(`${stdout}`.trim())
    })
  )
/** The first meaningful lines of a failure, for the message. */
const why = (e: unknown, lines = 3): string => {
  const out = ((e as { out?: string }).out || (e as Error).message || String(e)).split(/\r?\n/).filter((l) => l.trim() && !/^\s*(npm|>|at )/.test(l))
  return out.slice(0, lines).join(' · ').slice(0, 300)
}

let busy = false
/** Merge `branch` into main (checked out at `repo`), typecheck, build and stage it. `say`: what it's doing now. */
export async function mergeAndBuild(branch: string, repo: string, say: (s: string) => void): Promise<{ ok: true } | { ok: false; error: string }> {
  if (busy) return { ok: false, error: 'Already merging and building' }
  if (!/^[\w][\w./-]*$/.test(branch) || branch === 'main') return { ok: false, error: `Not a branch to merge: ${branch}` }
  if (!existsSync(join(repo, '.git'))) return { ok: false, error: `No repository at ${repo}` }
  busy = true
  const logFile = join(app.getPath('userData'), 'update.log')
  const note = (m: string): void => {
    try {
      appendFileSync(logFile, `${new Date().toISOString()} ${m}\n`)
    } catch {
      /* a log line isn't worth failing over */
    }
  }
  try {
    const head = await run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], repo)
    if (head !== 'main') return { ok: false, error: `${repo} is on ${head}, not main` }
    if (await run('git', ['status', '--porcelain', '--untracked-files=no'], repo)) return { ok: false, error: 'main has uncommitted changes' }
    say('Merging…')
    note(`merge ${branch} into main at ${repo}`)
    try {
      await run('git', ['merge', '--no-ff', branch, '-m', `Merge ${branch}`], repo)
    } catch (e) {
      await run('git', ['merge', '--abort'], repo).catch(() => undefined)
      note(`merge failed: ${why(e, 8)}`)
      const where = ((e as { out?: string }).out ?? '').match(/CONFLICT[^\n]*?in (\S+)/g)?.map((l) => l.replace(/.* in /, '')) ?? []
      return { ok: false, error: `Merge conflict${where.length ? ` in ${where.join(', ')}` : ''}, nothing changed: ask Claude to merge it` }
    }
    say('Checking types…')
    const tsc = join(repo, 'node_modules', 'typescript', 'bin', 'tsc')
    try {
      await run('node', [tsc, '--noEmit', '-p', 'tsconfig.web.json'], repo)
      await run('node', [tsc, '--noEmit', '-p', 'tsconfig.node.json'], repo)
    } catch (e) {
      await run('git', ['reset', '--merge', 'ORIG_HEAD'], repo).catch(() => undefined)
      note(`typecheck failed, merge undone: ${why(e, 12)}`)
      return { ok: false, error: `Type errors after merging, so the merge was undone: ${why(e, 2)}` }
    }
    say('Building… (about a minute)')
    try {
      const out = await run('node', [join('scripts', 'promote.cjs')], repo)
      note(out.split(/\r?\n/).slice(-3).join(' '))
    } catch (e) {
      note(`build failed: ${why(e, 12)}`)
      return { ok: false, error: `Merged, but the build failed: ${why(e, 2)}` }
    }
    log('info', 'DV.6', `merged ${branch} and built; update staged`)
    return { ok: true }
  } catch (e) {
    const err = (e as NodeJS.ErrnoException).code === 'ENOENT' ? 'git or node isn’t on the PATH mille-X was started with' : why(e)
    note(`failed: ${err}`)
    return { ok: false, error: err }
  } finally {
    busy = false
  }
}
