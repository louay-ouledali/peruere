import { describe, expect, it } from 'vitest'
import { guessedBy, launchArgs, type LaunchPlan } from '../../src/engine/args.ts'
import { ikArgs, kindOf } from '../../src/engine/kinds.ts'
import { DEFAULTS } from '../../src/tuning/place.ts'

const plan = (more: Partial<LaunchPlan> = {}): LaunchPlan => ({
  model: { files: [{ role: 'weights', path: 'C:/m/big-00002-of-00002.gguf' }, { role: 'weights', path: 'C:/m/big-00001-of-00002.gguf' }] } as LaunchPlan['model'],
  tuning: DEFAULTS, placed: { placement: 'split', gpuLayers: 0, expertLayersInRam: 31 } as LaunchPlan['placed'], backend: 'cuda', experts: true, drafts: true, port: 4_711, fixedBytes: 0, keepIn: 'C:/kept', ...more,
})
const after = (args: string[], name: string): string | undefined => args[args.indexOf(name) + 1]

describe('the command line of ik_llama.cpp', () => {
  it('leaves the experts in RAM that the app planned', () => {
    const args = ikArgs(plan())
    expect(after(args, '-m')).toBe('C:/m/big-00001-of-00002.gguf')
    expect(after(args, '-ncmoe')).toBe('31')
    expect(after(args, '-ngl')).toBe('99')
    expect(after(args, '--host')).toBe('127.0.0.1')
    expect(after(args, '--webui')).toBe('none')
    expect(after(args, '--slot-save-path')).toBe('C:/kept')
  })
  it('uses none of the options it does not know', () => {
    const args = ikArgs(plan())
    for (const name of ['-lm', '--offline', '--no-webui', '-ctxcp', '-fit', '--moe-cache-fit', '--spec-draft-n-max', '--spec-draft-p-min']) expect(args).not.toContain(name)
  })
  it('guesses ahead only with the head inside the model file', () => {
    expect(after(ikArgs(plan({ draft: { kind: 'mtp', tokens: 3 } })), '--spec-type')).toBe('mtp:n_max=3')
    expect(guessedBy(ikArgs(plan({ draft: { kind: 'mtp', tokens: 3 } })))).toBe('mtp-3')
    expect(guessedBy(launchArgs(plan({ draft: { kind: 'mtp', tokens: 3 } })))).toBe('mtp-3')
    expect(ikArgs(plan({ drafts: false }))).not.toContain('--spec-type')
    expect(ikArgs(plan({ tuning: { ...DEFAULTS, drafts: false } }))).not.toContain('--spec-type')
    const apart = plan(); apart.model.files.push({ role: 'draft', path: 'C:/m/head.gguf' } as LaunchPlan['model']['files'][number])
    expect(ikArgs(apart)).not.toContain('--spec-type')
  })
  it('never shows the key in the list of running programs', () => {
    const { keyInEnvironment, lacks } = kindOf({ engine: 'ik_llama.cpp' })
    expect(keyInEnvironment).toBe(false)
    // The key goes in a file, and an engine that knows no such file is refused before it starts.
    expect(lacks(['--api-key-file'], '--api-key KEY')).toEqual(['--api-key-file'])
    expect(ikArgs(plan())).not.toContain('--api-key')
  })
  it('names what an older version lacks, and asks for no words its help does not list', () => {
    const { args, lacks } = kindOf({ engine: 'ik_llama.cpp' }), line = args(plan()), help = line.filter((x) => x.startsWith('-')).join(' ')
    expect(lacks(line, help)).toEqual([])
    expect(lacks(line, help.replace('-ncmoe', ''))).toEqual(['-ncmoe'])
  })
})
it('takes everything unknown for the usual engine', () => { expect(kindOf({ engine: 'something' })).toBe(kindOf({ engine: 'llama.cpp' })) })
