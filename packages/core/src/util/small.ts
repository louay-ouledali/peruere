import { readFileSync, statSync } from 'node:fs'

/** A small file with settings, such as package.json. '' when it isn't there or can't be read. One that is far too large isn't read: a folder that somebody downloaded can hold anything. */
export function smallText(file: string, most = 2e6): string {
  try { const is = statSync(file); return is.isFile() && is.size <= most ? readFileSync(file, 'utf8').replace(/^\uFEFF/, '') : '' } catch { return '' }
}
