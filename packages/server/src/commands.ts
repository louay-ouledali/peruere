import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { OWNER_FILE } from './owner.ts'
import { object, Problem } from './settings.ts'

const help = 'Give a server command with its required arguments.'

export function argumentsFor(args: string[]) {
  const values = [...args]
  let folder = '/var/lib/peruere-server'
  const flag = values.indexOf('--data')
  if (flag >= 0) {
    const path = values[flag + 1]
    if (!path || path.startsWith('--')) throw new Problem(400, 'Give a data folder after the data option.')
    folder = path
    values.splice(flag, 2)
  }
  const [command, arg] = values
  if (!command || values.length > 2 || values.includes('--data')) throw new Problem(400, help)
  if (['start', 'state', 'people'].includes(command) && arg === undefined) return { folder: resolve(folder), command, arg }
  if (command === 'usage' || (['invite', 'remove', 'remove-device'].includes(command) && arg !== undefined)) {
    return { folder: resolve(folder), command, arg }
  }
  throw new Problem(400, help)
}

export async function commandOnServer(folder: string, command: string, arg?: string): Promise<void> {
  const down = () => new Problem(503, 'The company server is not running.')
  let reply: Response
  try {
    const owner: unknown = JSON.parse(readFileSync(join(folder, OWNER_FILE), 'utf8'))
    if (!object(owner) || typeof owner.port !== 'number' || !Number.isInteger(owner.port) ||
        owner.port < 1 || owner.port > 65535 || typeof owner.key !== 'string' || !/^[a-f0-9]{64}$/.test(owner.key)) throw down()
    const headers = { authorization: 'Bearer ' + owner.key, 'content-type': 'application/json' }
    const base = 'http://127.0.0.1:' + owner.port
    const options = { headers, redirect: 'error' as const, signal: AbortSignal.timeout(5000) }
    reply = command === 'state' ? await fetch(base + '/state', options) :
      await fetch(base + '/command', { ...options, method: 'POST', body: JSON.stringify({ command, arg }) })
  } catch { throw down() }
  if (reply.status === 401) throw down()
  const result: unknown = await reply.json()
  if (!reply.ok) {
    const message = object(result) && object(result.error) && typeof result.error.message === 'string' ?
      result.error.message : 'The owner command could not finish.'
    throw new Problem(reply.status, message)
  }
  console.log(typeof result === 'string' ? result : JSON.stringify(result, null, 2))
}
