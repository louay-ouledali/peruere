import { createHash } from 'node:crypto'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { FOR_APP } from '../../src/phone/allowed.ts'
import { EngineImport } from '../../src/store/engine-import.ts'
import { LAPTOP } from '../tuning/samples.ts'
import { makeZip } from './make-archive.ts'

const probe = vi.hoisted(() => vi.fn())
vi.mock('node:child_process', async (original) => ({ ...await original<typeof import('node:child_process')>(), execFile: probe }))

const API = 'https://api.github.com/repos/person/engine/releases'
const ADDRESS = 'https://github.com/person/engine'
const server = process.platform === 'win32' ? 'llama-server.exe' : 'llama-server'
const binary = makeZip([{ name: server, data: 'fixture' }, { name: 'ggml-cpu.dll', data: 'fixture' }])
const sha = (data: Buffer) => 'sha256:' + createHash('sha256').update(data).digest('hex')
const asset = (id: number, name: string, bytes: Buffer, digest: string | null = sha(bytes)) => ({
  id, name, size: bytes.length, digest, state: 'uploaded', uploader: { login: 'builder' },
})
const release = (assets: unknown[]) => ({ tag_name: 'v-next', draft: false, published_at: '2026-12-30T01:00:00Z', author: { login: 'person' }, assets })
const net = vi.fn<typeof fetch>()
const keep = vi.fn()
let folder: string, importer: EngineImport

beforeEach(async () => {
  folder = await mkdtemp(path.join(tmpdir(), 'engine-import-'))
  importer = new EngineImport(folder, keep)
  keep.mockReset()
  probe.mockReset()
  net.mockReset()
  vi.stubGlobal('fetch', net)
})
afterEach(async () => {
  importer.close()
  vi.unstubAllGlobals()
  await rm(folder, { force: true, recursive: true })
})

it('lists compatible release assets and asks about exactly one file before fetching any bytes', async () => {
  net.mockResolvedValueOnce(Response.json([release([
    asset(1, 'engine-win-x64-cuda.zip', binary), asset(2, 'engine-linux-x64-cpu.zip', binary),
    asset(3, 'engine-win-arm64-cpu.zip', binary), asset(4, 'engine-win-x64-rocm.zip', binary),
    asset(5, 'future.tgz', binary, null),
  ])]))
  const { files } = await importer.list(ADDRESS, 1, LAPTOP)
  expect(files.map(({ name, fit }) => [name, fit])).toEqual([['engine-win-x64-cuda.zip', 'matches'], ['future.tgz', 'unknown']])
  const question = importer.question(files[1]!.id)
  expect(question.file).toMatchObject({ name: 'future.tgz', publisher: 'builder', bytes: binary.length, date: '2026-12-30T01:00:00.000Z', sha256: null, url: `${ADDRESS}/releases/download/v-next/future.tgz` })
  expect(question.warning).toMatch(/someone else.*cannot verify.*no checksum/)
  await expect(importer.install(files[1]!.id)).rejects.toThrow('confirm')
  expect(net).toHaveBeenCalledTimes(1)
  expect(probe).not.toHaveBeenCalled()
  expect(keep).not.toHaveBeenCalled()
})

it('verifies, unpacks and probes a chosen release, and stages it until the chat check succeeds', async () => {
  net.mockResolvedValueOnce(Response.json(release([asset(1, 'engine-win-x64-cpu.zip', binary)])))
    .mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: 'https://release-assets.githubusercontent.com/file' } }))
    .mockResolvedValueOnce(new Response(new Uint8Array(binary)))
    .mockResolvedValueOnce(new Response('LLM_ARCH_NAMES = { { LLM_ARCH_FUTURE, "future.family" } };'))
  probe.mockImplementation((_program, [flag], _options, callback) => callback(null, { stdout: flag === '--help' ? 'the help' : 'version: 20200', stderr: '' }))
  const { files } = await importer.list(`${ADDRESS}/releases/tag/v-next`, 1, LAPTOP)
  const { token } = importer.question(files[0]!.id)
  const engine = await importer.install(token)
  expect(net.mock.calls.slice(0, 3).map(([url]) => String(url))).toEqual([`${API}/tags/v-next`, `${API}/assets/1`, 'https://release-assets.githubusercontent.com/file'])
  expect(probe.mock.calls.map(([, args]) => args)).toEqual([['--help'], ['--version']])
  expect(engine).toMatchObject({ version: 'b20200', backend: 'cpu', program: server, families: ['future.family'], staged: true })
  expect(path.dirname(path.dirname(engine.folder))).toBe(folder)
  expect(keep).toHaveBeenCalledExactlyOnceWith(engine)
  await expect(importer.install(token)).rejects.toThrow('confirm')
  importer.accept(engine)
  expect(keep.mock.lastCall?.[0].staged).toBeUndefined()
})

it.each([
  ['wrong checksum', binary, 'sha256:' + '0'.repeat(64), /SHA-256/],
  ['traversal', makeZip([{ name: '../outside', data: 'fixture' }]), undefined, /isn't safe/],
  ['unsupported program', makeZip([{ name: 'other', data: 'fixture' }]), undefined, /Another server in Connections/],
  ['startup failure', binary, undefined, /could not start.*fixture failure/],
] as const)('cleans up a failed import with %s', async (_case, bytes, digest, error) => {
  net.mockResolvedValueOnce(Response.json([release([asset(1, 'engine-win-x64-cpu.zip', bytes, digest)])]))
    .mockResolvedValueOnce(new Response(new Uint8Array(bytes)))
  probe.mockImplementation((_program, _args, _options, callback) => callback(new Error('fixture failure')))
  const { files } = await importer.list(ADDRESS, 1, LAPTOP)
  await expect(importer.install(importer.question(files[0]!.id).token)).rejects.toThrow(error)
  expect(keep).not.toHaveBeenCalled()
  expect(await readdir(folder)).toEqual([])
})

it('rejects non-GitHub addresses, unsafe redirects and phone confirmations', async () => {
  await expect(importer.list('http://github.com/person/engine', 1, LAPTOP)).rejects.toThrow('HTTPS')
  await expect(importer.list('https://github.com@elsewhere.example/person/engine', 1, LAPTOP)).rejects.toThrow('HTTPS')
  expect(net).not.toHaveBeenCalled()
  net.mockResolvedValueOnce(Response.json([release([asset(1, 'engine-win-x64-cpu.zip', binary)])]))
    .mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/file' } }))
  const { files } = await importer.list(ADDRESS, 1, LAPTOP)
  const { token } = importer.question(files[0]!.id)
  for (const request of [{ address: ADDRESS }, { asset: files[0]!.id }, { confirm: token }, { use: 'github-123' }]) {
    expect(FOR_APP['engines.add']!.safeParse(request).success).toBe(false)
  }
  await expect(importer.install(token)).rejects.toThrow('unexpected address')
  expect(net).toHaveBeenCalledTimes(2)
})
