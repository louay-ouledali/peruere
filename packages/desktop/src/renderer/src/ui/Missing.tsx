import type { ReactNode } from 'react'
import type { Message, Session } from '@app/shared'
import { client } from '../lib/client.ts'
import { attempt, go, ways } from '../lib/store.ts'
import { Button } from './basics.tsx'

/** One button for what was missing when the AI could not do something. The app chose it, and pressing it is the user's own step. */
export function MissingButton({ session, m }: { session: Session; m: Message }): ReactNode {
  const x = m.missing
  if (!x) return null
  const folder = async (): Promise<void> => {
    const at = await window.bridge.pick('folder')
    if (!at) return
    await client.ask('sessions.update', { id: session.id, ...(session.kind === 'chat' ? { kind: 'work' as const } : {}), folder: at })
    await ways.say(session.id, 'I chose the folder. Go on with what I asked for.')
  }
  const [label, press] = x.kind === 'install' ? [`Install ${x.name}`, () => ways.say(session.id, `Install ${x.name}, and then go on with what I asked for.`)] as const
    : x.kind === 'connect' ? [`Connect ${x.name}`, async () => (x.id === 'github' ? go('permissions', 'accounts') : go('web'))] as const
      : x.kind === 'folder' ? ['Choose a folder', folder] as const : ['Open the browser', () => client.ask('control.browser.open')] as const
  return <div className="ask-row lacking"><Button small onClick={() => void attempt(async () => { await press() })}>{label}</Button></div>
}
