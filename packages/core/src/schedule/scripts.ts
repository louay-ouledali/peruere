import { createHash } from 'node:crypto'
import { closeSync, openSync, readdirSync, readSync, realpathSync, statSync } from 'node:fs'
import path from 'node:path'

/*
 * What the user's yes to a command covers besides its words: the files it can run or that steer a run. When one of them is new, gone or changed, it is another command.
 * Not covered: .git, node_modules, and files of other kinds, so a script can keep what it remembers in a .txt or .csv file.
 */
const KINDS = new Set('ps1 psm1 psd1 bat cmd com exe dll vbs wsf py pyw pyz pyd js mjs cjs jsx ts mts cts tsx sh rb pl php lua jar node wasm so dylib lnk json toml yaml yml cfg ini'.split(' '))
const NAMES = new Set(['makefile', 'gnumakefile', 'justfile', '.env', '.npmrc'])
const PASSED = new Set(['.git', 'node_modules'])
export const SCRIPTS = { files: 300, bytes: 20 * 2 ** 20, /** Entries looked through, so a huge folder is given up early. */ entries: 20_000 }
const TOO_MANY = `This folder has too much in it: ${SCRIPTS.files} files and ${SCRIPTS.bytes / 2 ** 20} MB of scripts and settings are the most. Give this script a folder of its own.`
const OUT = (at: string): string => `${at} is a link that leads out of the folder, so what runs can't be watched. Take it out of the folder.`

const within = (root: string, full: string): boolean => { const r = path.relative(root, full); return r !== '..' && !r.startsWith(`..${path.sep}`) && !path.isAbsolute(r) }

/** The words of a command that may name a file: what stands between quotes as one, else what stands between spaces and signs. */
export function wordsOf(command: string): string[] {
  const quoted = [...command.matchAll(/"([^"]*)"|'([^']*)'/g)].map((m) => m[1] ?? m[2]!)
  return [...new Set([...quoted, ...command.split(/[\s"';|&()<>=,`{}]+/)].filter((w) => w && w.length < 400))]
}

function hashOf(file: string): string {
  const hash = createHash('sha256'), block = Buffer.alloc(2 ** 16), handle = openSync(file, 'r')
  try { for (let n = readSync(handle, block); n > 0; n = readSync(handle, block)) hash.update(block.subarray(0, n)) } finally { closeSync(handle) }
  return hash.digest('hex')
}

/** One digest of all of them. Throws a sentence for the user when there is too much to watch. */
export function scriptsOf(command: string, folder: string): string {
  const root = realpathSync(folder), found = new Map<string, string>(), seen = new Set<string>()
  let bytes = 0, entries = 0
  const take = (name: string, file: string, named: boolean): void => {
    if (found.has(name)) return
    const s = statSync(file)
    // A program elsewhere that the command calls by its whole path, such as node.exe, is often larger than all scripts may be. It counts by its size and time.
    if (named && !within(root, file) && s.size > SCRIPTS.bytes) { found.set(name, `${s.size} ${s.mtimeMs}`); return }
    bytes += s.size
    if (found.size >= SCRIPTS.files || bytes > SCRIPTS.bytes) throw new Error(TOO_MANY)
    found.set(name, hashOf(file))
  }
  const walk = (dir: string): void => {
    const real = realpathSync(dir)
    if (seen.has(real)) return
    seen.add(real)
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (++entries > SCRIPTS.entries) throw new Error(TOO_MANY)
      const full = path.join(dir, e.name), name = path.relative(root, full).replaceAll('\\', '/')
      let is: { isDirectory(): boolean; isFile(): boolean } = e, at = full
      if (e.isSymbolicLink()) {
        try { at = realpathSync(full); is = statSync(at) } catch { continue /* it leads nowhere. Once it leads somewhere it counts. */ }
        if (!within(root, at)) throw new Error(OUT(name))
      }
      if (is.isDirectory()) { if (!PASSED.has(e.name.toLowerCase())) walk(full); continue }
      const lower = e.name.toLowerCase()
      if (is.isFile() && (NAMES.has(lower) || KINDS.has(path.extname(lower).slice(1)))) take(name, at, false)
    }
  }
  walk(root)
  for (const word of wordsOf(command)) {
    const full = path.resolve(root, word)
    let real: string
    try { if (!statSync(full).isFile()) continue; real = realpathSync(full) } catch { continue }
    if (within(root, full) && !within(root, real)) throw new Error(OUT(word))
    take(within(root, full) ? path.relative(root, full).replaceAll('\\', '/') : full, real, true)
  }
  return createHash('sha256').update(JSON.stringify([...found].sort(([a], [b]) => (a < b ? -1 : 1)))).digest('hex')
}
