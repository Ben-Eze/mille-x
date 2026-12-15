// DV.5 · The PowerShell that swaps a waiting update in once mille-X has exited (src/main/update.ts runs it, detached).
// No Electron here, so tests can run it on folders of their own.
import { basename } from 'node:path'

export function swapScript({ dir, pid, exe, logFile, relaunch, args = [] }: { dir: string; pid: number; exe: string; logFile: string; relaunch: boolean; args?: string[] }): string {
  const q = (s: string): string => `'${s.replace(/'/g, "''")}'`
  const leaf = basename(dir)
  return `
$ErrorActionPreference = 'Stop'
$log = ${q(logFile)}
function Say($m) { try { Add-Content -LiteralPath $log -Value ("{0:s} {1}" -f (Get-Date), $m) } catch {} }
try { Wait-Process -Id ${pid} -Timeout 30 } catch {}
$t = ${q(dir)}; $n = "$t.next"; $p = "$t.previous"; $old = "$t.previous-old"
if (Test-Path -LiteralPath $old) { try { Remove-Item -LiteralPath $old -Recurse -Force } catch {} }
$ok = $false
for ($i = 0; $i -lt 60 -and -not $ok; $i++) {
  try {
    if (Test-Path -LiteralPath $p) { Rename-Item -LiteralPath $p -NewName ${q(`${leaf}.previous-old`)} }
    Rename-Item -LiteralPath $t -NewName ${q(`${leaf}.previous`)}
    $ok = $true
  } catch {
    if ((Test-Path -LiteralPath $old) -and -not (Test-Path -LiteralPath $p)) { try { Rename-Item -LiteralPath $old -NewName ${q(`${leaf}.previous`)} } catch {} }
    Start-Sleep -Milliseconds 250
  }
}
if ($ok) {
  try { Rename-Item -LiteralPath $n -NewName ${q(leaf)}; Say 'updated' }
  catch { Say "couldn't put the update in: $_"; Rename-Item -LiteralPath $p -NewName ${q(leaf)} }
} else { Say 'the install folder stayed in use; the update waits for the next close' }
${relaunch ? `Start-Process -FilePath (Join-Path $t ${q(exe)}) -WorkingDirectory $t${args.length ? ` -ArgumentList @(${args.map((a) => q(/\s/.test(a) ? `"${a}"` : a)).join(', ')})` : ''}` : ''}
if (Test-Path -LiteralPath $old) { try { Remove-Item -LiteralPath $old -Recurse -Force } catch {} }
`
}
