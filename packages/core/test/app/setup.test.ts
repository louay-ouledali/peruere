import { mkdtempSync, mkdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { lineOf, SETUP_PEOPLE, SETUP_STEPS } from '@app/shared'
import { READY, withReady } from '../../src/draw/ready.ts'
import { readBundle } from '../../src/store/bundled.ts'
import { world, type World } from '../mix/helpers.ts'

describe('the first start', () => {
  let w: World
  beforeEach(async () => { w = await world() })
  afterEach(async () => { await w.close() })
  const h = (): World['service']['handlers'] => w.service.handlers
  const named = (): string[] => w.service.memory.list().map((f) => f.text).filter((t) => t.startsWith("The user's name is "))

  it('keeps every step, so a closed window goes on where it was', async () => {
    await h()['setup.restart'](); expect(await h()['setup.get']()).toMatchObject({ active: true, step: 'hello', selected: null })
    await h()['setup.save']({ step: 'voice', name: ' Sam ', selected: [] })
    expect(await h()['setup.get']()).toMatchObject({ active: true, step: 'voice', selected: [] }); expect(SETUP_STEPS).toContain('voice')
  })
  it('chooses one model to talk with and at most one for pictures, and leaves the rest to the store', async () => {
    await h()['setup.restart'](); const { models, plan } = await h()['setup.details'](), first = models.filter((m) => m.first), taken = models.filter((m) => m.preselected)
    expect(taken.filter((m) => m.kind === 'chat').length).toBeLessThanOrEqual(1); expect(taken.filter((m) => m.kind === 'pictures').length).toBeLessThanOrEqual(1)
    expect(first.length).toBeGreaterThan(0); expect(first.every((m) => m.kind === 'chat' || m.kind === 'pictures')).toBe(true)
    // What it takes by itself fits this computer.
    expect(taken.every((m) => m.fits !== 'no')).toBe(true); expect(plan.bytes).toBeGreaterThanOrEqual(0)
  })
  it('chooses no pictures by itself where the disk has no room for them', async () => {
    const small = await world({ diskFree: async () => 4e9, draw: { program: () => ({ name: 'p.zip', url: 'https://github.com/x/p.zip', bytes: 1e8, sha256: 'a'.repeat(64) }) } })
    try {
      await small.service.handlers['setup.restart']()
      const { models } = await small.service.handlers['setup.details']()
      expect(models.some((m) => m.kind === 'pictures' && m.first)).toBe(true)
      expect(models.filter((m) => m.kind === 'pictures' && m.preselected)).toEqual([])
    } finally { await small.close() }
  })
  it('remembers the name once, where it can be seen, and changes it instead of adding another', async () => {
    await h()['setup.restart'](); await h()['setup.save']({ name: 'Sam', level: 'advanced' }); await h()['setup.finish']()
    expect(named()).toEqual(["The user's name is Sam."]); expect(await h()['settings.get']()).toMatchObject({ level: 'advanced' }); expect((await h()['setup.get']()).active).toBe(false)
    await h()['setup.restart'](); await h()['setup.save']({ name: 'Alex' }); await h()['setup.finish'](); expect(named()).toEqual(["The user's name is Alex."])
  })
  it('writes no fact without a name, and leaves a main model that was chosen before', async () => {
    const before = (await h()['settings.get']()).mainModelId
    await h()['setup.restart'](); await h()['setup.save']({ name: '', selected: ['chat:other'] }); await h()['setup.finish']()
    expect(named()).toEqual([]); if (before) expect((await h()['settings.get']()).mainModelId).toBe(before)
  })
  it('lets only a voice speak that is here', () => {
    expect(() => h()['setup.voice.try']({ id: 'nobody' })).toThrow('not on this computer')
    for (const p of SETUP_PEOPLE) { expect(lineOf(p.id, 'Sam')).toContain('Sam'); expect(lineOf(p.id, '')).not.toMatch(/undefined|,\s*[,.!]|\s{2}/) }
  })
})

describe('what comes with the installer', () => {
  let at: string
  beforeEach(() => { at = mkdtempSync(path.join(tmpdir(), 'bundle-')) })
  afterEach(() => { rmSync(at, { recursive: true, force: true }) })
  const sum = (s: string): string => createHash('sha256').update(s).digest('hex')
  it('is summed up once, again after a change, and never taken when it is wrong', async () => {
    const resources = path.join(at, 'resources'), file = path.join(resources, 'bundled', 'voice.bin'), seen = path.join(at, 'seen.json')
    mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, 'right')
    writeFileSync(path.join(resources, 'bundled', 'parts.json'), JSON.stringify([{ id: 'voice', kind: 'voice', version: '1', source: 'x', license: 'Apache-2.0', files: [{ path: 'voice.bin', bytes: 5, sha256: sum('right') }] }]))
    expect(await readBundle(resources, seen)).toHaveLength(1); const first = statSync(seen).mtimeMs
    expect(await readBundle(resources, seen)).toHaveLength(1); expect(statSync(seen).mtimeMs).toBe(first)
    // Same length, other content: the new time gives it away.
    writeFileSync(file, 'wrong'); utimesSync(file, new Date(), new Date(Date.now() + 5_000)); expect(await readBundle(resources, seen)).toHaveLength(0)
  })
})

describe('the picture model offered without a search', () => {
  it('has every part with its sum and an open licence, and gives way to the one that was kept', () => {
    for (const r of READY) {
      expect(r.parts.length).toBeGreaterThan(1); expect(withReady([])).toContain(r)
      for (const p of r.parts) { expect(p.file.sha256).toMatch(/^[a-f0-9]{64}$/); expect(p.file.name).toContain(p.file.sha256); expect(p.file.url).toMatch(/^https:\/\/huggingface\.co\/[^/]+\/[^/]+\/resolve\/[a-f0-9]{40}\//); expect(p.license?.name).toBe('apache-2.0') }
      const kept = { ...r, name: 'Kept' }; expect(withReady([kept]).filter((x) => x.id === r.id)).toEqual([kept])
    }
  })
})
