import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { isIP } from 'node:net'
import { join, resolve } from 'node:path'
import { createSecureContext } from 'node:tls'
import { createHash, X509Certificate } from 'node:crypto'
import { makeCertificate, makeKey, stillGood } from '../../core/src/phone/certificate.ts'

export class Problem extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function integer(value: unknown, min: number, max = Number.MAX_SAFE_INTEGER): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max
}

function privateHost(host: string): boolean {
  if (host === '[::1]' || /^\[f[cd][0-9a-f]{2}:/i.test(host)) return true
  if (isIP(host) !== 4) return false
  const [a, b = 0] = host.split('.').map(Number)
  return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
}

export function settings(raw: unknown) {
  function requireSetting(condition: unknown, message: string): asserts condition {
    if (!condition) throw new Problem(500, message)
  }
  requireSetting(object(raw), 'Server settings must be an object.')
  const { listen, names, certificate, engine, perPerson, longest, tls = true } = raw
  requireSetting(object(listen) && typeof listen.host === 'string' && isIP(listen.host) !== 0 &&
    integer(listen.port, 1, 65535), 'Set listen.host to an IP address and listen.port to a port from 1 to 65535.')
  requireSetting(Array.isArray(names) && names.length > 0 && names.length <= 64 &&
    names.every((name: unknown) => typeof name === 'string' && name.length <= 253 &&
      (isIP(name) !== 0 || /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/i.test(name))), 'Set names to a list of certificate addresses.')
  requireSetting(typeof tls === 'boolean', 'Set tls to true or false.')
  requireSetting(tls || listen.host === '127.0.0.1', 'Without TLS the server must listen on 127.0.0.1.')
  requireSetting(certificate === undefined || (object(certificate) && typeof certificate.cert === 'string' &&
    certificate.cert.length > 0 && ((!tls && certificate.key === undefined) ||
      (typeof certificate.key === 'string' && certificate.key.length > 0))),
    'Set certificate.cert and certificate.key to file paths.')
  requireSetting(tls || certificate, 'Supply the gate certificate for invitations when TLS is off.')
  requireSetting(object(engine) && typeof engine.address === 'string', 'Set engine.address to an HTTP or HTTPS origin.')
  let address: URL
  try { address = new URL(engine.address) } catch { throw new Problem(500, 'Set engine.address to an HTTP or HTTPS origin.') }
  requireSetting(['http:', 'https:'].includes(address.protocol) && address.pathname === '/' &&
    !address.username && !address.password && !address.search && !address.hash, 'Set engine.address to an HTTP or HTTPS origin.')
  if (address.hostname === 'localhost') address.hostname = '127.0.0.1'
  requireSetting(privateHost(address.hostname), 'The engine must be on this machine or at a private IP address.')
  const { kind, key, atOnce } = engine
  requireSetting(kind === 'llama.cpp' || kind === 'vllm' || kind === 'other', 'Set engine.kind to llama.cpp, vllm or other.')
  requireSetting(key === undefined || (typeof key === 'string' && /^[!-~]+$/.test(key)), 'Set engine.key to a valid Bearer key.')
  requireSetting(atOnce === undefined || integer(atOnce, 1), 'Set engine.atOnce to a positive integer.')
  requireSetting(object(perPerson) && integer(perPerson.atOnce, 1) && integer(perPerson.waiting, 0),
    'Set perPerson.atOnce to a positive integer and perPerson.waiting to a nonnegative integer.')
  requireSetting(object(longest) && integer(longest.minutes, 1, 35791) && integer(longest.tokens, 1),
    'Set longest.minutes from 1 to 35791 and longest.tokens to a positive integer.')
  return {
    listen: { host: listen.host, port: listen.port }, names: names as string[],
    certificate: certificate && { cert: certificate.cert as string, key: certificate.key as string | undefined }, tls,
    engine: { address: address.origin, kind, key, atOnce },
    perPerson: { atOnce: perPerson.atOnce, waiting: perPerson.waiting },
    longest: { minutes: longest.minutes, tokens: longest.tokens },
  }
}

export type Settings = ReturnType<typeof settings>

export function readSettings(folder: string): Settings {
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  chmodSync(folder, 0o700)
  const file = join(folder, 'server.json')
  let raw: unknown
  try {
    chmodSync(file, 0o600)
    raw = JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    throw new Problem(500, 'Read server.json as valid JSON in the data folder.')
  }
  return settings(raw)
}

export function save(file: string, value: unknown): void {
  const temp = file + '.new'
  writeFileSync(temp, JSON.stringify(value), { mode: 0o600, flush: true })
  renameSync(temp, file)
}

export function identity(folder: string, config: Settings) {
  try {
    let pair: { cert: string; key?: string }
    if (config.certificate) {
      pair = {
        cert: readFileSync(resolve(folder, config.certificate.cert), 'utf8'),
        key: config.tls && config.certificate.key ? readFileSync(resolve(folder, config.certificate.key), 'utf8') : undefined,
      }
    } else {
      const file = join(folder, 'identity.json')
      try { pair = JSON.parse(readFileSync(file, 'utf8')) as typeof pair } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
        pair = { cert: '', key: makeKey() }
      }
      if (!config.names.every(name => stillGood(pair.cert, name))) {
        if (!pair.key) throw new Error()
        pair.cert = makeCertificate(config.names, 'Company server', pair.key)
        save(file, pair)
      }
    }
    if (config.tls) {
      if (!pair.key) throw new Error()
      createSecureContext(pair)
    }
    const certificate = new X509Certificate(pair.cert)
    if (!config.names.every(name => isIP(name) ? certificate.checkIP(name) : certificate.checkHost(name))) throw new Error()
    const pin = createHash('sha256').update(certificate.publicKey.export({ type: 'spki', format: 'der' })).digest('hex')
    const name = config.names[0]!
    const host = isIP(name) === 6 ? '[' + name + ']' : name
    return { pair, pin, server: 'https://' + host + ':' + config.listen.port }
  } catch {
    throw new Problem(500, config.tls ? 'The certificate must match the key and cover all configured names.' :
      'The gate certificate must cover all configured names.')
  }
}
