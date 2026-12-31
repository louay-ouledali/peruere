import type { ReactNode } from 'react'
import { newChat, useApp } from '../lib/store.ts'
import { Icon } from '../ui/Icons.tsx'
import './unkept.css'

/** What it means, in words that promise nothing the app can't hold. */
const MEANS = 'It is gone when you delete it or close the app. It knows nothing about you, takes no files, and your phone doesn’t see it.'
const STILL = 'A model elsewhere and a web search still hear what is sent to them.'

/** In the lower right corner: a chat that isn't kept. One that was begun stays what it is, so a press there begins another. Work can't be like this, because changes to files stay anyway. */
export function Private(): ReactNode {
  const start = useApp((s) => s.start), open = useApp((s) => s.open), fits = !open && start.kind === 'chat' && !start.folder
  const on = useApp((s) => (s.open ? !!s.sessions.find((x) => x.id === s.open)?.unkept : fits && !!s.start.unkept))
  const press = (): void => {
    if (!fits) return newChat(on ? {} : { unkept: true })
    const { unkept: _, ...rest } = start
    useApp.setState({ start: on ? rest : { ...rest, unkept: true } })
  }
  return <button type="button" className="corner-button private" aria-label="Private chat" aria-pressed={on} title={on ? 'This chat isn’t kept. Press for an ordinary one' : 'Begin a chat that isn’t kept'} onClick={press}><Icon name="private" /></button>
}
/** On the start page, instead of what is said there otherwise: what it means, and `where`, which says what leaves this computer with the chosen model. */
export const UnkeptSays = ({ where }: { where: string }): ReactNode => <div className="unkept"><p role="status"><b>This chat won’t be kept.</b> {MEANS} {where}</p></div>
/** Below the message box, as long as such a chat is open. */
export function UnkeptBelow(): ReactNode { return <p title={`${MEANS} ${STILL}`}>Not kept. It is gone when you delete it or close the app.</p> }
/** At the head of such a chat, as long as it is open. Draws nothing in all others. */
export function UnkeptLine({ sessionId }: { sessionId: string }): ReactNode {
  const unkept = useApp((s) => !!s.sessions.find((x) => x.id === sessionId)?.unkept)
  return unkept ? <p className="unkept-line" title={`${MEANS} ${STILL}`}>Private</p> : null
}
