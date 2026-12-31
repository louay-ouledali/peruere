import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { partAllowed, PARTS, Parts, type PartFiles } from '../../src/talk/parts.ts'
import { localServer, until } from '../store/local-server.ts'

let base: string, web: Awaited<ReturnType<typeof localServer>>, open: Parts[]
beforeEach(async () => { base = mkdtempSync(path.join(tmpdir(), 'parts-')); web = await localServer(); open = [] })
afterEach(async () => { await Promise.all(open.map((p) => p.close())); await web.close(); rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) })
const make = (): Parts => {
  const files = PARTS.map((f) => web.add(f.name, Buffer.from(`content of ${f.name}`))) as PartFiles
  const p = new Parts({ folder: path.join(base, 'app'), modelsFolder: () => path.join(base, 'models'), onChange: () => {}, files, downloads: { allowed: web.allowed, freeSpace: async () => 1e12, retryMs: [5] } })
  open.push(p)
  return p
}

it('opens only the exact addresses of the list', () => {
  for (const f of PARTS) expect(partAllowed(new URL(f.url)), f.url).toBe(true)
  const gold = PARTS[3].url
  for (const name of ['gb_gold', 'gb_silver']) expect(partAllowed(new URL(gold.replace('us_gold', name)))).toBe(true)
  for (const u of [gold.replace('hexgrad', 'evil'), gold.replace('us_gold', 'gb_extra'), gold.replace('fba12365', 'main'), `${gold}?x=1`, `${gold}#x`, gold.replace('https:', 'http:'), gold.replace('raw.githubusercontent.com', 'raw.githubusercontent.com.evil.example'), gold.replace('https://', 'https://a@'), 'https://raw.githubusercontent.com/']) expect(partAllowed(new URL(u)), u).toBe(false)
})
it('names six different files that can be checked', () => {
  expect(new Set(PARTS.map((f) => f.name)).size).toBe(6)
  for (const f of PARTS) { expect(f.sha256).toMatch(/^[0-9a-f]{64}$/); expect(f.url).toMatch(/\/[0-9a-f]{40}\//) }
})
it('fetches all six as one thing, finds them again, and deletes only its own', async () => {
  const p = make()
  expect(p.status().state).toBe('missing'); expect(p.files()).toBeNull()
  await p.download()
  await until(() => p.status().state === 'ready')
  const at = p.files()!
  expect(path.basename(at.model)).toBe('model_fp16.onnx'); expect(at.words.map((w) => path.basename(w))).toEqual(['us_gold.json', 'us_silver.json']); expect(path.basename(at.ears)).toBe('silero_vad_16k_op15.onnx')
  expect(make().status().state).toBe('ready')
  await expect(p.download()).rejects.toThrow(/already/)
  const own = path.join(path.dirname(at.model), 'mine.txt')
  writeFileSync(own, 'x')
  await p.remove()
  expect([existsSync(at.model), existsSync(at.ears), existsSync(own), p.status().state]).toEqual([false, false, true, 'missing'])
})
it('is not there when one file is cut short', async () => {
  const p = make()
  await p.download(); await until(() => p.status().state === 'ready')
  writeFileSync(p.files()!.voice, 'x')
  expect(p.files()).toBeNull(); expect(p.status().state).toBe('missing')
})
it('says when a file is not the announced one', async () => {
  const p = make()
  web.files.set('/us_silver.json', Buffer.from('content of us_silver.jsoN'))
  await p.download(); await until(() => p.status().state === 'failed')
  expect(p.files()).toBeNull(); expect(p.status().error).toBeTruthy()
})
