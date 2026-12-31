import type { Connected, Connection, Group, GroupMember, LockGrid, Room, Where } from '@app/shared'
import { size } from './format.ts'

/** Several names in one sentence. */
export const listOf = (all: string[], word = 'and'): string => (all.length < 2 ? all[0] ?? '' : `${all.slice(0, -1).join(', ')} ${word} ${all.at(-1)}`)
const clock = (d: Date): string => d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

/** A time ahead as people say it: "in 40 seconds", "at 15:42", "tomorrow at 09:00", "on 3 January at 09:00". */
export function ahead(iso: string, now = new Date()): string {
  const at = new Date(iso), left = (at.getTime() - now.getTime()) / 1_000
  if (left <= 2) return 'in a moment'
  if (left < 90) { const n = left <= 10 ? Math.ceil(left) : Math.ceil(left / 5) * 5; return `in ${n} seconds` }
  const days = Math.round((new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86_400_000)
  return `${days === 0 ? '' : days === 1 ? 'tomorrow ' : `on ${at.toLocaleDateString([], { day: 'numeric', month: 'long' })} `}at ${clock(at)}`
}

/** When the first one of a group can be asked again. null when somebody can be asked now, or when time alone doesn't help. */
export function goesOn(g: Group): string | null {
  if (g.waiting) return g.waiting
  if (g.members.some((m) => m.state === 'ready')) return null
  return g.members.flatMap((m) => (m.state === 'resting' && m.until ? [m.until] : [])).sort((a, b) => Date.parse(a) - Date.parse(b))[0] ?? null
}
/** How a group stands, for one line in a list. */
export function groupLine(g: Group, now = new Date()): string {
  const n = g.members.length, ready = g.members.filter((m) => m.state === 'ready').length, next = goesOn(g)
  if (!n) return 'No models in it yet'
  const stuck = g.members.filter((m) => m.state === 'stuck').length, help = stuck ? `, ${stuck === 1 ? 'one needs' : `${stuck} need`} you` : ''
  if (next) return `${stuck + g.members.filter((m) => m.state === 'gone').length ? 'None can be asked now' : n === 1 ? 'At its limit' : 'All at their limit'}, goes on ${ahead(next, now)}${help}`
  if (!ready) return 'None of its models can be asked'
  return `${n === 1 ? 'One model' : `${n} models`}, ${ready === n ? (n === 1 ? 'ready' : 'all ready') : `${ready} ready`}${help}`
}
/** What stands next to a group where a model is chosen. */
export const groupNote = (g: Pick<Group, 'way' | 'members'>): string => (!g.members.length ? 'No models in it yet' : g.members.length === 1 ? 'One model' : g.way === 'turns' ? `${g.members.length} models take turns` : `${g.members.length} models, the first that can`)

/** Why a member isn't asked, and when it is again. */
export function stateOf(m: GroupMember, now = new Date()): string {
  if (m.state === 'ready') return 'Ready'
  const why = m.why?.trim().replace(/[.\s]+$/, '') || (m.state === 'gone' ? `${m.connection} no longer offers it` : m.state === 'resting' ? 'It rests' : 'It needs you')
  return `${why}.${m.state === 'resting' && m.until ? ` Asked again ${ahead(m.until, now)}.` : ''}`
}
/** What the provider said is left. A limit that is full again by now says nothing any more. */
export function roomOf(m: Pick<GroupMember, 'requests' | 'tokens'>, now = new Date()): string {
  const open = (r: Room | null): Room | null => (r && Date.parse(r.until) > now.getTime() ? r : null), requests = open(m.requests), tokens = open(m.tokens)
  const short = (n: number): string => (n >= 10_000 ? `${Math.round(n / 1_000).toLocaleString()}K` : n.toLocaleString())
  return [requests && `${short(requests.left)} of ${short(requests.of)} requests left, full again ${ahead(requests.until, now)}`, tokens && `${short(tokens.left)} of ${short(tokens.of)} tokens left, full again ${ahead(tokens.until, now)}`].filter(Boolean).map((t) => `${t}.`).join(' ')
}
export const todayOf = (n: number): string => (n === 0 ? 'No answers today' : n === 1 ? '1 answer today' : `${n.toLocaleString()} answers today`)

/** The local Ollama also offers models that run at Ollama. They must not look as if they ran here. */
export const placeName = (connection: string, where: Where): string => (connection === 'Ollama on this computer' && where === 'cloud' ? 'Ollama Cloud' : connection)
/** Every place that the words of a group may go to. */
export const placesOf = (g: Pick<Group, 'members'>): string[] => {
  const all = [...new Set(g.members.filter((m) => m.where !== 'here').map((m) => `${placeName(m.connection, m.where)}${m.where === 'network' ? ' in your own network' : ''}`))]
  return g.members.some((m) => m.where === 'here') ? [...all, 'this computer'] : all
}
/** Who of a group answered. */
export const byWords = (by: string[]): string => (by.length > 3 ? `${by.slice(0, 2).join(', ')} and ${by.length - 2} more` : listOf(by))

/** The group an answer waits for, because all its models are at their limit. */
export const heldBy = (outside: Connected, ...models: (string | null | undefined)[]): Group | undefined => outside.groups.find((g) => g.waiting && models.includes(g.modelId))
export const heldWords = (g: Group, now = new Date()): string => `All models of ${g.name} are at their limit. It goes on ${ahead(g.waiting!, now)}.`

/** How many models of a group can take over with this window. */
export function holdsWords(grid: Pick<LockGrid, 'holds'>, contextTokens: number, all: number): string {
  const n = grid.holds?.find((h) => h.contextTokens === contextTokens)?.members
  if (n === undefined || all < 2) return ''
  const at = size(contextTokens)
  if (n >= all) return all === 2 ? `At ${at}, both models can take over.` : `At ${at}, all ${all} models can take over.`
  return n ? `At ${at}, ${n} of ${all} models can take over.` : `At ${at}, none of the ${all} models can take over.`
}

/** A name nobody has yet: "Google Gemini", then "Google Gemini 2". */
export function freeName(name: string, taken: string[]): string {
  const has = new Set(taken.map((t) => t.trim().toLowerCase()))
  if (!has.has(name.toLowerCase())) return name
  for (let n = 2; ; n++) if (!has.has(`${name} ${n}`.toLowerCase())) return `${name} ${n}`
}
/** What the user still has to put into an address, such as ACCOUNT_ID. */
export const gapsIn = (address: string): string[] => [...new Set(address.replace(/%[0-9A-F]{2}/g, ' ').match(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*\b/g) ?? [])].filter((g) => g.length > 2)

/** Moves one member up or down. */
export function moved(all: string[], id: string, by: -1 | 1): string[] {
  const i = all.indexOf(id), to = i + by
  if (i < 0 || to < 0 || to >= all.length) return all
  const next = [...all]
  ;[next[i], next[to]] = [next[to]!, next[i]!]
  return next
}
/** Two models can make a group, whoever offers them. */
export const canGroup = (connections: Connection[]): boolean => connections.reduce((n, c) => n + c.models, 0) >= 2
