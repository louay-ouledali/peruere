import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/** Hides the user's keys before they are written down. */
export interface Safe { hide(key: string): string; show(hidden: string): string; /** Windows ties the keys to the user's account. */ byWindows: boolean }

/**
 * On Windows the system encrypts the key for this user on this computer (DPAPI), so a copy of the files is worth nothing elsewhere.
 * Other systems have no such call that works without a desktop, so there a second file that only the user can read holds the secret.
 */
export async function openSafe(folder: string): Promise<Safe> {
  const own = await windows()
  const file = join(folder, 'keys.secret')
  const secret = (): Buffer => {
    if (!existsSync(file)) writeFileSync(file, randomBytes(32), { mode: 0o600, flag: 'wx' })
    return readFileSync(file)
  }
  return {
    byWindows: !!own,
    hide: (key) => {
      if (own) return `windows:${own.hide(Buffer.from(key)).toString('base64')}`
      const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', secret(), iv)
      const data = Buffer.concat([c.update(key, 'utf8'), c.final()])
      return `file:${Buffer.concat([iv, c.getAuthTag(), data]).toString('base64')}`
    },
    show: (hidden) => {
      const at = hidden.indexOf(':'), data = Buffer.from(hidden.slice(at + 1), 'base64')
      try {
        if (hidden.slice(0, at) === 'windows') { if (!own) throw new Error('windows'); return own.show(data).toString('utf8') }
        if (!existsSync(file)) throw new Error('file')
        const d = createDecipheriv('aes-256-gcm', secret(), data.subarray(0, 12))
        d.setAuthTag(data.subarray(12, 28))
        return Buffer.concat([d.update(data.subarray(28)), d.final()]).toString('utf8')
      } catch { throw new Error('The saved key can only be read by the user and computer that saved it. Enter it again.') }
    },
  }
}

async function windows(): Promise<{ hide(b: Buffer): Buffer; show(b: Buffer): Buffer } | null> {
  if (process.platform !== 'win32') return null
  try {
    const koffi = (await import('koffi')).default
    const crypt = koffi.load('crypt32.dll'), kernel = koffi.load('kernel32.dll')
    // DATA_BLOB is a length and a pointer: 16 bytes on 64-bit Windows, 8 on 32-bit.
    const Blob = koffi.struct({ size: 'uint32', data: 'void*' })
    const kind = koffi.pointer(Blob)
    const Protect = crypt.func('__stdcall', 'CryptProtectData', 'bool', [koffi.inout(kind), 'void*', 'void*', 'void*', 'void*', 'uint32', koffi.out(kind)])
    const Unprotect = crypt.func('__stdcall', 'CryptUnprotectData', 'bool', [koffi.inout(kind), 'void*', 'void*', 'void*', 'void*', 'uint32', koffi.out(kind)])
    const LocalFree = kernel.func('void* __stdcall LocalFree(void* memory)')
    const run = (call: typeof Protect, input: Buffer): Buffer => {
      const out: { size: number; data: unknown } = { size: 0, data: null }
      // 1 = never show a window
      if (!call({ size: input.length, data: input }, null, null, null, null, 1, out) || !out.data) throw new Error('Windows could not protect the key.')
      try { return Buffer.from(koffi.decode(out.data, 'uint8', out.size) as Uint8Array) } finally { LocalFree(out.data) }
    }
    const test = Buffer.from('test')
    if (!run(Unprotect, run(Protect, test)).equals(test)) return null
    return { hide: (b) => run(Protect, b), show: (b) => run(Unprotect, b) }
  } catch { return null }
}
