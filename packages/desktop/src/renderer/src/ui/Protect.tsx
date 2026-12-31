import type { ReactNode } from 'react'
import type { Message, Session } from '@app/shared'
import { client } from '../lib/client.ts'
import { attempt, useApp, ways } from '../lib/store.ts'
import { Button } from './basics.tsx'

const RISK = 'The computer may get slow, and other programs may close. What is written so far is saved.'

/** Shown while a model on this computer runs and memory is short, or the card is too hot. */
export function Protect({ session }: { session: Session }): ReactNode {
  const { modelId, low, heat } = useApp((s) => s.engine)
  if (!modelId || modelId !== session.modelId || (!low && !heat?.hot)) return null
  return (
    <div className="protect" role="status">
      {heat?.hot && <p>Your graphics card is above {heat.limit} °C. If it stays that hot for a minute and a half, the app stops the model.</p>}
      {low && <p>{low.goesOn ? `The memory of this computer is almost full. The model goes on because you allowed it. ${RISK}` : `The memory of this computer is almost full. If it gets worse, the app stops the model. You can let it carry on instead. ${RISK}`}</p>}
      <div>
        {low && !low.goesOn && <Button small look="main" onClick={() => void attempt(() => client.ask('engine.carryOn', { modelId }))}>Carry on</Button>}
        <Button small onClick={() => void attempt(() => client.ask('engine.stop'))}>Stop the model</Button>
      </div>
    </div>
  )
}

/** The way back after an answer that ended too early. After low memory, pressing it means the user accepts the risk. */
export function GoOn({ session, m }: { session: Session; m: Message }): ReactNode {
  const go = async (): Promise<void> => {
    if (m.halt === 'memory' && session.modelId) await client.ask('engine.carryOn', { modelId: session.modelId })
    await ways.say(session.id, 'Carry on where you stopped.')
  }
  return <Button small look={m.halt === 'memory' ? 'main' : undefined} onClick={() => void attempt(go)}>Carry on</Button>
}
