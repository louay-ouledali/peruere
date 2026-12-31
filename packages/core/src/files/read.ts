import { fork } from 'node:child_process'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Unfit } from './kinds.ts'
import type { Job, Result } from './reader.ts'

const LIMIT_MS = 120_000
/** So many documents are read at the same time. A phone may send sixty at once, and each reader can take a lot of memory. */
const AT_ONCE = 2
let busy = 0
const line: (() => void)[] = []
/**
 * Reads a document in a process of its own, with a limit on time and memory. The process gets none of the user's settings and keys,
 * and may only read the file and the program itself: no writing, no other programs.
 */
export async function readIn(program: string | undefined, job: Job, limitMs = LIMIT_MS): Promise<Exclude<Result, { problem: string }>> {
  if (busy >= AT_ONCE) await new Promise<void>((go) => { line.push(go) })
  else busy++
  try { return await readNow(program, job, limitMs) } finally { const next = line.shift(); if (next) next(); else busy-- }
}
function readNow(program: string | undefined, job: Job, limitMs: number): Promise<Exclude<Result, { problem: string }>> {
  const file = path.resolve(program ?? fileURLToPath(new URL('./reader.ts', import.meta.url)))
  return new Promise((resolve, reject) => {
    const { SystemRoot, PATH } = process.env
    const child = fork(file, [], {
      env: { ...(SystemRoot ? { SystemRoot } : {}), ...(PATH ? { PATH } : {}), ELECTRON_RUN_AS_NODE: '1' }, serialization: 'json', stdio: ['ignore', 'ignore', 'ignore', 'ipc'], windowsHide: true,
      execArgv: ['--max-old-space-size=1024', '--permission', `--allow-fs-read=${job.file}`, ...programIn(file).map((d) => `--allow-fs-read=${path.join(d, '*')}`)],
    } as Parameters<typeof fork>[2])
    let over = false
    const end = (run: () => void): void => { if (over) return; over = true; clearTimeout(timer); child.kill('SIGKILL'); run() }
    const timer = setTimeout(() => end(() => reject(new Unfit('Reading this file took too long, so split it or save a smaller part of it.'))), limitMs)
    child.once('message', (r) => { const m = r as Result; end(() => ('problem' in m ? reject(new Unfit(m.problem)) : resolve(m))) })
    child.once('error', () => end(() => reject(new Unfit('The part that reads documents could not start.'))))
    child.once('exit', () => end(() => reject(new Unfit('This file is damaged or far too large inside, so save it anew or split it.'))))
    child.send(job)
  })
}
/**
 * The folders that hold the program and the packages it needs, wherever the app is installed.
 * The data of the app may lie next to them, so never the folder above.
 */
function programIn(file: string): string[] {
  const packed = process.env.APP_PACKED_APP
  if (packed) return [path.dirname(file), path.join(packed, 'node_modules', 'pdfjs-dist')]
  const at = file.lastIndexOf(`${path.sep}packages${path.sep}`), own = at < 0 ? path.dirname(file) : file.slice(0, at + 10)
  try { return [own, path.dirname(path.dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json')))] } catch { return [own] }
}
