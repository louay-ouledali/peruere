import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { EngineRace } from '@app/shared'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { raceWinner } from '../../src/better/bench.ts'
import { stage, type Stage } from '../better/stage.ts'

describe('racing engines', () => {
  const modelId = 'moe-35b'
  let s: Stage
  let otherThreads: string

  beforeEach(async () => {
    otherThreads = '4'
    s = stage({ better: { every: 0 } }, {
      removeEngine: async (id) => { s.engines = s.engines.filter((e) => e.id !== id) },
      removeModel: async (id) => { s.models = s.models.filter((m) => m.id !== id) },
    }, {}, (program, args) => program.endsWith('ik.exe') && !args.includes('--help')
      ? args.map((arg, i) => args[i - 1] === '-t' ? otherThreads : arg)
      : args)
    const base = s.models[0]!
    s.models.push({ ...base, id: modelId, specId: modelId, name: 'Experts' })
    s.engines.push({ ...s.engines[0]!, id: 'ik', version: 'ik100', engine: 'ik_llama.cpp', program: 'ik.exe' })
    writeFileSync(join(s.folder, 'ik.exe'), '')
    await s.service.ready
    await s.ask()['settings.set']({ tuning: { [modelId]: { threads: 8 } } })
  })

  afterEach(() => s.close())

  const race = () => s.ask()['engines.race']({ modelId })
  const list = () => s.ask()['engines.races']()

  it('runs one after the other, each with the settings of the user, and keeps the winner', async () => {
    const result = await race()
    expect(result).toMatchObject({
      modelId, usual: { version: 'b100', read: 1000, write: 50 },
      other: { version: 'ik100', read: 1000, write: 80 }, better: 'ik_llama.cpp',
    })
    const launches = s.args.filter((a) => !a.includes('--help'))
    expect(launches).toHaveLength(2)
    expect(launches[0]).toContain('--no-webui')
    expect(launches[1]).toContain('--webui')
    for (const flag of ['-c', '-t']) {
      const values = launches.map((a) => a[a.indexOf(flag) + 1])
      expect(values[0]).toMatch(/^\d+$/)
      expect(values[1]).toBe(values[0])
    }
    expect(await list()).toEqual([result])
  })

  it('calls close speeds about the same and uses a ten percent time threshold', async () => {
    otherThreads = '8'
    expect((await race()).better).toBeNull()
    expect(raceWinner({ read: 750, write: 100 }, { read: 600, write: 100 })).toBe('llama.cpp')
    expect(raceWinner({ read: 100, write: 50 }, { read: 106, write: 53 })).toBeNull()
  })

  it('names the failed engine, keeps the previous result and restores the loaded model', async () => {
    const result = await race()
    await s.ask()['engine.start']({ modelId: 'dense-4b', contextTokens: 4096 })
    otherThreads = '3'
    await expect(race()).rejects.toThrow(/ik_llama\.cpp/)
    expect(await list()).toEqual([result])
    expect(s.service.engine.status).toMatchObject({ state: 'ready', modelId: 'dense-4b', contextTokens: 4096 })
  })

  it('asks the user to install the other engine', async () => {
    s.engines.pop()
    await expect(race()).rejects.toThrow(/Install ik_llama\.cpp/)
    expect(s.args).toEqual([])
  })

  it('asks for a model with experts that is split between the card and RAM', async () => {
    await expect(s.ask()['engines.race']({ modelId: 'dense-4b' })).rejects.toThrow(/Choose a model with experts/)
    await s.ask()['settings.set']({ tuning: { [modelId]: { backend: 'cpu' } } })
    await expect(race()).rejects.toThrow(/partly on the card and partly in RAM/)
    expect(s.args).toEqual([])
  })

  it('leaves the selected engine and learned speeds alone', async () => {
    await s.ask()['settings.set']({ tuning: { [modelId]: { engine: 'ik_llama.cpp', threads: 8, drafts: false } } })
    s.service.preferences.learn(modelId, { readTokens: 3000, readPerSecond: 710, writtenTokens: 500, writePerSecond: 33 }, 'none')
    const before = s.service.preferences.get(modelId, undefined, 'none')
    const settings = await s.ask()['settings.get']()
    await race()
    expect(before).toMatchObject({ read: 710, write: 33 })
    expect(s.service.preferences.get(modelId, undefined, 'none')).toEqual(before)
    expect((await s.ask()['settings.get']()).tuning).toEqual(settings.tuning)
  })

  it('pushes the whole list and clears told when a new race is kept', async () => {
    const pushes: EngineRace[][] = []
    const unlisten = s.service.onPush((topic, data) => {
      if (topic === 'engines.races') pushes.push(data as EngineRace[])
    })
    const first = await race()
    await s.ask()['engines.told']({ modelId })
    expect(await list()).toEqual([{ ...first, told: true }])
    const second = await race()
    expect(await list()).toEqual([second])
    expect(second.told).toBeUndefined()
    expect(pushes).toEqual([[first], [{ ...first, told: true }], [second]])
    unlisten()
  })

  it('drops the race when either its engine version or its model is removed', async () => {
    const other = s.engines.at(-1)!
    await race()
    await s.ask()['engines.remove']({ id: other.id })
    expect(await list()).toEqual([])
    expect(s.service.preferences.keep('races')).toEqual([])
    s.engines.push(other)
    await race()
    await s.ask()['models.remove']({ id: modelId, deleteFiles: false })
    expect(await list()).toEqual([])
  })
})
