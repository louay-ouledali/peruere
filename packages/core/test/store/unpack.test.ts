import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { unpack, UnpackError } from '../../src/store/unpack.ts'
import { makeTar, makeZip, type Item } from './make-archive.ts'

let base: string
let into: string
beforeEach(() => { base = mkdtempSync(path.join(tmpdir(), 'unpack-')); into = path.join(base, 'in', 'engine'); rmSync(path.dirname(into), { recursive: true, force: true }); writeFileSync(path.join(base, 'outside'), 'untouched') })
afterEach(() => rmSync(base, { recursive: true, force: true }))
const put = (name: string, data: Buffer): string => { const f = path.join(base, name); writeFileSync(f, data); return f }
const go = async (...files: string[]) => { const { mkdirSync } = await import('node:fs'); mkdirSync(path.dirname(into), { recursive: true }); await unpack(files, into) }
const big = Buffer.alloc(300_000, 'engine ')

it('unpacks a flat zip, packed and stored, with folders and empty files', async () => {
  await go(put('a.zip', makeZip([{ name: 'llama-server.exe', data: big }, { name: 'lib/', mode: 0o040755 }, { name: 'lib/x.dll', data: 'x', stored: true }, { name: 'empty' }])))
  expect(readFileSync(path.join(into, 'llama-server.exe')).equals(big)).toBe(true)
  expect(readFileSync(path.join(into, 'lib/x.dll'), 'utf8')).toBe('x')
  expect(statSync(path.join(into, 'empty')).size).toBe(0)
})
it('puts two tar files with different top folders into one, with their links', async () => {
  await go(put('a.tar.gz', makeTar([{ name: 'llama-b1/', type: '5' }, { name: 'llama-b1/llama-server', data: big, mode: 0o755 }, { name: 'llama-b1/libggml.so', type: '2', link: 'libggml.so.0' }, { name: 'llama-b1/libggml.so.0', type: '2', link: 'libggml.so.0.1' }, { name: 'llama-b1/libggml.so.0.1', data: 'lib' }])),
    put('b.tar.gz', makeTar([{ name: 'cudart-b1/', type: '5' }, { name: 'cudart-b1/libcudart.so', data: 'cuda' }])))
  expect(readdirSync(into).sort()).toEqual(['libcudart.so', 'libggml.so', 'libggml.so.0', 'libggml.so.0.1', 'llama-server'])
  expect(readFileSync(path.join(into, 'libggml.so'), 'utf8')).toBe('lib')
  if (process.platform !== 'win32') expect(statSync(path.join(into, 'llama-server')).mode & 0o111).not.toBe(0)
})
it('reads long names in both tar styles', async () => {
  const long = `top/${'n'.repeat(120)}`
  const line = ` path=${long}2\n`
  const length = line.length + 3
  await go(put('a.tgz', makeTar([{ name: 'top/', type: '5' }, { name: 'x', type: 'L', data: `${long}\0` }, { name: 'short', data: '1' }, { name: 'x', type: 'x', data: `${length}${line}` }, { name: 'short', data: '2' }])))
  expect(readdirSync(into).sort()).toEqual(['n'.repeat(120), `${'n'.repeat(120)}2`])
})

const names = ['../outside', 'a/../../outside', '/outside', '\\outside', '..\\outside', 'C:/outside', 'C:outside', 'a:stream', 'con', 'NUL.txt', 'dot.', 'a\u0001b', '//server/share/x']
it.each(names)('refuses the name %j in both kinds', async (name) => {
  await expect(go(put('a.zip', makeZip([{ name, data: 'bad' }])))).rejects.toThrow(UnpackError)
  rmSync(into, { recursive: true, force: true })
  await expect(go(put('a.tar.gz', makeTar([{ name, data: 'bad' }])))).rejects.toThrow(UnpackError)
  expect(readFileSync(path.join(base, 'outside'), 'utf8')).toBe('untouched')
})
const tars: [string, Item[]][] = [
  ['a link to the outside', [{ name: 'l', type: '2', link: '../../outside' }]],
  ['a link to a full path', [{ name: 'l', type: '2', link: '/etc/passwd' }]],
  ['a hard link to the outside', [{ name: 'l', type: '1', link: '../outside' }]],
  ['a link that leaves and comes back', [{ name: 'f', data: 'x' }, { name: 'l', type: '2', link: '../engine/f' }]],
  ['a link to nothing', [{ name: 'l', type: '2', link: 'missing' }]],
  ['links in a circle', [{ name: 'a', type: '2', link: 'b' }, { name: 'b', type: '2', link: 'a' }]],
  ['a link to a folder, and a file through it', [{ name: 'd/', type: '5' }, { name: 'l', type: '2', link: 'd' }, { name: 'l/f', data: 'x' }]],
  ['a device', [{ name: 'dev', type: '3' }]],
]
it.each(tars)('refuses %s', async (_, items) => {
  await expect(go(put('a.tar.gz', makeTar(items)))).rejects.toThrow(UnpackError)
  expect(readFileSync(path.join(base, 'outside'), 'utf8')).toBe('untouched')
})
it('refuses links, wrong sums, wrong sizes and secret entries in a zip', async () => {
  for (const item of [{ name: 'l', data: '../../outside', mode: 0o120777 }, { name: 'f', data: 'abc', crc: 1 }, { name: 'f', data: big, bytes: 10 }, { name: 'f', data: 'abc', bytes: 10 }, { name: 'f', data: 'abc', flags: 1 }, { name: 'f', data: 'x', bytes: 4e9 }]) {
    await expect(go(put('a.zip', makeZip([item]))), JSON.stringify(item).slice(0, 80)).rejects.toThrow(UnpackError)
    rmSync(into, { recursive: true, force: true })
  }
})
it('refuses archives that are cut off or are something else', async () => {
  const zip = makeZip([{ name: 'f', data: big }])
  const tar = makeTar([{ name: 'f', data: big }])
  for (const [name, data] of [['a.zip', zip.subarray(0, -30)], ['a.zip', Buffer.from('hello')], ['a.zip', Buffer.alloc(0)], ['a.tar.gz', tar.subarray(0, -40)], ['a.tar.gz', Buffer.from('hello')], ['a.tar.gz', Buffer.alloc(0)], ['a.7z', zip]] as const) {
    await expect(go(put(name, Buffer.from(data))), `${name} ${data.length}`).rejects.toThrow(UnpackError)
    rmSync(into, { recursive: true, force: true })
  }
})
it('stops when asked and never mixes into a folder that exists', async () => {
  const file = put('a.zip', makeZip([{ name: 'f', data: 'x' }]))
  await go(file)
  await expect(unpack([file], into)).rejects.toThrow()
  await expect(unpack([file], path.join(base, 'other'), AbortSignal.abort())).rejects.toThrow()
  expect(existsSync(path.join(base, 'other', 'f'))).toBe(false)
})
