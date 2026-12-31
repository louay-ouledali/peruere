import { mkdtemp, rmdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { installedRecipes } from '../src/draw/program.ts'
import { object } from '../src/draw/recipes.ts'

const folder = process.argv[2]
if (!folder) {
  console.error('Usage: node --experimental-strip-types packages/core/dev/picture-recipes.ts <folder containing sd-server.exe>')
  process.exitCode = 1
} else {
  const empty = await mkdtemp(path.join(tmpdir(), 'picture-recipes-'))
  try {
    const data = await installedRecipes(path.resolve(folder), empty, AbortSignal.timeout(5_000))
    const rows = object(data).recipes
    if (!Array.isArray(rows)) throw new Error('The picture server returned no recipe list within five seconds.')
    const ids = rows.map((row) => object(row).id).filter((id): id is string => typeof id === 'string')
    if (!ids.length) throw new Error('The picture server returned no recipe IDs.')
    for (const id of ids) console.log(id)
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e))
    process.exitCode = 1
  } finally { await rmdir(empty).catch(() => {}) }
}
