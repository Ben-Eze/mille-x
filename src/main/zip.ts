// Minimal zip reader (enough for .pptx / .docx): reads the central directory, inflates entries with zlib.
import { inflateRawSync } from 'node:zlib'

export interface ZipEntry {
  name: string
  read: () => Buffer
}

export function readZip(buf: Buffer): Map<string, ZipEntry> {
  // End of central directory: last 22+ bytes, signature 0x06054b50.
  let eocd = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new Error('Not a zip file')
  const count = buf.readUInt16LE(eocd + 10)
  let p = buf.readUInt32LE(eocd + 16)
  const out = new Map<string, ZipEntry>()
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break
    const method = buf.readUInt16LE(p + 10)
    const csize = buf.readUInt32LE(p + 20)
    const nameLen = buf.readUInt16LE(p + 28)
    const extraLen = buf.readUInt16LE(p + 30)
    const commentLen = buf.readUInt16LE(p + 32)
    const local = buf.readUInt32LE(p + 42)
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen)
    out.set(name, {
      name,
      read: () => {
        const lnl = buf.readUInt16LE(local + 26)
        const lel = buf.readUInt16LE(local + 28)
        const start = local + 30 + lnl + lel
        const data = buf.subarray(start, start + csize)
        return method === 0 ? Buffer.from(data) : inflateRawSync(data)
      }
    })
    p += 46 + nameLen + extraLen + commentLen
  }
  return out
}
