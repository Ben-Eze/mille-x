// DS.3 · A name for this computer on the local network: mille-x-<computer>.local, answered by mille-X itself over
// multicast DNS (how printers and AirPlay are found; iPhone and iPad look up .local names this way). The iPad's Home
// Screen app belongs to the address it was added from, so a name that stays the same on every Wi-Fi keeps it one app
// with one pairing; a numeric address changes with the network (and the router). Networks that stop devices reaching
// each other (most university Wi-Fi) block this too; the Tailscale address works there, and pairing falls back to
// the number by itself (server.ts, companion).
//
// One responder per network interface, each sending on its own interface: Windows otherwise sends multicast out of
// the interface with the lowest metric, which can be a virtual adapter (Wi-Fi Direct, VPN, Hyper-V) that no device
// is on, and the answer never reaches the iPad.
import { hostname, networkInterfaces } from 'node:os'
import makeMdns from 'multicast-dns'
import { log } from './logger'

type Responder = ReturnType<typeof makeMdns>
const responders = new Map<string, Responder>()
let name: string | null = null
let rescan: ReturnType<typeof setInterval> | null = null
const asked = new Set<string>()
let onLookup: ((from: string) => void) | null = null

/** "ROGUE_BEN" → "mille-x-rogue-ben.local" (DNS labels: letters, digits and hyphens). */
export function localName(host = hostname()): string {
  const h = host.toLowerCase().replace(/\.local$/, '').replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'laptop'
  return `mille-x-${h}.local`
}

const toInt = (ip: string): number => ip.split('.').reduce((a, b) => (a << 8) + Number(b), 0) >>> 0

interface Iface {
  address: string
  netmask: string
}
/** This computer's real IPv4 interfaces (not loopback, not self-assigned 169.254 ones). */
function lanInterfaces(): Iface[] {
  const all: Iface[] = []
  for (const list of Object.values(networkInterfaces())) for (const n of list ?? []) if (n.family === 'IPv4' && !n.internal && !/^169\.254/.test(n.address)) all.push(n)
  return all
}
const sameNet = (a: Iface, peer: string): boolean => ((toInt(a.address) ^ toInt(peer)) & toInt(a.netmask)) === 0

/** This computer's IPv4 address on the same network as `peer` (the device asking), else the first LAN address. */
export function addressFor(peer: string | undefined): string | null {
  const all = lanInterfaces()
  if (peer && /^\d+\.\d+\.\d+\.\d+$/.test(peer)) {
    const hit = all.find((n) => sameNet(n, peer))
    if (hit) return hit.address
  }
  return all[0]?.address ?? null
}

/** Called with the asking device's address the first time it looks the name up (Devices › Recent). */
export const setLookupListener = (f: (from: string) => void): void => void (onLookup = f)

function respond(r: Responder, iface: Iface, n: string): void {
  r.on('query', (q, rinfo) => {
    const ours = q.questions.filter((x) => x.name.toLowerCase() === n && (x.type === 'A' || (x.type as string) === 'ANY'))
    if (!ours.length || !rinfo) return
    // Only the responder on the asker's network answers, with its own address
    if (/^\d+\.\d+\.\d+\.\d+$/.test(rinfo.address) && !sameNet(iface, rinfo.address)) return
    const answers = [{ name: n, type: 'A' as const, ttl: 120, flush: true, data: iface.address }]
    r.respond({ answers }) // multicast, out of this interface
    // And straight back to the asker: what one-shot lookups (any source port but 5353) need, and quicker for all
    r.respond({ id: q.id, questions: ours, answers }, { port: rinfo.port, address: rinfo.address })
    if (!asked.has(rinfo.address)) {
      asked.add(rinfo.address)
      log('info', 'DS.3', `${n} looked up by ${rinfo.address}: answered ${iface.address}`)
      onLookup?.(rinfo.address)
    }
  })
  r.on('error', (e) => log('warn', 'DS.3', `local name on ${iface.address}: ${(e as Error).message}`))
  r.on('warning', () => undefined)
}

/** Responders for the interfaces there are now; called again when the network changes. */
function sync(n: string): void {
  const now = lanInterfaces()
  const keys = new Set(now.map((i) => i.address))
  for (const [addr, r] of responders)
    if (!keys.has(addr)) {
      r.destroy()
      responders.delete(addr)
    }
  for (const iface of now) {
    if (responders.has(iface.address)) continue
    try {
      // Bound to all addresses (macOS and Linux only deliver multicast that way), sending and joining on this one
      const r = makeMdns({ interface: iface.address, bind: '0.0.0.0', reuseAddr: true, loopback: true })
      respond(r, iface, n)
      responders.set(iface.address, r)
      log('info', 'DS.3', `local name ${n} answering on ${iface.address}`)
    } catch (e) {
      log('warn', 'DS.3', `local name on ${iface.address}: ${(e as Error).message}`)
    }
  }
}

/** Start answering for the name; returns it, or null if multicast DNS couldn't start (then use the numeric address). */
export function startMdns(): string | null {
  if (name) return name
  try {
    name = localName()
    sync(name)
    rescan = setInterval(() => name && sync(name), 30000)
    return name
  } catch (e) {
    log('warn', 'DS.3', `local name unavailable: ${(e as Error).message}`)
    name = null
    return null
  }
}

export function stopMdns(): void {
  for (const r of responders.values()) r.destroy()
  responders.clear()
  if (rescan) clearInterval(rescan)
  rescan = null
  name = null
}
