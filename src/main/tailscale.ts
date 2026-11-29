// DS.3 · secure address via Tailscale (free for personal use): `tailscale serve` puts the companion server behind
// https://<laptop>.<tailnet>.ts.net with a real certificate, reachable only by your own devices (never public).
// HTTPS is what lets the companion work offline (service worker) and use the iOS clipboard.
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { ipcMain } from 'electron'
import { log } from './logger'

export type TailscaleState =
  | { state: 'missing' }
  | { state: 'stopped'; detail: string }
  | { state: 'ready'; host: string; serving: boolean; httpsEnabled: boolean }

let cached: TailscaleState | null = null

function cli(): string | null {
  const candidates = process.platform === 'win32' ? ['C:\\Program Files\\Tailscale\\tailscale.exe', 'C:\\Program Files (x86)\\Tailscale\\tailscale.exe'] : ['/usr/local/bin/tailscale', '/opt/homebrew/bin/tailscale', '/Applications/Tailscale.app/Contents/MacOS/Tailscale']
  return candidates.find(existsSync) ?? 'tailscale'
}

function run(args: string[]): Promise<{ ok: boolean; out: string }> {
  return new Promise((resolve) => {
    const bin = cli()!
    execFile(bin, args, { timeout: 15000, windowsHide: true }, (err, stdout, stderr) => resolve({ ok: !err, out: `${stdout}${stderr}` }))
  })
}

export async function tailscaleState(port: number): Promise<TailscaleState> {
  const st = await run(['status', '--json'])
  if (!st.ok && /ENOENT|not recognized|not found/i.test(st.out)) return (cached = { state: 'missing' })
  let j: { BackendState?: string; Self?: { DNSName?: string }; CertDomains?: string[] | null }
  try {
    j = JSON.parse(st.out.slice(st.out.indexOf('{')))
  } catch {
    return (cached = { state: 'missing' })
  }
  if (j.BackendState !== 'Running' || !j.Self?.DNSName) return (cached = { state: 'stopped', detail: j.BackendState ?? 'not running' })
  const host = j.Self.DNSName.replace(/\.$/, '')
  const serve = await run(['serve', 'status'])
  const serving = serve.ok && serve.out.includes(`:${port}`)
  return (cached = { state: 'ready', host, serving, httpsEnabled: !!j.CertDomains?.length })
}

export const secureUrl = (): string | null => (cached?.state === 'ready' && cached.serving ? `https://${cached.host}` : null)

export function registerTailscale(port: number): void {
  ipcMain.handle('tailscale:state', () => tailscaleState(port))
  ipcMain.handle('tailscale:enable', async () => {
    // HTTPS on 443 of your tailnet name → this computer's companion server. Tailnet-only (not Funnel).
    const r = await run(['serve', '--bg', String(port)])
    log(r.ok ? 'info' : 'warn', 'DS.3', r.ok ? `secure address on: tailscale serve → ${port}` : `tailscale serve failed: ${r.out.trim()}`)
    if (!r.ok) throw new Error(r.out.trim().split('\n').slice(-2).join(' ') || 'tailscale serve failed')
    return tailscaleState(port)
  })
  ipcMain.handle('tailscale:disable', async () => {
    await run(['serve', '--https=443', 'off'])
    return tailscaleState(port)
  })
  void tailscaleState(port)
}
