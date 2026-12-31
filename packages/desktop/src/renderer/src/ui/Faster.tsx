import { useEffect, type ReactNode } from 'react'
import type { Session } from '@app/shared'
import { client } from '../lib/client.ts'
import { lookAtRaces, useRaces, worthSaying } from '../lib/races.ts'
import { hasSide } from '../lib/side.ts'
import { attempt, go, useApp } from '../lib/store.ts'
import { Button } from './basics.tsx'

/** Under the last answer: this model ran faster here with the other engine. It is chosen in the settings and nowhere else, so this only leads there. */
export function Faster({ session }: { session: Session }): ReactNode {
  const id = session.modelId, there = useApp((s) => s.engines.special.length > 0) && hasSide(), chosen = useApp((s) => (id ? s.settings?.tuning[id]?.engine : undefined)), name = useApp((s) => s.models.find((m) => m.id === id)?.name)
  const all = useRaces((s) => s.all), asks = there && all === null
  useEffect(() => { if (asks) lookAtRaces() }, [asks])
  if (!id || !name || !worthSaying(all?.find((r) => r.modelId === id), chosen, there)) return null
  const told = (): void => void attempt(() => client.ask('engines.told', { modelId: id }))
  return (
    <div className="faster" role="note"><p>{name} is larger than your graphics card. On this computer it ran faster with another engine.</p>
      <Button small onClick={() => { told(); go('computer', 'optimizations/engine') }}>Show me</Button><Button small look="quiet" onClick={told}>Not now</Button></div>
  )
}
