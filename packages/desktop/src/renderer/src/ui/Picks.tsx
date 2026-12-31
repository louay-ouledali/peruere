import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from './Icons.tsx'
import { walk, type Tiled } from './Tiles.tsx'
import './tiles.css'

/** How long a hand rests on a row before it is told what it does. */
const RESTS = 350
export interface Pick extends Tiled { /** One or two words at the end of the row, such as the model Auto has taken. */ note?: ReactNode }

/**
 * A small list to choose from: a sign and a name for each row and nothing else. What a row does stands beside it once a hand rests there, so it takes no room.
 * `pick`: exactly one is chosen. `switch`: each is on or off by itself. `do`: something happens and nothing stays chosen.
 */
export function Picks({ name, kind, all }: { name: string; kind: 'pick' | 'switch' | 'do'; all: Pick[] }): ReactNode {
  const [tip, setTip] = useState<{ say: string; x: number; y: number; right: boolean } | null>(null), timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const leave = (): void => { clearTimeout(timer.current); setTip(null) }
  useEffect(() => () => clearTimeout(timer.current), [])
  const rests = (t: Pick, el: HTMLElement, at = RESTS): void => {
    leave()
    if (t.say) timer.current = setTimeout(() => { const r = el.getBoundingClientRect(), right = r.right + 260 < innerWidth; setTip({ say: t.say, x: right ? r.right + 12 : innerWidth - r.left + 12, y: r.top + r.height / 2, right }) }, at)
  }
  return (
    <div className="picks" role={kind === 'pick' ? 'radiogroup' : 'group'} aria-label={name} onKeyDown={walk} onMouseLeave={leave} onBlur={leave}>
      {all.map((t) => (
        <button key={t.id} type="button" data-tile={t.id} {...(kind === 'pick' ? { role: 'radio', 'aria-checked': !!t.on } : kind === 'switch' ? { role: 'switch', 'aria-checked': !!t.on } : {})} aria-label={`${t.full ?? t.name}. ${t.say}`} aria-disabled={t.off || undefined}
          onMouseEnter={(e) => rests(t, e.currentTarget)} onFocus={(e) => { if (e.currentTarget.matches(':focus-visible')) rests(t, e.currentTarget) }} onClick={(e) => { if (t.off) rests(t, e.currentTarget, 0); else { leave(); t.act() } }}>
          {t.sign ?? (t.icon && <Icon name={t.icon} />)}<b>{t.name}</b>{t.note && <small>{t.note}</small>}{kind !== 'do' && <i>{t.on && <Icon name="done" />}</i>}
        </button>
      ))}
      {tip && createPortal(<p className="pick-tip" role="tooltip" style={{ top: tip.y, ...(tip.right ? { left: tip.x } : { right: tip.x }) }}>{tip.say}</p>, document.body)}
    </div>
  )
}
