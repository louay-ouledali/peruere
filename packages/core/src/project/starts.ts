import { existsSync } from 'node:fs'
import path from 'node:path'
import type { StartWay } from '@app/shared'
import type { Place } from '../agent/place.ts'
import { scriptsOf } from '../plan/files.ts'
import { smallText } from '../util/small.ts'

/** Names that start something which goes on running, the best first. */
const NAMES = ['dev', 'start', 'serve', 'develop', 'preview', 'storybook']
/** How this project is started, as far as its own files say so. Nothing is run to find out. */
export function startsOf(place: Place): StartWay[] {
  const has = (n: string): boolean => existsSync(path.join(place.root, n)), read = (n: string): string => smallText(path.join(place.root, n))
  const out: StartWay[] = [], scripts = scriptsOf(place), by = has('pnpm-lock.yaml') ? 'pnpm' : has('yarn.lock') ? 'yarn' : has('bun.lock') || has('bun.lockb') ? 'bun' : 'npm'
  let pack: { dependencies?: object; devDependencies?: object } = {}
  try { pack = (JSON.parse(read('package.json')) as typeof pack | null) ?? {} } catch { /* None, or one that nobody can read. */ }
  // Its packages can also lie further up, when the project is a part of a bigger one.
  const wants = Object.keys({ ...pack.dependencies, ...pack.devDependencies }).length > 0, lacks = wants && !['.', '..', '../..'].some((d) => has(path.join(d, 'node_modules'))) && !has('.pnp.cjs')
  for (const name of NAMES) if (scripts[name]) out.push({ command: name === 'start' && by !== 'bun' ? `${by} start` : `${by} run ${name}`, ...(lacks ? { lacks: true as const } : {}) })
  if (has('manage.py') && /django/i.test(read('manage.py'))) out.push({ command: 'python manage.py runserver' })
  for (const f of ['main.py', 'app.py']) {
    const m = /^(\w+)\s*=\s*(FastAPI|Flask)\(/m.exec(read(f)), module = f.slice(0, -3)
    if (m) { out.push({ command: m[2] === 'FastAPI' ? `python -m uvicorn ${module}:${m[1]} --reload` : `python -m flask --app ${module} run` }); break }
  }
  if (has('Cargo.toml') && has('src/main.rs')) out.push({ command: 'cargo run' })
  if (has('go.mod') && has('main.go')) out.push({ command: 'go run .' })
  return out.slice(0, 4)
}
