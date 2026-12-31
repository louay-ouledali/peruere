/** Commands the user can answer, and servers. These start small programs of node. */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { Running } from '@app/shared'
import { shell } from '../../src/agent/run.ts'
import { Runs, type Begin } from '../../src/terminal/runs.ts'

let at: string, runs: Runs
beforeAll(() => {
  at = mkdtempSync(path.join(tmpdir(), 'runs-'))
  writeFileSync(path.join(at, 'ask.mjs'), "import r from 'node:readline'\nconst i = r.createInterface({ input: process.stdin, output: process.stdout })\ni.question('Your name? ', (a) => { console.log('Hello ' + a.length); i.close() })\n")
  writeFileSync(path.join(at, 'hide.mjs'), "process.stdout.write('Password: '); process.stdin.setRawMode(true); let t = ''\nprocess.stdin.on('data', (d) => { t += d; if (/[\\r\\n]/.test(t)) { console.log('\\r\\ngot ' + t.trim().length); process.exit(0) } })\n")
  writeFileSync(path.join(at, 'serve.mjs'), "console.log('ready on 1234, number ' + process.pid); setInterval(() => console.log('tick'), 300)\n")
})
afterAll(() => rmSync(at, { recursive: true, force: true, maxRetries: 5 }))
afterEach(() => runs.closeAll())
let n = 0
const begin = (command: string, more: Partial<Begin> = {}): Begin => ({ id: `c${++n}`, command, from: at, folder: '.', shell: shell(), signal: new AbortController().signal, seconds: 30, ...more })
const fresh = (): Running[] => { runs = new Runs(); const seen: Running[] = []; runs.onChange((r) => seen.push(r)); return seen }

describe('a command that asks', () => {
  it('waits, takes the answer of the user, and gives back what one could see', async () => {
    const seen = fresh(), b = begin('node ask.mjs'), done = runs.desk('s').ask(b)
    await expect.poll(() => seen.at(-1)?.state, { timeout: 15_000 }).toBe('waits')
    expect(seen.at(-1)!.text).toContain('Your name?')
    expect(() => runs.answer('other', b.id, 'x')).toThrow()
    runs.answer('s', b.id, 'Ada\nsecond line')
    const r = await done
    expect(r).toMatchObject({ code: 0, ended: 'itself', answered: true }); expect(r.output).toContain('Hello 15')
    expect(runs.list('s')).toEqual([]); expect(seen.at(-1)).toMatchObject({ gone: true }); expect(() => runs.answer('s', b.id, 'late')).toThrow()
  }, 30_000)
  it('never shows what is typed while the program hides it', async () => {
    const seen = fresh(), b = begin('node hide.mjs'), done = runs.desk('s').ask(b)
    await expect.poll(() => seen.at(-1)?.state, { timeout: 15_000 }).toBe('waits')
    runs.answer('s', b.id, 'hunter2')
    const r = await done
    expect(r.output).toContain('got 7'); expect(r.output + JSON.stringify(seen)).not.toContain('hunter2')
  }, 30_000)
  it('says what it waited for when the time is over, and ends when the answer is stopped', async () => {
    fresh(); expect(await runs.desk('s').ask(begin('node ask.mjs', { seconds: 4 }))).toMatchObject({ ended: 'time', question: 'Your name?', answered: false })
    const stop = new AbortController(), done = runs.desk('s').ask(begin('node ask.mjs', { signal: stop.signal })); setTimeout(() => stop.abort(), 1_500); expect((await done).ended).toBe('user')
  }, 30_000)
})
/** Whether the server that said its number still runs. */
const lives = (output: string): boolean => { try { process.kill(Number(/number (\d+)/.exec(output)![1]), 0); return true } catch { return false } }
describe('a server', () => {
  it('is gone when the app has closed', async () => { fresh(); const s = await runs.desk('s').stay(begin('node serve.mjs')); await runs.closeAll(); expect(lives(s.output)).toBe(false) }, 30_000)
  it('goes on after the call, is read on, and stops', async () => {
    fresh(); const d = runs.desk('s'), from = Date.now(), s = await d.stay(begin('node serve.mjs'))
    // It never gets quiet, and still nobody waits for it to the end.
    expect(Date.now() - from).toBeLessThan(10_000)
    expect(s).toMatchObject({ name: 'server-1', ended: false }); expect(s.output).toContain('ready on 1234')
    await new Promise((ok) => { setTimeout(ok, 700) })
    const more = d.read(); expect(more).toContain('tick'); expect(more).not.toContain('ready'); expect(more).toContain('is running')
    expect(() => runs.desk('other').read('server-1')).toThrow('No server'); await expect(runs.desk('other').stop('server-1')).rejects.toThrow()
    expect(await d.stop()).toContain('was stopped'); expect(lives(s.output)).toBe(false); expect(runs.list('s')).toEqual([]); expect(() => d.read()).toThrow()
  }, 40_000)
  it('that ends at once says so', async () => { fresh(); expect(await runs.desk('s').stay(begin('node -e "console.log(5);process.exit(3)"'))).toMatchObject({ ended: true, code: 3, output: '5' }); expect(runs.list('s')).toEqual([]) }, 30_000)
  it('ends with its chat', async () => { const seen = fresh(); const s = await runs.desk('s').stay(begin('node serve.mjs')); expect(lives(s.output)).toBe(true); runs.forget('s'); expect(runs.list('s')).toEqual([]); expect(seen.at(-1)).toMatchObject({ gone: true, state: 'ended' }); await runs.closeAll(); expect(lives(s.output)).toBe(false) }, 30_000)
})
