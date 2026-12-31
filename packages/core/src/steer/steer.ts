import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { type Clash, ACCENTS, ARTS, BRAND, GROUNDS, LETTERS, STEERABLE, WORDS, type BotInput, type QuietTime, type Settings, type SteerChange, type Steered, type SteerKey, type SteerShown, type TalkSettings, type TalkStatus } from '@app/shared'
import { OPEN_BY_NAME } from '../app/guide.ts'

interface SteerOptions {
  db: DatabaseSync
  onChange: (one: Steered) => void
  settings: () => Settings
  /** As the user sets them, so everything that follows from a setting happens. */
  set: (change: Partial<Settings>) => void
  talk: () => TalkStatus | null
  setTalk: (change: Partial<TalkSettings>) => void
  quiet: () => QuietTime
  setQuiet: (until: string | null) => Promise<unknown>
  models: () => { id: string; name: string }[]
  /** What is set and does nothing at the moment. */
  clashes: () => Clash[]
  /** The bot of a chat. */
  bot: (sessionId: string) => { id: string; quiet: BotInput['quiet'] }
  setBotQuiet: (botId: string, quiet: BotInput['quiet']) => void
  /** A chat as `change_chat` changes it. */
  chat: (sessionId: string) => ChatKept
  setChat: (sessionId: string, change: Partial<ChatKept>) => void | Promise<unknown>
  /** What the user can change about a bot, in one word. null: it is gone. */
  botSign: (botId: string) => string | null
  /** Takes back a bot that was set up, with what it does by itself. */
  removeBot: (botId: string) => void
  now?: () => Date
}
/** Which clashes a change can run into. */
const HITS: Record<string, readonly Clash['setting'][]> = { tries: ['tries', 'learns'], learns: ['learns'], checks: ['checks'], cloud_auto: ['autoCloud'], model: ['smallModelId'], unload_minutes: ['unloadAfterMinutes'] }
export interface ChatKept { title: string; modelId: string | null; effort: string; contextTokens: number; web: boolean }
/** Keys of what `change_chat` changes. `change_app` can't reach them. */
export const CHAT_KEYS = { title: ['chat.title', 'Name of this chat'], modelId: ['chat.model', 'Model of this chat'], effort: ['chat.thinking', 'Thinking in this chat'], contextTokens: ['chat.memory', 'Memory of this chat'], web: ['chat.web', 'Searching the web in this chat'] } as const
export const ALREADY = 'All of this is set like that already.'
const WAKE_ALIASES = /^(?:voice|talk)?(?:byname|wakeword|wakephrase|openitbyitsname)$/
const normalKey = (key: string): string => key.toLowerCase().replace(/[\s._-]+/g, '')
/** Paths for settings that change_app cannot write. Match common spellings of the key. */
const USER_SETTINGS: [keys: RegExp, where: string][] = [
  [/^(?:voice|talk)phrase$/, 'Settings, Voice, What you say'],
  [/^(?:voice|talk)?(?:microphone|mic)(?:device|deviceid)?$/, 'Settings, Voice, Microphone'],
  [/^(?:permissions?|toolpermissions?|asks|workpermissions?)$/, 'Settings, Permissions, New work'],
  [/^(?:alwaysallowed|allowedcommands)$/, 'Settings, Permissions, Always allowed'],
  [/^(?:abilities|allowedtools)$/, 'Settings, Permissions, What it can use'],
  [/^(?:accounts?|accountpermissions?)$/, 'Settings, Permissions, Your accounts'],
  [/^(?:(?:cloud|provider|model)?apikeys?|keys?|cloudkeys?)$/, 'Connectors, Cloud models, Another one'],
  [/^(?:phones?|phoneaccess|letphonesin)$/, 'Phone, Let phones in'],
  [/^(?:pairphone|phonepairing|addphone)$/, 'Phone, Add a phone'],
  [/^(?:budget|monthlybudget(?:usd)?|monthlylimit|spendinglimit)$/, 'Connectors, Cloud models, Limit'],
  [/^(?:autolimit(?:usd)?|limitforeachchat)$/, 'Connectors, Cloud models, Limit for each chat'],
]
function notThere(key: string): string {
  const normal = normalKey(key)
  const where = USER_SETTINGS.find(([keys]) => keys.test(normal))?.[1]
  if (where) return `Only the user can change this: ${where}.`
  return `The app has no setting "${key}" that you may change. Permissions, keys, accounts, budgets, phones, folders and deleting are for the user alone.`
}
/** One change that was checked and may be made. */
export interface Agreed { changes: (SteerShown & { value: unknown; before: unknown })[] }

/** What can be chosen, and how each is read and written. Values are kept as they are, shown in words. */
interface How {
  values?: () => [unknown, string][]
  /** For numbers. */
  range?: [number, number]
  read: (sessionId: string) => unknown
  write: (value: unknown, sessionId: string) => void | Promise<unknown>
}
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)
const named = (all: Record<string, { name: string } | unknown>): [unknown, string][] => Object.entries(all).map(([id, v]) => [id, (v as { name?: string }).name ?? id])

export class Steer {
  #o: SteerOptions

  constructor(o: SteerOptions) {
    this.#o = o
    o.db.exec('CREATE TABLE IF NOT EXISTS steered (id TEXT PRIMARY KEY, session TEXT NOT NULL, value TEXT NOT NULL) STRICT')
  }
  #now(): Date { return this.#o.now?.() ?? new Date() }

  #needWakeParts(): void {
    const status = this.#o.talk(), missing: string[] = []
    if (status?.voice.state !== 'ready') missing.push('the voice')
    if (status?.name.state !== 'ready') missing.push('the part that hears its name')
    if (missing.length) throw new Error(`Download ${missing.join(' and ')} first. Go to ${OPEN_BY_NAME}.`)
  }

  #how(key: string): How {
    const o = this.#o, s = (): Settings => o.settings()
    const flag = <K extends keyof Settings>(k: K): How => ({ read: () => s()[k], write: (v) => o.set({ [k]: v } as Partial<Settings>) })
    const choice = <K extends keyof Settings>(k: K, values: [unknown, string][]): How => ({ ...flag(k), values: () => values })
    const theme = <K extends keyof Settings['theme']>(k: K, values?: [unknown, string][]): How => ({ ...(values ? { values: () => values } : {}), read: () => s().theme[k], write: (v) => o.set({ theme: { ...s().theme, [k]: v } }) })
    const talk = <K extends keyof TalkSettings>(k: K, range?: [number, number]): How => ({
      ...(range ? { range } : {}),
      read: () => { const t = o.talk(); if (!t) throw new Error('Talking is not set up on this computer.'); return t.settings[k] },
      write: (v) => o.setTalk({ [k]: v } as Partial<TalkSettings>),
    })
    switch (key) {
      case 'theme.accent': return theme('accent', named(ACCENTS))
      case 'theme.ground': return theme('ground', named(GROUNDS))
      case 'theme.day': return theme('day', [[null, 'the same'], ...named(GROUNDS)])
      case 'theme.drawing': return { values: () => named(ARTS).filter(([id]) => id !== 'picture'), read: () => s().theme.wall.art, write: (v) => o.set({ theme: { ...s().theme, wall: { ...s().theme.wall, art: v as Settings['theme']['wall']['art'] } } }) }
      case 'theme.words': return theme('words', named(WORDS))
      case 'theme.letters': return theme('letters', named(LETTERS))
      case 'theme.fades': return theme('fades')
      case 'theme.everywhere': return theme('everywhere')
      case 'character': return choice('character', [['adviser', 'adviser'], ['plain', 'plain']])
      case 'language': return choice('language', [['en', 'English'], ['de', 'German'], ['fr', 'French']])
      case 'voice.speed': return talk('speed', [0.7, 1.4])
      case 'voice.cut_in': return talk('cutIn')
      case 'voice.quick': return talk('quick')
      case 'voice.by_name': return {
        ...talk('byName'),
        write: (v) => {
          if (v === true) this.#needWakeParts()
          o.setTalk({ byName: v as boolean })
        },
      }
      // What is left of it, in minutes.
      case 'quiet_time': return { range: [0, 7 * 24 * 60], read: () => { const u = o.quiet().until; return u ? Math.max(1, Math.round((Date.parse(u) - this.#now().getTime()) / 60_000)) : 0 }, write: (v) => o.setQuiet(v ? new Date(this.#now().getTime() + (v as number) * 60_000).toISOString() : null) }
      case 'quiet_hours': return { read: (id) => { const q = o.bot(id).quiet; return q ? `${q.from}-${q.to}` : 'off' }, write: (v, id) => { const [from, to] = String(v).split('-'); o.setBotQuiet(o.bot(id).id, v === 'off' ? null : { from: from!, to: to! }) } }
      case 'model': return choice('mainModelId', o.models().map((m) => [m.id, m.name]))
      case 'web': return flag('web')
      case 'memory': return choice('remembers', [['self', 'on'], ['ask', 'asks first'], ['off', 'off']])
      case 'memory_elsewhere': return flag('remembersElsewhere')
      case 'learns': return flag('learns')
      case 'tries': return flag('tries')
      case 'checks': return flag('checks')
      case 'stays_open': return flag('stayOpen')
      case 'screen_on': return choice('screenOn', [['plugged', 'when plugged in'], ['always', 'always'], ['never', 'never']])
      case 'unload_minutes': return { ...flag('unloadAfterMinutes'), range: [0, 1_440] }
      case 'patience': return choice('patience', [['fast', 'fast'], ['balanced', 'balanced'], ['patient', 'patient']])
      case 'overload': return flag('overload')
      case 'cloud_auto': return choice('autoCloud', [['never', 'never'], ['ask', 'asks first'], ['own', 'by itself']])
      default: {
        const field = (Object.keys(CHAT_KEYS) as (keyof ChatKept)[]).find((f) => CHAT_KEYS[f][0] === key)
        if (!field) throw new Error(notThere(key))
        return { read: (id) => o.chat(id)[field], write: (v, id) => o.setChat(id, { [field]: v } as Partial<ChatKept>) }
      }
    }
  }
  #words(how: How, value: unknown): string {
    if (typeof value === 'boolean') return value ? 'on' : 'off'
    return how.values?.().find(([v]) => same(v, value))?.[1] ?? String(value)
  }
  /** The value as the app keeps it, out of what the model wrote. */
  #read(k: SteerKey, how: How, said: string | number | boolean): unknown {
    const text = String(said).trim(), low = text.toLowerCase()
    if (how.values) {
      const all = how.values(), hit = all.find(([v, words]) => String(v).toLowerCase() === low || words.toLowerCase() === low)
      if (hit) return hit[0]
      if (k.key === 'theme.accent' && /^#[0-9a-f]{6}$/i.test(text)) return text
      throw new Error(`${k.key} can be: ${all.slice(0, 60).map(([, words]) => words).join(', ')}.`)
    }
    if (k.kind === 'switch') {
      if (['true', 'on', 'yes'].includes(low)) return true
      if (['false', 'off', 'no'].includes(low)) return false
      throw new Error(`${k.key} is on or off.`)
    }
    if (k.kind === 'number') {
      const n = low === 'off' ? 0 : Number(text), [min, max] = how.range ?? [0, Number.MAX_SAFE_INTEGER]
      if (!text || !Number.isFinite(n) || n < min || n > max) throw new Error(`${k.key} is a number from ${min} to ${max}.`)
      return n
    }
    if (low !== 'off' && !/^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/.test(text)) throw new Error(`${k.key} is written like 22:00-07:00, or off.`)
    return low === 'off' ? 'off' : text
  }

  /** Looks at what the model wants. `ask`: the user has to agree to it. */
  check(sessionId: string, wanted: SteerChange[]): { agreed: Agreed; ask: boolean } {
    let ask = false
    const changes = wanted.map((w) => {
      const normal = normalKey(w.key)
      const key = normal === normalKey(`hey_${BRAND.id}`) || WAKE_ALIASES.test(normal) ? 'voice.by_name' : w.key
      const k = STEERABLE.find((x) => x.key === key)
      if (!k) throw new Error(notThere(w.key))
      const how = this.#how(k.key), value = this.#read(k, how, w.value)
      if (k.key === 'voice.by_name' && value === true) this.#needWakeParts()
      const before = how.read(sessionId)
      if (k.risk === 'ask' && !same(value, before)) ask = true
      return { key: k.key, name: k.name, was: this.#words(how, before), now: this.#words(how, value), value, before }
    }).filter((c) => !same(c.value, c.before))
    if (!changes.length) throw new Error(ALREADY)
    return { agreed: { changes }, ask }
  }
  async apply(sessionId: string, callId: string, agreed: Agreed): Promise<string> {
    if (agreed.changes.some((c) => c.key === 'voice.by_name' && c.value === true)) this.#needWakeParts()
    const done: string[] = []
    for (const c of agreed.changes) {
      // The yes can come much later, and the user may have set it otherwise meanwhile. What stood there last is what comes back.
      const how = this.#how(c.key), before = how.read(sessionId), was = this.#words(how, before)
      await how.write(c.value, sessionId)
      if (!same(before, c.value)) this.note(sessionId, callId, { key: c.key, name: c.name, was, now: c.now }, { before, value: c.value })
      done.push(`${c.name}: ${was} is now ${c.now}`)
    }
    // What was just set may do nothing at the moment. The same sentence as in the settings.
    const held = this.#o.clashes().filter((x) => agreed.changes.some((c) => HITS[c.key]?.includes(x.setting))).map((x) => x.says)
    return `Changed: ${done.join('. ')}. The user can take it back under the answer.${held.length ? ` Tell the user: ${held.join(' ')}` : ''}`
  }
  note(sessionId: string, callId: string, shown: Pick<Steered, 'key' | 'name' | 'was' | 'now'>, given: { before: unknown; value: unknown }): Steered {
    // What it looks like right after, so that a later change by the user is seen.
    const raw = { ...given, ...(shown.key === 'bot' ? { left: this.#o.botSign(String(given.value)) } : shown.key === 'quiet_time' ? { left: this.#o.quiet().until } : {}) }
    const one: Steered = { id: randomUUID(), at: this.#now().toISOString(), sessionId, callId, ...shown }
    this.#o.db.prepare('INSERT INTO steered VALUES (?, ?, ?)').run(one.id, sessionId, JSON.stringify({ ...one, raw }))
    this.#o.onChange(one)
    return one
  }
  #all(where = '', ...values: string[]): (Steered & { raw: { before: unknown; value: unknown } })[] { return (this.#o.db.prepare(`SELECT value FROM steered ${where} ORDER BY rowid DESC`).all(...values) as { value: string }[]).map((r) => JSON.parse(r.value) as Steered & { raw: { before: unknown; value: unknown } }) }
  forget(sessionId: string): void { this.#o.db.prepare('DELETE FROM steered WHERE session = ?').run(sessionId) }
  list(sessionId?: string): Steered[] { return (sessionId ? this.#all('WHERE session = ?', sessionId) : this.#all()).map(({ raw, ...x }) => x) }
  async back(id: string): Promise<Steered> {
    const [found] = this.#all('WHERE id = ?', id)
    if (!found) throw new Error('This change is not noted any more.')
    if (found.back) throw new Error('This was taken back already.')
    const changed = 'It was changed again since, so it stays as it is now.', left = (found.raw as { left?: string | null }).left
    if (found.key === 'bot') {
      const now = this.#o.botSign(String(found.raw.value))
      if (now !== null && left !== undefined && now !== left) throw new Error('You changed this bot since, so it stays. You can remove it under Bots.')
      this.#o.removeBot(String(found.raw.value))
    } else {
      const how = this.#how(found.key), now = how.read(found.sessionId)
      // Quiet time runs out by itself, so the end of it counts, not what is left.
      if (found.key === 'quiet_time' ? this.#o.quiet().until !== left : !same(now, found.raw.value)) throw new Error(changed)
      await how.write(found.raw.before, found.sessionId)
    }
    const { raw, ...one } = { ...found, back: true as const }
    this.#o.db.prepare('UPDATE steered SET value = ? WHERE id = ?').run(JSON.stringify({ ...one, raw }), id)
    this.#o.onChange(one)
    return one
  }

  /** The keys with what they stand at now, for the model. */
  describe(sessionId: string): string {
    const lines = STEERABLE.map((k) => {
      try {
        const how = this.#how(k.key), values = how.values?.().map(([, w]) => w)
        const can = values ? (values.length > 12 ? `one of ${values.slice(0, 12).join(', ')} and ${values.length - 12} more` : values.join(', ')) : k.kind === 'switch' ? 'on, off' : how.range ? `${how.range[0]} to ${how.range[1]}` : '22:00-07:00 or off'
        return `${k.key} (${k.name}): ${this.#words(how, how.read(sessionId))} [${can}]${k.risk === 'ask' ? ', the user is asked' : ''}`
      } catch { return null }
    })
    return `What change_app can change, with what it is now:\n${lines.filter(Boolean).join('\n')}\nEverything else only the user can change.`
  }
}
