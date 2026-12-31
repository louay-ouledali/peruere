import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { allowedLicence, bundledParts, installerSize, licenceReport, listFiles, selectPackages, tooLarge } from '../pack.mjs'
import { wrongWith } from '../../../scripts/installer/make.mjs'
import { parts, right } from '../../../scripts/installer/bundled.ts'

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'peruere-pack-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  function file(path, value = '') {
    const target = join(root, path)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, value)
  }
  function pkg(name, fields = {}, code = '') {
    file(`node_modules/${name}/package.json`, JSON.stringify({ name, version: '1.0.0', license: 'MIT', main: 'index.js', ...fields }))
    file(`node_modules/${name}/index.js`, code)
  }
  return { root, file, pkg }
}

test('selects imported packages and keeps their Windows x64 runtime files', (t) => {
  const { root, file, pkg } = fixture(t)
  pkg('reader', { dependencies: { helper: '*', installer: '*' }, optionalDependencies: { linux: '*' } },
    "require('helper'); try { require('linux') } catch {}")
  pkg('helper')
  pkg('installer')
  pkg('linux', { os: ['linux'] })
  pkg('unrelated')
  for (const platform of ['win32-x64', 'win32-arm64', 'linux-x64']) {
    file(`node_modules/reader/prebuilds/${platform}/reader.node`)
  }
  file('node_modules/reader/test/runtime.js')
  const items = selectPackages(root, join(root, 'packages/desktop'), ['reader', 'reader/subpath'])
  assert.deepEqual(items.map((item) => item.name), ['reader', 'helper'])
  assert.deepEqual(items[0].files, ['index.js', 'package.json', 'prebuilds/win32-x64/reader.node'])
  assert.equal(items[1].destination, 'resources/app/node_modules/reader/node_modules/helper')
})

test('leaves out what a library fetched for a graphics card that nothing here uses', (t) => {
  const { root, file, pkg } = fixture(t)
  pkg('onnxruntime-node')
  const at = 'node_modules/onnxruntime-node/bin/napi-v6/linux/x64'
  for (const name of ['libonnxruntime.so.1', 'libonnxruntime_providers_shared.so', 'libonnxruntime_providers_cuda.so', 'libonnxruntime_providers_tensorrt.so', 'onnxruntime_binding.node']) file(`${at}/${name}`)
  const [item] = selectPackages(root, join(root, 'packages/desktop'), ['onnxruntime-node'], 'linux')
  assert.deepEqual(item.files.filter((f) => f.startsWith('bin/')).map((f) => f.split('/').at(-1)).sort(), ['libonnxruntime.so.1', 'libonnxruntime_providers_shared.so', 'onnxruntime_binding.node'])
})

test('requires an allowed licence and its text for each shipped package', (t) => {
  const { root, file, pkg } = fixture(t)
  pkg('bundled')
  pkg('closed')
  pkg('missing')
  file('node_modules/bundled/LICENSE', 'Example licence text')
  const lock = {
    'node_modules/bundled': { version: '1.0.0', dev: true, license: 'MIT OR GPL-3.0-only' },
    'node_modules/closed': { version: '1.0.0', license: 'MIT AND GPL-3.0-only' },
    'node_modules/missing': { version: '1.0.0', license: 'MIT' },
    'node_modules/build-tool': { version: '1.0.0', dev: true, license: 'MPL-2.0' },
  }
  const { sections, rejected } = licenceReport(root, lock, Object.keys(lock).slice(0, 3))
  assert.deepEqual(sections, ['bundled 1.0.0\nMIT OR GPL-3.0-only\n\nExample licence text'])
  assert.deepEqual(rejected, ['closed 1.0.0: MIT AND GPL-3.0-only', 'missing 1.0.0: licence text is missing'])
  assert.equal(allowedLicence('(MIT AND Zlib) OR MPL-2.0', 'example'), true)
  assert.equal(allowedLicence('MIT OR', 'example'), false)
  assert.equal(allowedLicence('OFL-1.1', '@fontsource-variable/inter'), true)
  assert.equal(allowedLicence('OFL-1.1', 'example'), false)
})

test('omits sensitive files, models, build leftovers and sources at any depth', (t) => {
  const { root, file } = fixture(t)
  for (const path of [
    '.data/settings.json', 'res/.env.local', 'res/.ENV', 'res/android-key/certificate',
    'res/keys/private.json', 'res/other/private-key.json', 'res/other/key.pem',
    'res/models/weights.bin', 'res/engines/program.exe', 'res/release/program.exe',
    'nested/model.onnx', 'nested/bundle.js.map', 'nested/src/example.js',
    'nested/main.test.js', 'nested/main.ts', 'nested/main.js', 'nested/icon.png',
  ]) file(path)
  assert.deepEqual(listFiles(root), ['nested/icon.png', 'nested/main.js'])
})

test('takes along every listed file with the right sum, and lists only whole parts', async (t) => {
  const { root, file } = fixture(t)
  const of = (to, text) => ({ to, bytes: Buffer.byteLength(text), sha256: createHash('sha256').update(text).digest('hex') })
  file('engine/a.zip', 'engine'); file('voice/b.bin', 'voice'); file('voice/c.bin', 'voicX')
  const listed = [
    { id: 'engine', kind: 'engine', version: '1', license: 'MIT', source: 's', files: [of('engine/a.zip', 'engine')] },
    { id: 'voice', kind: 'voice', version: '1', license: 'MIT', source: 's', files: [of('voice/b.bin', 'voice'), of('voice/c.bin', 'voice')] },
  ]
  const got = await bundledParts(listed, root, right)
  assert.deepEqual(got.files, ['engine/a.zip', 'voice/b.bin'])
  assert.deepEqual(got.list.map((p) => [p.id, p.files.map((f) => f.path)]), [['engine', ['engine/a.zip']]])
  assert.deepEqual(got.table, [{ part: 'engine', size: 6, missing: 0 }, { part: 'voice', size: 5, missing: 1 }])
})

test('stops when the installer would be larger than it may be', () => {
  assert.equal(tooLarge(installerSize(600_000_000, 400_000_000)), '')
  assert.match(tooLarge(installerSize(1_100_000_000, 400_000_000)), /may not be larger than 1,000,000,000/)
})

test('lists each part once, with a place for every file and a sum that can be one', () => {
  for (const os of ['windows', 'linux']) {
    const all = parts(os).flatMap((p) => p.files)
    assert.equal(new Set(all.map((f) => f.to)).size, all.length)
    for (const f of all) assert.match(f.sha256, /^[a-f0-9]{64}$/, f.to)
    assert.deepEqual([...new Set(parts(os).map((p) => p.kind))].sort(), ['engine', 'hearing', 'pictures', 'speech', 'voice'])
  }
})

test('says in one sentence when the packer failed or left no installer', () => {
  const exe = [{ name: 'Peruere-Setup-1.exe', bytes: 900_000_000 }]
  assert.equal(wrongWith(0, exe, 'win32'), '')
  assert.match(wrongWith(1, exe, 'win32'), /packer failed/)
  assert.match(wrongWith(0, [], 'win32'), /no \.exe file is there/)
  assert.match(wrongWith(0, [{ name: 'a.AppImage', bytes: 1 }], 'linux'), /no \.deb file is there/)
  assert.match(wrongWith(0, [{ name: 'a.exe', bytes: 1_100_000_000 }], 'win32'), /may not be larger/)
  assert.equal(wrongWith(0, [{ name: 'a.exe', bytes: 1_100_000_000 }], 'win32', true), '')
})
