import type { ReactNode } from 'react'
import { OVER_BUDGET, type Message, type Session } from '@app/shared'
import { client } from '../lib/client.ts'
import { useModels } from '../lib/models.ts'
import { atDesk } from '../lib/side.ts'
import { attempt, go, useApp } from '../lib/store.ts'
import { Button } from './basics.tsx'

/** Below an answer that a model elsewhere could not give: the same question to a model on this computer, and the limit when that was the reason. The app never changes the model by itself, because the user chose it. */
export function WayOut({ session, m }: { session: Session; m: Message }): ReactNode {
  const all = useModels(), loaded = useApp((s) => s.engine.modelId), connected = useApp((s) => s.connected), used = all.find((x) => x.id === (m.modelId ?? session.modelId))
  const here = all.filter((x) => x.where === 'here'), next = here.find((x) => x.id === loaded) ?? here[0], budget = !!m.error?.startsWith(OVER_BUDGET) && atDesk()
  // What was already done isn't done twice.
  const fresh = !m.steps?.some((s) => s.calls.some((c) => c.risk !== 'read' && (c.state === 'done' || c.state === 'failed')))
  if (m.state !== 'failed' || m.research || m.task || !connected || session.state !== 'idle' || !used || used.where === 'here' || !fresh || (!next && !budget)) return null
  return (
    <div className="ask-row lacking">
      {next && <Button small onClick={() => void attempt(() => client.ask('auto.choose', { sessionId: session.id, modelId: next.id, stay: true }))}>Go on with {next.name} on this computer</Button>}
      {budget && <Button small look="quiet" onClick={() => go('connections')}>Change the limit</Button>}
    </div>
  )
}
