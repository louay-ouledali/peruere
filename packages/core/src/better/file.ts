import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'
import type { ProfileValues, Tuning } from '@app/shared'
import { settingsOf, tuning as tuningOf } from '../server/schemas.ts'
import { writeState } from '../store/files.ts'
import { nameOf } from './words.ts'

/** A model as others can recognise it. The id of a file the user added comes from its folder, so it stays at home. */
export interface Known { id: string; name: string; bytes: number | null; /** Runs over a connection. */ outside: boolean }
export interface KnownEngine { id: string; version: string; backend: string }

const KIND = 'setting profile', MOST = 256 * 1024
/** Such an id was made by the app from the folder. */
const homemade = (id: string): boolean => id.startsWith('own-') || id.startsWith('@')
export const plainName = (s: string): string => s.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' ').trim()

/** The values with short names in place of the ids, and a list that says which model each one is. */
export function written(name: string, v: ProfileValues, find: (id: string) => Known | null, engine: KnownEngine | null): object {
  const models: Record<string, object> = {}, given = new Map<string, string>()
  const as = (id: string | null): string | null => {
    if (!id) return null
    const m = find(id)
    if (!m) return null
    if (!given.has(id)) { const k = `m${given.size + 1}`; given.set(id, k); models[k] = { name: m.name, ...(m.bytes ? { bytes: m.bytes } : {}), ...(m.outside ? { outside: true } : homemade(id) ? {} : { store: id }) } }
    return given.get(id)!
  }
  return {
    kind: KIND, version: 1, name, engine: engine && { version: engine.version, backend: engine.backend }, patience: v.patience, overload: v.overload, unloadAfterMinutes: v.unloadAfterMinutes,
    mainModel: as(v.mainModelId), smallModel: as(v.smallModelId), roles: { chat: as(v.roles.chat), work: as(v.roles.work) },
    tuning: Object.fromEntries(Object.entries(v.tuning).flatMap(([id, t]) => { const k = as(id); return k && Object.keys(t).length ? [[k, t]] : [] })), models,
  }
}
export function save(file: string, content: object): void { check(file); writeState(path.resolve(file), content) }
function check(file: string): void { if (!path.isAbsolute(file) || !/\.json$/i.test(file)) throw new Error('Give the whole path of a file that ends in .json.') }

const model = z.object({ name: z.string().max(300), bytes: z.number().positive().optional(), outside: z.boolean().optional(), store: z.string().max(300).optional() })
const record = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {})
const FIELDS = ['kind', 'version', 'name', 'engine', 'patience', 'overload', 'unloadAfterMinutes', 'mainModel', 'smallModel', 'roles', 'tuning', 'models']

/** Takes only fields it knows with values that are allowed. Everything else is named in `left`, in the app's own words, never in those of the file. */
export async function read(file: string, start: ProfileValues, all: Known[], engines: KnownEngine[]): Promise<{ name: string; values: ProfileValues; left: string[] }> {
  check(file)
  const info = await stat(file).catch(() => null)
  if (!info?.isFile()) throw new Error('This file was not found.')
  if (info.size > MOST) throw new Error('This file is too large for a setting profile.')
  let data: unknown
  try { data = JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, '')) } catch { throw new Error('This file can\'t be read as a setting profile.') }
  const f = record(data)
  if (f.kind !== KIND) throw new Error('This file is not a setting profile.')
  if (f.version !== 1) throw new Error('This profile was made by a newer version of the app. Update the app first.')
  const left: string[] = [], values = structuredClone(start)
  const other = Object.keys(f).filter((k) => !FIELDS.includes(k)).length
  if (other) left.push(other === 1 ? 'One entry the app doesn\'t know was left out.' : `${other} entries the app doesn't know were left out.`)

  const known = record(f.models), told = new Set<string>()
  const say = (s: string): void => { if (!told.has(s)) { told.add(s); left.push(s) } }
  const idOf = (key: unknown): string | null => {
    if (key === null || key === undefined) return null
    const m = typeof key === 'string' && Object.hasOwn(known, key) ? model.safeParse(known[key]).data : undefined
    if (!m) { say('A model without a description was left out.'); return null }
    const name = plainName(m.name), same = all.filter((x) => x.outside === !!m.outside && x.name === name && (m.outside || x.bytes === m.bytes))
    const found = (m.store && !homemade(m.store) ? all.find((x) => x.id === m.store) : undefined) ?? (same.length === 1 ? same[0] : undefined)
    if (!found) say(`${name.slice(0, 100) || 'A model'} is not on this computer${m.outside ? ' and not in your connections' : ''}, so its place stays empty.`)
    return found?.id ?? null
  }
  const take = <K extends 'patience' | 'unloadAfterMinutes'>(key: K, what: string): void => {
    if (f[key] === undefined) return
    const v = settingsOf.shape[key].safeParse(f[key])
    if (v.success && v.data !== undefined) values[key] = v.data as ProfileValues[K]; else say(`“${what}” had a value that isn't allowed, so it stays as it is here.`)
  }
  take('patience', 'Longest wait for a first answer')
  take('unloadAfterMinutes', 'Free the RAM')
  // It switches a protection off, so only the user does that, on their own computer.
  values.overload = false
  if (f.overload === true) say('“Go past the limits” is on in the file. It stays off here until you turn it on yourself.')
  values.mainModelId = idOf(f.mainModel); values.smallModelId = idOf(f.smallModel)
  const r = record(f.roles)
  // Files from before there were two kinds of session hold code and computer.
  values.roles = { chat: idOf(r.chat), work: idOf(r.work ?? r.code ?? r.computer) }
  values.tuning = {}
  for (const [key, t] of Object.entries(record(f.tuning))) {
    const id = idOf(key)
    if (!id) continue
    const own: Partial<Tuning> = {}
    for (const [field, value] of Object.entries(record(t))) {
      const shape = Object.hasOwn(tuningOf.shape, field) ? tuningOf.shape[field as keyof Tuning] : null, v = shape?.safeParse(value)
      // The limit keeps memory for other programs, and what is right depends on the computer.
      if (field === 'ramLimitBytes') say('The limit of a model\'s RAM belongs to the other computer. The app chooses it here.')
      else if (!shape) say('A setting the app doesn\'t know was left out.')
      else if (!v!.success || v!.data === undefined) say(`“${nameOf(field as keyof Tuning)}” had a value that isn't allowed, so the app chooses it.`)
      else Object.assign(own, { [field]: v!.data })
    }
    if (Object.keys(own).length) values.tuning[id] = own
  }
  values.engineId = null
  if (f.engine) {
    const e = z.object({ version: z.string().regex(/^[\w.-]{1,40}$/), backend: z.string().regex(/^[a-z]{1,20}$/) }).safeParse(f.engine).data
    const found = e && engines.find((x) => x.version === e.version && x.backend === e.backend)
    if (found) values.engineId = found.id
    else say(e ? `The engine ${e.version} is not on this computer, so the app chooses one.` : 'The engine had no proper description, so the app chooses one.')
  }
  return { name: plainName(typeof f.name === 'string' ? f.name : ''), values, left }
}
