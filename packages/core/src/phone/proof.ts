import { createHash, createPublicKey, randomBytes, verify, X509Certificate } from 'node:crypto'
import { z } from 'zod'

/**
 * What the app on a phone signs, and how the core checks it. The phone has two keys, made on the phone, and the core knows only their public halves.
 * The phone key says which phone it is. The owner key works only after a fingerprint, and signs one request at a time.
 * Both are P-256 with SHA-256, because every Android key store can keep such a key in its chip.
 */
export const PUBLIC = z.string().max(200).regex(/^[A-Za-z0-9+/=]+$/).refine((k) => { try { const p = createPublicKey({ key: Buffer.from(k, 'base64'), format: 'der', type: 'spki' }); return p.asymmetricKeyType === 'ec' && p.asymmetricKeyDetails?.namedCurve === 'prime256v1' } catch { return false } }, 'This is not a key the app can use.')
export const SIGNED = z.string().max(200).regex(/^[A-Za-z0-9+/=]+$/)
export interface AppKeys { phone: string; owner: string }

/** The first line says what is signed, so a signature for one thing never passes for another. */
export const LINE = (pin: string, number: string): string => `local-ai phone line\n${pin}\n${number}`
export const PAIR = (pin: string, code: string, k: AppKeys): string => `local-ai phone pair\n${pin}\n${code}\n${k.phone}\n${k.owner}`
export const REQUEST = (pin: string, number: string, method: string, text: string): string => `local-ai owner request\n${pin}\n${number}\n${method}\n${text}`

export function holds(key: string, text: string, by: string): boolean {
  try { return verify('sha256', Buffer.from(text), createPublicKey({ key: Buffer.from(key, 'base64'), format: 'der', type: 'spki' }), Buffer.from(by, 'base64')) } catch { return false }
}
/** What the app remembers of this computer: the digest of its public key. It stays the same when the certificate is renewed. */
export const pinOf = (certificate: string): string => createHash('sha256').update(new X509Certificate(certificate).publicKey.export({ type: 'spki', format: 'der' })).digest('base64url')

/** Numbers for one line. Each is good for one request and one minute. */
export class Numbers {
  #open = new Map<string, number>()
  #now: () => number
  constructor(now: () => number = Date.now) { this.#now = now }
  make(): string {
    const n = randomBytes(24).toString('base64url')
    for (const [k, until] of this.#open) if (until <= this.#now() || this.#open.size >= 8) this.#open.delete(k)
    this.#open.set(n, this.#now() + 60_000)
    return n
  }
  use(n: string): boolean { const until = this.#open.get(n); this.#open.delete(n); return until !== undefined && until > this.#now() }
}
