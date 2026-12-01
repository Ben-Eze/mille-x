// P5.2 / P10 · $$ display maths in notes, shared by the preview (Markdown.tsx) and the web/PDF export (outputs.ts).
// A block opens on a line starting with $$ and ends at the next $$, on the same line or a later one:
//   $$ x^2 $$        $$            $$ a = b
//                    a = b         c = d $$
//                    $$

/** Reads the block starting at lines[i]. `end` is the index of its last line. null: no closing $$ (the user's to fix). */
export function readMathBlock(lines: string[], i: number): { tex: string; end: number } | null {
  const first = lines[i].trim().slice(2) // after the opening $$
  const same = first.indexOf('$$')
  if (same >= 0) return { tex: first.slice(0, same).trim(), end: i }
  const body = [first]
  for (let j = i + 1; j < lines.length; j++) {
    const at = lines[j].indexOf('$$')
    if (at >= 0) {
      body.push(lines[j].slice(0, at))
      return { tex: body.join('\n').trim(), end: j }
    }
    body.push(lines[j])
  }
  return null
}

/** Short, readable version of a KaTeX error ("KaTeX parse error: Undefined control sequence: \fracc at position 3: …"). */
export function mathError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e)
  return msg.replace(/^KaTeX parse error:\s*/, '').replace(/\s+at position \d+:[\s\S]*$/, '')
}
