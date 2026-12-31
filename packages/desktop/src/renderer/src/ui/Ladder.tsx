import type { CSSProperties, ReactNode } from 'react'
import type { PermissionLevel } from '@app/shared'
import { rightsFor } from '../lib/kinds.ts'
import { isHit, useSeek } from '../lib/seek.ts'
import { Icon } from './Icons.tsx'
import { walk } from './Tiles.tsx'
import './shown.css'

const MAY = ['yes', 'asks', 'no'] as const
/** The same as the words in lib/kinds.ts, as a table: from left to right it may do more by itself. */
const STEPS: { what: string; may: Record<PermissionLevel, (typeof MAY)[number]> }[] = [
  { what: 'Read files and pages', may: { 'read-only': 'yes', 'ask-always': 'yes', 'ask-risky': 'yes', 'free-in-folder': 'yes' } },
  { what: 'Change files in its folder', may: { 'read-only': 'no', 'ask-always': 'asks', 'ask-risky': 'yes', 'free-in-folder': 'yes' } },
  { what: 'Run tests, builds and scripts', may: { 'read-only': 'no', 'ask-always': 'asks', 'ask-risky': 'asks', 'free-in-folder': 'yes' } },
  { what: 'Press and type on a new site', may: { 'read-only': 'no', 'ask-always': 'asks', 'ask-risky': 'asks', 'free-in-folder': 'asks' } },
  { what: 'Pay, send or delete on a page', may: { 'read-only': 'no', 'ask-always': 'asks', 'ask-risky': 'asks', 'free-in-folder': 'asks' } },
]
const SAYS = { yes: 'by itself', asks: 'asks you', no: 'never' }
const Sign = ({ may }: { may: (typeof MAY)[number] }): ReactNode => (may === 'no' ? <i className="no" /> : <i><Icon name={may === 'yes' ? 'done' : 'asks'} /></i>)
/** What work may do by itself, drawn: one column for each step, and the chosen one stands out. Without a folder there are no files and no commands to speak of. */
export function Ladder({ now, onPick, name = 'New work', folder = true }: { now: PermissionLevel; onPick: (l: PermissionLevel) => void; name?: string; folder?: boolean }): ReactNode {
  const words = useSeek((s) => s.words), all = rightsFor(folder), steps = folder ? STEPS : STEPS.filter((s) => s.what.includes('page') || s.what.includes('site'))
  return (
    <>
      <div className="ladder" style={{ '--n': all.length, '--rows': steps.length } as CSSProperties} role="radiogroup" aria-label={name} onKeyDown={walk}>
        <div><i />{steps.map((s) => <span key={s.what} className={words && isHit(words, s.what) ? 'hit' : ''}>{s.what}</span>)}</div>
        {all.map((r) => <button key={r.level} type="button" role="radio" aria-checked={r.level === now} aria-label={`${r.name}. ${steps.map((s) => `${s.what}: ${SAYS[s.may[r.level]]}`).join('. ')}`} onClick={() => onPick(r.level)}><b>{r.name}</b>{steps.map((s) => <Sign key={s.what} may={s.may[r.level]} />)}</button>)}
      </div>
      <p className="ladder-key" aria-hidden="true"><span><Icon name="done" />By itself</span><span><Icon name="asks" />It asks you</span><span><i />Never</span></p>
      <p className="soft">{now === 'free-in-folder' && 'A test or a script can do more than the app can see, so choose this for projects you trust. '}Before it pays, sends or deletes on a page it always asks. That can’t be turned off.</p>
    </>
  )
}
