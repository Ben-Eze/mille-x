// PR · first run: choose the research root (OneDrive) and the code root (local, git). Phase 0 deliverable.
import { useEffect, useState, type ReactNode } from 'react'
import type { RootsCheck } from '@shared/api'
import { useStore } from '@/state/store'
import { log } from '@/state/logs'
import { expand, pretty } from '@/state/env'

export function FirstRun(): ReactNode {
  const close = useStore((s) => s.closeOverlay)
  const toast = useStore((s) => s.toast)
  const [research, setResearch] = useState('')
  const [code, setCode] = useState('')
  const [od, setOd] = useState<string | null>(null)
  const [check, setCheck] = useState<RootsCheck | null>(null)
  const api = window.millex

  useEffect(() => {
    if (!api) {
      setResearch('C:\\Users\\you\\OneDrive\\mille-x')
      setCode('D:\\mille-x')
      return
    }
    api.getConfig().then((c) => {
      if (c.roots) {
        setResearch(pretty(c.roots.researchRoot))
        setCode(pretty(c.roots.codeRoot))
      } else
        api.suggestRoots().then((s) => {
          setResearch(pretty(s.research))
          setCode(pretty(s.code))
          setOd(s.oneDrive)
        })
    })
  }, [api])

  useEffect(() => {
    if (!api || !research || !code) return
    const t = setTimeout(() => api.checkRoots(expand(research), expand(code)).then(setCheck), 150)
    return () => clearTimeout(t)
  }, [api, research, code])

  const pick = async (which: 'r' | 'c'): Promise<void> => {
    const p = await api?.pickFolder(expand(which === 'r' ? research : code))
    if (p) (which === 'r' ? setResearch : setCode)(pretty(p))
  }

  const save = async (): Promise<void> => {
    if (!api) {
      close()
      return toast('Browser preview: roots are only saved in the desktop app', 'info')
    }
    try {
      await api.saveRoots(expand(research), expand(code))
      close()
      toast('Storage roots saved · folders created (papers, web, inbox, projects)', 'ok')
    } catch (e) {
      log('error', 'PR', String(e))
    }
  }

  const skip = async (): Promise<void> => {
    await api?.skipRoots()
    close()
  }

  return (
    <>
      <div className="scrim" />
      <div className="overlay fadein" data-spec-id="PR" style={{ position: 'fixed', left: '50%', top: '50%', transform: 'translate(-50%,-50%)', width: 'min(720px, 94vw)', padding: 24, display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="row-flex">
          <svg width="26" height="26" viewBox="0 0 24 24"><path d="M5 5l14 14M19 5L5 19" stroke="#F2A541" strokeWidth="3" strokeLinecap="round" /></svg>
          <strong style={{ fontSize: 18 }}>Welcome to mille-X</strong>
        </div>
        <div className="muted" style={{ fontSize: 13, lineHeight: 1.5 }}>
          Choose two folders, once. mille-X keeps your files where they are and only stores paths: one copy of everything.
        </div>
        <Root
          label="Research folder"
          sub={`papers\\ · web\\ · inbox\\ · projects\\ ${od ? '· in OneDrive, so it syncs between computers' : ''}`}
          value={research}
          onChange={setResearch}
          onPick={() => pick('r')}
        />
        <Root label="Code folder" sub="Local and under git. Never in OneDrive (slow and conflict-prone for code)." value={code} onChange={setCode} onPick={() => pick('c')} />
        {check?.errors.map((e) => (
          <div key={e} style={{ fontSize: 12, color: 'var(--bad)' }}>✕ {e}</div>
        ))}
        {check?.warnings.map((w) => (
          <div key={w} style={{ fontSize: 12, color: 'var(--accent)' }}>! {w}</div>
        ))}
        <div className="muted" style={{ fontSize: 12, lineHeight: 1.5 }}>
          The search index is a cache on this computer (rebuilt from your files), so OneDrive never syncs a live database. Each new project can
          override these folders.
        </div>
        <div className="row-flex" style={{ justifyContent: 'flex-end' }}>
          <button className="btn ghost" onClick={skip}>Explore with mock data first</button>
          <button className="btn pri" disabled={!!api && !check?.ok} onClick={save}>Create folders &amp; continue</button>
        </div>
      </div>
    </>
  )
}

function Root({ label, sub, value, onChange, onPick }: { label: string; sub: string; value: string; onChange: (v: string) => void; onPick: () => void }): ReactNode {
  return (
    <div className="col-flex" style={{ gap: 6 }}>
      <strong style={{ fontSize: 13 }}>{label}</strong>
      <div className="row-flex">
        <input className="fld mono" style={{ fontSize: 12 }} value={value} onChange={(e) => onChange(e.target.value)} spellCheck={false} />
        <button className="btn" onClick={onPick}>Browse…</button>
      </div>
      <span className="muted" style={{ fontSize: 11 }}>{sub}</span>
    </div>
  )
}
