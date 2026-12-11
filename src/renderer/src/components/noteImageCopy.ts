// P5.8 · copy a picture in a note (the ⧉ button at its top right on hover): the picture itself goes on the clipboard,
// as a PNG, so it pastes into Word, Slack, PowerPoint, another note …
import { api } from '@/state/data'
import { useStore } from '@/state/store'
import { iconSvg } from './iconSet'

/** A picture as a PNG: PNGs as they are, anything else (JPEG, WebP, GIF, SVG …) drawn once and saved as PNG. */
async function pngBlob(blob: Blob): Promise<Blob> {
  if (blob.type === 'image/png') return blob
  const url = URL.createObjectURL(blob)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const c = document.createElement('canvas')
    c.width = img.naturalWidth || 1
    c.height = img.naturalHeight || 1
    c.getContext('2d')!.drawImage(img, 0, 0)
    const png = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/png'))
    if (!png) throw new Error('could not read the picture')
    return png
  } finally {
    URL.revokeObjectURL(url)
  }
}

async function fetchPng(src: string): Promise<Blob> {
  const res = await fetch(src)
  if (!res.ok) throw new Error(`the file can't be read (${res.status})`)
  return pngBlob(await res.blob())
}

/** Put the picture at `src` (millex-file:, data: or a web address) on the clipboard, and say so. */
export async function copyImage(src: string): Promise<void> {
  const toast = useStore.getState().toast
  try {
    // the companion on the iPad / phone (a browser): its own clipboard, given the picture straight away (Safari
    // only allows it within the tap)
    if (!window.millex) await navigator.clipboard.write([new ClipboardItem({ 'image/png': fetchPng(src) })])
    // a picture from the web: the main process fetches it (no CORS there)
    else if (/^https?:/i.test(src)) await api('clipboard:writeImageUrl', src)
    else await api('clipboard:writeImage', new Uint8Array(await (await fetchPng(src)).arrayBuffer()))
    toast('Picture copied', 'ok')
  } catch (e) {
    toast(`Couldn't copy the picture: ${(e as Error).message}`, 'warn')
  }
}

export const COPY_IMG_TITLE = 'Copy the picture'

/** The copy button for the editor's picture box (Preview draws the same in React, Markdown.tsx). */
export function copyImageButton(src: () => string): HTMLElement {
  const b = document.createElement('button')
  b.className = 'millex-img-copy'
  b.dataset.specId = 'P5.8'
  b.title = COPY_IMG_TITLE
  b.setAttribute('aria-label', COPY_IMG_TITLE)
  b.innerHTML = iconSvg('copy', 14)
  // mousedown, not click: keep the cursor where it is (on the picture's line it would show its markdown)
  b.onmousedown = (e) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    void copyImage(src())
  }
  return b
}
