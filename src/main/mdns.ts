// DS.3 · A name for this computer on the local network: mille-x-<computer>.local, answered by mille-X itself over
// multicast DNS (how printers and AirPlay are found; iPhone and iPad look up .local names this way). The iPad's Home
// Screen app belongs to the address it was added from, so a name that stays the same on every Wi-Fi keeps it one app
// with one pairing; a numeric address changes with the network (and the router). Networks that stop devices reaching
// each other (most university Wi-Fi) block this too; the Tailscale address works there.
import { hostname, networkInterfaces } from 'node:os'
import makeMdns from 'multicast-dns'
import { log } from './logger'

let mdns: ReturnType<typeof makeMdns> | null = null
let name: string | null = null

/** "ROGUE_BEN" → "mille-x-rogue-ben.local" (DNS labels: letters, digits and hyphens). */
export function localName(host = hostname()): string {
  const h = host.toLowerCase().replace(/\.local$/, '').replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'laptop'
  return `mille-x-${h}.local`
}

const toInt = (ip: string): number => ip.split('.').reduce((a, b) => (a << 8) + Number(b), 0) >>> 0

/** This computer's IPv4 address on the same network as `peer` (the device asking), else the first LAN address. */
export function addressFor(peer: string | undefined): string | null {
  const all: { address: string; netmask: string }[] = []
  for (const list of Object.values(networkInterfaces())) for (const n of list ?? []) if (n.family === 'IPv4' && !n.internal && !/^169\.254/.test(n.address)) all.push(n)
  if (peer && /^\d+\.\d+\.\d+\.\d+$/.test(peer)) {
    const p = toInt(peer)
    const hit = all.find((n) => ((toInt(n.address) ^ p) & toInt(n.netmask)) === 0)
    if (hit) return hit.address
  }
  return all[0]?.address ?? null
}

/** Start answering for the name; returns it, or null if multicast DNS couldn't start (then use the numeric address). */
export function startMdns(): string | null {
  if (mdns) return name
  try {
    const n = localName()
    mdns = makeMdns({ reuseAddr: true })
    mdns.on('query', (q, rinfo) => {
      if (!q.questions.some((x) => x.name.toLowerCase() === n && (x.type === 'A' || (x.type as string) === 'ANY'))) return
      const ip = addressFor(rinfo?.address)
      if (ip) mdns?.respond({ answers: [{ name: n, type: 'A', ttl: 120, data: ip }] })
    })
    mdns.on('error', (e) => log('warn', 'DS.3', `local name ${n}: ${(e as Error).message}`))
    name = n
    log('info', 'DS.3', `local name: ${n}`)
    return n
  } catch (e) {
    log('warn', 'DS.3', `local name unavailable: ${(e as Error).message}`)
    return null
  }
}

export function stopMdns(): void {
  mdns?.destroy()
  mdns = null
  name = null
}
