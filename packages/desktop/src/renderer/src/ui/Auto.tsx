import { useState, type ReactNode } from 'react'
import type { Auto, Message, Session } from '@app/shared'
import { client } from '../lib/client.ts'
import { plainName, useModels } from '../lib/models.ts'
import { attempt, notify, useApp } from '../lib/store.ts'

const OFF: Auto = { model: false, effort: false }
/** What the app picks by itself in a session. With two models together the user has set it, so nothing. */
export const autoOf = (s: Pick<Session, 'auto' | 'pair'>): Auto => (s.pair ? OFF : s.auto ?? OFF)

/** The quiet line above an answer: who took over and why, with a way to stay with the other one, or to ask somebody in the cloud. */
export function Took({ m, session, last }: { m: Message; session: Session; last: boolean }): ReactNode {
  const models = useModels(), connected = useApp((s) => s.connected), [busy, setBusy] = useState(false), a = m.auto
  if (!a?.text) return null
  const name = (id: string): string => models.find((x) => x.id === id)?.name ?? plainName(id)
  const choose = (modelId: string, stay: boolean): void => {
    setBusy(true)
    void attempt(async () => { const { messageId } = await client.ask('auto.choose', { sessionId: session.id, modelId, ...(stay ? { stay } : {}) }); if (!messageId) notify(`${name(modelId)} answers your next message.`) }).finally(() => setBusy(false))
  }
  // What has been decided since is not to be decided again.
  const open = last && connected && !busy && autoOf(session).model
  return <p className="took">{a.text}{open && a.stay && a.stay !== session.modelId && <> <button type="button" className="link alone" onClick={() => choose(a.stay!, true)}>Stay with {name(a.stay)}</button></>}{open && a.offer && <> <button type="button" className="link alone" onClick={() => choose(a.offer!.modelId, false)}>Ask {a.offer.name}</button></>}</p>
}
