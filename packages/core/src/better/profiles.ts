import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { Change, Difference, Profile, ProfileValues, Profiles as View, Settings } from '@app/shared'
import { rolesOf, type Preferences } from '../settings.ts'
import { message } from '../util/text.ts'
import { plainName, read, save, written, type Known, type KnownEngine } from './file.ts'
import { differences, type Naming } from './words.ts'

/** What is kept of each. The names are those its models had, for the time when they are gone. */
interface Kept { id: string; name: string; values: ProfileValues; names: Record<string, string>; /** Missing: it is drawn from the id. */ picture?: string; createdAt: string; changedAt: string }
interface Back { what: string; at: string; profileId: string; change: Change; before: ProfileValues }
interface ProfilesOptions {
  db: DatabaseSync
  preferences: Preferences
  models: () => Known[]
  engines: () => KnownEngine[]
  /** Something answers, or is being measured. */
  busy: () => boolean
  /** Unloads the model, because it runs with the old settings. */
  unload: () => Promise<void>
  onChange: (v: View) => void
  /** The settings are different now. */
  onUse: (s: Settings) => void
  everyMs?: number
}
const MOST = 50, LONGEST = 60

export const valuesOf = ({ engineId, tuning, mainModelId, smallModelId, roles, patience, overload, unloadAfterMinutes }: Settings): ProfileValues => ({ engineId, tuning, mainModelId, smallModelId, roles, patience, overload, unloadAfterMinutes })
const idsIn = (v: ProfileValues): string[] => [...new Set([v.mainModelId, v.smallModelId, v.roles.chat, v.roles.work, ...Object.keys(v.tuning)].filter((x) => x !== null))]

/** Puts one change into values, and leaves the ones it got alone. */
export function changed(v: ProfileValues, c: Change): ProfileValues {
  const next = structuredClone(v)
  if (c.kind === 'engine') next.engineId = c.engineId
  else if (c.kind === 'model' && c.as === 'strong') return next
  else if (c.kind === 'model') next[c.as === 'main' ? 'mainModelId' : 'smallModelId'] = c.modelId
  else next.tuning[c.modelId] = { ...next.tuning[c.modelId], ...c.tuning }
  return next
}
/** Takes one change out again. What the user changed besides it since then stays. */
export function without(v: ProfileValues, c: Change, before: ProfileValues): ProfileValues {
  const next = structuredClone(v)
  if (c.kind === 'engine') next.engineId = before.engineId
  else if (c.kind === 'model' && c.as === 'strong') return next
  else if (c.kind === 'model') { const k = c.as === 'main' ? 'mainModelId' : 'smallModelId'; next[k] = before[k] } else {
    const own: Record<string, unknown> = { ...next.tuning[c.modelId] }, old: Record<string, unknown> = before.tuning[c.modelId] ?? {}
    for (const k of Object.keys(c.tuning)) if (old[k] === undefined) delete own[k]; else own[k] = old[k]
    if (Object.keys(own).length) next.tuning[c.modelId] = own; else delete next.tuning[c.modelId]
  }
  return next
}

/** Setting profiles. The one in use is always what the settings say: it follows them, and choosing another one changes them. */
export class Profiles {
  #o: ProfilesOptions
  #all = new Map<string, Kept>()
  #inUse: string
  #waiting: string | null = null
  #clock: NodeJS.Timeout | null = null

  constructor(o: ProfilesOptions) {
    this.#o = o
    o.db.exec('CREATE TABLE IF NOT EXISTS profiles (id TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT')
    for (const row of o.db.prepare('SELECT value FROM profiles').all()) try { const p = JSON.parse(row.value as string) as Kept; p.values.roles = rolesOf(p.values.roles); this.#all.set(p.id, p) } catch { console.error('profiles: one could not be read') }
    const id = o.preferences.keep<string>('profile')
    if (id && this.#all.has(id)) this.#inUse = id
    else { this.#inUse = this.#make('My settings', this.#now()).id; o.preferences.keep('profile', this.#inUse) }
    this.#begin()
    this.follow()
  }
  /** The user can have the program always begin with the same one. Nobody is answering yet, so it needs no waiting. */
  #begin(): void {
    const { beginWith } = this.#o.preferences.all(), p = this.#all.get(beginWith)
    if (!p || p.id === this.#inUse) return
    this.#inUse = p.id
    this.#o.preferences.keep('profile', p.id)
    this.#o.preferences.set(structuredClone(p.values))
  }
  close(): void { if (this.#clock) clearInterval(this.#clock); this.#clock = null }

  #now(): ProfileValues { return valuesOf(this.#o.preferences.all()) }
  get inUse(): string { return this.#inUse }
  values(id: string = this.#inUse): ProfileValues { return structuredClone(id === this.#inUse ? this.#now() : this.#find(id).values) }
  name(id: string = this.#inUse): string { return this.#find(id).name }
  /** Every engine that some profile names. */
  engines(): Set<string> { return new Set([...this.#all.values()].flatMap((p) => p.values.engineId ?? [])) }

  view(): View {
    const back = this.#back(), models = new Set(this.#o.models().map((m) => m.id)), engines = new Set(this.#o.engines().map((e) => e.id))
    const all = [...this.#all.values()].sort((a, b) => Number(b.id === this.#inUse) - Number(a.id === this.#inUse) || a.name.localeCompare(b.name)).map((p): Profile => {
      const { names, ...rest } = structuredClone(p), { engineId } = p.values
      return { ...rest, picture: p.picture ?? p.id, inUse: p.id === this.#inUse, missing: [...idsIn(p.values).filter((id) => !models.has(id)).map((id) => names[id] ?? 'A model that is gone'), ...(engineId && !engines.has(engineId) ? [names[engineId] ?? 'An engine that is gone'] : [])] }
    })
    return { all, waiting: this.#waiting, back: back && { what: back.what, at: back.at } }
  }
  /** The settings were changed somewhere: the profile in use is changed with them. */
  follow(): void {
    const p = this.#find(this.#inUse), values = this.#now()
    if (JSON.stringify(p.values) === JSON.stringify(values)) return
    p.values = values; p.changedAt = new Date().toISOString()
    this.#save(p); this.#tell()
  }

  copy(name: string, id: string = this.#inUse): Profile { const from = this.#find(id); return this.#shown(this.#make(this.#free(name), this.values(id), from.names)) }
  rename(id: string, name: string): Profile {
    const p = this.#find(id), next = named(name)
    if ([...this.#all.values()].some((x) => x !== p && x.name.toLowerCase() === next.toLowerCase())) throw new Error('Another profile has this name already.')
    p.name = next
    this.#save(p); this.#tell()
    return this.#shown(p)
  }
  picture(id: string): Profile { const p = this.#find(id); p.picture = randomUUID(); this.#save(p); this.#tell(); return this.#shown(p) }
  remove(id: string): View {
    this.#find(id)
    if (id === this.#inUse) throw new Error('This profile is in use. Choose another one first.')
    if (this.#waiting === id) this.#wait(null)
    this.#all.delete(id)
    if (this.#o.preferences.all().beginWith === id) this.#o.onUse(this.#o.preferences.set({ beginWith: 'ask' }))
    this.#o.db.prepare('DELETE FROM profiles WHERE id = ?').run(id)
    this.#tell()
    return this.view()
  }
  compare(a: string, b: string): Difference[] { return differences(this.values(a), this.values(b), this.naming(this.#find(a).names, this.#find(b).names)) }
  naming(...kept: Record<string, string>[]): Naming {
    const old = Object.assign({}, ...kept) as Record<string, string>
    return { model: (id) => this.#o.models().find((m) => m.id === id)?.name ?? old[id] ?? 'A model that is gone', engine: (id) => engineName(this.#o.engines().find((e) => e.id === id)) ?? old[id] ?? 'An engine that is gone' }
  }

  /** Uses another one now, or as soon as nobody is answering. */
  async use(id: string): Promise<View> {
    this.#find(id)
    this.#wait(null)
    if (id !== this.#inUse && !await this.#switch(id)) this.#wait(id)
    this.#tell()
    return this.view()
  }
  async #switch(id: string): Promise<boolean> {
    if (this.#o.busy()) return false
    await this.#o.unload()
    // Somebody may have written in the meantime. They go first.
    if (this.#o.busy() || !this.#all.has(id)) return false
    const values = structuredClone(this.#find(id).values)
    this.#inUse = id
    this.#o.preferences.keep('profile', id)
    this.#o.onUse(this.#o.preferences.set(values))
    return true
  }
  #wait(id: string | null): void {
    this.#waiting = id
    if (this.#clock) clearInterval(this.#clock)
    this.#clock = null
    if (!id) return
    let trying = false
    this.#clock = setInterval(() => {
      if (trying || this.#o.busy()) return
      trying = true
      void this.#switch(id).then((done) => { if (done && this.#waiting === id) { this.#wait(null); this.#tell() } }, (e: unknown) => console.error('profiles:', message(e))).finally(() => { trying = false })
    }, this.#o.everyMs ?? 500)
    this.#clock.unref()
  }

  save(id: string, file: string): void {
    const p = this.#find(id), v = this.values(id), all = this.#o.models(), engine = this.#o.engines().find((e) => e.id === v.engineId) ?? null
    const find = (m: string): Known | null => all.find((x) => x.id === m) ?? (p.names[m] ? { id: m, name: p.names[m], bytes: null, outside: m.startsWith('@') } : null)
    save(file, written(p.name, v, find, engine))
  }
  async read(file: string): Promise<{ profile: Profile; left: string[] }> {
    const { name, values, left } = await read(file, this.#now(), this.#o.models(), this.#o.engines())
    return { profile: this.#shown(this.#make(this.#free(name || 'Profile from a file'), values)), left }
  }

  /** A trial was good, and the user said yes. */
  async take(change: Change, what: string): Promise<void> {
    const before = this.#now()
    await this.#apply(changed(before, change), { what, at: new Date().toISOString(), profileId: this.#inUse, change, before })
  }
  async back(): Promise<View> {
    const b = this.#back()
    if (!b) throw new Error('There is no change to take back.')
    if (this.#o.busy()) throw new Error('Wait for the current answer to finish first.')
    if (b.profileId !== this.#inUse) {
      const p = this.#find(b.profileId)
      p.values = without(p.values, b.change, b.before); p.changedAt = new Date().toISOString()
      this.#save(p); this.#o.preferences.keep('back', null); this.#tell()
    } else await this.#apply(without(this.#now(), b.change, b.before), null)
    return this.view()
  }
  async #apply(values: ProfileValues, back: Back | null): Promise<void> {
    await this.#o.unload()
    // Written first: when the app ends right here, going back changes nothing that wasn't changed.
    if (back) this.#o.preferences.keep('back', back)
    this.#o.onUse(this.#o.preferences.set(values))
    if (!back) this.#o.preferences.keep('back', null)
    this.follow()
    this.#tell()
  }
  /** Gone with the profile it belongs to. */
  #back(): Back | null { const b = this.#o.preferences.keep<Back | null>('back'); return b && this.#all.has(b.profileId) ? b : null }

  #make(name: string, values: ProfileValues, names: Record<string, string> = {}): Kept {
    if (this.#all.size >= MOST) throw new Error(`${MOST} profiles are the most. Remove one first.`)
    const at = new Date().toISOString(), p: Kept = { id: randomUUID(), name, values: structuredClone(values), names: { ...names }, createdAt: at, changedAt: at }
    this.#all.set(p.id, p)
    this.#save(p)
    this.#tell()
    return p
  }
  /** A name nobody has yet: with a number when it is taken. */
  #free(name: string): string {
    const first = named(name), taken = new Set([...this.#all.values()].map((p) => p.name.toLowerCase()))
    let next = first
    for (let n = 2; taken.has(next.toLowerCase()); n++) next = `${first.slice(0, LONGEST - 4)} ${n}`
    return next
  }
  #save(p: Kept): void {
    const models = this.#o.models(), engine = this.#o.engines().find((e) => e.id === p.values.engineId), names: Record<string, string> = {}
    for (const id of idsIn(p.values)) { const name = models.find((m) => m.id === id)?.name ?? p.names[id]; if (name) names[id] = name }
    const { engineId } = p.values, was = engineId && (engineName(engine) ?? p.names[engineId])
    if (engineId && was) names[engineId] = was
    p.names = names
    this.#o.db.prepare('INSERT INTO profiles VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET value = excluded.value').run(p.id, JSON.stringify(p))
  }
  #shown(p: Kept): Profile { return this.view().all.find((x) => x.id === p.id)! }
  #find(id: string): Kept { const p = this.#all.get(id); if (!p) throw new Error('This profile is no longer there.'); return p }
  /** Not while the constructor runs: nobody listens yet, and not everything is there. */
  #tell(): void { if (this.#inUse) this.#o.onChange(this.view()) }
}
const engineName = (e: KnownEngine | undefined): string | null => (e ? `llama.cpp ${e.version}` : null)
function named(name: string): string {
  const s = plainName(name).slice(0, LONGEST).trim()
  if (!s) throw new Error('Give it a name.')
  return s
}
