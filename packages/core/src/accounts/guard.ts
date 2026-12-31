import type { AccountCard, AccountClass, AccountNote, PermissionLevel } from '@app/shared'
import type { AccountStep } from './steps.ts'

/** The model that made this very call, and how it did in the exam. In a group that is one of its members. */
export interface Who { id: string; name: string; class: AccountClass; wrong?: true }
/** What a session needs to know about accounts. */
export interface AccountSide {
  who(modelId: string, effort: string, by?: string): Who
  /** A model that passed and can be here without the chat going to a new place. */
  other(who: Who): { modelId: string; name: string } | null
  /** The user said that this model may do this kind of step without a question. */
  allowed(who: Who, step: AccountStep): boolean
  allow(who: Who, step: AccountStep): void
  /** Something went wrong, so what the user allowed is asked again. */
  regret(modelId: string): void
}

/** The one place that decides about a step in an account. `look`: the model checks its call once more. The permission of the session stands above it, see `rule`. */
export function guard(o: { level: PermissionLevel; class: AccountClass; steps: AccountStep[]; notes: AccountNote[]; /** The user allowed each of these steps to this model for good. */ allowed: boolean; /** It has looked once more already. */ looked: boolean }): 'go' | 'look' | 'ask' | 'refuse' {
  if (o.level === 'read-only') return 'refuse'
  const calm = !o.notes.length && !o.steps.some((s) => s.final || s.unsure || s.asks || s.aside)
  if (o.level !== 'ask-always' && calm && (o.class === 'free' || o.allowed)) return 'go'
  return o.class === 'free' || o.looked ? 'ask' : 'look'
}
export const kindOf = (s: AccountStep): string => `${s.wants} ${s.at}`

const listed = (all: string[]): { names: string[]; more?: number } => ({ names: all.slice(0, 200), ...(all.length > 200 ? { more: all.length - 200 } : {}) })
/** What the user sees. Several steps in one command stand in one card, the heaviest gives its kind. */
export function cardOf(steps: AccountStep[], notes: AccountNote[], who: Who, other: { modelId: string; name: string } | null): AccountCard {
  const HEAVY = ['delete', 'share', 'publish', 'send', 'change'], first = [...steps].sort((a, b) => HEAVY.indexOf(a.deed) - HEAVY.indexOf(b.deed))[0]!
  const all = (pick: (s: AccountStep) => string | undefined): string => [...new Set(steps.map(pick).filter(Boolean))].join(', ')
  const where = all((s) => s.where), seen = all((s) => s.seen)
  return {
    deed: first.deed, what: [...new Set(steps.map((s) => s.what))].join(' '), at: all((s) => s.at), ...(where ? { where } : {}), ...(seen ? { seen } : {}), notes,
    model: { id: who.id, name: who.name, class: who.class, ...(who.wrong ? { wrong: true as const } : {}) }, ...(other && who.class !== 'free' ? { other } : {}), ...(steps.some((s) => s.files?.length) ? { files: listed(steps.flatMap((s) => s.files ?? [])) } : {}), ...(steps.some((s) => s.final) ? { final: true as const } : {}),
  }
}
