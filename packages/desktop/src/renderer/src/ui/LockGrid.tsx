import { useState, type ReactNode } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import { dollars, type Effort, type LockCell, type LockGrid as Grid } from '@app/shared'
import { pages, size, wait } from '../lib/format.ts'
import { holdsWords } from '../lib/groups.ts'
import { useApp } from '../lib/store.ts'

export const EFFORT: Record<Effort, { name: string; hint: string }> = {
  off: { name: 'Quick', hint: 'Answers at once' },
  short: { name: 'Brief', hint: 'Thinks for a moment' },
  low: { name: 'Balanced', hint: 'Thinks briefly' },
  high: { name: 'Thorough', hint: 'Thinks it through' },
  max: { name: 'Longest', hint: 'Takes its time' },
}

/**
 * Effort and window size on one board, because on a given computer they are one decision.
 * Open cells are lit, the chosen one is crimson, and a locked one says why and what to do about it.
 */
export function LockGrid({ grid, effort, contextTokens, onPick, plain }: { grid: Grid; effort: Effort; contextTokens: number; onPick: (e: Effort, c: number) => void; plain?: boolean }): ReactNode {
  const [look, setLook] = useState<LockCell | null>(null)
  const still = useReducedMotion(), members = useApp((s) => s.outside.groups.find((g) => g.modelId === grid.modelId)?.members.length ?? 0)
  const chosen = grid.cells.find((c) => c.effort === effort && c.contextTokens === contextTokens)
  const shown = look ?? chosen
  const at = (e: Effort, c: number): LockCell => grid.cells.find((x) => x.effort === e && x.contextTokens === c)!
  const holds = shown ? holdsWords(grid, shown.contextTokens, members) : ''
  const rows = [...grid.efforts].reverse()
  // A model on this computer costs time, one elsewhere costs money.
  const says = (c: LockCell): string => (!grid.measure ? short(c.seconds ?? 0) : typeof c.usd === 'number' ? dollars(c.usd) : '')
  const most = (c: LockCell): string => (!grid.measure ? `Longest wait ${wait(c.seconds ?? 0)}` : typeof c.usd === 'number' ? `Costs at most ${dollars(c.usd)}` : 'Price unknown')
  return (
    <div className="locks" onMouseLeave={() => setLook(null)}>
      <p className="locks-title">{!grid.measure ? 'Longest wait for a first answer' : grid.cells.some((c) => c.usd) ? 'The most a first answer can cost' : 'Effort and window'}</p>
      <div className="locks-board" role="grid" aria-label="Effort and window size" style={{ gridTemplateColumns: `auto repeat(${grid.contexts.length}, minmax(0, 1fr))` }}>
        {rows.map((e, r) => [
          <div key={e} className="locks-side" role="rowheader"><b>{EFFORT[e].name}</b><span>{EFFORT[e].hint}</span></div>,
          ...grid.contexts.map((c, i) => {
            const cell = at(e, c)
            const on = cell === chosen
            const open = cell.state === 'open'
            return (
              <button
                key={`${e}-${c}`} type="button" role="gridcell" aria-selected={on} aria-disabled={!open}
                aria-label={`${EFFORT[e].name}, ${size(c)} window. ${open ? most(cell) : cell.reason}`}
                className={`cell ${cell.state} ${on ? 'on' : ''}`}
                onMouseEnter={() => setLook(cell)} onFocus={() => setLook(cell)} onClick={() => (open ? onPick(e, c) : setLook(cell))}
              >
                <motion.i key={cell.state} initial={still ? false : { opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.28, delay: still ? 0 : (i + (rows.length - 1 - r)) * 0.03 }} />
                {on && <motion.em layoutId="lock-chosen" transition={{ type: 'spring', stiffness: 460, damping: 38 }} />}
                <span>{open ? says(cell) : ''}{!open && <Lock />}</span>
              </button>
            )
          }),
        ])}
        <div className="locks-side foot">{plain ? 'Conversation' : 'Window'}</div>
        {grid.contexts.map((c) => <div key={c} className="locks-foot">{size(c)}</div>)}
      </div>
      <p className="locks-text" aria-live="polite">
        {!shown ? 'Choose an effort and a window size.' : shown.state === 'open' ? (
          <><b>{EFFORT[shown.effort].name}, {size(shown.contextTokens)} window</b> ({pages(shown.contextTokens)}). {!grid.measure ? `A first answer takes at most ${wait(shown.seconds ?? 0)} when the window is full. Short questions are much quicker.` : shown.usd ? `A first answer costs at most about ${dollars(shown.usd)} when the window is full. Short questions cost far less: only what is really sent counts.` : typeof shown.usd === 'number' ? 'This model is free.' : grid.measure === 'cost' ? 'Nobody told the app what this model costs. You can enter the price under Cloud models.' : 'It runs on your own server.'}</>
        ) : <><b>{EFFORT[shown.effort].name} with a {size(shown.contextTokens)} window is locked.</b> {shown.reason}</>}{holds && ` ${holds}`}
      </p>
    </div>
  )
}
const short = (s: number): string => (s < 60 ? `${Math.max(1, Math.round(s))} s` : s < 5_400 ? `${Math.round(s / 60)} min` : `${Math.round(s / 3_600)} h`)
const Lock = (): ReactNode => <svg width="11" height="13" viewBox="0 0 11 13" aria-hidden="true"><path d="M2.6 5.5V3.6a2.9 2.9 0 0 1 5.8 0v1.9" fill="none" stroke="currentColor" strokeWidth="1.4" /><rect x="0.8" y="5.5" width="9.4" height="6.8" rx="1.4" fill="currentColor" /></svg>
