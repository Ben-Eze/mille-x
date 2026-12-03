// DS.4 · The 6-digit pairing code shown with the QR code: valid 10 minutes, closed after ten wrong tries.
import { randomInt } from 'node:crypto'

export interface PairCode {
  code: string
  until: number
  tries: number
}

export const openCode = (now = Date.now()): PairCode => ({ code: String(randomInt(0, 1_000_000)).padStart(6, '0'), until: now + 10 * 60000, tries: 0 })

/** Check a typed code. Returns what happened and the code's state afterwards (null = closed). */
export function checkCode(p: PairCode | null, typed: string, now = Date.now()): { ok: boolean; error?: string; next: PairCode | null } {
  if (!p || now > p.until) return { ok: false, error: 'No pairing code is open: on the laptop, Devices › Pair new device', next: null }
  if (typed.replace(/\D/g, '') === p.code) return { ok: true, next: p }
  const tries = p.tries + 1
  if (tries >= 10) return { ok: false, error: 'Too many wrong codes: open Pair new device again', next: null }
  return { ok: false, error: 'That code is wrong: check it on the laptop', next: { ...p, tries } }
}
