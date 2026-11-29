// `npm run shots`: main asks for each scene in turn and screenshots it into shots/<size>/<scene>.png.
import { SCENES } from './mock/scenes'
import { useStore } from './state/store'

export function installShots(): void {
  const api = window.millex
  if (!api || !new URLSearchParams(location.search).has('shots')) return
  const only = new URLSearchParams(location.search).get('only') ?? (window as unknown as { __only?: string }).__only ?? null
  const scenes = SCENES.filter((s) => s.id !== 'A9' && (!only || only.split(',').includes(s.id)))
  api.onShot((id) => {
    const sc = scenes.find((s) => s.id === id)
    sc?.apply()
    useStore.setState({ scene: id, fmPill: 0 })
    requestAnimationFrame(() => requestAnimationFrame(() => api.shotReady(id)))
  })
  setTimeout(() => api.shotScenes(scenes.map((s) => s.id)), 800)
}
