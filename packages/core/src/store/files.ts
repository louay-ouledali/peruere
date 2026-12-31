import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { rename, statfs } from 'node:fs/promises'
import path from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

/** Reads a small state file. A missing or damaged one counts as empty: the files themselves are still on the disk. */
export function readState(file: string): unknown {
  try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return null }
}

/** Writes next to the old file first, so a power cut leaves the old or the new one, never half of one. */
export function writeState(file: string, state: unknown): void {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(`${file}.new`, JSON.stringify(state, null, 1), { flush: true })
  for (let tries = 0; ; tries++) {
    try { return renameSync(`${file}.new`, file) } catch (e) { if (tries >= 5 || !isBusy(e)) throw e }
  }
}

/** Windows refuses for a moment while a virus scanner looks at a new file. */
export async function move(from: string, to: string): Promise<void> {
  for (let tries = 0; ; tries++) {
    try { return await rename(from, to) } catch (e) {
      if (tries >= 8 || !isBusy(e)) throw e
      await wait(50 * 2 ** tries)
    }
  }
}
export const codeOf = (e: unknown): string => String((e as NodeJS.ErrnoException | null)?.code ?? '')
const isBusy = (e: unknown): boolean => ['EPERM', 'EACCES', 'EBUSY'].includes(codeOf(e))

/** Free bytes for this user on the disk that holds a folder. null when it can't be told. */
export async function freeSpace(folder: string): Promise<number | null> {
  return statfs(folder).then((s) => s.bavail * s.bsize, () => null)
}

/** True for a plain file name that means the same thing on every system and can't point anywhere else. */
export function isSafeName(name: string): boolean {
  return name.length > 0 && name.length <= 200 && !/[\u0000-\u001f<>:"/\\|?*]/.test(name) && !/[. ]$/.test(name) && !/^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\.|$)/i.test(name)
}

export function gigabytes(bytes: number): string {
  return bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`
}
