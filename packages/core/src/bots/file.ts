import { isIP } from 'node:net'
import { SCHEDULE_LIMITS, wrongTimes, type Begins, type Schedule, type ScheduleInput } from '@app/shared'
import { z } from 'zod'
import { watchName } from '../connect/services.ts'
import { KEY_SHAPES } from '../team/git.ts'
import { isPublic } from '../web/net.ts'
import { begins, when } from '../server/schemas.ts'

/** The assistants of a bot as its file holds them. No model, key, folder, command or sheet, so a file can't point anywhere. */
export type Brought = Pick<ScheduleInput, 'title' | 'task' | 'when' | 'kind' | 'quietly' | 'rest' | 'most'> & { begins?: Begins; also?: Begins[] }
/** So many assistants stand in one file. */
const MOST_BROUGHT = 10
const MARK = '```assistants', BLOCK = /\n```assistants\n([\s\S]*?)\n```\s*$/

const KEYS = new RegExp(KEY_SHAPES, 'g'), OWN_HOST = /^(localhost|[^.]+|.+\.(local|lan|home|internal|arpa|localhost))$/i
const ownHost = (host: string): boolean => { const h = host.replace(/^\[|\]$/g, '').toLowerCase(); return isIP(h) ? !isPublic(h) : OWN_HOST.test(h) }
/** A page somebody else may look at too: on the web, and without anything in it that stands for a key. */
function openPage(url: string): boolean {
  let at: URL
  try { at = new URL(url) } catch { return false }
  return /^https?:$/.test(at.protocol) && !at.username && !at.password && !ownHost(at.hostname) && !new RegExp(KEY_SHAPES).test(url) && ![...at.searchParams.keys()].some((k) => /key|token|secret|auth|sig|pass|session/i.test(k))
}
/** Words that leave this computer: keys, places on it and addresses of the home network are taken out. */
export const hidden = (words: string): string => words.replace(KEYS, '[a key]')
  .replace(/\b[a-z]+:\/\/[^\s<>"')\]]+/gi, (url) => (openPage(url) ? url : '[an address]'))
  .replace(/(?<![\w])(?:[A-Za-z]:[\\/]|\\\\[\w.-]+\\|~[\\/]|\/(?:home|Users|mnt|media|Volumes)\/)[^\s<>"'|*?]*/g, '[a folder]')
  .replace(/\b(?:localhost|(?:127|10)\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|[\w-]+\.(?:local|lan|internal))(?::\d+)?\b/gi, '[an address]')

/** `all` are the assistants of this bot. A command that watches stays here, and so does one that only reminds. */
export function toFile(all: Schedule[]): string {
  const kept = all.filter((s) => !s.remind && (s.begins?.kind !== 'check' || s.also?.some((b) => b.kind !== 'check'))).slice(0, MOST_BROUGHT)
  const at = new Map(kept.map((s, n) => [s.id, n]))
  const out = (b: Begins): object[] => b.kind === 'check' ? []
    : b.kind === 'file' ? [{ kind: 'file', ...(b.like ? { like: b.like } : {}) }]
    : b.kind === 'page' ? [{ kind: 'page', every: b.every, ...(openPage(b.url) ? { url: b.url } : {}) }]
    : b.kind === 'after' ? (at.has(b.id) ? [{ kind: 'after', at: at.get(b.id) }] : [])
    : [b]
  const list = kept.map((s) => {
    const [first, ...also] = [...(s.begins ? out(s.begins) : []), ...(s.also ?? []).flatMap(out)]
    return {
      title: hidden(s.title), task: hidden(s.task), when: s.when, kind: s.kind, ...(s.begins && first ? { begins: first, ...(also.length ? { also } : {}) } : s.begins ? {} : first ? { also: [first, ...also] } : {}),
      ...(s.quietly ? { quietly: true } : {}), ...(s.rest ? { rest: true } : {}), ...(s.most ? { most: s.most } : {}),
    }
  })
  return list.length ? `\n${MARK}\n${JSON.stringify(list, null, 1)}\n\`\`\`\n` : ''
}

const loose = z.object({ kind: z.string() }).passthrough()
const brought = z.object({
  title: z.string().trim().min(1).max(SCHEDULE_LIMITS.title), task: z.string().trim().min(1).max(SCHEDULE_LIMITS.task), when, kind: z.enum(['chat', 'work']),
  begins: loose.optional(), also: z.array(loose).max(SCHEDULE_LIMITS.also).optional(), quietly: z.literal(true).optional(), rest: z.literal(true).optional(),
  most: z.object({ runs: z.number().int().min(1).max(SCHEDULE_LIMITS.mostRuns).optional(), cost: z.number().positive().max(SCHEDULE_LIMITS.mostCost).optional() }).optional(),
})
const BAD = 'The assistants in this file can\'t be read.'
/** What can't be seen and has no place in words a person reads before they agree. */
const clean = (t: string): string => t.replace(/\r\n?/g, '\n').replace(/(?![\n\t])[\p{Cc}\p{Cf}\p{Co}]/gu, '').trim()

/** One thing that wakes, out of a file. What the user has to choose stands empty. null: it is not taken. */
function beginOf(b: z.infer<typeof loose>, n: number): Begins | null {
  // A stranger's file never brings a command.
  if (b.kind === 'check') return null
  if (b.kind === 'after') { const at = Number(b['at']); if (!Number.isInteger(at) || at < 0 || at >= n) return null; return { kind: 'after', id: String(at) } }
  // The folder is never taken from the file, and a page only when it is one everybody can see.
  const open = b.kind === 'file' ? { ...b, folder: 'x' } : b.kind === 'page' ? { ...b, url: typeof b['url'] === 'string' && openPage(b['url']) ? b['url'] : 'x' } : b
  const read = begins.safeParse(open)
  if (!read.success) throw new Error(BAD)
  const got = read.data as Begins
  if (got.kind === 'service' && !watchName(got.service, got.what)) return null
  if (got.kind === 'file') return { ...got, folder: '' }
  return got.kind === 'page' && got.url === 'x' ? { ...got, url: '' } : got
}

/** Takes the assistants out of the text of a bot's file. `id` of an `after` is the place in the list. */
export function fromFile(text: string): { rest: string; all: Brought[] } {
  const found = BLOCK.exec(text.replace(/\r\n?/g, '\n'))
  if (!found) return { rest: text, all: [] }
  let list: unknown
  try { list = JSON.parse(found[1]!) } catch { throw new Error(BAD) }
  const read = z.array(brought).max(MOST_BROUGHT).safeParse(list)
  if (!read.success) throw new Error(BAD)
  const all = read.data.map((s, n): Brought => {
    if (wrongTimes(s.when, new Date(2000, 0, 1))) throw new Error(BAD)
    const first = s.begins ? beginOf(s.begins, n) : null
    const also = (s.also ?? []).flatMap((b) => beginOf(b, n) ?? [])
    // Without what began it, and with nothing else to take its place, the times of the file would be a guess.
    const main = s.begins ? first ?? also.shift() ?? null : null
    if (s.begins && !main) throw new Error(BAD)
    return { title: clean(s.title).replace(/\s+/g, ' '), task: clean(s.task), when: s.when, kind: s.kind, ...(main ? { begins: main } : {}), ...(also.length ? { also } : {}), ...(s.quietly ? { quietly: true } : {}), ...(s.rest ? { rest: true } : {}), ...(s.most ? { most: s.most } : {}) }
  })
  return { rest: text.replace(/\r\n?/g, '\n').slice(0, found.index), all }
}
