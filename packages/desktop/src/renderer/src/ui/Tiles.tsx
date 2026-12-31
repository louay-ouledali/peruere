import { useState, type KeyboardEvent, type ReactNode } from 'react'
import { Icon, type IconName } from './Icons.tsx'
import './tiles.css'

export interface Tiled { id: string; name: string; icon?: IconName; /** A small drawing or a logo in place of an icon. */ sign?: ReactNode; /** What it does, in a few words. Only shown for the one under the hand. */ say: string; /** Its name in the line below, where the short one is not enough. */ full?: string; on?: boolean; /** It can't be chosen now, and why stands in `say`. */ off?: boolean; act: () => void }

/** From one to the next with the arrow keys. */
export const walk = (e: KeyboardEvent<HTMLDivElement>): void => {
  const by = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
  if (!by) return
  const b = [...e.currentTarget.querySelectorAll('button')], at = b.indexOf(document.activeElement as HTMLButtonElement)
  if (at < 0) return
  e.preventDefault(); e.stopPropagation(); b[(at + by + b.length) % b.length]!.focus()
}

/**
 * A small menu that can be read at a glance: a sign and a name for each choice, and below all of them one line about the one under the hand.
 * `pick`: exactly one is chosen. `switch`: each is on or off by itself. `do`: something happens and nothing stays chosen.
 */
export function Tiles({ name, kind, all, rest, wide }: { name: string; kind: 'pick' | 'switch' | 'do'; all: Tiled[]; /** The line while no hand is there. Missing: what is chosen says it. */ rest?: ReactNode; /** How wide one is at least. */ wide?: number }): ReactNode {
  const [look, setLook] = useState<string | null>(null), on = all.find((t) => t.on), shown = all.find((t) => t.id === look) ?? null
  const many = all.filter((t) => t.on), says = shown ? <><b>{shown.full ?? shown.name}</b>{shown.say}</> : rest !== undefined ? rest : many.length > 1 ? <>{many.map((t) => t.name).join(', ')} are on.</> : on ? <><b>{on.full ?? on.name}</b>{on.say}</> : kind === 'switch' ? 'Nothing is on.' : null
  // Whoever has a line for the one under the hand has room for it from the start, so nothing jumps.
  const line = rest !== null || all.some((t) => t.say)
  return (
    <div className="tiles" onMouseLeave={() => setLook(null)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setLook(null) }}>
      <div className="tiles-row" role={kind === 'pick' ? 'radiogroup' : 'group'} aria-label={name} onKeyDown={walk} style={{ gridTemplateColumns: `repeat(auto-fit, minmax(${wide ?? 76}px, 1fr))` }}>
        {all.map((t) => (
          <button key={t.id} type="button" data-tile={t.id} {...(kind === 'pick' ? { role: 'radio', 'aria-checked': !!t.on } : kind === 'switch' ? { role: 'switch', 'aria-checked': !!t.on } : {})} aria-label={`${t.full ?? t.name}. ${t.say}`} aria-disabled={t.off || undefined}
            onMouseEnter={() => setLook(t.id)} onFocus={() => setLook(t.id)} onClick={() => { if (!t.off) t.act(); else setLook(t.id) }}>
            {t.sign ?? (t.icon && <Icon name={t.icon} />)}<span>{t.name}</span>
          </button>
        ))}
      </div>
      {line && <p className={`tiles-says ${rest === null ? 'one' : ''}`} aria-hidden="true">{says}</p>}
    </div>
  )
}

/** Three bars that grow: how thorough. It is drawn, so nobody has to read which one is more. */
export const Bars = ({ n, of = 3 }: { n: number; of?: number }): ReactNode => (
  <svg className="icon bars" viewBox="0 0 24 24" aria-hidden="true">{Array.from({ length: of }, (_, i) => { const w = 14 / of, h = 5 + (i * 11) / Math.max(1, of - 1); return <rect key={i} x={4 + i * (w + 1)} y={19 - h} width={w} height={h} rx={Math.min(1.6, w / 2)} className={i < n ? 'full' : ''} /> })}</svg>
)
