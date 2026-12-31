import { useEffect, useRef, type ReactNode } from 'react'
import { motion } from 'motion/react'
import type { Session } from '@app/shared'
import { client } from '../lib/client.ts'
import { showPlan } from '../lib/side.ts'
import { attempt } from '../lib/store.ts'
import { Button } from './basics.tsx'
import { startPlan } from './PlanRun.tsx'

/** The plan is written, and the user says how it goes on. */
export function PlanReady({ session, onChange }: { session: Session; onChange: () => void }): ReactNode {
  const { id, planning, state } = session, path = planning?.path ?? null, was = useRef({ id, path })
  // Only a plan that was written just now opens by itself, not one from an old chat.
  useEffect(() => { const before = was.current; was.current = { id, path }; if (path && before.id === id && before.path !== path) showPlan(id, path) }, [id, path])
  if (!path || state !== 'idle') return null
  return (
    <motion.section className="ask" aria-label="The plan" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 10 }} transition={{ duration: 0.18 }}>
      <h2>The plan is written</h2>
      <p>It is in <button type="button" className="link" onClick={() => showPlan(id, path, true)}>{path}</button>. Nothing else was changed.</p>
      <div className="ask-row"><Button onClick={() => void attempt(async () => { const plan = await client.ask('plan.read', { sessionId: id, path }); if (plan) await startPlan(id, plan.path, plan.mark) })}>Start</Button><Button look="quiet" onClick={onChange}>Change something</Button><Button look="quiet" onClick={() => void attempt(() => client.ask('sessions.update', { id, planning: false }))}>Leave it</Button></div>
    </motion.section>
  )
}
