// Build-time component → file map for the developer panel (DV, non-negotiable 7).
// Scans renderer sources for data-spec-id="X" and exposes { [specId]: ["file:line", ...] } as virtual:spec-map.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import type { Plugin } from 'vite'

const VIRTUAL = 'virtual:spec-map'
const RESOLVED = '\0' + VIRTUAL
const PATTERN = /data-spec-id=(?:"|\{\s*['"`])([A-Z]{1,2}[0-9A-Za-z.]*)/g

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.(tsx|ts)$/.test(name)) out.push(p)
  }
  return out
}

export function scanSpecIds(srcDir: string): Record<string, string[]> {
  const map: Record<string, string[]> = {}
  const repoRoot = join(srcDir, '..', '..', '..')
  for (const file of walk(srcDir)) {
    const lines = readFileSync(file, 'utf8').split('\n')
    lines.forEach((line, i) => {
      for (const m of line.matchAll(PATTERN)) {
        const rel = relative(repoRoot, file).split(sep).join('/')
        ;(map[m[1]] ??= []).push(`${rel}:${i + 1}`)
      }
    })
  }
  return map
}

export function specMapPlugin(srcDir: string): Plugin {
  return {
    name: 'mille-x-spec-map',
    resolveId: (id) => (id === VIRTUAL ? RESOLVED : null),
    load(id) {
      if (id !== RESOLVED) return null
      return `export default ${JSON.stringify(scanSpecIds(srcDir))}`
    },
    handleHotUpdate({ file, server }) {
      if (!file.startsWith(srcDir.split(sep).join('/'))) return
      const mod = server.moduleGraph.getModuleById(RESOLVED)
      if (mod) server.moduleGraph.invalidateModule(mod)
    }
  }
}
