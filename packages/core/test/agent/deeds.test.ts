import { describe, expect, it } from 'vitest'
import { claimed, unproven } from '../../src/agent/deeds.ts'

const TOOLS = ['read_file', 'write_file', 'edit_file', 'run_command'], c = (tool: string, risk: 'read' | 'change' = 'change', state: 'done' | 'failed' = 'done') => ({ tool, risk, state }) as never

describe('words and deeds', () => {
  it.each([
    ['I created the file notes.txt for you.', 'file'], ['I have updated `src/app.ts`.', 'file'], ['The file has been saved.', 'file'], ['All tests pass now.', 'test'], ['J’ai créé le fichier notes.txt.', 'file'], ['Les tests passent.', 'test'],
    ['Ich habe die Datei notes.txt erstellt.', 'file'], ['Alle Tests sind bestanden.', 'test'], ['He creado el archivo notes.txt.', 'file'], ['Las pruebas pasan.', 'test'], ['لقد أنشأت الملف notes.txt', 'file'], ['نجحت: الاختبارات ناجحة', 'test'],
  ] as const)('hears a claim: %s', (text, deed) => { expect(claimed(text)).toEqual([deed]) })
  it.each(['You can create a file named notes.txt.', 'Should I create the file notes.txt?', 'If the tests pass, commit.', 'The tests have not passed.', 'I read the file notes.txt.', 'The tests should pass now.', 'A test file shows how it works.', '```\nI created the file a.txt\n```', 'Je n’ai pas créé le fichier.', 'Ich habe die Datei nicht geändert.'])('hears none: %s', (text) => { expect(claimed(text)).toEqual([]) })
  it('goes back only when no call did it', () => {
    expect(unproven('I created the file notes.txt.', TOOLS, [])).toContain('a file was made or changed')
    expect(unproven('I created the file notes.txt.', TOOLS, [c('write_file', 'change', 'failed')])).not.toBeNull(); expect(unproven('I created the file notes.txt.', TOOLS, [c('read_file', 'read')])).not.toBeNull()
    expect(unproven('I created the file notes.txt.', TOOLS, [c('write_file')])).toBeNull(); expect(unproven('I created the file notes.txt.', TOOLS, [c('make_file', 'read')])).toBeNull()
    expect(unproven('All tests pass now.', TOOLS, [c('write_file')])).toContain('a test passed'); expect(unproven('All tests pass now.', TOOLS, [c('run_command')])).toBeNull()
  })
  it('asks nobody for something they have no tool for', () => { expect(unproven('I created the file notes.txt. All tests pass.', ['read_file'], [])).toBeNull() })
  it('stays quick with text made to be slow', () => {
    const t = performance.now()
    for (const s of ['I created '.repeat(2_000), `${'a.'.repeat(4_000)}txt`, 'tests '.repeat(2_000), `I have ${'x/'.repeat(4_000)}`]) claimed(s)
    expect(performance.now() - t).toBeLessThan(1_000)
  })
})
