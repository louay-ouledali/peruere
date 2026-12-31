import { createHash, randomUUID } from 'node:crypto'
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { SERVICE_TOOL_NAMES } from '../connect/services.ts'
import { BOT_LIMITS, BOT_TOOLS, BRAND, FIRST_BOT, MOST_SERVICES, type Bot, type BotInput, type BotTool, type Schedule } from '@app/shared'
import { headOf } from '../agent/skills.ts'
import { plain } from '../team/card.ts'
import { EXAMPLES } from './examples.ts'
import { fromFile, toFile, type Brought } from './file.ts'

type Kept = Omit<Bot, 'mark'>
interface State { /** What the user wrote for the first one. */ first: { character: string; speed: number | null; voiceId?: string | null; reads?: string[]; screen?: Kept['screen']; never?: string[] }; all: Kept[] }
interface BotsOptions { /** The character the app gives the first one, as the settings say. */ usual: () => string; read: () => unknown; write: (s: State) => void; onChange: (all: Bot[]) => void }

/** Which part of the app a tool belongs to. What isn't named here every bot has. */
const PART: Record<string, BotTool> = { start_work: 'work', change_chat: 'chats', start_chat: 'chats', old_chats: 'chats', look_back: 'chats', my_day: 'day', my_notes: 'notes', look_in_mine: 'chats', kept_apps: 'chats', kept_write: 'chats', connect_service: 'services', ...Object.fromEntries(SERVICE_TOOL_NAMES.map((n) => [n, 'services' as const])) }
export const mayUse = (bot: Pick<Bot, 'tools'>, tool: string): boolean => { const part = Object.hasOwn(PART, tool) ? PART[tool] : undefined; return !part || bot.tools.includes(part) }

/** Text as somebody wrote it, without signs that can't be seen and without the marks chat templates use. */
function clean(text: string): string {
  const t = text.replace(/\r\n?/g, '\n').replace(/(?![\n\t])[\p{Cc}\p{Cf}\p{Co}]/gu, '').replace(/<\/?\|[^\n<>]{0,60}\|?>|<\/?(?:s|start_of_turn|end_of_turn|im_start|im_end|system|think)>|\[\/?INST\]/gi, ' ').trim()
  if (t.length > BOT_LIMITS.letters || t.split(/\s+/).filter(Boolean).length > BOT_LIMITS.words) throw new Error(`This character is too long. ${BOT_LIMITS.words} words are the most, because it is read before every answer.`)
  return t
}
/** Whether it is quiet at this moment. Times over midnight count too. */
export function isQuiet(q: Bot['quiet'], at: Date): boolean {
  if (!q || q.from === q.to) return false
  const now = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`
  return q.from < q.to ? now >= q.from && now < q.to : now >= q.from || now < q.to
}

/** The first one is always there and always on. All others are what the user made of them. */
export class Bots {
  #o: BotsOptions
  #s: State
  constructor(o: BotsOptions) {
    this.#o = o
    this.#s = structuredClone((o.read() as State | null) ?? { first: { character: '', speed: null }, all: EXAMPLES.map((b) => ({ ...b, id: randomUUID(), on: false })) })
    if (!o.read()) o.write(this.#s)
  }
  #shown(b: Kept): Bot { return { ...structuredClone(b), reads: [...b.reads ?? []], mark: createHash('sha256').update(JSON.stringify([b.name, b.line, b.character])).digest('hex').slice(0, 32) } }
  get first(): Bot {
    const { character, speed, voiceId, reads = [], screen, never } = this.#s.first
    return this.#shown({ ...(screen ? { screen } : {}), ...(never?.length ? { never } : {}), ...(voiceId !== undefined ? { voiceId } : {}), reads, id: FIRST_BOT, name: BRAND.name, line: 'The assistant of this app', character: character || this.#o.usual().trim(), modelId: null, effort: null, speed, tools: [...BOT_TOOLS], memory: 'shared', permission: 'free-in-folder', quiet: null, on: true, ...(character ? { own: true as const } : {}) })
  }
  list(): Bot[] { return [this.first, ...this.#s.all.map((b) => this.#shown(b))] }
  has(id: string): boolean { return id === FIRST_BOT || this.#s.all.some((b) => b.id === id) }
  /** One that is gone leaves its chats to the first one. */
  of(id: string | undefined): Bot { const b = id && this.#s.all.find((x) => x.id === id); return b ? this.#shown(b) : this.first }
  /** The user wrote a character of their own for the first one. */
  get ownWords(): boolean { return !!this.#s.first.character }

  #find(id: string): Kept { const b = this.#s.all.find((x) => x.id === id); if (!b) throw new Error('This bot is no longer there.'); return b }
  #save(): void { this.#o.write(this.#s); this.#o.onChange(this.list()) }
  #free(name: string): string { const had = new Set(this.list().map((b) => b.name.toLowerCase())); if (!had.has(name.toLowerCase())) return name; for (let n = 2; ; n++) { const next = `${name.slice(0, BOT_LIMITS.name - 4)} ${n}`; if (!had.has(next.toLowerCase())) return next } }
  /** With what is wrong said in words. */
  #right<T extends Partial<BotInput>>(b: T, id: string | null): T {
    const out = { ...b }
    if (b.name !== undefined) {
      out.name = plain(b.name, BOT_LIMITS.name)
      if (!/\p{L}/u.test(out.name)) throw new Error('Give it a name with letters.')
      if (this.list().some((x) => x.id !== id && x.name.toLowerCase() === out.name!.toLowerCase())) throw new Error(`There is already one called ${out.name}. Two with one name could not be told apart in a talk.`)
    }
    if (b.line !== undefined) out.line = plain(b.line, BOT_LIMITS.line)
    if (b.character !== undefined) out.character = clean(b.character)
    if (b.tools) out.tools = BOT_TOOLS.filter((t) => b.tools!.includes(t))
    if (b.never) out.never = [...new Set(b.never.map((x) => plain(x, 80).trim()).filter(Boolean))].slice(0, 100)
    if (b.reads) out.reads = [...new Set(b.reads)].filter((x) => /^[\w.-]{1,60}$/.test(x)).slice(0, MOST_SERVICES)
    return out
  }
  #room(): void { if (this.#s.all.length >= BOT_LIMITS.bots) throw new Error(`${BOT_LIMITS.bots} bots are the most. Delete one first.`) }

  add(input: BotInput, more: { on: boolean; loaded?: true } = { on: true }): Bot { this.#room(); const b: Kept = { ...this.#right(input, null), id: randomUUID(), ...more }; if (!b.screen) delete b.screen; this.#s.all.push(b); this.#save(); return this.#shown(b) }
  /** Somebody for a job of its own. It may do what the job needs: the job itself says what that is, and stays the limit. */
  /** `does`: what a ready one says about itself. Otherwise the first sentence of its task is its line. */
  hire(title: string, line: string, does?: string): Bot | null {
    if (this.#s.all.length >= BOT_LIMITS.bots) return null
    const name = plain(title, BOT_LIMITS.name).trim(), about = plain((does ?? line).split(/(?<=[.!?])\s|\n/)[0] ?? '', BOT_LIMITS.line).trim().replace(/[.]$/, '')
    return this.add({ name: this.#free(/\p{L}/u.test(name) ? name : 'Bot'), line: about, character: '', modelId: null, effort: null, speed: null, tools: [...BOT_TOOLS], memory: 'shared', permission: 'free-in-folder', quiet: null, reads: [] })
  }
  change(id: string, change: Partial<BotInput>): Bot {
    if (id === FIRST_BOT) {
      if (Object.keys(change).some((k) => k !== 'character' && k !== 'speed' && k !== 'voiceId' && k !== 'reads' && k !== 'screen' && k !== 'never')) throw new Error(`${BRAND.name} keeps its name and can do what you allow it in each chat. Only its character and its voice can be changed here.`)
      if (change.character !== undefined) { const c = clean(change.character); this.#s.first.character = c === this.#o.usual().trim() ? '' : c }
      if (change.speed !== undefined) this.#s.first.speed = change.speed
      if (change.voiceId !== undefined) this.#s.first.voiceId = change.voiceId
      if (change.screen !== undefined) this.#s.first.screen = change.screen
      if (change.never) this.#s.first.never = this.#right({ never: change.never }, id).never!
      if (change.reads) this.#s.first.reads = this.#right({ reads: change.reads }, id).reads!
      this.#save()
      return this.first
    }
    const b = this.#find(id)
    Object.assign(b, this.#right(change, id))
    if (!b.screen) delete b.screen
    this.#save()
    return this.#shown(b)
  }
  copy(id: string): Bot { const { id: _, on: _o, mark: _m, screen: _s, loaded, ...b } = id === FIRST_BOT ? this.first : this.#shown(this.#find(id)); return this.add({ ...b, name: this.#free(b.name) }, { on: false, ...(loaded ? { loaded } : {}) }) }
  turn(id: string, on: boolean, mark: string): Bot {
    if (id === FIRST_BOT) throw new Error(`${BRAND.name} is always there.`)
    const b = this.#find(id)
    if (on && this.#shown(b).mark !== mark) throw new Error('Its text has just changed. Read it again first.')
    b.on = on
    if (on) delete b.loaded
    this.#save()
    return this.#shown(b)
  }
  remove(id: string): void { if (id === FIRST_BOT) throw new Error(`${BRAND.name} is always there.`); const b = this.#find(id); this.#s.all = this.#s.all.filter((x) => x !== b); this.#save() }

  /** `assistants` are those of this bot, when the user wants them in the file. */
  save(id: string, file: string, assistants: Schedule[] = []): void { const b = id === FIRST_BOT ? this.first : this.#shown(this.#find(id)); writeFileSync(file, `---\nname: ${b.name}\ndescription: ${b.line}\n---\n\n${b.character}\n${toFile(assistants)}`, 'utf8') }
  /** Nothing of a file but its words counts. Whoever made it doesn't decide what it may do here. */
  load(file: string): Bot { return this.loadWith(file).bot }
  loadWith(file: string): { bot: Bot; assistants: Brought[] } {
    const is = statSync(file)
    if (!is.isFile() || is.size > 300_000) throw new Error('This file is too large for a bot.')
    const whole = readFileSync(file, 'utf8'), { name, about } = headOf(whole), called = plain(name, BOT_LIMITS.name)
    if (!called) throw new Error('This is no file of a bot. It needs a name in its first lines.')
    const { rest: text, all } = fromFile(whole)
    return { bot: this.bring({ name: called, line: about, character: text.replace(/^\ufeff?---\r?\n[\s\S]*?\r?\n---[^\n]*\n?/, '') }), assistants: all }
  }
  /** One whose words come from a file. It is off, has no tools and may only look. */
  bring({ name, line, character }: Pick<BotInput, 'name' | 'line' | 'character'>, reads: string[] = []): Bot { return this.add({ name: this.#free(name), line, character, modelId: null, effort: null, speed: null, tools: [], memory: 'own', permission: 'read-only', quiet: null, reads }, { on: false, loaded: true }) }
}
