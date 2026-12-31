import { useEffect, useState, type ReactNode } from 'react'
import type { Group, Message, Session } from '@app/shared'
import { heldBy, heldWords } from '../lib/groups.ts'
import { useApp } from '../lib/store.ts'

/** The time now, told again every few seconds, for lines such as "in 40 seconds". */
export function useClock(): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 5_000); return () => clearInterval(t) }, [])
  return now
}
/** The group this answer waits for, while it waits. */
export const useHeld = (session: Session, m: Message, last: boolean): Group | undefined => useApp((s) => (last && m.state === 'streaming' && session.state === 'answering' ? heldBy(s.outside, m.modelId ?? session.modelId, session.pair?.light) : undefined))
/** Instead of "Thinking". The stop button stays where it always is. */
export const Held = ({ group }: { group: Group }): ReactNode => <span className="held" role="status">{heldWords(group, useClock())}</span>
