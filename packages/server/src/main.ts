import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { createServer as createTLS, type Server as TLSServer } from 'node:https'
import { chmodSync } from 'node:fs'
import { join } from 'node:path'
import { argumentsFor, commandOnServer } from './commands.ts'
import { Door } from './door.ts'
import { engine } from './engine.ts'
import { owner } from './owner.ts'
import { People } from './people.ts'
import { identity, Problem, readSettings } from './settings.ts'
import { Usage } from './usage.ts'

function listen(server: Server | TLSServer, port: number, host: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const failed = () => reject(new Problem(500, 'The server could not open a listener.'))
    server.once('error', failed)
    server.listen(port, host, () => {
      server.off('error', failed)
      resolve()
    })
  })
}

function close(server: Server | TLSServer): Promise<void> {
  return new Promise(resolve => server.close(() => resolve()))
}

async function start(folder: string): Promise<void> {
  process.umask(0o077)
  const config = readSettings(folder)
  const keys = identity(folder, config)
  const log = (message: string) => console.log(message)
  const people = new People(join(folder, 'people.json'))
  const database = join(folder, 'usage.sqlite')
  const usage = new Usage(database)
  chmodSync(database, 0o600)
  const door = new Door(config, keys.server, engine(config.engine), people, usage, log)
  const publicListener = config.tls ? createTLS(keys.pair) : createServer()
  const requests = new Set<Promise<void>>()
  publicListener.on('request', (req: IncomingMessage, res: ServerResponse) => {
    const request = door.handle(req, res)
    requests.add(request)
    void request.finally(() => requests.delete(request))
  })
  const local = owner(folder, door, people, usage, keys, log)
  try {
    await listen(publicListener, config.listen.port, config.listen.host)
    await listen(local.listener, 0, '127.0.0.1')
    local.publish()
  } catch (error) {
    await Promise.all([close(publicListener), close(local.listener)])
    usage.close()
    throw error
  }
  log('Start.')
  const interval = setInterval(() => { void door.check() }, 15_000)
  const retention = setInterval(() => {
    try { usage.prune() } catch { /* Retry at the next interval. */ }
  }, 60 * 60_000)
  let stopping = false
  const stop = async () => {
    if (stopping) return
    stopping = true
    clearInterval(interval)
    clearInterval(retention)
    door.stop()
    const closed = Promise.all([close(publicListener), close(local.listener)])
    publicListener.closeAllConnections()
    local.listener.closeAllConnections()
    await closed
    await Promise.allSettled(requests)
    usage.close()
    log('Stop.')
  }
  process.once('SIGINT', () => { void stop() })
  process.once('SIGTERM', () => { void stop() })
  await door.check()
}

try {
  const { folder, command, arg } = argumentsFor(process.argv.slice(2))
  if (command === 'start') await start(folder)
  else await commandOnServer(folder, command, arg)
} catch (error) {
  console.error(error instanceof Problem ? error.message : 'The company server could not finish the command.')
  process.exitCode = 1
}
