import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { Problem, save } from './settings.ts'
import { TEN_MINUTES } from './line.ts'

// The phone pairing alphabet.
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
const hash = (value: string) => createHash('sha256').update(value).digest('hex')
export const equal = (a: string, b: string) => timingSafeEqual(Buffer.from(hash(a), 'hex'), Buffer.from(hash(b), 'hex'))

interface Device { id: string; label: string; hash: string }
interface Person { id: string; name: string; devices: Device[] }
interface Invite { name: string; hash: string; expires: number }
interface Registry { people: Person[]; invites: Invite[] }
export interface Session { person: string; device: string; salt: string }

export class People {
  #data: Registry
  #file: string
  #now: () => number
  /** Wrong codes by where they came from, so nobody can keep the others from joining. */
  #wrong = new Map<string, { times: number[]; rest: number }>()
  #salts = new Map<string, string>()
  #seen = new Map<string, number>()
  #active = new Map<string, Set<AbortController>>()

  constructor(file: string, now = Date.now) {
    this.#file = file
    this.#now = now
    try {
      const data = JSON.parse(readFileSync(file, 'utf8')) as Registry
      if (!Array.isArray(data.invites) || !data.people.every(person => Array.isArray(person.devices))) throw new Error('Not the list of people.')
      this.#data = data
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw new Problem(500, 'The people file could not be read.')
      this.#data = { people: [], invites: [] }
    }
  }

  #change(update: (data: Registry) => void): void {
    const data = structuredClone(this.#data)
    data.invites = data.invites.filter(invite => invite.expires > this.#now())
    update(data)
    save(this.#file, data)
    this.#data = data
  }

  invite(name: string): string {
    if (!name.trim() || name.length > 200) throw new Problem(400, 'Give a person a name up to 200 characters.')
    const code = Array.from({ length: 20 }, () => LETTERS[randomInt(LETTERS.length)]).join('')
    this.#change(data => data.invites.push({ name, hash: hash(code), expires: this.#now() + 3 * 86_400_000 }))
    return code
  }

  join(code: string, label: string, from = '') {
    const now = this.#now(), tries = this.#wrong.get(from) ?? { times: [], rest: 0 }
    if (now < tries.rest) throw new Problem(429, 'Joining is paused. Try again in ten minutes.')
    const candidate = hash(code)
    const invite = this.#data.invites.find(entry => equal(entry.hash, candidate) && entry.expires > now)
    if (!invite) {
      tries.times = [...tries.times.filter(time => time > now - TEN_MINUTES), now]
      this.#wrong.delete(from)
      this.#wrong.set(from, tries)
      if (this.#wrong.size > 1000) this.#wrong.delete(this.#wrong.keys().next().value!)
      if (tries.times.length >= 20) {
        tries.rest = now + TEN_MINUTES
        tries.times = []
        throw new Problem(429, 'Joining is paused. Try again in ten minutes.')
      }
      throw new Problem(403, 'This code does not work. Ask for a new one.')
    }
    const key = randomBytes(32).toString('hex')
    const device = { id: randomUUID(), label, hash: hash(key) }
    this.#change(data => {
      let person = data.people.find(entry => entry.name === invite.name)
      if (!person) {
        person = { id: randomUUID(), name: invite.name, devices: [] }
        data.people.push(person)
      }
      person.devices.push(device)
      data.invites = data.invites.filter(entry => entry.hash !== invite.hash)
    })
    this.#seen.set(device.id, now)
    return { key, person: invite.name }
  }

  authenticate(key: string): Session | undefined {
    const candidate = hash(key)
    let match: { person: Person; device: Device } | undefined
    for (const person of this.#data.people) {
      for (const device of person.devices) {
        if (equal(candidate, device.hash)) match = { person, device }
      }
    }
    if (!match) return
    const { person, device } = match
    this.#seen.set(device.id, this.#now())
    let salt = this.#salts.get(person.id)
    if (!salt) {
      salt = randomBytes(32).toString('hex')
      this.#salts.set(person.id, salt)
    }
    return { person: person.id, device: device.id, salt }
  }

  track(device: string, controller: AbortController): () => void {
    if (!this.#data.people.some(person => person.devices.some(entry => entry.id === device))) {
      controller.abort('This device key was removed.')
      return () => {}
    }
    const active = this.#active.get(device) ?? new Set<AbortController>()
    this.#active.set(device, active)
    active.add(controller)
    return () => {
      active.delete(controller)
      if (!active.size) this.#active.delete(device)
    }
  }

  #revoke(id: string): void {
    this.#seen.delete(id)
    for (const controller of this.#active.get(id) ?? []) controller.abort('This device key was removed.')
    this.#active.delete(id)
  }

  remove(name: string): string | undefined {
    const person = this.#data.people.find(entry => entry.name === name)
    const invited = this.#data.invites.some(entry => entry.name === name)
    if (!person && !invited) throw new Problem(404, 'This person was not found.')
    this.#change(data => {
      data.people = data.people.filter(entry => entry.name !== name)
      data.invites = data.invites.filter(entry => entry.name !== name)
    })
    if (!person) return
    this.#salts.delete(person.id)
    person.devices.forEach(device => this.#revoke(device.id))
    return person.id
  }

  removeDevice(id: string): void {
    if (!this.#data.people.some(person => person.devices.some(device => device.id === id))) {
      throw new Problem(404, 'This device was not found.')
    }
    this.#change(data => {
      for (const person of data.people) person.devices = person.devices.filter(device => device.id !== id)
    })
    this.#revoke(id)
  }

  list() {
    return this.#data.people.map(({ id, name, devices }) => ({
      id, name, devices: devices.map(device => ({ id: device.id, label: device.label })),
    }))
  }

  recent(): number {
    const since = this.#now() - 3_600_000
    return this.#data.people.filter(person => person.devices.some(device => (this.#seen.get(device.id) ?? -Infinity) > since)).length
  }
}
