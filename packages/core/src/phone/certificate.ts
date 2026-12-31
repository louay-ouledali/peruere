import { createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, sign, X509Certificate, type KeyObject } from 'node:crypto'
import { isIP } from 'node:net'

/**
 * A certificate for one address in the home network, made and signed by the app itself. Node can use certificates but not make them, so its few fields are written here.
 * It can only be a server and can't vouch for others. Phones don't know it, so their browser warns the first time.
 */
const DAYS = 800, DAY = 86_400_000

const part = (tag: number, ...inside: (Buffer | number[])[]): Buffer => {
  const body = Buffer.concat(inside.map((i) => Buffer.from(i))), n = body.length
  return Buffer.concat([Buffer.from(n < 128 ? [tag, n] : n < 256 ? [tag, 0x81, n] : [tag, 0x82, n >> 8, n & 255]), body])
}
const list = (...inside: (Buffer | number[])[]): Buffer => part(0x30, ...inside)
const id = (hex: string): Buffer => part(0x06, Buffer.from(hex, 'hex'))
const time = (t: number): Buffer => part(0x17, Buffer.from(`${new Date(t).toISOString().slice(2, 19).replace(/[-T:]/g, '')}Z`))
const extension = (which: string, critical: boolean, value: Buffer): Buffer => list(id(which), ...(critical ? [part(0x01, [255])] : []), part(0x04, value))

export function makeKey(): string { return generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ type: 'pkcs8', format: 'pem' }) as string }
function alternativeName(address: string): Buffer {
  const family = isIP(address)
  if (family === 4) return part(0x87, address.split('.').map(Number))
  if (family === 6) {
    const canonical = new URL('http://[' + address + ']').hostname.slice(1, -1)
    const groups = (side: string) => side ? side.split(':') : []
    const [left, right] = canonical.split('::')
    const before = groups(left ?? ''), after = groups(right ?? '')
    const words = right === undefined ? before : [...before, ...Array<string>(8 - before.length - after.length).fill('0'), ...after]
    return part(0x87, words.flatMap(word => {
      const value = Number.parseInt(word, 16)
      return [value >> 8, value & 255]
    }))
  }
  return part(0x82, Buffer.from(address, 'ascii'))
}

export function makeCertificate(address: string | readonly string[], name: string, pem: string, now = Date.now()): string {
  const key: KeyObject = createPrivateKey(pem)
  const ecdsa = list(id('2a8648ce3d040302')), who = list(part(0x31, list(id('550403'), part(0x0c, Buffer.from(name)))))
  const serial = randomBytes(16)
  serial[0] = (serial[0]! & 0x7f) | 1
  const facts = list(
    part(0xa0, part(0x02, [2])), part(0x02, serial), ecdsa, who, list(time(now - DAY), time(now + DAYS * DAY)), who, createPublicKey(key).export({ type: 'spki', format: 'der' }),
    part(0xa3, list(
      extension('551d13', true, list()),
      extension('551d0f', true, part(0x03, [7, 0x80])),
      extension('551d25', false, list(id('2b06010505070301'))),
      extension('551d11', false, list(...(typeof address === 'string' ? [address] : address).map(alternativeName))),
    )),
  )
  const all = list(facts, ecdsa, part(0x03, [0], sign('sha256', facts, key)))
  return `-----BEGIN CERTIFICATE-----\n${all.toString('base64').replace(/.{64}/g, '$&\n').trimEnd()}\n-----END CERTIFICATE-----\n`
}
/** It is for this address and good for another month. */
export function stillGood(certificate: string, address: string, now = Date.now()): boolean {
  try { const c = new X509Certificate(certificate); return (isIP(address) ? c.checkIP(address) : c.checkHost(address)) !== undefined && Date.parse(c.validTo) > now + 30 * DAY } catch { return false }
}
