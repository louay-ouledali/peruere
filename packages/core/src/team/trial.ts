import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, constants } from 'node:fs'
import { copyFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { run, shorten, type Shell } from '../agent/run.ts'
import type { Repo } from './git.ts'

const MOST = 150_000, SECONDS = 600

/** What the user's own project calls its tests. Never read from a teammate's copy. */
export function testCommand(top: string): string | null {
  try { const p = JSON.parse(readFileSync(path.join(top, 'package.json'), 'utf8')) as { scripts?: Record<string, unknown> }; if (typeof p.scripts?.test === 'string' && !/no test specified/.test(p.scripts.test)) return 'npm test' } catch { /* another kind of project */ }
  return existsSync(path.join(top, 'Cargo.toml')) ? 'cargo test' : existsSync(path.join(top, 'go.mod')) ? 'go test ./...' : existsSync(path.join(top, 'pytest.ini')) || existsSync(path.join(top, 'pyproject.toml')) ? 'python -m pytest' : null
}

/** Packages are copied, not linked: what the tests write must not reach the user's project. Links between packages of the project lead into the copy. */
async function packages(top: string, into: string): Promise<void> {
  let count = 0
  const copy = async (from: string, to: string): Promise<void> => {
    mkdirSync(to, { recursive: true })
    const files: string[] = []
    for (const e of readdirSync(from, { withFileTypes: true })) {
      if (++count > MOST) throw new Error('The packages of this project are too many to copy. Put the installation into the command, for example npm ci; npm test.')
      const a = path.join(from, e.name), b = path.join(to, e.name)
      if (e.isSymbolicLink() || lstatSync(a).isSymbolicLink()) {
        let real: string
        try { real = realpathSync.native(a) } catch { continue }
        const inside = path.relative(top, real)
        if (inside.startsWith('..') || path.isAbsolute(inside)) continue
        const target = path.join(into, inside)
        if (lstatSync(real).isDirectory()) symlinkSync(target, b, 'junction'); else cpSync(real, b)
      } else if (e.isDirectory()) await copy(a, b)
      else if (e.isFile()) files.push(e.name)
    }
    for (let i = 0; i < files.length; i += 32) await Promise.all(files.slice(i, i + 32).map((f) => copyFile(path.join(from, f), path.join(to, f), constants.COPYFILE_FICLONE)))
  }
  const look = async (at: string, depth: number): Promise<void> => {
    for (const e of readdirSync(path.join(top, at), { withFileTypes: true })) {
      if (!e.isDirectory() || e.name === '.git') continue
      const inner = path.join(at, e.name)
      if (e.name === 'node_modules') await copy(path.join(top, inner), path.join(into, inner))
      else if (depth < 2 && existsSync(path.join(into, inner))) await look(inner, depth + 1)
    }
  }
  await look('', 0)
}

/** Runs the user's test command on a merged copy in a folder of its own, which is gone afterwards. It runs a teammate's code, so it is only called after a yes. */
export async function tryOut(repo: Repo, tree: string, command: string, signal: AbortSignal, shell?: Shell): Promise<{ ok: boolean; output: string }> {
  const folder = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'trial-')))
  try {
    await repo.unpack(tree, folder)
    await packages(repo.top, folder)
    const r = await run(command, folder, { seconds: SECONDS, signal, ...(shell ? { shell } : {}) })
    const output = shorten(r.output, 6_000).replaceAll(folder, '.')
    if (r.ended === 'user') return { ok: false, output: `${output}\n[Stopped.]` }
    if (r.ended === 'time') return { ok: false, output: `${output}\n[Stopped after ${SECONDS / 60} minutes.]` }
    return { ok: r.code === 0, output }
  } finally { rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) }
}
