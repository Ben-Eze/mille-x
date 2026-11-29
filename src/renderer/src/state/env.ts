// Environment info from main, plus path display helpers. Paths are shown as ~\… so screenshots, reports and
// screen shares don't reveal the user's account folder.
import type { EnvInfo } from '@shared/api'

let env: EnvInfo | null = null

export async function loadEnv(): Promise<EnvInfo | null> {
  env = (await window.millex?.env()) ?? null
  return env
}

export const getEnv = (): EnvInfo | null => env

export function pretty(p: string | undefined | null): string {
  if (!p) return ''
  const h = env?.home
  if (h && p.toLowerCase().startsWith(h.toLowerCase())) return '~' + p.slice(h.length)
  return p
}

export function expand(p: string): string {
  const h = env?.home
  return h && p.startsWith('~') ? h + p.slice(1) : p
}
