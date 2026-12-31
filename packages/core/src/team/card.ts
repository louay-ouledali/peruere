import { createHash } from 'node:crypto'
import { posix } from 'node:path'
import { z } from 'zod'
import type { ClashKind, SharedPart, TeamCard } from '@app/shared'
import { KEY, isSigned, pass, SIGNATURE, signed } from './identity.ts'

/**
 * What one member's app says to the others. All of it was written by another person or their AI, so everything is checked for shape and size,
 * and words lose what could make them look like something else: line breaks, invisible characters, marks that chat templates use.
 */
export const MOST_BYTES = 96 * 1_024, MOST_CARDS = 20, MOST_FILES = 100, MOST_PARTS = 12, MOST_PROPOSALS = 40
export const plain = (text: string, max: number): string => {
  const t = text.normalize('NFKC').replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cn}\p{Zl}\p{Zp}\s]+/gu, ' ').replace(/[<>`|[\]]/g, ' ').replace(/ +/g, ' ').trim()
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t
}
const words = (max: number): z.ZodType<string> => z.string().max(max * 4).transform((t) => plain(t, max))
const some = (max: number): z.ZodType<string> => words(max).refine((t) => t.length > 0)
/** From the top of the project, with forward slashes, and never out of it. */
export function pathOf(text: string): string | null {
  const p = posix.normalize(text.replaceAll('\\', '/').replace(/^\.\//, ''))
  return p.length > 240 || p === '.' || p === '' || /^(\/|\.\.(\/|$)|-|[a-z]:)/i.test(p) || /[\p{Cc}\p{Cf}<>`|"*?:]/u.test(p) ? null : p
}
const file = z.string().max(500).transform((t, c) => { const p = pathOf(t); if (p === null) { c.addIssue({ code: 'custom', message: 'not a path' }); return z.NEVER } return p })
const id = z.string().regex(/^[0-9a-f]{16}$/), digest = z.string().regex(/^[0-9a-f]{32}$/), time = z.iso.datetime()
export const part = z.object({ kind: z.enum(['endpoint', 'table', 'type', 'other']), name: some(80), how: z.enum(['changes', 'uses']), change: words(160).optional() })

const card = z.object({
  id, goal: some(160), files: z.array(file).max(MOST_FILES), parts: z.array(part).max(MOST_PARTS), state: z.enum(['working', 'resting', 'done']), ai: words(60), at: time,
  /** The commit with the changed files. */
  code: z.string().regex(/^[0-9a-f]{40,64}$/).nullable(),
  /** Digest of the shared conversation. */
  chat: z.string().regex(/^[0-9a-f]{64}$/).nullable(),
})
export type Card = z.infer<typeof card>
const proposal = z.object({ id: digest, key: digest, text: some(400), at: time })
export type Proposal = z.infer<typeof proposal>
const page = z.object({
  v: z.literal(1), team: digest, key: KEY, name: some(40),
  /** Counts up, so an older page can't take the place of a newer one. */
  number: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER), at: time,
  pass: pass.nullable(),
  cards: z.array(card).max(MOST_CARDS),
  proposals: z.array(proposal).max(MOST_PROPOSALS), agreed: z.array(digest).max(200), wentOn: z.array(digest).max(200),
  /** Only in the owner's: the name of the team, and who has which role. Null means removed. `closed` are keys of invitations that let nobody in any more. */
  owner: z.object({ team: some(60), closed: z.array(KEY).max(200), people: z.record(z.string().regex(/^[0-9a-f]{32}$/), z.enum(['member', 'viewer']).nullable()).refine((r) => Object.keys(r).length <= 200) }).nullable(),
})
export type PageOf = z.infer<typeof page>
const envelope = z.strictObject({ page: z.string().max(MOST_BYTES), by: SIGNATURE })

/** When everything together is too long, the oldest cards stay at home. They come last in the list. */
export function seal(p: PageOf, secret: string): Buffer {
  for (let { cards, proposals } = p; ;) {
    const text = JSON.stringify({ ...p, cards, proposals }), all = Buffer.from(JSON.stringify({ page: text, by: signed(secret, 'page', text) }))
    if (all.length <= MOST_BYTES) return all
    if (cards.length > 1) cards = cards.slice(0, -1)
    else if (proposals.length > 1) proposals = proposals.slice(1)
    else throw new Error('Your card is too long to share.')
  }
}
/** Throws in plain words when it isn't what it says it is. */
export function unseal(data: Buffer, team: string): PageOf {
  if (data.length > MOST_BYTES) throw new Error('too large')
  const e = envelope.parse(JSON.parse(data.toString('utf8'))), p = page.parse(JSON.parse(e.page))
  if (p.team !== team) throw new Error('from another team')
  if (!isSigned(p.key, 'page', e.page, e.by)) throw new Error('not signed by its author')
  return p
}

const short = (text: string): string => createHash('sha256').update(text).digest('hex').slice(0, 32)
/** One name for the thing two cards meet at, the same on both sides. */
export const clashKey = (a: string, b: string, m: Meeting): string => short([...[a, b].sort(), m.kind, m.key].join('\n'))
export const proposalId = (key: string, by: string, text: string): string => short(`${key}\n${by}\n${text}`)

/** "POST /Users/{id}" and "/users/:id" are the same address, "users table" and "User" the same thing. */
export function partKey(p: Pick<SharedPart, 'kind' | 'name'>): string {
  const at = /\/[\w\-./{}:$()[\]]*/.exec(p.name)?.[0]
  if (p.kind === 'endpoint' || (p.kind === 'other' && at)) if (at) return `/${at.toLowerCase().replace(/[?#].*$/, '').split('/').filter(Boolean).map((s) => (/^[:{$[(]/.test(s) ? '*' : s)).join('/')}`
  const bare = (t: string): string => t.replace(/[^\p{L}\p{N}]+/gu, '').replace(/s$/, '')
  // A type may be called just "Model".
  return bare(p.name.toLowerCase().replace(/\b(the|a|table|type|interface|endpoint|class|schema|model|reply|response)\b/g, ' ')) || bare(p.name.toLowerCase())
}
/** `key` stays the same while the lists of files grow, so an agreement holds. */
export interface Meeting { kind: ClashKind; key: string; about: string[] }
/** "GET /users" and "POST /users" have one address and are still two things. Without a word about it they may be the same. */
const how = (p: Pick<SharedPart, 'name'>): string[] => p.name.toUpperCase().match(/\b(GET|POST|PUT|PATCH|DELETE)\b/g) ?? []
const samePart = (a: SharedPart, b: SharedPart): boolean => { const x = how(a), y = how(b); return partKey(a) === partKey(b) && (!x.length || !y.length || x.some((m) => y.includes(m))) }
const above = (f: string): string => (f.includes('/') ? f.slice(0, f.lastIndexOf('/')) : '')

/** Where two pieces of work get in each other's way. The strongest reason comes first, and names what it is about. */
export function meet(a: Pick<TeamCard, 'files' | 'parts'>, b: Pick<TeamCard, 'files' | 'parts'>): Meeting[] {
  const out: Meeting[] = []
  for (const x of a.parts) {
    const key = partKey(x)
    if (key && !out.some((m) => m.key === key) && b.parts.some((y) => samePart(x, y) && (x.how === 'changes' || y.how === 'changes'))) out.push({ kind: 'part', key, about: [x.name] })
  }
  // Windows and macOS don't tell large from small letters.
  const theirs = new Map(b.files.map((f) => [f.toLowerCase(), f])), same = a.files.filter((f) => theirs.has(f.toLowerCase()))
  if (same.length) out.push({ kind: 'file', key: '', about: [...same].sort() })
  else {
    // A card may also name a whole folder.
    const low = (f: string): string => f.toLowerCase().replace(/\/$/, ''), within = (f: string, all: string[]): boolean => all.some((d) => low(f).startsWith(`${low(d)}/`))
    const near = new Set(b.files.map((f) => above(f).toLowerCase()).filter(Boolean))
    const area = [...new Set([...a.files.map(above).filter((d) => near.has(d.toLowerCase())), ...a.files.filter((f) => within(f, b.files)).map(above), ...b.files.filter((f) => within(f, a.files)).map(above)])]
    if (area.length) out.push({ kind: 'area', key: '', about: area.sort() })
  }
  return out
}
