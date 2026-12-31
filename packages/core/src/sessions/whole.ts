import { createHash, randomUUID } from 'node:crypto'
import { existsSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { setImmediate as pause } from 'node:timers/promises'
import { strToU8, zipSync, type Zippable } from 'fflate'
import { z } from 'zod'
import { BOT_LIMITS, BRAND, COLLECTION_LIMITS, FACT_LENGTH, FILE_LIMITS, FIRST_BOT, FOLLOW_LIMITS, KEPT_LIMITS, LABEL_LIMITS, LOOK_LIMITS, looksOf, MOST_SERVICES, NOT_IN_IT, NOTE_LIMITS, PROMPT_LIMITS, SCHEDULE_LIMITS, THEME, themeOf, WHOLE_PARTS, wrongTimes, type Begins, type ChatFile, type ScheduleInput, type ChatsFrom, type EventBody, type FoundPart, type FoundWhole, type OwnLook, type Settings, type Theme, type WholePart } from '@app/shared'
import type { Bots } from '../bots/bots.ts'
import type { Follows } from '../follow/follow.ts'
import type { Files } from '../files/files.ts'
import { Zip } from '../files/zip.ts'
import type { Memory } from '../memory/memory.ts'
import type { Notes } from '../notes/notes.ts'
import type { KeptApps } from '../project/kept.ts'
import type { Prompts } from '../prompts.ts'
import type { Schedules } from '../schedule/schedules.ts'
import { schemas } from '../server/schemas.ts'
import { eventsOf, saidIn, type Brought } from './bring.ts'
import { keyOf, type Collections } from './collections.ts'
import { KEY_SHAPES } from '../team/git.ts'
import type { EventLog } from './log.ts'
import type { Sessions } from './sessions.ts'

const FORM = `${BRAND.id}-everything`
/** What has the shape of a key is taken out of every word that goes into the file, a private key with all of its block. */
const KEYS = new RegExp(`-----BEGIN [A-Z ]*PRIVATE KEY-----[\\s\\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)|peruere-join:https://[^\\s\"<>]+#[A-Z0-9]{20}#[0-9A-Fa-f]{64}|${KEY_SHAPES}`, 'g')
const hide = (_: string, v: unknown): unknown => (typeof v === 'string' ? v.replace(KEYS, '[a key]') : v)
const hidden = (text: string): string => text.replace(KEYS, '[a key]')
const sha = (data: Uint8Array): string => createHash('sha256').update(data).digest('hex')
const DAMAGED = 'This file is damaged, so nothing of it was read.'
/** Below what `Zip` reads back, so nothing can be written that can't be read. All sizes are bytes, `chat` is the most of a single one. */
const MOST = { file: 450e6, all: 360e6, one: 60e6, lot: 20e6, chat: 50e6, chats: 20_000, messages: 50_000, letters: 400_000, files: 8_000, waitMs: 15 * 60_000 }
/** The names there may be in such a file. No other name is looked at, and none of these ever becomes a path on the disk. */
const NAME = /^(about\.json|read me\.txt|schedules\.txt|(memory|prompts|bots|follow|jobs|collections|pages|looks|settings)\.json|(chats|notes|pages)\/\d{4}\.json|files\/\d{1,5})$/

const at = z.string().max(40).refine((t) => Date.parse(t) > 0 && Date.parse(t) <= Date.now() + 86_400_000).transform((t) => new Date(t).toISOString())
const line = (most: number) => z.string().trim().min(1).max(most), file = z.object({ n: z.number().int().min(0).max(99_999), name: z.string().min(1).max(300) })
const chat = z.object({
  id: line(200), from: z.enum(['own', 'chatgpt', 'claude']), title: line(200), at, pinned: z.literal(true).optional(), archived: z.literal(true).optional(), labels: z.array(line(LABEL_LIMITS.letters)).max(LABEL_LIMITS.each).optional(), collection: line(COLLECTION_LIMITS.name).optional(),
  messages: z.array(z.object({ role: z.enum(['user', 'assistant']), text: z.string().max(MOST.letters), at, files: z.array(file).max(FILE_LIMITS.perMessage).optional() })).min(1).max(MOST.messages),
})
const fact = z.object({ text: line(FACT_LENGTH), folder: line(4_000).nullable(), bot: line(BOT_LIMITS.name).optional() }), prompt = z.object({ name: line(PROMPT_LIMITS.name), text: line(PROMPT_LIMITS.text) })
const bot = z.object({ name: line(BOT_LIMITS.name), line: z.string().max(BOT_LIMITS.line), character: z.string().max(BOT_LIMITS.letters), reads: z.array(z.string().max(60)).max(MOST_SERVICES).optional() }), collection = z.object({ name: line(COLLECTION_LIMITS.name), words: z.string().max(COLLECTION_LIMITS.words), files: z.array(file).max(COLLECTION_LIMITS.files) })
const followed = z.object({
  /** The name of its bot. Missing: the first one. */
  bot: z.string().max(200).optional(), title: line(FOLLOW_LIMITS.title), due: z.string().max(40).nullable(), state: z.enum(['asks', 'on', 'done']), next: z.string().max(FOLLOW_LIMITS.text), quiet: z.boolean(), looked: at.nullable(), createdAt: at,
  points: z.array(z.object({ id: z.string().max(60), text: line(FOLLOW_LIMITS.text), quote: z.string().max(FOLLOW_LIMITS.quote), source: z.string().max(60).nullable(), state: z.enum(['open', 'there', 'missing', 'unsure', 'done']), where: z.string().max(200).optional(), found: z.string().max(400).optional(), own: z.literal(true).optional(), at })).max(FOLLOW_LIMITS.points),
  sources: z.array(z.object({ id: z.string().max(60), kind: z.enum(['mail', 'event', 'chat', 'file', 'note', 'page', 'words']), title: z.string().max(400), ref: z.string().max(4_000), by: z.string().max(200).optional(), at: z.string().max(60).optional(), role: z.enum(['asks', 'work', 'about']) })).max(FOLLOW_LIMITS.sources),
  said: z.array(z.object({ at, text: z.string().max(2_000), why: z.string().max(400) })).max(FOLLOW_LIMITS.said), texts: z.record(z.string().max(60), z.string().max(FOLLOW_LIMITS.words)),
})
const page = z.object({ name: line(KEPT_LIMITS.name), body: line(5_000_000), memory: z.record(z.string().max(1_000), z.string().max(KEPT_LIMITS.memory)).refine((m) => JSON.stringify(m).length <= KEPT_LIMITS.memory * 1.2) })
const note = z.object({ text: z.string().max(NOTE_LIMITS.letters).refine((t) => !!t.trim()), at, changed: at, pinned: z.literal(true).optional() })
/** What a bot does, as somebody set it up. `bot` is its name, and an `after` points at the place of the other one in the list. */
type Job = ScheduleInput & { bot?: string }
const beginnings = (j: Job): Begins[] => [...(j.begins ? [j.begins] : []), ...(j.also ?? [])]
/** A folder on another computer is never taken from a file, because even a look at it can reach there. */
const elsewhere = (j: Job): boolean => [j.folder, ...beginnings(j).map((b) => ('folder' in b ? b.folder : null))].some((f) => !!f && /^[\\/]{2}/.test(f))
const job = z.record(z.string(), z.unknown()).transform(({ bot: by, ...row }, ctx): Job => {
  const read = schemas['schedules.add'].safeParse(row), name = line(BOT_LIMITS.name).optional().safeParse(by)
  const got = read.success && name.success ? { ...(read.data as ScheduleInput), ...(name.data ? { bot: name.data } : {}) } : null
  if (!got || wrongTimes(got.when, new Date(2000, 0, 1)) || elsewhere(got)) { ctx.addIssue({ code: 'custom' }); return z.NEVER }
  delete got.prompt; delete got.botId
  // A file never gives the right to do everything alone.
  return got.permission === 'free-in-folder' ? { ...got, permission: 'ask-risky' } : got
})
const moved = (j: Job, to: (id: string) => string): Job => {
  const one = (b: Begins): Begins => (b.kind === 'after' ? { kind: 'after', id: to(b.id) } : b)
  return { ...j, ...(j.begins ? { begins: one(j.begins) } : {}), ...(j.also ? { also: j.also.map(one) } : {}) }
}
/** The same job, whoever does it and however much it may. */
const sameJob = (j: Job, all: Job[]): string => { const m = moved(j, (id) => all[Number(id)]?.title ?? ''); return JSON.stringify([m.title, m.task, m.when, m.kind, m.folder, !!m.remind, m.begins ?? null, m.also?.length ? m.also : null]) }

type SavedChat = z.infer<typeof chat>
interface Inside { at: string; chats: SavedChat[]; memory: z.infer<typeof fact>[]; prompts: z.infer<typeof prompt>[]; bots: z.infer<typeof bot>[]; follow: z.infer<typeof followed>[]; jobs: Job[]; collections: z.infer<typeof collection>[]; pages: z.infer<typeof page>[]; notes: z.infer<typeof note>[]; looks: OwnLook[]; settings: Partial<Settings> | null; left: number; sums: Record<string, string> | null }

/** The settings that say how the app looks, sounds and takes its time. `checks` only looks, with a model that is here. None of them allows, sends or spends anything, and none holds a path. `level` isn't one of them: how often work asks goes by it. */
const HARMLESS = ['patience', 'character', 'language', 'thinkSeconds', 'screenOn', 'unloadAfterMinutes', 'theme', 'checks'] as const
/** The user's own pictures stay behind, so what would show one shows the usual ground. */
const bare = <T extends { wall: Theme['wall'] }>(t: T): T => (t.wall.picture || t.wall.art === 'picture' ? { ...t, wall: THEME.wall } : t)

interface WholeOptions {
  log: EventLog; sessions: Sessions; files: Files; memory: Memory; prompts: Prompts; bots: Bots; follows: Pick<Follows, 'whole' | 'bring'>; collections: Collections; kept: KeptApps; notes: Notes
  settings: { all: () => Settings; /** Goes through the same check as a change by hand. */ set: (change: Partial<Settings>) => void }
  /** What the bots do. It comes back turned off, because it begins things by itself. */
  schedules: Pick<Schedules, 'list' | 'bring' | 'adopt'>
  /** What a chat that comes in begins with. */
  fresh: () => Promise<Parameters<typeof eventsOf>[2]>
  onChats: () => void
}

export class Whole {
  #o: WholeOptions
  #held: { token: string; zip: Zip; inside: Inside; clock: NodeJS.Timeout } | null = null
  constructor(o: WholeOptions) { this.#o = o }

  write(path: string, withFiles: boolean): { chats: number; files: number; left: number; bytes: number; short: number } {
    if (!isAbsolute(path)) throw new Error('Choose a place for the file.')
    const to = path.toLowerCase().endsWith('.zip') ? path : `${path}.zip`
    if (to !== path && existsSync(to)) throw new Error('There is a file with this name already. Choose another name, or write .zip at its end.')
    const { sessions, files, memory, prompts, bots, collections, kept, notes, settings } = this.#o, out: Zippable = {}
    let bytes = 0, n = 0, left = 0
    const put = (name: string, data: Uint8Array, level: 0 | 6): void => { bytes += data.length; if (bytes > MOST.all) throw new Error('This is too much for one file. Save it without the files, or save single chats.'); out[name] = [data, { level }] }
    const json = (name: string, value: unknown): void => { const data = strToU8(JSON.stringify(value, hide, 1)); if (data.length > MOST.one) throw new Error('This is too much for one file. Save it without the files, or save single chats.'); put(name, data, 6) }
    // Words come first, so files only get the room that is left.
    const wanted: { n: number; id: string }[] = []
    const named = (all: ChatFile[] | undefined): { n: number; name: string }[] => (all ?? []).map((f) => { const no = n++; wanted.push({ n: no, id: f.id }); return { n: no, name: f.name } })
    const colls = collections.list(), nameOf = new Map(colls.map((c) => [c.id, c.name])), botOf = new Map(bots.list().map((b) => [b.id, b.name]))
    let lot: string[] = [], size = 0, lots = 0, chats = 0, short = 0
    // Bytes and not letters, because a letter can take three.
    const add = (what: 'chats' | 'notes' | 'pages', text: string): void => { const more = Buffer.byteLength(text); if (size + more > MOST.lot) close(what); lot.push(text); size += more }
    const close = (what: 'chats' | 'notes' | 'pages'): void => { if (!lot.length) return; put(`${what}/${String(++lots).padStart(4, '0')}.json`, strToU8(`[\n${lot.join(',\n')}\n]`), 6); lot = []; size = 0 }
    for (const s of sessions.list()) {
      const said = sessions.messages(s.id).flatMap((m): SavedChat['messages'] => {
        // Files of the user come along. What the AI made is only named, as in a file with chats.
        const mine = m.role === 'user' && m.files?.length ? named(m.files.slice(0, FILE_LIMITS.perMessage)) : [], said = saidIn([mine.length ? { ...m, files: [] } : m])
        if (mine.length) { if (said[0]) (said[0] as SavedChat['messages'][number]).files = mine; else said.push({ role: 'user', text: '', at: m.at, files: mine } as SavedChat['messages'][number]) }
        return said.map((x) => ({ ...x, text: x.text.slice(0, MOST.letters) }))
      })
      if (!said.length) continue
      // Of one that is too long the newest stay, and the user is told.
      let messages = said.slice(-MOST.messages)
      const c: SavedChat = { ...(s.brought ? { id: s.brought.id, from: s.brought.from } : { id: s.id, from: 'own' as const }), title: s.title, at: s.createdAt, ...(s.pinned ? { pinned: true as const } : {}), ...(s.archived ? { archived: true as const } : {}), ...(s.labels?.length ? { labels: s.labels } : {}), ...(s.collection && nameOf.has(s.collection) ? { collection: nameOf.get(s.collection)! } : {}), messages }
      let text = JSON.stringify(c, hide)
      while (Buffer.byteLength(text) > MOST.chat && messages.length > 1) { messages = messages.slice(Math.ceil(messages.length / 4)); text = JSON.stringify({ ...c, messages }, hide) }
      if (messages.length < said.length) short++
      add('chats', text); chats++
    }
    close('chats'); lots = 0
    for (const n of notes.whole()) add('notes', JSON.stringify(n, hide))
    close('notes'); lots = 0
    json('memory.json', memory.list().filter((f) => f.state === 'kept').flatMap((f) => (f.bot && !botOf.has(f.bot) ? [] : [{ text: f.text, folder: f.folder, ...(f.bot ? { bot: botOf.get(f.bot)! } : {}) }])))
    json('prompts.json', prompts.list().filter((p) => p.from === 'user' || p.from === 'changed').map(({ name, text }) => ({ name, text })))
    json('bots.json', bots.list().slice(1).map(({ name, line: about, character, reads }) => ({ name, line: about, character, ...(reads.length ? { reads } : {}) })))
    // Without the words of mails. What a chat or a path on this computer was is not the same somewhere else, so only what was written down counts.
    json('follow.json', this.#o.follows.whole().map(({ botId, ...f }) => ({ ...(botId !== FIRST_BOT && botOf.has(botId) ? { bot: botOf.get(botId)! } : {}), ...f })))
    json('jobs.json', this.#jobs().jobs)
    json('collections.json', colls.map((c) => ({ name: c.name, words: c.words, files: named(c.files) })))
    // What a kept program holds is the user's own work, so the switch for the files decides over it too.
    for (const p of kept.whole()) add('pages', JSON.stringify(withFiles ? p : { ...p, memory: {} }, hide))
    close('pages')
    const now = settings.all()
    json('looks.json', now.looks.map(bare))
    json('settings.json', { ...Object.fromEntries(HARMLESS.map((k) => [k, now[k]])), theme: bare(now.theme) })
    put('read me.txt', strToU8(`Everything from ${BRAND.name}, written on ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}.\n\n${NOT_IN_IT}\n\nThis file is not locked. Whoever has it can read all of it, also a password that was typed into a chat.\n\nOf chats it holds what was said, not the thoughts, steps and output in between. Files that the AI made are only named.\n`), 6)
    let got = 0
    for (const w of wanted) {
      let data: Buffer | null = null
      if (withFiles && got < MOST.files) try { data = files.data(w.id) } catch { /* it is no longer there */ }
      if (!data || bytes + data.length > MOST.all) { left++; continue }
      put(`files/${w.n}`, data, 0); got++
    }
    const sums = Object.fromEntries(Object.entries(out).flatMap(([name, x]) => (name === 'read me.txt' ? [] : [[name, sha((x as [Uint8Array, unknown])[0])]])))
    json('about.json', { form: FORM, version: 3, at: new Date().toISOString(), without: NOT_IN_IT, sums })
    const made = zipSync(out), part = `${to}.${randomUUID().slice(0, 8)}.part`
    // Whole or not at all: a file of before is only replaced by a finished one.
    try { writeFileSync(part, made, { flag: 'wx' }); renameSync(part, to) } catch (e) { rmSync(part, { force: true }); throw e }
    return { chats, files: got, left: withFiles ? left : 0, bytes: made.length, short }
  }

  read(path: string): FoundWhole {
    this.drop()
    if (!isAbsolute(path)) throw new Error('Choose a file.')
    const is = statSync(path)
    if (!is.isFile() || is.size > MOST.file) throw new Error('This file is too large.')
    const { zip, inside } = lookInto(readFileSync(path)), token = randomUUID(), fresh = this.#fresh(inside)
    // It may be large, so it doesn't lie in memory for ever.
    this.#held = { token, zip, inside, clock: setTimeout(() => this.drop(), MOST.waitMs).unref() }
    const parts = WHOLE_PARTS.map((part): FoundPart => (part === 'settings' ? { part, all: inside.settings ? 1 : 0, fresh: inside.settings ? 1 : 0 } : { part, all: inside[part].length, fresh: fresh[part].length })).filter((p) => p.all)
    return { token, at: inside.at, parts, facts: fresh.memory.map((f) => f.text), left: inside.left }
  }
  drop(token?: string): void { if (this.#held && (!token || token === this.#held.token)) { clearTimeout(this.#held.clock); this.#held = null } }

  /** What the bots do here, in the form of the file, and the id of each at the same place. */
  #jobs(): { jobs: Job[]; ids: string[] } {
    const all = this.#o.schedules.list(), ids = all.map((s) => s.id), botOf = new Map(this.#o.bots.list().map((b) => [b.id, b.name])), set = (schemas['schedules.add'] as unknown as z.ZodObject).shape
    const jobs = all.map((s): Job => {
      // Only what somebody sets up. What it did, and every yes that was given, stays here.
      const input = Object.fromEntries(Object.entries(JSON.parse(JSON.stringify(s, hide)) as typeof s).filter(([k]) => Object.hasOwn(set, k) && k !== 'botId' && k !== 'prompt')) as unknown as Job
      return moved({ ...input, ...(s.botId && botOf.has(s.botId) ? { bot: botOf.get(s.botId)! } : {}) }, (id) => (ids.includes(id) ? String(ids.indexOf(id)) : 'gone'))
    })
    return { jobs, ids }
  }

  /** What isn't here yet. Nothing that is here is changed by a file, also when it says something else under the same name. */
  #fresh(i: Inside): Pick<Inside, Exclude<WholePart, 'settings'>> {
    const { sessions, memory, prompts, bots, collections, kept, notes, settings } = this.#o, low = (t: string): string => t.trim().toLowerCase(), once = <T>(all: T[], had: Iterable<string>, key: (x: T) => string): T[] => { const seen = new Set(had); return all.filter((x) => { const k = key(x); if (seen.has(k)) return false; seen.add(k); return true }) }
    const here = sessions.list(), folders = new Set([...here.flatMap((s) => s.folder ?? []), ...memory.list().flatMap((f) => f.folder ?? [])].map(low))
    const mine = this.#jobs().jobs
    return {
      jobs: once(i.jobs, mine.map((j) => sameJob(j, mine)), (j) => sameJob(j, i.jobs)),
      chats: once(i.chats, here.flatMap((s) => [`own ${s.id}`, ...(s.brought ? [`${s.brought.from} ${s.brought.id}`] : [])]), (c) => `${c.from} ${c.id}`),
      // A folder of a file is only compared with those that are known here. It is never looked for on the disk, because even that can reach another computer.
      memory: once(i.memory.filter((f) => !f.folder || folders.has(low(f.folder))), memory.list().map((f) => low(f.text)), (f) => low(f.text)),
      prompts: once(i.prompts, prompts.list().map((p) => low(p.name)), (p) => low(p.name)), bots: once(i.bots, bots.list().map((b) => low(b.name)), (b) => low(b.name)),
      follow: once(i.follow, this.#o.follows.whole().map((f) => `${f.createdAt} ${hidden(f.title)}`), (f) => `${f.createdAt} ${f.title}`),
      collections: once(i.collections, collections.list().map((c) => low(c.name)), (c) => low(c.name)), pages: once(i.pages, kept.whole().map((p) => hidden(p.body)), (p) => p.body), notes: once(i.notes, notes.whole().map((n) => hidden(n.text)), (n) => n.text), looks: once(i.looks, settings.all().looks.map((l) => low(l.name)), (l) => low(l.name)),
    }
  }

  async take(token: string, parts: WholePart[]): Promise<{ taken: Partial<Record<WholePart, number>>; left: number }> {
    const held = this.#held
    if (held?.token !== token) throw new Error('This file has to be read again.')
    this.drop()
    const { zip, inside } = held, { log, sessions, files, memory, prompts, bots, collections, kept, notes, settings } = this.#o, fresh = this.#fresh(inside), taken: Partial<Record<WholePart, number>> = {}
    let left = 0
    // One that doesn't fit, such as the prompt after the last free place, doesn't hold up the others.
    const each = async <P extends Exclude<WholePart, 'settings'>>(part: P, work: (x: Inside[P][number]) => unknown): Promise<void> => {
      if (!parts.includes(part)) return
      let n = 0
      for (const x of fresh[part] as unknown as Inside[P][number][]) { try { await work(x); n++ } catch { left++ } await pause() }
      taken[part as WholePart] = n
    }
    const bring = async (key: string, f: { n: number; name: string }): Promise<ChatFile | null> => {
      try { const data = zip.get(`files/${f.n}`); if (!data || data.length > FILE_LIMITS.bytes || (inside.sums && sha(data) !== inside.sums[`files/${f.n}`])) throw new Error('It is not in the file.'); return await files.add(key, f.name, data, undefined, 'here', 'user') } catch { left++; return null }
    }
    await each('prompts', (p) => prompts.save(p))
    // As with a single file of a bot: only its words count. It is off, may nothing, and the user reads it before it is turned on.
    // What it may read comes along, and like everything it does it counts only once the user turns it on.
    await each('bots', (b) => bots.bring(b, b.reads))
    // Where each job of the file is here, so that one that follows another finds it.
    const ids = new Map<number, string>(), here = this.#jobs(), there = new Map(here.jobs.map((j, n) => [sameJob(j, here.jobs), here.ids[n]!]))
    for (const [n, j] of inside.jobs.entries()) { const id = there.get(sameJob(j, inside.jobs)); if (id) ids.set(n, id) }
    // The one that is followed comes first.
    const later = (j: Job, seen = new Set<Job>()): number => { seen.add(j); return Math.max(0, ...beginnings(j).map((b) => { const t = b.kind === 'after' ? inside.jobs[Number(b.id)] : undefined; return t && !seen.has(t) ? later(t, seen) + 1 : 0 })) }
    fresh.jobs.sort((a, b) => later(a) - later(b))
    await each('jobs', (j) => {
      const { bot: by, ...input } = moved(j, (id) => ids.get(Number(id)) ?? 'gone'), owner = by ? bots.list().find((b) => b.name.toLowerCase() === by.toLowerCase()) : undefined
      ids.set(inside.jobs.indexOf(j), this.#o.schedules.bring({ ...input, ...(owner ? { botId: owner.id } : {}) }).id)
    })
    await each('memory', (f) => {
      const owner = f.bot ? bots.list().slice(1).find((b) => b.name.toLowerCase() === f.bot!.toLowerCase()) : null
      if (f.bot && !owner) throw new Error('This bot is not here.')
      memory.write({ text: f.text, folder: f.folder, away: false, ...(owner ? { bot: owner.id } : {}) })
    })
    await each('collections', async (c) => {
      const { id } = collections.save({ name: c.name, words: c.words }), ids: string[] = []
      for (const f of c.files) { const got = await bring(keyOf(id), f); if (got) ids.push(got.id) }
      files.mark(ids, 'sent'); collections.changed()
    })
    await each('pages', (p) => kept.bring(p.name, p.body, p.memory))
    await each('notes', (n) => notes.bring(n))
    await each('looks', (l) => settings.set({ looks: [...settings.all().looks, l] }))
    if (parts.includes('settings') && inside.settings) { try { settings.set(inside.settings); taken.settings = 1 } catch { left++ } }
    if (parts.includes('chats')) {
      const set = await this.#o.fresh()
      await each('chats', async (c) => {
        const place = c.collection ? collections.list().find((x) => x.name.toLowerCase() === c.collection!.toLowerCase())?.id : undefined, events = eventsOf(c as Brought, c.from, set), id = events[0]![0], ids: string[] = []
        // Each message became its events in the same order.
        const users = events.flatMap(([, e]) => (e.type === 'message.user' ? [e] : []))
        for (const [i, m] of c.messages.filter((x) => x.role === 'user').entries()) {
          const got: ChatFile[] = [], gone: string[] = []
          for (const f of m.files ?? []) { const now = await bring(id, f); if (now) { got.push(now); ids.push(now.id) } else gone.push(`[File: ${f.name}]`) }
          if (got.length) users[i]!.files = got
          if (gone.length) users[i]!.text = [users[i]!.text, ...gone].filter(Boolean).join('\n')
        }
        const mark: Extract<EventBody, { type: 'session.marked' }> = { type: 'session.marked', ...(c.pinned ? { pinned: true } : {}), ...(c.archived ? { archived: true } : {}), ...(c.labels ? { labels: c.labels } : {}), ...(place ? { collection: place } : {}) }
        const last = events.at(-1)![2]
        sessions.learn(log.appendAll([...events, ...(Object.keys(mark).length > 1 ? [[id, mark, last] as (typeof events)[number]] : [])]))
        files.mark(ids, 'sent')
      })
      this.#o.onChats()
    }
    // One whose bot did not come along gets one of its own.
    if (taken.jobs) this.#o.schedules.adopt()
    // Last, when the bots and the chats they belong to are here. A file, a note or a page on this computer that somebody's file names is not opened: only what is written in it, and the chats and their files that came with it.
    await each('follow', ({ bot: by, sources, ...f }) => {
      const owner = by ? bots.list().find((b) => b.name.toLowerCase() === by.toLowerCase()) : bots.first
      if (!owner) throw new Error('This bot is not here.')
      const chats = sessions.list(), filed = new Map(chats.flatMap((c) => sessions.messages(c.id).flatMap((m) => (m.files ?? []).map((x) => [x.name, x.id] as const))))
      const here = sources.flatMap((s) => {
        if (s.kind === 'words' || s.kind === 'event' || s.kind === 'mail') return [s]
        if (s.kind === 'chat') { const c = chats.find((x) => x.id === s.ref || x.brought?.id === s.ref); return c ? [{ ...s, ref: c.id }] : [] }
        const id = s.kind === 'file' && s.ref.startsWith('chat:') ? filed.get(s.title) : undefined
        return id ? [{ ...s, ref: `chat:${id}` }] : []
      })
      if (!this.#o.follows.bring({ ...f, sources: here } as Parameters<Follows['bring']>[0], owner.id)) throw new Error('There is no room for it.')
    })
    return { taken, left }
  }
  close(): void { this.drop() }
}

/** Reads all the words of such a file and none of its files. What doesn't have the right form is left out one by one, and a name that doesn't belong there ends it. */
export function lookInto(data: Buffer): { zip: Zip; inside: Inside } {
  const no = (): Error => new Error(`This is no file with everything from ${BRAND.name}.`)
  let zip: Zip
  try { zip = new Zip(data, true) } catch { throw no() }
  const names = zip.names(), read = new Map<string, Buffer | null>(), words = (name: string): Buffer | null => { if (!read.has(name)) read.set(name, zip.get(name)); return read.get(name)! }, parsed = (name: string): unknown => { const b = words(name); if (!b) return null; if (b.length > MOST.one) throw new Error('This file holds more than it should.'); try { return JSON.parse(b.toString('utf8')) } catch { return null } }
  const about = names.includes('about.json') ? z.object({ form: z.literal(FORM), version: z.number(), at, sums: z.record(z.string(), z.string()).optional() }).safeParse(parsed('about.json')) : null
  if (!about?.success) throw no()
  // The first had no sums. Since the third the pages lie in several parts, like chats and notes.
  if (![1, 2, 3].includes(about.data.version)) throw new Error(`A newer ${BRAND.name} wrote this file. Update the app first.`)
  if (names.some((n) => !NAME.test(n)) || zip.links().length) throw new Error('Something in this file doesn’t belong there, so nothing of it was read.')
  // Files that came along are compared when they are taken, so that they aren't all read now.
  const sums = about.data.sums ?? null, inside = names.filter((n) => n !== 'about.json' && n !== 'read me.txt')
  if (about.data.version > 1 && (!sums || Object.keys(sums).length !== inside.length || inside.some((n) => !Object.hasOwn(sums, n) || (!n.startsWith('files/') && sha(words(n)!) !== sums[n])))) throw new Error(DAMAGED)
  let left = 0
  const all = <T>(name: string, form: z.ZodType<T>, most: number): T[] => {
    const list = parsed(name), rows = Array.isArray(list) ? list as unknown[] : []
    if (list !== null && !Array.isArray(list)) left++
    left += Math.max(0, rows.length - most)
    return rows.slice(0, most).flatMap((x) => { const r = form.safeParse(x); if (r.success) return [r.data]; left++; return [] })
  }
  const chats = names.filter((n) => n.startsWith('chats/')).sort().flatMap((n) => all(n, chat, MOST.chats)), was = parsed('settings.json')
  const picked = was && typeof was === 'object' && !Array.isArray(was) ? Object.fromEntries(HARMLESS.flatMap((k) => (Object.hasOwn(was, k) ? [[k, (was as Record<string, unknown>)[k]]] : []))) as Partial<Settings> : null
  const settings = picked && Object.keys(picked).length ? { ...picked, ...(picked.theme ? { theme: bare(themeOf(picked.theme)) } : {}) } : null
  return { zip, inside: {
    at: about.data.at, chats: chats.slice(0, MOST.chats), memory: all('memory.json', fact, 5_000), prompts: all('prompts.json', prompt, PROMPT_LIMITS.most), bots: all('bots.json', bot, BOT_LIMITS.bots), follow: all('follow.json', followed, BOT_LIMITS.bots * FOLLOW_LIMITS.bot), jobs: all('jobs.json', job, SCHEDULE_LIMITS.schedules), collections: all('collections.json', collection, COLLECTION_LIMITS.most), pages: names.filter((n) => n === 'pages.json' || n.startsWith('pages/')).sort().flatMap((n) => all(n, page, KEPT_LIMITS.most)).slice(0, KEPT_LIMITS.most),
    notes: names.filter((n) => n.startsWith('notes/')).sort().flatMap((n) => all(n, note, NOTE_LIMITS.most)).slice(0, NOTE_LIMITS.most),
    looks: looksOf(parsed('looks.json')).map(bare).map((l) => ({ ...l, name: l.name.slice(0, LOOK_LIMITS.name) })), settings, left, sums,
  } }
}
