import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { looksOf, THEME, themeOf, type PermissionLevel, type Roles, type Settings, type Speed } from '@app/shared'
import type { Measured } from './tuning/tuner.ts'

/** Linux calls this folder by a name in the language of the user, and writes down which one it is. */
export function downloads(home = homedir(), linux = process.platform === 'linux'): string {
  let named: string | undefined
  if (linux) try { named = /^XDG_DOWNLOAD_DIR="(.+)"\s*$/m.exec(readFileSync(join(process.env.XDG_CONFIG_HOME || join(home, '.config'), 'user-dirs.dirs'), 'utf8'))?.[1] } catch { /* the usual name then */ }
  // Without a folder of its own it names the home folder itself, and that is no place for what the app makes.
  const at = named?.replace(/^\$HOME(?=\/|$)/, () => home).replace(/\/+$/, '')
  return at && isAbsolute(at) && at !== home ? at : join(home, 'Downloads')
}
export function defaults(folder: string): Settings {
  return { level: null, patience: 'balanced', language: 'en', overload: false, modelsFolder: join(folder, 'models'), downloadsFolder: downloads(), mainModelId: null, smallModelId: null, engineId: null, engineUpdates: 'ask', tuning: {}, unloadAfterMinutes: 10, roles: { chat: null, work: null }, asks: { work: null }, remembers: 'self', remembersElsewhere: false, browserId: null, monthlyBudgetUsd: null, autoCloud: 'ask', autoLimitUsd: 1, autoModels: [], learns: true, tries: true, checks: true, web: true, character: 'adviser', stayOpen: false, beginWith: 'ask', thinkSeconds: 'usual', screenOn: 'plugged', theme: THEME, looks: [] }
}

const STRICT: PermissionLevel[] = ['read-only', 'ask-always', 'ask-risky', 'free-in-folder']
/** Before there were two kinds of session, `code` and `computer` had their own model and their own rights. The model for code counts, and of the rights the stricter ones, where nothing chosen asks before what is risky. */
export function rolesOf(kept: Partial<Record<'chat' | 'work' | 'code' | 'computer', string | null>> | null | undefined): Roles { return { chat: kept?.chat ?? null, work: kept?.work ?? kept?.code ?? kept?.computer ?? null } }
export function asksOf(kept: Partial<Record<'work' | 'code' | 'computer', PermissionLevel | null>> | null | undefined): Settings['asks'] { return { work: kept?.work ?? (kept?.code || kept?.computer ? STRICT.find((l) => l === (kept.code ?? 'ask-risky') || l === (kept.computer ?? 'ask-risky')) : null) ?? null } }

type Seen = { read?: number; write?: number }
/** By model, then by the way of guessing ahead it was measured with. The way learnt last stands last. */
type Speeds = Record<string, Record<string, Seen>>
/** What was kept before the way was noted: it counts as `unknown`. */
const byWay = (kept: Record<string, Seen | Record<string, Seen>>): Speeds =>
  Object.fromEntries(Object.entries(kept).map(([id, s]) => [id, 'read' in s || 'write' in s ? { unknown: s as Seen } : s as Record<string, Seen>]))

/** Settings, measured speeds and other small things, in the same file as the log. */
export class Preferences implements Measured {
  #db: DatabaseSync
  #value: Settings
  #speeds: Speeds

  constructor(db: DatabaseSync, folder: string) {
    this.#db = db
    db.exec('CREATE TABLE IF NOT EXISTS kept (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT')
    const first = defaults(folder), kept = this.#read('settings') as Partial<Settings> | null
    this.#value = { ...first, ...kept, roles: rolesOf(kept?.roles), asks: asksOf(kept?.asks), theme: themeOf(kept?.theme), looks: looksOf(kept?.looks) }
    this.#speeds = byWay((this.#read('speeds') as Record<string, Seen> | null) ?? {})
  }
  #read(key: string): unknown {
    const row = this.#db.prepare('SELECT value FROM kept WHERE key = ?').get(key) as { value: string } | undefined
    if (!row) return null
    try { return JSON.parse(row.value) } catch { return null }
  }
  #write(key: string, value: unknown): void {
    this.#db.prepare('INSERT INTO kept VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(value))
  }

  /** Reads or writes a small thing besides the settings. */
  keep<T>(key: string, value?: T): T | null {
    if (value === undefined) return this.#read(`better ${key}`) as T | null
    this.#write(`better ${key}`, value)
    return value
  }
  all(): Settings { return structuredClone(this.#value) }
  set(change: Partial<Settings>): Settings {
    // Another engine has other speeds.
    if (change.engineId !== undefined && change.engineId !== this.#value.engineId) { for (const id of Object.keys(this.#speeds)) if (!id.startsWith('@')) delete this.#speeds[id]; this.#write('speeds', this.#speeds) }
    if (change.tuning) {
      // A speed measured with other settings is no longer true.
      for (const id of new Set([...Object.keys(change.tuning), ...Object.keys(this.#value.tuning)])) {
        if (JSON.stringify(change.tuning[id]) !== JSON.stringify(this.#value.tuning[id])) delete this.#speeds[id]
      }
      this.#write('speeds', this.#speeds)
    }
    this.#value = { ...this.#value, ...change }
    this.#write('settings', this.#value)
    return this.all()
  }

  /** Measured this way, else what was measured before ways were noted. Without a way: the one learnt last. */
  get(modelId: string, _contextTokens?: number, guessing?: string): Speed | null {
    const ways = this.#speeds[modelId] ?? {}
    const s = guessing === undefined ? Object.values(ways).findLast((w) => w.read && w.write) : [ways[guessing], ways['unknown']].find((w) => w?.read && w.write)
    return s?.read && s.write ? { read: s.read, write: s.write, from: 'measured' } : null
  }
  /** Learns from real answers. Short ones say little, so they don't count. */
  learn(modelId: string, seen: { readTokens: number; readPerSecond: number; writtenTokens: number; writePerSecond: number }, guessing = 'unknown'): boolean {
    const ways = (this.#speeds[modelId] ??= {}), s = { ...ways[guessing] }
    const mix = (old: number | undefined, now: number): number => Math.round((old ? old * 0.6 + now * 0.4 : now) * 10) / 10
    let changed = false
    if (seen.readTokens >= 1_000 && seen.readPerSecond > 0) { s.read = mix(s.read, seen.readPerSecond); changed = true }
    if (seen.writtenTokens >= 60 && seen.writePerSecond > 0) { s.write = mix(s.write, seen.writePerSecond); changed = true }
    if (changed) { delete ways[guessing]; ways[guessing] = s; this.#write('speeds', this.#speeds) }
    return changed
  }
  forget(modelId: string): void { delete this.#speeds[modelId]; this.#write('speeds', this.#speeds) }
}
