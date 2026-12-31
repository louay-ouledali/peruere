import { afterEach, beforeEach, expect, it } from 'vitest'
import type { ServerResponse } from 'node:http'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { EngineBuild } from '@app/shared'
import { openShelf } from '../../src/store/index.ts'
import { buildFrom, isOfficial, newer } from '../../src/store/releases.ts'
import { localServer } from './local-server.ts'

const AT = 'https://github.com/ggml-org/llama.cpp/releases/download', SUM = 'b'.repeat(64)
const base: EngineBuild = { id: 'llama.cpp-b100-win', engine: 'llama.cpp', version: 'b100', os: 'windows', arch: 'x64', backend: 'cuda', vendors: ['nvidia'], files: [{ name: 'llama-b100-bin.zip', url: `${AT}/b100/llama-b100-bin.zip`, bytes: 5, sha256: 'a'.repeat(64) }, { name: 'cudart-bin.zip', url: `${AT}/b100/cudart-bin.zip`, bytes: 5, sha256: 'a'.repeat(64) }] }
const asset = (v: string, name: string, more: object = {}) => ({ name, state: 'uploaded', size: 7, digest: `sha256:${SUM}`, browser_download_url: `${AT}/${v}/${name}`, ...more })
const release = (v: string, more: object = {}, first: object = {}) => ({ tag_name: v, draft: false, prerelease: false, published_at: '2026-12-25T10:00:00Z', body: `<details open>\n\ncuda : faster (#1)\n\n</details>\n\n**macOS/iOS:**\n- [x](https://evil.example)`, assets: [asset(v, `llama-${v}-bin.zip`, first), asset(v, 'cudart-bin.zip')], ...more })
let web: Awaited<ReturnType<typeof localServer>>
beforeEach(async () => { web = await localServer() })
afterEach(() => web.close())
const answer = (...all: unknown[]) => { for (const n of [1, 2]) web.special.set(`/repos/ggml-org/llama.cpp/releases?per_page=30&page=${n}`, (_, r) => { r.end(JSON.stringify(n === 1 ? all : [])) }) }
const ask = () => newer(base, { origin: web.origin, allowed: web.allowed })

it('finds the newest version that is complete, with the notes since then', async () => {
  answer(release('b103', { assets: [] }), release('b102'), release('b101'), release('b100'), release('b99'))
  const n = (await ask())!
  expect(n.build).toMatchObject({ id: 'llama.cpp-b102-win', version: 'b102', files: [{ name: 'llama-b102-bin.zip', url: `${AT}/b102/llama-b102-bin.zip`, bytes: 7, sha256: SUM }, { name: 'cudart-bin.zip' }] })
  expect(n.since).toEqual([{ version: 'b102', date: '2026-12-25', url: 'https://github.com/ggml-org/llama.cpp/releases/tag/b102', note: 'cuda : faster' }, expect.objectContaining({ version: 'b101' })])
  expect(isOfficial(n.build)).toBe(true)
  answer(release('b100'))
  expect(await ask()).toBeNull()
})
it('refuses files from another place, without a sum, or not published', async () => {
  for (const first of [{ browser_download_url: `${AT.replace('ggml-org', 'ggm1-org')}/b102/llama-b102-bin.zip` }, { browser_download_url: `https://github.com.evil.example/x` }, { digest: null }, { digest: `md5:${SUM}` }, { digest: 'sha256:abc' }, { size: -1 }, { size: '7' }, { size: 9e12 }, { state: 'starter' }, { name: 'llama-b102-bin.zip.exe' }]) expect(buildFrom(base, release('b102', {}, first)), JSON.stringify(first)).toBeNull()
  for (const more of [{ draft: true }, { tag_name: 'b102/../../x' }, { tag_name: 'latest' }, { assets: 'x' }]) expect(buildFrom(base, release('b102', more)), JSON.stringify(more)).toBeNull()
  answer(release('b102', {}, { digest: null }))
  await expect(ask()).rejects.toThrow(/Nothing was taken/)
})
it('takes a version its maker calls a prerelease, because all of them are', () => { expect(buildFrom(base, release('b102', { prerelease: true }))?.version).toBe('b102') })
it('keeps only plain words of a note: no people, addresses or files', async () => {
  answer(release('b102', { body: `<details open>\n\ncuda : faster (#1)\nCo-authored-by: Some One <some@one.example>\nAsk other@one.example or see https://evil.example/x\n${'long '.repeat(900)}</details>\n**Files:** evil` }), release('b101', { body: { evil: true } }), release('b103', { assets: [], body: 'x' }), null, 7, { tag_name: { a: 1 } })
  const [first, second] = (await ask())!.since
  expect(first!.note).toMatch(/^cuda : faster Ask/); expect(first!.note).not.toMatch(/@|Some One|evil|https/); expect(first!.note.length).toBeLessThanOrEqual(300); expect(second!.note).toBe('')
  answer(release('b102', { body: '<details open>\n\nggml : fuse sweeps (#2)\n\n* ggml : fuse sweeps\n\nA small speedup.\n</details>' }))
  expect((await ask())!.since[0]!.note).toBe('ggml : fuse sweeps A small speedup.')
})
it.each<[string, (r: ServerResponse) => void, RegExp]>([
  ['a rate limit', (r) => r.writeHead(429, { 'retry-after': '600' }).end(), /GitHub asks for a break.*in 10 minutes/],
  ['another host', (r) => r.writeHead(302, { location: 'https://evil.example/releases' }).end(), /evil\.example, which is not an official source/],
  ['a broken answer', (r) => r.end('[{"tag_name": "b1'), /can't read/],
  ['something else than a list', (r) => r.end('{"tag_name":"b999"}'), /doesn't understand/],
  ['an endless answer', (r) => { const more = (): void => { while (r.write(Buffer.alloc(1e6, 32))); r.once('drain', more) }; more() }, /far too long/],
])('takes nothing from %s', async (_, say, why) => {
  web.special.set('/repos/ggml-org/llama.cpp/releases?per_page=30&page=1', (_q, r) => say(r))
  await expect(ask()).rejects.toThrow(why)
})
it('names GitHub when it doesn\'t answer', async () => {
  web.special.set('/repos/ggml-org/llama.cpp/releases?per_page=30&page=1', (_, r) => { r.writeHead(403).end() })
  await expect(ask()).rejects.toThrow(/too much was asked/)
})
it('keeps what it found, and reads only official builds back', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'releases-')), open = () => openShelf(folder, { engineBuilds: () => [base], releases: { origin: web.origin, allowed: web.allowed } })
  try {
    answer(release('b102'))
    const shelf = await open()
    await shelf.newerEngine!(base)
    // The one the app suggests by itself stays the one it was tested with.
    expect(shelf.engineBuilds().map((b) => b.version)).toEqual(['b100'])
    const [good] = JSON.parse(readFileSync(join(folder, 'builds.json'), 'utf8')) as EngineBuild[]
    await shelf.close()
    const evil = { ...good!, id: 'llama.cpp-b102-evil', files: [{ ...good!.files[0]!, url: 'https://github.com/evil/llama.cpp/releases/download/b102/llama-b102-bin.zip' }] }
    expect(isOfficial(evil)).toBe(false); expect(isOfficial({ ...good!, id: 'llama.cpp-../../x' })).toBe(false)
    writeFileSync(join(folder, 'builds.json'), JSON.stringify([evil]))
    const again = await open()
    await expect(again.download({ engineId: evil.id }, folder)).rejects.toThrow(/not in the store/)
    await again.close()
  } finally { rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) }
})
