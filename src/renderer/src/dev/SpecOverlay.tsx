// DV.4 spec-ID tags over the real app, and the DV.2 element picker.
import { useEffect, useState, type ReactNode } from 'react'
import { useStore } from '@/state/store'

interface Tag {
  id: string
  x: number
  y: number
}

export function SpecTags(): ReactNode {
  const on = useStore((s) => s.specIds)
  const [tags, setTags] = useState<Tag[]>([])
  useEffect(() => {
    if (!on) return
    const update = (): void => {
      const seen = new Set<string>()
      const out: Tag[] = []
      document.querySelectorAll<HTMLElement>('[data-spec-id]').forEach((el) => {
        const r = el.getBoundingClientRect()
        if (r.width < 4 || r.height < 4) return
        const key = `${el.dataset.specId}@${Math.round(r.left / 20)},${Math.round(r.top / 20)}`
        if (seen.has(key)) return
        seen.add(key)
        out.push({ id: el.dataset.specId!, x: r.left + 2, y: r.top + 2 })
      })
      setTags(out)
    }
    update()
    const t = setInterval(update, 600)
    return () => clearInterval(t)
  }, [on])
  if (!on) return null
  return (
    <>
      {tags.map((t, i) => (
        <span key={i} className="spec-tag" style={{ left: t.x, top: t.y }}>{t.id}</span>
      ))}
    </>
  )
}

export function Picker(): ReactNode {
  const picking = useStore((s) => s.picking)
  const picked = useStore((s) => s.picked)
  const [hover, setHover] = useState<{ id: string; r: DOMRect } | null>(null)
  useEffect(() => {
    if (!picking) return setHover(null)
    const find = (e: MouseEvent): HTMLElement | null => {
      const el = (e.target as HTMLElement).closest<HTMLElement>('[data-spec-id]')
      return el && !el.closest('[data-spec-id="DV"]') ? el : null
    }
    const move = (e: MouseEvent): void => {
      const el = find(e)
      setHover(el ? { id: el.dataset.specId!, r: el.getBoundingClientRect() } : null)
    }
    const click = (e: MouseEvent): void => {
      const el = find(e)
      if (!el) return
      e.preventDefault()
      e.stopPropagation()
      const id = el.dataset.specId!
      const label = (el.innerText || '').trim().split('\n')[0].slice(0, 60)
      const list = useStore.getState().picked
      if (!list.some((p) => p.id === id)) useStore.setState({ picked: [...list, { id, label }] })
    }
    window.addEventListener('mousemove', move, true)
    window.addEventListener('click', click, true)
    return () => {
      window.removeEventListener('mousemove', move, true)
      window.removeEventListener('click', click, true)
    }
  }, [picking])
  return (
    <>
      {picking && hover && (
        <>
          <div className="pick-box" style={{ left: hover.r.left, top: hover.r.top, width: hover.r.width, height: hover.r.height }} />
          <span className="spec-tag" style={{ left: hover.r.left, top: Math.max(0, hover.r.top - 18) }}>{hover.id} · click to add</span>
        </>
      )}
      {picking &&
        picked.map((p) => {
          const el = document.querySelector(`[data-spec-id="${p.id}"]`)
          const r = el?.getBoundingClientRect()
          return r ? <div key={p.id} className="picked-box" style={{ left: r.left, top: r.top, width: r.width, height: r.height }} /> : null
        })}
    </>
  )
}
