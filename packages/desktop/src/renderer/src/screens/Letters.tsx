import { memo, useState, type ReactNode } from 'react'
import { toldIn } from '../lib/news.ts'
import type { Bot, Message, Session } from '@app/shared'
import { when } from '../lib/format.ts'
import { go, useApp, withBot } from '../lib/store.ts'
import { BotFace } from '../ui/BotFace.tsx'
import { Files } from '../ui/Files.tsx'
import { Icon, IconButton } from '../ui/Icons.tsx'
import { Logo } from '../ui/Logo.tsx'
import { Copy } from '../ui/Under.tsx'
import { AnswerText } from '../ui/Written.tsx'
import { LooksAfter, useAfter, useMissing } from '../work/Follow.tsx'
import './letters.css'

/** Above a chat with a bot: who it is and whether it is there. No model, no effort and no numbers, as with anybody one writes to. */
export function MateTop({ session, bot, children }: { session: Session; bot: Bot; children?: ReactNode }): ReactNode {
  const panel = useApp((s) => s.panel), { n, first } = useMissing(bot.id), now = session.state === 'needs-you' ? 'Waits for you' : session.waits ? 'Comes next' : session.state === 'answering' ? 'Writes' : null, lacks = !now && first ? `${first.title}: ${n === 1 ? 'one thing is' : `${n} things are`} missing` : null, does = now ?? lacks ?? bot.line
  return (
    <header className="chat-top mate-top">
      <button type="button" className="mate-name" title={`About ${bot.name}`} onClick={() => go('bots', bot.id)}><BotFace of={bot} size={36} /><span><b>{bot.name}</b>{does && <small className={lacks ? 'is-missing' : undefined}>{does}</small>}</span></button>
      <div className="chat-side">{!panel && <IconButton icon="write" tip={`New chat with ${bot.name}`} onClick={() => withBot(bot)} />}{children}</div>
    </header>
  )
}
/** After an appointment the bot asks in its chat what came out of it. The message box takes the answer. */
export function AfterMeeting({ bot, session = null }: { bot: Bot; session?: Session | null }): ReactNode {
  const f = useAfter(bot.id, session)
  return f && <div className="from-bot"><span className="letter-face"><BotFace of={bot} size={30} /></span><div className="letter-in"><div className="theirs"><p dir="auto">“{f.asked!.meeting}” is over. What came out of it?</p></div></div></div>
}
/** Before the first word: whom one writes to, and what they are for. */
export const MateHello = ({ bot }: { bot: Bot }): ReactNode => <div className="hello mate-hello"><BotFace of={bot} size={92} /><h1>{bot.name}</h1>{bot.line && <p>{bot.line}</p>}<LooksAfter b={bot} /><AfterMeeting bot={bot} /></div>
/** When this chat began, once at its top. */
export const Began = ({ session }: { session: Session }): ReactNode => <p className="letters-day">{when(session.createdAt)}</p>

/** What a bot wrote, as a message. How it got there is one press away and not in the way. `children` is the whole answer with all of that. */
export const Letter = memo(function Letter({ m, session, bot, next, children }: { m: Message; session: Session; bot: Bot; /** The one after it is from the bot too, so the face stands only at the last. */ next: boolean; children: ReactNode }): ReactNode {
  const [whole, setWhole] = useState(false), writes = m.state === 'streaming', said = toldIn(m) || m.text
  // A research, a plan of steps or something that was changed has more to it than words.
  if (whole || m.research) return <div className="letter-whole">{children}{!m.research && <button type="button" className="link" onClick={() => setWhole(false)}>Only the message</button>}</div>
  return (
    <div className={`from-bot ${next ? 'more' : ''}`}>
      <span className="letter-face">{!next && <BotFace of={bot} size={30} />}</span>
      <div className="letter-in">
        {said ? <div className="theirs"><AnswerText id={m.id} sessionId={session.id} text={said} asked={undefined} grows={writes} /></div> : writes && <div className="theirs writes" role="status" aria-label={`${bot.name} writes`}><Logo size={26} loading /></div>}
        <Files files={m.files} />
        {m.state === 'failed' && <p className="failed">{m.error}</p>}
        {!writes && <div className="letter-acts">{said && <Copy text={said} />}<button type="button" className="icon-button small" aria-label="How it got there" title="How it got there" onClick={() => setWhole(true)}><Icon name="eye" /></button></div>}
      </div>
    </div>
  )
})
