// Makes the installer of the system it runs on: build the app first, then  node scripts/installer/make.mjs <empty folder outside the repository>
// Windows gives one setup .exe, Linux an AppImage and a .deb. Nothing is published.
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { hasCompiler, wrap } from './windows.mjs'

const LIMIT = 1_000_000_000

/** What is wrong with what the packer left, in one sentence. Empty when the installer is there and may be as large as it is. `made`: the files it left, with their sizes. */
export function wrongWith(status, made, platform, tooLarge = false) {
  if (status !== 0) return 'The packer failed, so there is no installer. What it said stands above.'
  const wanted = platform === 'win32' ? ['.exe'] : ['.AppImage', '.deb']
  const missing = wanted.filter((end) => !made.some((f) => f.name.endsWith(end)))
  if (missing.length) return `The packer ended without an error, but no ${missing.join(' and no ')} file is there.`
  const large = made.find((f) => f.bytes > LIMIT)
  return large && !tooLarge ? `${large.name} is ${large.bytes.toLocaleString('en-US')} bytes, and an installer may not be larger than ${LIMIT.toLocaleString('en-US')}.` : ''
}

function make(target) {
  const root = resolve(import.meta.dirname, '../..')
  const run = (args, env) => spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit', env: { ...process.env, ...env } }).status
  const stop = (sentence) => { console.error(sentence); process.exit(1) }
  const builder = join(root, 'node_modules/electron-builder/cli.js')
  if (!target) stop('Name an empty folder outside the repository.')
  if (!existsSync(builder)) stop('electron-builder is not installed: run npm install first.')
  if (process.platform === 'win32' && !hasCompiler()) stop('The compiler of .NET Framework 4.8 is missing. Every Windows from 10 on brings it.')
  const staged = resolve(target, 'app'), out = resolve(target, 'installer')
  if (run(['packages/desktop/pack.mjs', staged]) !== 0) stop('The app could not be put together, so there is no installer. What went wrong stands above.')
  const status = run([builder, '--config', 'packages/desktop/installer/electron-builder.cjs', process.platform === 'win32' ? '--win' : '--linux', '--publish', 'never'], { PERUERE_STAGED: staged, PERUERE_OUT: out })
  const { version } = JSON.parse(readFileSync(join(root, 'packages/desktop/package.json'), 'utf8'))
  if (status === 0 && process.platform === 'win32') try { wrap(join(out, 'win-unpacked'), version, join(out, `Peruere-Setup-${version}.exe`)) } catch (e) { stop(`The app is there, but not the setup file around it: ${e.message}`) }
  const made = existsSync(out) ? readdirSync(out).filter((n) => /\.(exe|AppImage|deb)$/.test(n)).map((name) => ({ name, bytes: statSync(join(out, name)).size })) : []
  for (const f of made) console.log(`${f.bytes.toLocaleString('en-US')} bytes  ${f.name}`)
  const wrong = wrongWith(status, made, process.platform, !!process.env.PERUERE_TOO_LARGE)
  if (wrong) stop(wrong)
  console.log(`The installer is in ${out}`)
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) make(process.argv[2])
