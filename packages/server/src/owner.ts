import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { bearer, body, failure, json } from './http.ts'
import { equal, type People } from './people.ts'
import { Problem, save } from './settings.ts'
import type { Door } from './door.ts'
import type { Usage } from './usage.ts'

export const OWNER_FILE = 'owner.json'

export function owner(folder: string, door: Door, people: People, usage: Usage,
  identity: { server: string; pin: string }, log: (message: string) => void) {
  const key = randomBytes(32).toString('hex')
  const listener = createServer((req, res) => {
    void (async () => {
      if (!equal(bearer(req), key)) throw new Problem(401, 'The owner key is needed.')
      if (req.method === 'GET' && req.url === '/state') {
        json(res, 200, door.state())
        return
      }
      if (req.method !== 'POST' || req.url !== '/command') throw new Problem(404, 'This door does not exist.')
      const { command, arg } = await body(req, 8192)
      if (command === 'people') { json(res, 200, people.list()); return }
      if (command === 'usage') {
        const days = arg === undefined ? 90 : Number(arg)
        if (!Number.isInteger(days) || days < 1 || days > 90) throw new Problem(400, 'Give a number of days from 1 to 90.')
        json(res, 200, usage.report(days))
        return
      }
      if (command === 'invite' && typeof arg === 'string') {
        const code = people.invite(arg)
        json(res, 200, 'peruere-join:' + identity.server + '#' + code + '#' + identity.pin)
        return
      }
      if (command === 'remove' && typeof arg === 'string') {
        const id = people.remove(arg)
        if (id) door.line.forget(id)
      } else if (command === 'remove-device' && typeof arg === 'string') {
        people.removeDevice(arg)
      } else {
        throw new Problem(400, 'Give an owner command and its required argument.')
      }
      log('Removed.')
      json(res, 200, 'Removed.')
    })().catch(error => failure(res, error))
  })
  return {
    listener,
    publish() {
      const bound = listener.address()
      if (!bound || typeof bound === 'string') throw new Error()
      save(join(folder, OWNER_FILE), { port: bound.port, key })
    },
  }
}
