// P10.5.11 · the deck's theme: colours (a palette, or the accent alone), fonts (titles + text), the footer (slide
// number, date, text) and a logo in a corner. Deck-wide: <style id="theme"> and <style id="mx-foot">.
import type { ReactNode } from 'react'
import { Icon } from '@/components/iconSet'
import { FONT_PAIRS, PALETTES, dayIso, type Corner, type Foot } from '@shared/deckWeekly'
import { fontPairOf, footOf, setFoot, themeGet, themeSet } from './weekly'

const ACCENTS = ['#c2410c', '#1f6feb', '#2f7d4a', '#8b5cf6', '#d6336c', '#0e7490', '#f2a541', '#5fd3c4']
const CORNERS: Corner[] = ['tl', 'tr', 'bl', 'br']

export function ThemeMenu({ doc, apply, pickLogo }: {
  doc: Document
  /** a change to the deck (one undo step) */
  apply: (f: (d: Document) => void) => void
  pickLogo: () => Promise<string | null>
}): ReactNode {
  const bg = themeGet(doc, '--bg')
  const accent = themeGet(doc, '--accent')
  const pair = fontPairOf(doc)
  const foot = footOf(doc)
  const setF = (p: Partial<Foot>): void => apply((d) => setFoot(d, { ...footOf(d), ...p }))
  return (
    <div className="deck-theme" data-spec-id="P10.5.11" onKeyDown={(e) => e.stopPropagation()}>
      <div className="deck-theme-row" title="Colours">
        {PALETTES.map((p) => (
          <button
            key={p.id}
            className={`deck-pal${bg === p.bg ? ' on' : ''}`}
            title={p.label}
            aria-label={p.label}
            style={{ background: p.bg, color: p.fg }}
            onClick={() => apply((d) => themeSet(d, { '--bg': p.bg, '--fg': p.fg, '--muted': p.muted, '--accent': p.accent }))}
          >
            <span style={{ background: p.accent }} />
          </button>
        ))}
      </div>
      <div className="deck-theme-row" title="Accent">
        {ACCENTS.map((c) => (
          <button key={c} className={`deck-sw${accent === c ? ' on' : ''}`} style={{ background: c }} title={c} aria-label={`Accent ${c}`} onClick={() => apply((d) => themeSet(d, { '--accent': c }))} />
        ))}
      </div>
      <div className="deck-theme-fonts" title="Fonts: titles / text">
        {FONT_PAIRS.map((f, i) => (
          <button key={f.label} className={`deck-font${pair === i ? ' on' : ''}`} onClick={() => apply((d) => themeSet(d, { '--font': f.body, '--font-head': f.head }))} title={f.label}>
            <b style={{ fontFamily: f.head }}>Aa</b>
            <span style={{ fontFamily: f.body }}>{f.label}</span>
          </button>
        ))}
      </div>
      <div className="deck-theme-foot" title="Footer (not on title slides)">
        <button className={`btn sm ghost deck-ib${foot.number ? ' on' : ''}`} title="Slide number" aria-label="Slide number" onClick={() => setF({ number: !foot.number })}>
          #
        </button>
        <button className={`btn sm ghost deck-ib${foot.date ? ' on' : ''}`} title="Date" aria-label="Date" onClick={() => setF({ date: foot.date ? null : dayIso(new Date()) })}>
          <Icon name="calendar" size={15} />
        </button>
        {foot.date && (
          <input
            type="date"
            className="fld deck-theme-date"
            value={foot.date}
            title="The deck's date (New deck from last moves it on a week)"
            onChange={(e) => e.target.value && setF({ date: e.target.value })}
          />
        )}
        <input
          className="fld deck-theme-text"
          defaultValue={foot.text}
          key={foot.text}
          aria-label="Footer text"
          title="Footer text"
          onBlur={(e) => e.target.value !== foot.text && setF({ text: e.target.value })}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        />
      </div>
      <div className="deck-theme-row" title="Logo">
        <button className={`btn sm ghost deck-ib${foot.logo ? ' on' : ''}`} title={foot.logo ? 'Another logo…' : 'Logo…'} aria-label="Logo" onClick={async () => { const src = await pickLogo(); if (src) setF({ logo: src }) }}>
          <Icon name="image" size={15} />
        </button>
        {foot.logo && (
          <>
            {CORNERS.map((c) => (
              <button key={c} className={`deck-corner c-${c}${foot.corner === c ? ' on' : ''}`} title={{ tl: 'Top left', tr: 'Top right', bl: 'Bottom left', br: 'Bottom right' }[c]} aria-label={c} onClick={() => setF({ corner: c })} />
            ))}
            <button className="btn sm ghost deck-ib" title="No logo" aria-label="No logo" onClick={() => setF({ logo: null })}>
              <Icon name="close" size={14} />
            </button>
          </>
        )}
      </div>
    </div>
  )
}
