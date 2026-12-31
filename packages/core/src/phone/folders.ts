import { existsSync, readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'

/** Folders on this computer, by name only, so a phone can choose one. */
export function foldersIn(at: string | null): { at: string | null; up: string | null; folders: { name: string; path: string }[] } {
  if (at === null) {
    const roots = process.platform === 'win32' ? [...'CDEFGHIJKLMNOPQRSTUVWXYZ'].map((l) => `${l}:\\`).filter((r) => existsSync(r)) : ['/']
    return { at: null, up: null, folders: [{ name: 'Your own folder', path: homedir() }, ...roots.map((r) => ({ name: r, path: r }))] }
  }
  if (!path.isAbsolute(at) || /^[\\/]{2}/.test(at)) throw new Error('Choose a folder on this computer.')
  const full = path.resolve(at)
  if (!existsSync(full) || !statSync(full).isDirectory()) throw new Error('This folder was not found.')
  let all
  try { all = readdirSync(full, { withFileTypes: true }) } catch { throw new Error('The app may not look into this folder.') }
  const up = path.dirname(full)
  return { at: full, up: up === full ? null : up, folders: all.filter((e) => e.isDirectory() && !/^[.$]/.test(e.name)).slice(0, 1_000).map((e) => ({ name: e.name, path: path.join(full, e.name) })) }
}
