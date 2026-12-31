import { constants, copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmdirSync, statfsSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const desktop = dirname(fileURLToPath(import.meta.url))
const repository = resolve(desktop, '../..')
const app = 'resources/app'
/** The system the folder is made for: the one it is made on. */
const here = process.platform === 'linux' ? 'linux' : 'win32'
const parts = {
  main: ['index.js', 'core.js', 'worker.js', 'reader.js', 'voice.js'],
  preload: ['index.cjs', 'bar.cjs', 'quick.cjs', 'perch.cjs', 'dictate.cjs'],
  renderer: ['index.html', 'bar.html', 'quick.html', 'perch.html', 'dictate.html', 'rewrite.html', 'glance.html'],
}
const json = (file) => JSON.parse(readFileSync(file, 'utf8'))
const portable = (path) => path.split(sep).join('/')
const inside = (parent, child) => {
  const path = relative(parent, child)
  return path === '' || (path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path))
}
const packageName = (id) => id.split('/').slice(0, id.startsWith('@') ? 2 : 1).join('/')

function entry(path) {
  try { return lstatSync(path) } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
}

function nearest(path) {
  const rest = []
  while (!entry(path)) {
    rest.unshift(basename(path))
    path = dirname(path)
  }
  return { ancestor: realpathSync(path), rest }
}

function targetFor(argument, repo) {
  const requested = resolve(argument)
  const { ancestor, rest } = nearest(requested)
  const target = join(ancestor, ...rest)
  if ([requested, target].some((path) => inside(repo, path))) {
    throw new Error('The target folder must be outside the repository.')
  }
  if (entry(requested) && (!entry(requested).isDirectory() || readdirSync(requested).length)) {
    throw new Error('The target must be an empty folder or a folder that does not exist.')
  }
  if (!lstatSync(ancestor).isDirectory()) {
    throw new Error('The target must be an empty folder or a folder that does not exist.')
  }
  const space = statfsSync(ancestor, { bigint: true })
  return { target, free: space.bavail * space.bsize }
}

const blockedNames = new Set([
  '.data', '.git', 'android-key', 'key', 'keys', 'model', 'models', 'engine', 'engines', 'release', 'node_modules',
  'test', 'tests', '__tests__', 'fixtures', 'coverage', 'src', 'source', 'sources',
])

export function mayCopy(path, os = 'win32') {
  // On Linux the runtime libraries of a package end in .so, with or without a number.
  return path.toLowerCase().split(/[\\/]/).every((part) => {
    const name = os === 'linux' ? part.replace(/\.so(?:\.\d+)*$/, '.shared') : part
    return !blockedNames.has(name) &&
    !name.startsWith('.env') &&
    !/^(?:id_(?:rsa|dsa|ecdsa|ed25519)|(?:api|private|signing|ssh)[._-]?keys?)(?:\.|$)/.test(name) &&
    !/\.(?:map|pem|key|pfx|p12|jks|keystore|gguf|ggml|onnx|ort|safetensors|ckpt|pt|pth|pdb|exp|lib|o|a|so(?:\.\d+)*|dylib|ts|tsx|c|cc|cpp|h|hpp|rs|gyp|vcxproj)$/.test(name) &&
    !/\.(?:test|spec)\.[^.]+$/.test(name)
  })
}

export function listFiles(folder, keep = () => true, os = 'win32') {
  const files = []
  function walk(at) {
    for (const item of readdirSync(join(folder, at), { withFileTypes: true })) {
      const path = at ? `${at}/${item.name}` : item.name
      if (!mayCopy(path, os) || !keep(path, item.isDirectory())) continue
      if (item.isDirectory()) walk(path)
      else if (item.isFile()) files.push(path)
    }
  }
  walk('')
  return files.sort()
}

const licenceName = /^(?:licen[cs]es?|copying)(?:[._ -]|$)/i
const noticeName = /^(?:licen[cs]es?|copying|notices?|third[ _-]?party[ _-]?(?:notices|licenses)|copyright)(?:[._ -]|$)/i

const foreign = {
  win32: /^(?:android|darwin|freebsd|linux|musl|openbsd|sunos|aix)(?:$|[-_])|^(?:win(?:32|10|64)[-_])?(?:arm64|armhf|arm|ia32|x86|loong64|riscv64|ppc64|s390x)$/,
  linux: /^(?:android|darwin|freebsd|win32|musl|openbsd|sunos|aix)(?:$|[-_])|^(?:linux[-_])?(?:arm64|armhf|arm|ia32|x86|loong64|riscv64d?|ppc64|s390x)$/,
}

function runtimeFile(name, path, directory, os = 'win32') {
  const bits = path.toLowerCase().split('/')
  if (bits.some((bit) => foreign[os].test(bit))) return false
  if (noticeName.test(basename(path)) || path === 'package.json') return true
  if (name.startsWith('@fontsource-variable/')) {
    return directory ? path === 'files' : /-latin(?:-ext)?-wght-normal\.woff2$/.test(path)
  }
  if (name === 'node-pty') {
    if (!['lib', 'prebuilds'].includes(bits[0]) || (os === 'win32' && path === 'lib/unixTerminal.js')) return false
  }
  if (name === 'koffi' && bits[0] !== 'build' && path !== 'index.js') return false
  if (name === 'onnxruntime-node' && bits[0] !== 'dist' && bits[0] !== 'bin') return false
  // On Linux it fetches 284 MB more for a graphics card. The voices and the ear run on the processor.
  if (name === 'onnxruntime-node' && /providers_(?:cuda|tensorrt)/.test(bits.at(-1))) return false
  if (name === 'onnxruntime-common' && bits[0] !== 'dist') return false
  if (name === 'pdfjs-dist') {
    if (['cmaps', 'iccs', 'standard_fonts', 'wasm'].includes(bits[0])) return true
    return directory ? ['legacy', 'legacy/build'].includes(path) : /^legacy\/build\/pdf(?:\.worker)?\.mjs$/.test(path)
  }
  if (/^(?:scripts?|docs?|examples?|typings?|types|benchmarks?)$/.test(bits[0])) return false
  return directory || /\.(?:[cm]?js|json|node|dll|exe|wasm)$/.test(path) || (os === 'linux' && /\.so(?:\.\d+)*$/.test(path))
}

function supports(values, actual) {
  return !values || (!values.includes(`!${actual}`) &&
    (values.includes(actual) || values.every((value) => value.startsWith('!'))))
}

function locate(repo, from, name) {
  if (!/^(?:@[a-z\d._-]+\/)?[a-z\d_-][a-z\d._-]*$/i.test(name)) {
    throw new Error(`Invalid package name: ${name}`)
  }
  for (let at = from; inside(repo, at); at = dirname(at)) {
    const folder = join(at, 'node_modules', name)
    if (existsSync(join(folder, 'package.json'))) {
      if (!inside(repo, realpathSync(folder))) throw new Error(`A package points outside the repository: ${name}`)
      return folder
    }
    if (at === repo) break
  }
}

// Inspect the JavaScript that will ship, so installer dependencies and native
// build headers declared in package manifests do not become runtime packages.
function references(files, folder) {
  const names = new Set()
  for (const file of files.filter((path) => /\.[cm]?js$/.test(path))) {
    const code = readFileSync(join(folder, file), 'utf8')
    for (const match of code.matchAll(/\b(?:require\s*\(\s*|import\s*(?:\(\s*)?|from\s*)['"]([^'"]+)['"]/g)) {
      names.add(packageName(match[1]))
    }
  }
  return names
}

export function selectPackages(repo, from, roots, os = 'win32') {
  const selected = []
  function add(name, origin, parent, ancestors, optional = false) {
    const folder = locate(repo, origin, name)
    if (!folder) {
      if (optional) return
      throw new Error(`A runtime package is missing: ${name}`)
    }
    const manifest = json(join(folder, 'package.json'))
    if (!supports(manifest.os, os) || !supports(manifest.cpu, 'x64')) {
      if (optional) return
      throw new Error(`A runtime package does not support ${os} x64: ${name}`)
    }
    if (ancestors.some((item) => item.name === name && item.folder === folder)) return
    const destination = `${parent}/node_modules/${name}`
    const files = listFiles(folder, (path, directory) => runtimeFile(name, path, directory, os), os)
    const item = { name, folder, destination, files }
    selected.push(item)
    const used = references(files, folder)
    const declared = { ...manifest.peerDependencies, ...manifest.dependencies, ...manifest.optionalDependencies }
    for (const dependency of Object.keys(declared).sort()) {
      if (!used.has(dependency)) continue
      // The reader deliberately runs without the optional PDF drawing library.
      if (name === 'pdfjs-dist' && dependency === '@napi-rs/canvas') continue
      add(dependency, folder, destination, [...ancestors, item],
        Object.hasOwn(manifest.optionalDependencies ?? {}, dependency) || manifest.peerDependenciesMeta?.[dependency]?.optional)
    }
  }
  for (const name of [...new Set(roots.map(packageName))].sort()) add(name, from, app, [])
  return selected
}

const allowed = /^(?:MIT|ISC|BSD(?:-[234]-Clause(?:-Clear)?)?|Apache-2\.0|0BSD|BlueOak-1\.0\.0|CC0-1\.0|Python-2\.0|Unlicense|Zlib)$/

export function allowedLicence(expression, name) {
  // AND binds more tightly than OR. Consume the full expression so malformed
  // metadata or an unsupported exception cannot pass on a partial match.
  const tokens = String(expression ?? '').match(/\(|\)|[^()\s]+/g) ?? []
  let at = 0
  let valid = true
  function term() {
    const token = tokens[at++]
    if (token === '(') {
      const value = choice()
      if (tokens[at++] !== ')') valid = false
      return value
    }
    if (!token || /^(?:AND|OR|WITH|\))$/.test(token)) valid = false
    let value = allowed.test(token ?? '') ||
      (name.startsWith('@fontsource') && /^OFL-1\.[01]$/.test(token ?? ''))
    if (tokens[at] === 'WITH') {
      at++
      if (!/^[\w.-]+$/.test(tokens[at++] ?? '') || /^(?:AND|OR|WITH)$/.test(tokens[at - 1])) valid = false
      value = false
    }
    return value
  }
  function together() {
    let value = term()
    while (tokens[at] === 'AND') { at++; value = term() && value }
    return value
  }
  function choice() {
    let value = together()
    while (tokens[at] === 'OR') { at++; value = together() || value }
    return value
  }
  const value = choice()
  return valid && at === tokens.length && value
}

export function licenceReport(repo, lock, folders, shippedNotices = new Map()) {
  const sections = []
  const rejected = []
  for (const key of [...new Set(folders)].sort()) {
    const record = lock[key]
    if (!record) { rejected.push(`No lock file entry for ${key || 'the app'}`); continue }
    const folder = join(repo, key)
    const manifest = json(join(folder, 'package.json'))
    const { name, version } = manifest
    const licence = record.license ?? manifest.license
    if (record.version !== version) { rejected.push(`Installed version differs from the lock file for ${name}`); continue }
    if (!allowedLicence(licence, name)) { rejected.push(`${name} ${version}: ${licence ?? 'licence unknown'}`); continue }
    const notices = new Set([
      ...readdirSync(folder, { withFileTypes: true })
        .filter((item) => item.isFile() && noticeName.test(item.name)).map((item) => item.name),
      ...(shippedNotices.get(key) ?? []),
    ])
    // The local workspaces use the repository licence.
    const texts = [...notices].sort().map((file) => ({
      file,
      text: readFileSync(join(folder, file), 'utf8').trim(),
    })).filter(({ text }) => text)
    if (!texts.some(({ file }) => !file.includes('/') && licenceName.test(file))) {
      if (/^packages\/[^/]+$/.test(key)) texts.unshift({ file: 'LICENSE', text: readFileSync(join(repo, 'LICENSE'), 'utf8').trim() })
      // A few packages come without their licence file. Theirs is written down in installer/notices.
      else if (entry(join(desktop, 'installer/notices', `${name}.txt`))) texts.unshift({ file: 'LICENSE', text: readFileSync(join(desktop, 'installer/notices', `${name}.txt`), 'utf8').trim() })
      else { rejected.push(`${name} ${version}: licence text is missing`); continue }
    }
    sections.push(`${name} ${version}\n${licence}\n\n${texts.map(({ text }) => text).join('\n\n')}`)
  }
  return { sections, rejected }
}

function lockOwner(lock, file) {
  if (isAbsolute(file) || file.split('/').includes('..')) throw new Error('The build inventory contains a path outside the repository.')
  for (let at = dirname(file); at !== '.'; at = dirname(at)) {
    const key = portable(at)
    if (lock[key]) return lock[key].link ? lock[key].resolved : key
  }
  if (/(?:^|\/)node_modules\//.test(file)) throw new Error(`No lock file entry for build input ${file}`)
}

function buildInventory() {
  const out = join(desktop, 'out')
  const inventories = []
  for (const [part, files] of Object.entries(parts)) {
    if (files.some((file) => !entry(join(out, part, file))?.isFile())) {
      throw new Error('A finished desktop build is required in packages/desktop/out.')
    }
    const inventory = join(out, part, 'pack-inventory.json')
    if (!entry(inventory)?.isFile()) {
      throw new Error('The desktop build has no package inventory. Build the desktop app again.')
    }
    const contents = json(inventory)
    if (![contents.inputs, contents.external].every((list) => Array.isArray(list) && list.every((id) => typeof id === 'string'))) {
      throw new Error('The desktop build package inventory is invalid.')
    }
    inventories.push(contents)
  }
  return { out, inventories }
}

function writePack(target, files) {
  const dirs = []
  const written = []
  function make(folder) {
    if (existsSync(folder)) return
    make(dirname(folder))
    mkdirSync(folder)
    dirs.push(folder)
  }
  try {
    make(target)
    if (readdirSync(target).length) throw new Error('The target folder must be empty.')
    for (const file of files) {
      const path = join(target, file.path)
      make(dirname(path))
      if (file.source) copyFileSync(file.source, path, constants.COPYFILE_EXCL)
      else {
        // Claim the file before writing so a partial write can be removed.
        writeFileSync(path, '', { flag: 'wx' })
        written.push(path)
        writeFileSync(path, file.text)
        continue
      }
      written.push(path)
    }
  } catch (error) {
    for (const path of written.reverse()) { try { unlinkSync(path) } catch { /* Leave files we cannot remove. */ } }
    for (const dir of dirs.reverse()) { try { rmdirSync(dir) } catch { /* Leave directories that are in use. */ } }
    throw error
  }
}

/** The largest the finished installer may be. */
const LIMIT = 1_000_000_000
/** About how large the installer gets: models and voices hardly get smaller when pressed together, the app gets to about a third. */
export const installerSize = (parts, app) => parts + Math.round(app * 0.3)
export const tooLarge = (bytes) => bytes > LIMIT ? `The installer would be about ${bytes.toLocaleString('en-US')} bytes, and it may not be larger than ${LIMIT.toLocaleString('en-US')}. Set PERUERE_TOO_LARGE=1 to make it all the same.` : ''

/** What of the listed parts lies in `brought` with the right sum: the files to copy, the list for the app (only whole parts) and a table. */
export async function bundledParts(listed, brought, right) {
  const files = [], list = [], table = []
  for (const part of listed) {
    const there = []
    for (const of of part.files) if (await right(join(brought, of.to), of)) there.push({ path: of.to, bytes: of.bytes, sha256: of.sha256 })
    files.push(...there.map((f) => f.path))
    table.push({ part: part.id, size: there.reduce((n, f) => n + f.bytes, 0), missing: part.files.length - there.length })
    if (there.length === part.files.length) list.push({ id: part.id, kind: part.kind, version: part.version, license: part.license, source: part.source, files: there })
  }
  return { files, list, table }
}

async function pack(argument) {
  const { out, inventories } = buildInventory()
  if (!argument || process.argv.length !== 3) throw new Error('Use node packages/desktop/pack.mjs followed by the path to an empty folder.')
  const { target, free } = targetFor(argument, realpathSync(repository))
  if (free < 2_000_000_000n) throw new Error('The target drive needs at least 2 GB of free space.')

  const electron = join(repository, 'node_modules/electron/dist')
  const program = here === 'win32' ? 'electron.exe' : 'electron'
  if (!entry(join(electron, program))?.isFile()) throw new Error('The local Electron distribution is missing.')
  const exe = readFileSync(join(electron, program))
  const header = here === 'win32' && exe.length >= 64 ? exe.readUInt32LE(60) : 0
  const windows = () => exe.toString('ascii', 0, 2) === 'MZ' && header >= 64 && header + 6 <= exe.length && exe.readUInt32LE(header) === 0x4550 && exe.readUInt16LE(header + 4) === 0x8664
  const linux = () => exe.length > 20 && exe.readUInt32BE(0) === 0x7f454c46 && exe.readUInt16LE(18) === 0x3e
  if (!(here === 'win32' ? windows() : linux())) throw new Error('The local Electron distribution must be for this system, x64.')
  for (const notice of ['LICENSE', 'LICENSES.chromium.html']) {
    if (!entry(join(electron, notice))?.isFile()) throw new Error(`The Electron distribution is missing ${notice}.`)
  }

  const lock = json(join(repository, 'package-lock.json')).packages
  const external = inventories.flatMap((inventory) => inventory.external)
    .filter((id) => !['bufferutil', 'utf-8-validate'].includes(id))
  const packages = selectPackages(repository, desktop, external, here)
  const owners = inventories.flatMap((inventory) => inventory.inputs).map((id) => lockOwner(lock, id)).filter(Boolean)
  const notices = new Map()
  for (const item of packages) {
    const key = portable(relative(repository, item.folder))
    owners.push(key)
    notices.set(key, item.files.filter((file) => noticeName.test(basename(file))))
  }
  owners.push('packages/desktop')
  const licences = licenceReport(repository, lock, owners, notices)
  const electronVersion = readFileSync(join(electron, 'version'), 'utf8').trim().replace(/^v/, '')
  if (electronVersion !== lock['node_modules/electron']?.version) {
    throw new Error('The local Electron distribution version differs from the lock file.')
  }
  if (!allowedLicence(lock['node_modules/electron']?.license, 'electron')) {
    licences.rejected.push(`Electron ${electronVersion}: licence is not allowed`)
  }
  if (licences.rejected.length) throw new Error(`Licence check failed.\n${licences.rejected.join('\n')}`)

  const plan = []
  function copy(folder, file, path) {
    const source = join(folder, file)
    plan.push({ source, path, size: lstatSync(source).size })
  }
  function write(path, text) {
    plan.push({ path, text, size: Buffer.byteLength(text) })
  }
  for (const file of listFiles(electron, (path) => path !== 'resources/default_app.asar', here)) {
    copy(electron, file, file === 'electron.exe' ? 'Peruere.exe' : file === 'electron' ? 'peruere' : file)
  }
  for (const file of listFiles(out, (path) => basename(path) !== 'pack-inventory.json')) copy(out, file, `${app}/out/${file}`)
  const resources = join(desktop, 'resources')
  for (const file of listFiles(resources)) copy(resources, file, `${app}/resources/${file}`)
  for (const item of packages) {
    for (const file of item.files) copy(item.folder, file, `${item.destination}/${file}`)
  }
  const { version, main, type } = json(join(desktop, 'package.json'))
  write(`${app}/package.json`, JSON.stringify({ name: 'peruere', productName: 'Peruere', version, description: 'AI models on your own computer', author: 'Louay Ouledali', main, type, /* So that Linux knows whose window it is. */ desktopName: 'peruere.desktop' }, null, 2) + '\n')
  // The small parts that come inside (scripts/installer/bundled.ts). Only the very files, checked by their sums, and one list of them for the app.
  const { parts, right } = await import('../../scripts/installer/bundled.ts')
  const brought = join(desktop, 'bundled')
  const { files: inside, list, table } = await bundledParts(parts(here === 'win32' ? 'windows' : 'linux'), brought, right)
  for (const path of inside) copy(brought, path, `resources/bundled/${path}`)
  write('resources/bundled/parts.json', JSON.stringify(list, null, 2) + '\n')
  const electronText = readFileSync(join(electron, 'LICENSE'), 'utf8').trim()
  write('licences.txt', [...licences.sections, `Electron ${electronVersion}\nMIT\n\n${electronText}`,
    readFileSync(join(desktop, 'src/renderer/src/logos/LICENSE.txt'), 'utf8').trim(),
    'The Chromium licences are in LICENSES.chromium.html beside this file.', ...(inside.length ? [readFileSync(join(desktop, 'installer/licences-bundled.txt'), 'utf8').trim()] : [])].join('\n\n\n') + '\n')
  const size = plan.reduce((total, file) => total + file.size, 0)
  if (BigInt(size) > free) throw new Error('There is not enough space for the desktop folder.')
  const within = table.reduce((n, p) => n + p.size, 0)
  console.log('Parts that come inside:')
  for (const p of table) console.log(`${p.size.toLocaleString('en-US').padStart(15)}  ${p.part}${p.missing ? `, ${p.missing} files are not there` : ''}`)
  console.log(`${(size - within).toLocaleString('en-US').padStart(15)}  the app itself, not yet pressed together`)
  const installer = installerSize(within, size - within)
  if (installer > LIMIT && !process.env.PERUERE_TOO_LARGE) throw new Error(tooLarge(installer))
  writePack(target, plan)

  const bytes = (number) => `${number.toLocaleString('en-US')} bytes`
  console.log(`Folder size: ${bytes(size)}`)
  console.log('Largest files:')
  for (const file of plan.sort((a, b) => b.size - a.size).slice(0, 10)) console.log(`${bytes(file.size)}  ${file.path}`)
  console.log('This package is unsigned.')
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { await pack(process.argv[2]) } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
