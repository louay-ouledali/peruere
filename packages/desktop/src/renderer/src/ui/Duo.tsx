import { useEffect, useRef, useState, type ReactNode } from 'react'
import { dollars, type Leaves, type Message, type Pair, type PairInput, type PairOffer, type SessionKind } from '@app/shared'
import { client } from '../lib/client.ts'
import { limitOf, setTo, useTo } from '../lib/duo.ts'
import { pages, wrong } from '../lib/format.ts'
import { plainName, useModels } from '../lib/models.ts'
import { attempt, notify, refreshGrid, useParts } from '../lib/store.ts'
import { EFFORT } from './LockGrid.tsx'
import { Maker } from './Maker.tsx'
import { cellFor, Pace } from './Pace.tsx'
import { Picks } from './Picks.tsx'
import { Slide } from './Slide.tsx'

/** Two models in one chat: who is the light one, what the strong one may see, and what it may cost. */
export function Duo({ kind, strong, sessionId, pair, onChange, small }: { /** For the small menu under the message box: short rows, and what they do beside them. */ small?: boolean; kind: SessionKind; strong: string; sessionId?: string; pair: PairInput | undefined; onChange: (p: PairInput | null) => void }): ReactNode {
  const { settings, grids, outside, sessions } = useParts('settings', 'grids', 'outside', 'sessions'), models = useModels()
  const [offers, setOffers] = useState<PairOffer[] | null>(null), [problem, setProblem] = useState(''), [why, setWhy] = useState(false), [spent, setSpent] = useState<{ usd: number; unpriced: number } | null>(null)
  const state = sessions.find((s) => s.id === sessionId)?.state
  // Whoever turns it off and on again finds what they had chosen, above all what may leave.
  const last = useRef(pair)
  if (pair) last.current = pair
  useEffect(() => { let on = true; setOffers(null); client.ask('pair.offers', { modelId: strong }).then((o) => { if (on) setOffers(o) }, (e: unknown) => { if (on) setProblem(wrong(e)) }); return () => { on = false } }, [strong, models.length])
  useEffect(() => { let on = true; if (sessionId) client.ask('pair.spent', { sessionId }).then((s) => { if (on) setSpent(s) }, () => {}); return () => { on = false } }, [sessionId, state])
  const name = (id: string): string => models.find((m) => m.id === id)?.name ?? plainName(id)
  const light = pair?.light, grid = light ? grids[light] : undefined
  useEffect(() => { if (light && !grid) void attempt(() => refreshGrid(light)) }, [light, grid])
  if (problem) return <p className="failed">{problem}</p>
  if (!offers) return <p className="soft">Looking at your models.</p>
  const good = offers.filter((o) => !o.problem || o.modelId === light), bad = offers.filter((o) => o.problem && o.modelId !== light), mine = offers.find((o) => o.modelId === light)
  const model = (id: string | undefined) => outside.models.find((m) => m.id === id), paid = [strong, light].map(model).filter((m) => m?.where === 'cloud' && !(m.price && m.price.input === 0 && m.price.output === 0)), unknown = paid.find((m) => !m!.price)
  const full = pair as Partial<Pair> | undefined
  const take = (o: PairOffer): void => onChange({ light: o.modelId, leaves: last.current?.leaves && o.leaves.includes(last.current.leaves) ? last.current.leaves : 'needed', limitUsd: last.current?.limitUsd ?? null })
  if (small) return (
    <div className="duo small">
      <Picks name="Who does the simple work" kind="pick" all={[{ id: 'none', name: 'Nobody else', icon: 'person', say: `${name(strong)} does everything.`, on: !light, act: () => light && onChange(null) },
        ...offers.map((o) => ({ id: o.modelId, name: o.name, sign: <Maker name={o.name} size={18} plain />, say: o.problem ?? (kind === 'chat' ? 'Takes short questions and simple work.' : `Does the work, piece by piece. ${name(strong)} plans and checks.`), on: o.modelId === light, off: !!o.problem, act: () => o.modelId !== light && take(o) }))]} />
      {pair && mine && !mine.problem && <>
        {mine.leaves.length > 1 && <Picks name={`What ${name(strong)} may see`} kind="pick" all={(Object.keys(LEAVES) as Leaves[]).map((l) => ({ id: l, name: LEAVES[l].name, icon: l === 'words' ? 'write' as const : 'folder' as const, say: `${name(strong)} may see this. ${LEAVES[l].text}`, on: l === (pair.leaves ?? 'needed'), act: () => onChange({ ...pair, leaves: l }) }))} />}
        {grid && full?.effort && full.contextTokens && settings?.level !== 'vibe' && <div className="pop-slide"><Slide name={`How thorough ${name(light!)} is`} value={Math.max(0, grid.efforts.indexOf(full.effort))} min={0} max={Math.max(1, grid.efforts.length - 1)} step={1} say={EFFORT[full.effort].name} onChange={(n) => { const e = grid.efforts[n], cell = e && cellFor(grid, e, full.contextTokens!); if (cell) onChange({ ...pair, effort: e, contextTokens: cell.contextTokens }) }} /></div>}
        {paid.length > 0 && !unknown && <div className="pop-slide"><Limit key={pair.limitUsd ?? 'none'} value={pair.limitUsd ?? null} onChange={(limitUsd) => onChange({ ...pair, limitUsd })} /></div>}
      </>}
    </div>
  )
  return (
    <div className="duo">
      <p className="soft">{kind === 'chat' ? `${name(strong)} answers what needs thinking. The light model takes short questions and simple work, such as translating.` : `${name(strong)} plans and checks. The light model does the work, piece by piece.`}</p>
      <div className="sheet-list" role="listbox" aria-label="Who does the simple work">
        <button type="button" role="option" aria-selected={!light} className={light ? '' : 'on'} onClick={() => light && onChange(null)}><b>Nobody else</b><span>{name(strong)} does everything</span></button>
        {good.map((o) => <button key={o.modelId} type="button" role="option" aria-selected={o.modelId === light} className={o.modelId === light ? 'on' : ''} onClick={() => o.modelId !== light && onChange({ light: o.modelId, leaves: last.current?.leaves && o.leaves.includes(last.current.leaves) ? last.current.leaves : 'needed', limitUsd: last.current?.limitUsd ?? null })}><b>{o.name}</b><span>{o.problem ? 'Does not fit any more' : `${o.here ? 'On this computer' : ((x) => (x?.many ? x.note : x?.place ?? 'Elsewhere'))(models.find((m) => m.id === o.modelId))}, remembers ${pages(o.contextTokens)}`}</span></button>)}
      </div>
      {mine?.problem && <p className="failed">{mine.problem}</p>}
      {!good.length && <p className="soft">None of your other models goes together with {name(strong)}.</p>}
      {bad.length > 0 && (why || !good.length ? <ul className="duo-why">{[...Map.groupBy(bad, (o) => o.problem!)].map(([text, all]) => <li key={text}><b>{all.map((o) => o.name).join(', ')}</b> {text}</li>)}</ul> : <button type="button" className="link" onClick={() => setWhy(true)}>{bad.length === 1 ? `Why not ${bad[0]!.name}?` : `Why not the other ${bad.length}?`}</button>)}
      {pair && mine && !mine.problem && <>
        {mine.leaves.length > 1 && <><h3>What {name(strong)} may see</h3><div className="pace two" role="radiogroup" aria-label={`What ${name(strong)} may see`}>{(Object.keys(LEAVES) as Leaves[]).map((l) => <button key={l} type="button" role="radio" aria-checked={l === (pair.leaves ?? 'needed')} onClick={() => onChange({ ...pair, leaves: l })}><b>{LEAVES[l].name}</b><span>{LEAVES[l].text}</span></button>)}</div></>}
        {grid && full?.effort && full.contextTokens && settings?.level !== 'vibe' && <><h3>How thorough {name(light!)} is</h3><Pace grid={grid} effort={full.effort} contextTokens={full.contextTokens} here={mine.here} onPick={(effort, contextTokens) => onChange({ ...pair, effort, contextTokens })} /></>}
        {paid.length > 0 && <><h3>What it may cost</h3>{unknown ? <p className="soft">Nobody knows what {unknown.label} costs, so the app can't keep a limit. Enter its price under Cloud models.</p> : <Limit key={pair.limitUsd ?? 'none'} value={pair.limitUsd ?? null} onChange={(limitUsd) => onChange({ ...pair, limitUsd })} />}
          {spent && <p className="soft">{spent.usd > 0 ? `Spent in this chat so far: ${dollars(spent.usd)}.` : 'Nothing spent in this chat so far.'}{spent.unpriced > 0 ? ` For ${spent.unpriced === 1 ? 'one answer' : `${spent.unpriced} answers`} nobody knows the price.` : ''}</p>}</>}
        <p className="soft">When {name(strong)} can't be reached or the money is used up, {name(light!)} goes on alone and says so.</p>
      </>}
    </div>
  )
}
const LEAVES: Record<Leaves, { name: string; text: string }> = {
  needed: { name: 'What the work needs', text: 'Also files and pages. What looks like a key or a password is left out.' },
  words: { name: 'Only words', text: 'What you write, the plan and short reports. No file and no page goes out word for word.' },
}

function Limit({ value, onChange }: { value: number | null; onChange: (usd: number | null) => void }): ReactNode {
  const [text, setText] = useState(value === null ? '' : String(value))
  const save = (): void => { const n = limitOf(text); if (n === undefined) return notify('Write an amount from 0.01 to 10,000, or leave it empty.'); if (n !== value) onChange(n) }
  return <label className="duo-limit"><span>At most, in dollars for this chat</span><input className="field" inputMode="decimal" value={text} placeholder="No limit" onChange={(e) => setText(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); save() } }} /></label>
}

/** The next message can go to one of the two on purpose. */
export function NextTo({ chat, kind, strong, pair }: { chat: string; kind: SessionKind; strong: string; pair: PairInput }): ReactNode {
  const to = useTo((s) => s[chat]), models = useModels(), name = (id: string): string => models.find((m) => m.id === id)?.name ?? plainName(id)
  // Work in a folder means reading files, and those may not go out then.
  const all = [{ half: undefined, name: kind === 'chat' ? 'Whoever fits' : 'Both together' }, ...(kind !== 'chat' && pair.leaves === 'words' ? [] : [{ half: 'strong' as const, name: name(strong) }]), { half: 'light' as const, name: name(pair.light) }]
  return <div className="may" role="radiogroup" aria-label="Who gets your next message">{all.map((o) => <button key={o.name + o.half} type="button" role="radio" aria-checked={o.half === to} onClick={() => setTo(chat, o.half)}>{o.name}</button>)}</div>
}

/** The strong one couldn't go on, so the light one did. */
export const Alone = ({ m }: { m: Message }): ReactNode => m.mix?.alone ? <p className="alone">{m.mix.alone.text}</p> : null
