import { useEffect, useState, type ReactNode } from 'react'
import { TEAM_STOP, type Session, type TeamClash, type TeamView } from '@app/shared'
import { client } from '../lib/client.ts'
import { attempt, useApp, ways } from '../lib/store.ts'
import { Button } from '../ui/basics.tsx'

export type Run = (ask: () => Promise<TeamView>) => Promise<void>
export const keep = (v: TeamView): void => useApp.setState((s) => ({ teams: { ...s.teams, [v.folder]: v } }))
export const few = (all: string[], most = 4): string => `${all.slice(0, most).join(', ')}${all.length > most ? ` and ${all.length - most} more` : ''}`
/** Asks one thing at a time, and shows what came out. */
export function useRun(): [boolean, Run] {
  const [busy, setBusy] = useState(false)
  return [busy, async (ask) => { setBusy(true); await attempt(async () => keep(await ask())); setBusy(false) }]
}

/** What waits for the user. Two cards that meet in a file and at a shared part are one matter, and the shared part comes first. */
export const openIn = (all: TeamClash[]): TeamClash[] => all.filter((c) => !c.settled && c.kind !== 'area' && (c.kind === 'part' || !all.some((o) => o.kind === 'part' && !o.settled && o.sessionId === c.sessionId && o.card.id === c.card.id)))

/** Where two people meet, and what they can do about it. */
export function ClashCard({ clash: c, link }: { clash: TeamClash; link?: boolean }): ReactNode {
  const [busy, run] = useRun(), { sessionId } = c, stops = c.kind === 'part'
  return (
    <section className="ask team-clash" aria-label="Question">
      <h2>{stops ? `You and ${c.person} have to agree about ${few(c.about)}` : `You and ${c.person} work in the same file`}</h2>
      <p>{stops ? 'Other code relies on it, so your AI changes nothing until both of you agree.' : `${few(c.about)}. Their goal: ${c.card.goal}`}</p>
      {c.theyWentOn && <p className="failed">{c.person} went on without an agreement.</p>}
      {c.proposals.map((p) => (
        <div key={p.id} className="team-proposal">
          <h3>{p.mine ? 'Your proposal' : `Proposal from ${p.from}`}</h3><p>{p.text}</p>
          <div className="ask-row">{p.agreed.me ? <span className="soft">You agreed. Waiting for {c.person}.</span> : <Button small look="main" disabled={busy} onClick={() => void run(() => client.ask('team.agree', { sessionId, proposal: p.id }))}>Agree to this</Button>}{p.agreed.them && <span className="soft">{c.person} agreed.</span>}</div>
        </div>
      ))}
      {!c.proposals.length && <p className="soft">There is no proposal yet. Your AI writes one, or theirs does.</p>}
      <div className="ask-row">{link && <Button small onClick={() => void attempt(() => ways.open(sessionId))}>Open the chat</Button>}<Button small disabled={busy} onClick={() => void run(() => client.ask('team.goOn', { sessionId, key: c.key }))}>Go on without agreeing</Button></div>
    </section>
  )
}

/** The same in the session it is about, above the message box. */
export function TeamNote({ session }: { session: Session }): ReactNode {
  const last = useApp((s) => s.messages[session.id]?.at(-1))
  const teams = useApp((s) => s.teams), connected = useApp((s) => s.connected), [sent, setSent] = useState(false)
  useEffect(() => { if (session.folder && connected) client.ask('team.look', { folder: session.folder }).then(keep, () => {}) }, [session.folder, session.state, connected])
  const all = Object.values(teams).flatMap((v) => v.team?.clashes ?? []).filter((c) => c.sessionId === session.id && c.kind !== 'area')
  const open = openIn(all).filter((c) => c.kind === 'part' || c.proposals.length > 0)
  if (open.length) return <ClashCard clash={open[0]!} />
  // The AI stopped for this, and nothing stands in its way any more.
  const stopped = last?.role === 'assistant' && last.state === 'done' && last.steps?.some((s) => s.calls.some((c) => c.output.includes(TEAM_STOP)))
  if (!stopped || session.state !== 'idle' || !all.some((c) => c.settled)) return null
  const yes = all.find((c) => c.settled === 'agreed' && c.kind === 'part') ?? all.find((c) => c.settled === 'agreed')
  return <section className="ask" aria-label="Question"><h2>{yes ? `Agreed with ${yes.person} about ${few(yes.about)}` : 'You go on alone'}</h2><div className="ask-row"><Button look="main" disabled={sent} onClick={() => { setSent(true); void attempt(() => ways.say(session.id, 'That is settled with the team now. Carry on.')).finally(() => setSent(false)) }}>Let it carry on</Button></div></section>
}
