// Paths stored in the research root (item.file, item.annotated, note images) must work on every computer that
// syncs it through OneDrive, Windows and macOS alike. They are stored relative to the root with '/' separators;
// older files written on Windows use '\', so reading accepts either.

/** Absolute on any OS (C:\..., \server\..., /Users/...), whichever computer this runs on. */
export const isAbs = (p: string): boolean => /^([a-z]:[\\/]|\\\\|\/)/i.test(p)

/** A stored path as an absolute one on this computer: relative paths join the root, with this OS's separator. */
export function storedToAbs(root: string, stored: string, sep: '/' | '\\'): string {
  if (isAbs(stored)) return stored
  const parts = stored.split(/[\\/]+/).filter(Boolean)
  return [root.replace(/[\\/]+$/, ''), ...parts].join(sep)
}

/** A relative path to store: always '/' separators, so it reads the same on Windows and macOS. */
export function toPortable(rel: string): string {
  return rel.replace(/\\/g, '/')
}
