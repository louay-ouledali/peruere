import { useEffect, useState, type ReactNode } from 'react'
import { secondsFor, thinkRoom, type Effort, type LockCell, type LockGrid } from '@app/shared'
import { client } from '../lib/client.ts'
import { pages, wait } from '../lib/format.ts'
import { useApp } from '../lib/store.ts'
import { EFFORT } from './LockGrid.tsx'
import { Picks } from './Picks.tsx'
import { Bars } from './Tiles.tsx'

/** The ones most people need. The longest one is only on the board with all combinations, and so is the brief one when there is a balanced one beside it. */
const PACES: Effort[] = ['off', 'short', 'low', 'high']
/** Where an effort works: with the memory of this chat if that goes, else with the nearest size below it, else above it. */
export function cellFor(grid: LockGrid, effort: Effort, contextTokens: number): LockCell | undefined {
  const open = grid.cells.filter((c) => c.effort === effort && c.state === 'open')
  return open.find((c) => c.contextTokens === contextTokens) ?? open.filter((c) => c.contextTokens < contextTokens).at(-1) ?? open[0]
}

const pacesOf = (grid: LockGrid, effort: Effort): Effort[] => PACES.filter((e) => grid.efforts.includes(e) && (e !== 'short' || e === effort || !grid.efforts.includes('low')))
/** The same bars as in the menu, small, on the button that opens it. */
export function EffortSign({ grid, effort }: { grid: LockGrid; effort: Effort }): ReactNode { const all = pacesOf(grid, effort), at = all.indexOf(effort); return <Bars n={at < 0 ? all.length : at + 1} of={Math.max(2, all.length)} /> }
const longest = (seconds: number): string => (seconds < 10 ? `Thinks for ${wait(seconds)}` : `Thinks up to ${wait(seconds)}`)

/** How thorough the model works, in words. Each one says what it costs in time, as far as the app knows the speed. */
export function Pace({ grid, effort, contextTokens, here, onPick, auto }: { grid: LockGrid; effort: Effort; contextTokens: number; /** It runs on this computer, so its speed is known. */ here: boolean; onPick: (e: Effort, c: number) => void; /** The app can pick it. Missing where it can't. */ auto?: { on: boolean; pick: () => void } }): ReactNode {
  const [write, setWrite] = useState<number | null>(null), seconds = useApp((s) => s.settings?.thinkSeconds)
  useEffect(() => {
    let current = true
    if (here) client.ask('tuning.fit', { modelId: grid.modelId, contextTokens }).then((f) => { if (current) setWrite(f.placement === 'none' ? null : f.speed.write) }, () => {})
    return () => { current = false; setWrite(null) }
  }, [here, grid.modelId, contextTokens])
  const all = pacesOf(grid, effort)
  if (all.length < 2) return null
  const auto1 = auto ? [{ id: 'auto', name: 'Auto', icon: 'gauge' as const, on: auto.on, say: auto.on ? `Fits the task. Right now ${EFFORT[effort].name.toLowerCase()}.` : 'Picks what fits the task.', act: auto.pick }] : []
  return (
    <div className="pace"><Picks name="How thorough" kind="pick" all={[...auto1, ...all.map((e, i) => {
      const cell = cellFor(grid, e, contextTokens), moves = cell && cell.contextTokens !== contextTokens
      const why = grid.cells.find((c) => c.effort === e && c.contextTokens === contextTokens)?.reason
      const say = !cell ? why ?? 'Too slow on this computer.' : moves ? `It remembers ${pages(cell.contextTokens)} then.` : e !== 'off' && write ? `${longest(thinkRoom(e, { think: grid.think, seconds: secondsFor(e, seconds), write }) / write)}.` : `${EFFORT[e].hint}.`
      return { id: e, name: EFFORT[e].name, sign: <Bars n={i + 1} of={all.length} />, on: e === effort && !auto?.on, off: !cell, say, act: () => onPick(e, cell!.contextTokens) }
    })]} /></div>
  )
}
