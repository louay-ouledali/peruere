import { useState, type ReactNode } from 'react'
import { moved, timeOf } from '../lib/clock.ts'
import { atDesk } from '../lib/side.ts'

/** A time of day, written with 24 hours like everywhere in the app. The field of the window would show AM and PM on some computers. A phone has a clock of its own for it. `none`: it may stay empty. */
export function TimeField({ value, onChange, label, none }: { value: string; onChange: (time: string) => void; label: string; none?: boolean }): ReactNode {
  const [typed, setTyped] = useState<string | null>(null)
  if (!atDesk()) return <input className="field time" type="time" required={!none} aria-label={label} value={value} onChange={(e) => { if (e.target.value || none) onChange(e.target.value) }} />
  const take = (): void => { const t = typed === null ? null : timeOf(typed); if (t && t !== value) onChange(t); else if (none && typed !== null && !typed.trim() && value) onChange(''); setTyped(null) }
  return <input className="field time" type="text" inputMode="numeric" autoComplete="off" maxLength={5} placeholder="08:00" aria-label={label} title="Up and down change it by a quarter of an hour" value={typed ?? value}
    onFocus={(e) => e.target.select()} onBlur={take}
    onChange={(e) => { const x = e.target.value, whole = /^\d{2}[:.]?\d{2}$/.test(x) ? timeOf(x) : null; setTyped(x); if (whole && whole !== value) onChange(whole) }}
    onKeyDown={(e) => { if (e.key === 'Enter') take(); else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); setTyped(null); onChange(moved(timeOf(typed ?? value) ?? '08:00', e.key === 'ArrowUp' ? 15 : -15)) } }} />
}
