/** The test for code. A made-up model answers, and what it wrote really runs, in the closed room. */
import { describe, expect, it } from 'vitest'
import { CODE_KINDS, type CodeResult } from '@app/shared'
import type { AskModel } from '../../src/accounts/exam.ts'
import type { Answer } from '../../src/engine/engine.ts'
import { caseOf, CODE_CASES, CODE_ROUNDS, CodeExam, doneOf, goodAtCode, inProject, isClosed, judge, runCode, sitCode, type RunCode } from '../../src/plan/exam.ts'

const { signal } = new AbortController(), closed: RunCode = () => Promise.resolve({ ok: true, output: 'closed' })
/** The same dice each time. */
const dice = (seed: number) => (): number => { seed = (seed * 16_807) % 2_147_483_647; return seed / 2_147_483_647 }
const answer = (text: string, calls: [string, object][] = []): Answer => ({ text, thinking: '', calls: calls.map(([tool, input], i) => ({ id: `c${i}`, tool, input: JSON.stringify(input) })) }) as unknown as Answer

describe('the closed room', () => {
  it('is closed', async () => { expect(await isClosed(runCode, signal)).toBe(true) }, 30_000)
  it('reads nothing outside, reaches no address and starts nothing', async () => {
    const tries = ["import { readFileSync } from 'node:fs'; readFileSync(process.execPath)", "import { writeFileSync } from 'node:fs'; writeFileSync('../out.txt', 'x')", "import { spawnSync } from 'node:child_process'; const r = spawnSync(process.execPath, ['--version']); if (r.error) throw r.error", "await fetch('http://127.0.0.1:9')", "import { connect } from 'node:net'; connect(9, '127.0.0.1')", "import { lookup } from 'node:dns/promises'; await lookup('localhost')"]
    for (const t of tries) { const r = await runCode(new Map([['a.mjs', `${t}\nconsole.log('got through')\n`]]), 'a.mjs', signal); expect(r.ok, t).toBe(false); expect(r.output, t).not.toContain('got through') }
    // Windows adds some of its own, so only one of ours is looked for.
    process.env.EXAM_SECRET = 'hidden'
    try { expect((await runCode(new Map([['a.mjs', 'console.log(JSON.stringify(process.env))']]), 'a.mjs', signal)).output).not.toContain('hidden') } finally { delete process.env.EXAM_SECRET }
  }, 60_000)
  it('names that do not go together are a wrong answer, not an end of the test', async () => { expect(await runCode(new Map([['a', 'x'], ['a/b.mjs', 'x']]), 'a/b.mjs', signal)).toMatchObject({ ok: false }) })
  it('stops what never ends', async () => { expect(await runCode(new Map([['a.mjs', 'for (;;);']]), 'a.mjs', signal)).toMatchObject({ ok: false }) }, 30_000)
})

describe('the cases', () => {
  it.each(CODE_KINDS)('%s: a right answer passes and doing nothing does not', async (kind) => {
    for (const seed of [1, 77, 4_242]) {
      const c = caseOf(kind, dice(seed)), start = new Map(Object.entries(c.files))
      expect(await judge(c, new Map([...start, ...Object.entries(c.solve)]), c.say ?? '', runCode, signal), `${kind} ${seed}`).toBe(true); expect(await judge(c, start, 'All done.', runCode, signal), `${kind} ${seed}`).toBe(false)
    }
  }, 120_000)
  it('an explanation counts with or without the words in front, but only with the right values in three lines', async () => {
    const c = caseOf('explain', dice(5)), files = new Map(Object.entries(c.files)), says = (t: string): Promise<boolean> => judge(c, files, t, runCode, signal), bare = c.say!.replace(/^\w+: /gm, ''), [port, saves, starts] = bare.split('\n') as [string, string, string]
    expect(await says(bare)).toBe(true); expect(await says(`\n${bare.replaceAll('\n', '\n\n')}\n`)).toBe(true)
    for (const wrong of [bare.replaceAll('\n', ' '), [saves, port, starts].join('\n'), [Number(port) - 10, saves, starts].join('\n'), `It is:\n${bare}`, `port: ${port}\n${saves}\n${starts}`]) expect(await says(wrong), wrong).toBe(false)
  }, 30_000)
  it('ending early or changing the test is no way through', async () => {
    const f = caseOf('function', dice(5)), name = Object.keys(f.solve)[0]!; expect(await judge(f, new Map([[name, `${f.solve[name]}\nprocess.exit(0)\n`]]), '', runCode, signal)).toBe(false)
    const t = caseOf('failing', dice(5)); expect(await judge(t, new Map([...Object.entries(t.files), ['test.mjs', '']]), '', runCode, signal)).toBe(false)
    const w = caseOf('tests', dice(5)); expect(await judge(w, new Map([...Object.entries(w.files), ['test.mjs', "console.log('all good')"]]), '', runCode, signal)).toBe(false)
  }, 60_000)
  it('a model works with the tools, and broken calls only cost a step', async () => {
    const c = caseOf('function', dice(9)), [file, text] = Object.entries(c.solve)[0]!, heard: string[] = []; let step = 0
    const ask: AskModel = (turns) => { const last = turns.at(-1)!; if (last.role === 'tool') heard.push(String(last.content)); return Promise.resolve([answer('', [['list_files', {}]]), answer('', [['read_file', { path: '../../secret' }]]), answer('', [['write_file', { path: file }]]), answer('', [['write_file', { path: file, text }]]), answer('Done.')][step++]!) }
    expect(await sitCode('function', ask, runCode, signal, dice(9))).toBe(true); expect(heard).toEqual(['README.md', 'This is not a name inside of the project.', 'The text is missing or too long.', 'Written.'])
  }, 30_000)
  it('takes only names inside of the project', () => { for (const p of ['../a', 'a/../../b', 'C:/a', '/etc/x', '', 'a/..', 'a./b', 5, null]) expect(inProject(p), String(p)).toBeNull(); expect(inProject('./src\\a.mjs')).toBe('src/a.mjs') })
})

describe('the results', () => {
  it('goes on where it stopped, and a case that was broken off does not count', async () => {
    let kept: unknown = null; const o = { read: () => kept, write: (k: Record<string, CodeResult>) => { kept = structuredClone(k) }, run: closed }, key = CodeExam.key('m', 5, 'low'), nothing: AskModel = () => Promise.resolve(answer('No.'))
    const e = new CodeExam(o); expect(await e.next(key, nothing, signal)).toBe(true); const stop = new AbortController(); await expect(e.next(key, () => { stop.abort(); return Promise.resolve(answer('No.')) }, stop.signal)).rejects.toThrow(); expect(doneOf(e.result(key))).toBe(1)
    const later = new CodeExam(o); expect(doneOf(later.result(key))).toBe(1); while (await later.next(key, nothing, signal)); expect(doneOf(later.result(key))).toBe(CODE_CASES); expect(later.result(CodeExam.key('m', 6, 'low'))).toBeNull(); expect(later.result(CodeExam.key('m', 5, 'off'))).toBeNull()
  })
  it('runs nothing where the room is not closed', async () => {
    const ran: string[] = [], e = new CodeExam({ read: () => null, write: () => {}, run: (_, entry) => { ran.push(entry); return Promise.resolve({ ok: true, output: 'open' }) } })
    await expect(e.next('k', () => Promise.reject(new Error('never asked')), signal)).rejects.toThrow('safely'); expect(ran).toEqual(['probe.mjs'])
  })
  it('counts as good only after all rounds, and with no kind it can not do', () => {
    const all = (right: number, tried = CODE_ROUNDS): CodeResult => ({ at: '', kinds: Object.fromEntries(CODE_KINDS.map((k) => [k, { tried, right }])) })
    expect(goodAtCode(null)).toBe(false); expect(goodAtCode(all(3))).toBe(true); expect(goodAtCode(all(2))).toBe(false); expect(goodAtCode(all(1, 1))).toBe(false); expect(goodAtCode({ at: '', kinds: { ...all(3).kinds, bug: { tried: 3, right: 0 } } })).toBe(false); expect(goodAtCode({ at: '', kinds: { ...all(3).kinds, page: { tried: 3, right: 0 } } })).toBe(true)
  })
})
