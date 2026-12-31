import type { ReactNode } from 'react'
import { star } from '../lib/walls.ts'

/** The ring of the logo as the sign that something runs. It closes with what is done, and its star stands at the front. The one sign for this in the whole app, so nothing else needs a bar. */
export function Ring({ part, state = 'runs', size = 20, label }: { /** From 0 to 1. Missing: nobody knows how long it takes, so it turns. What waits keeps what it already has. */ part?: number; state?: 'runs' | 'waits' | 'done' | 'failed'; size?: number; label?: string }): ReactNode {
  const turns = state === 'runs' && part === undefined, p = state === 'done' ? 1 : Math.max(0, Math.min(1, part ?? (state === 'waits' ? 0 : 0.28))), c = size / 2, r = size * 0.4, thick = Math.max(1.5, size * 0.06), round = 2 * Math.PI * r, angle = p * 360 - 90
  const at = (k: number): number => Math.round(k * 100) / 100, x = at(c + Math.cos((angle * Math.PI) / 180) * r), y = at(c + Math.sin((angle * Math.PI) / 180) * r)
  return (
    <svg className={`part-ring ${turns ? 'turns' : ''} ${state}`} width={size} height={size} viewBox={`0 0 ${size} ${size}`} {...(label ? { role: 'progressbar', 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': 100, ...(turns ? {} : { 'aria-valuenow': Math.round(p * 100) }) } : { 'aria-hidden': true })}>
      <circle className="under" cx={c} cy={c} r={r} strokeWidth={at(thick * 0.8)} />
      {p > 0 && state !== 'failed' && <circle className="done" cx={c} cy={c} r={r} strokeWidth={at(thick)} strokeDasharray={`${at(round * p)} ${at(round)}`} transform={`rotate(-90 ${c} ${c})`} />}
      {state === 'runs' && p < 1 && <path className="star" d={star(0, 0, Math.max(3.4, size * 0.17), 0.24)} transform={`translate(${x} ${y}) rotate(${at(angle)})`} />}
      {state === 'done' && <path className="tick" strokeWidth={at(thick * 1.15)} d={`M${at(size * 0.33)} ${at(size * 0.51)}l${at(size * 0.12)} ${at(size * 0.12)} ${at(size * 0.23)}-${at(size * 0.25)}`} />}
      {state === 'failed' && <path className="tick" strokeWidth={at(thick * 1.15)} d={`M${at(size * 0.37)} ${at(size * 0.37)}l${at(size * 0.26)} ${at(size * 0.26)}m0-${at(size * 0.26)}l-${at(size * 0.26)} ${at(size * 0.26)}`} />}
    </svg>
  )
}
