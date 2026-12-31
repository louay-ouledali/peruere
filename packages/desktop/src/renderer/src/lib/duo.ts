import { create } from 'zustand'
import { dollars, type Half, type Message, type MixPiece, type PairInput, type Session, type SessionKind, type Step } from '@app/shared'
import { byWords } from './groups.ts'

/** Chats whose next message goes to one of the two, whatever the app would choose. It counts for one message. The start page has the name `new`. */
export const useTo = create<Record<string, Half | undefined>>(() => ({}))
export const setTo = (chat: string, half: Half | undefined): void => useTo.setState({ [chat]: half })
export function takeTo(chat: string): { to?: Half } { const to = useTo.getState()[chat]; if (to) setTo(chat, undefined); return to ? { to } : {} }

/** What a new chat begins with: as last time with this model. The service has the same rule. */
export const usualPair = (sessions: Session[], kind: SessionKind, modelId: string | null): PairInput | undefined => sessions.find((s) => s.kind === kind && s.modelId === modelId && !s.schedule)?.pair

/** The money the user typed. null: no limit. undefined: that is no amount. */
export function limitOf(typed: string): number | null | undefined {
  const t = typed.trim().replace(/^\$\s*/, '').replace(',', '.')
  if (!t) return null
  const n = /^\d+(\.\d+)?$/.test(t) ? Number(t) : NaN
  return n >= 0.01 && n <= 10_000 ? Math.round(n * 100) / 100 : undefined
}

/** Who did an answer and why, for the line below it. `name` turns the id of a model into its name. */
export function whoWords(m: Pick<Message, 'modelId' | 'mix' | 'stats'>, name: (id: string) => string): { who: string; why: string } {
  const shares = m.stats?.shares ?? [], by = m.modelId ?? '', other = shares.find((s) => s.modelId !== by && s.calls > 0)
  const who = `${name(by)}${other ? ` with ${name(other.modelId)}` : ''}`
  // Without a second model the group itself needs no name: its models say more.
  const names = m.stats?.by?.length ? byWords(m.stats.by) : ''
  if (!m.mix) return { who: names ? (other ? `${who} (${names})` : names) : who, why: '' }
  const reason = m.mix.chosen === 'rule' && !m.mix.alone ? ` Chosen because your message ${m.mix.why.replace(/^It /, '')}` : ''
  const spent = m.stats?.cost?.usd ?? 0, alone = m.stats?.strongAloneUsd ?? 0
  // Only worth a word when it is money at all, and clearly less.
  const saved = m.stats?.cost !== null && alone >= 0.002 && spent < alone * 0.8 ? ` The strong model alone would have cost about ${dollars(alone)}.` : ''
  return { who: names ? `${who} (${names})` : who, why: `${reason}${saved}` }
}

export interface Part { piece: MixPiece; steps: Step[] }
/** The pieces that one call gave out, each with the steps that were done for it. */
export const partsOf = (m: Pick<Message, 'mix' | 'steps'>, callId: string): Part[] => (m.mix?.pieces ?? []).filter((p) => p.call === callId).map((piece) => ({ piece, steps: (m.steps ?? []).filter((s) => s.piece === piece.id) }))
/** How a piece stands, in a few words. */
export function pieceWords({ piece: p, steps }: Part): string {
  if (p.state === 'working') return steps.at(-1)?.calls.some((c) => c.state === 'asking') ? 'Needs your answer' : p.by === 'strong' ? 'The strong model takes over' : p.tries > 1 ? 'Second try' : 'Working'
  if (p.state === 'done') return `Done${p.by === 'strong' ? ' by the strong model' : ''}${p.unchecked ? ', not checked' : ''}`
  return { waiting: '', failed: 'Did not work', refused: 'You said no', stopped: 'Not begun' }[p.state]
}
