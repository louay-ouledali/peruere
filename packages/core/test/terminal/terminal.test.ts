import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Terminals } from '../../src/parts.ts'
import { openTerminals } from '../../src/terminal/index.ts'
import { cut, HISTORY, Output } from '../../src/terminal/output.ts'
import { normalShell, shellEnv } from '../../src/terminal/shell.ts'

describe('the normal shell', () => {
  it('is PowerShell on Windows, the newer one if there is one', () => {
    const env = { SYSTEMROOT: 'D:\\Win', PATH: 'relative;"D:\\Tools";C:\\x', ProgramFiles: 'D:\\Programs' }
    expect(normalShell(env, 'win32', () => false)).toEqual({ program: 'D:\\Win\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', args: ['-NoLogo'], name: 'PowerShell' })
    expect(normalShell(env, 'win32', (f) => f === 'D:\\Tools\\pwsh.exe').program).toBe('D:\\Tools\\pwsh.exe')
    expect(normalShell(env, 'win32', () => true).program).toBe('D:\\Programs\\PowerShell\\7\\pwsh.exe')
  })
  it('is $SHELL elsewhere, or one that is there', () => {
    expect(normalShell({ SHELL: '/usr/bin/fish' }, 'linux', () => true)).toEqual({ program: '/usr/bin/fish', args: [], name: 'fish' })
    expect(normalShell({}, 'darwin', () => true)).toEqual({ program: '/bin/zsh', args: ['-l'], name: 'zsh' })
    expect(normalShell({ SHELL: 'fish' }, 'linux', () => true).program).toBe('/bin/bash')
    expect(normalShell({ SHELL: '/gone' }, 'linux', () => false).program).toBe('/bin/sh')
  })
  it('gets the user\'s settings but not the app\'s own', () => {
    expect(shellEnv({ Path: 'x', APP_DATA_DIR: 'x', ELECTRON_RUN_AS_NODE: '1', NODE_OPTIONS: 'x', LLAMA_API_KEY: 'x', MY_APP_DEV: 'y' })).toEqual({ Path: 'x', MY_APP_DEV: 'y', TERM: 'xterm-256color', COLORTERM: 'truecolor' })
  })
})

describe('output', () => {
  it('is cut only at clean places', () => {
    expect(cut('short', 10)).toBe('short')
    expect(cut('aaaa\nbbbb\ncc', 9)).toBe('bbbb\ncc')
    expect(cut('aaaaaaaa\x1b[31mred', 10)).toBe('\x1b[31mred')
    // Every place inside a code or an emoji, with nothing clean nearby.
    for (const code of ['\x1b[38;2;220;20;60m', '\x1b]0;a title\x07', '\x1b]8;;https://a.b\x1b\\', '\x1b(B', '😀']) {
      const text = `x${code}hello`
      for (let most = 5; most < text.length; most++) expect(['hello', 'ello', '\x1b\\hello', code + 'hello'], JSON.stringify([code, most])).toContain(cut(text, most))
    }
    expect(cut('x'.repeat(50), 10)).toBe('x'.repeat(10))
  })
  it('is gathered, loses nothing, and makes a flood wait', () => {
    vi.useFakeTimers()
    try {
      const pieces: string[] = []
      const holds: boolean[] = []
      const o = new Output((d) => pieces.push(d), (h) => holds.push(h))
      o.add('a'); o.add('b')
      expect(pieces).toEqual([])
      vi.advanceTimersByTime(20)
      expect(pieces).toEqual(['ab'])
      const flood = '😀'.repeat(300_000)
      o.add(flood)
      expect(holds).toEqual([true])
      expect(o.read()).toBe('ab') // what waits isn't shown twice
      vi.advanceTimersByTime(1_000)
      expect(holds).toEqual([true, false])
      expect(pieces.join('')).toBe('ab' + flood)
      expect(Math.max(...pieces.map((p) => p.length))).toBeLessThanOrEqual(64_000)
      expect(pieces.every((p) => p.isWellFormed())).toBe(true)
      expect(o.read().length).toBeLessThanOrEqual(HISTORY)
      o.add('end'); o.finish()
      expect(pieces.at(-1)).toBe('end')
      o.add('gone'); o.drop(); vi.advanceTimersByTime(100)
      expect(pieces.at(-1)).toBe('end')
    } finally { vi.useRealTimers() }
  })
})

describe('real terminals', () => {
  let folder: string
  let t: Terminals
  let out: Record<string, string>
  beforeEach(() => { folder = path.join(realpathSync.native(mkdtempSync(path.join(tmpdir(), 'terminal-'))), 'with é and space'); mkdirSync(folder); t = openTerminals(); out = {}; t.onOutput((o) => { out[o.id] = (out[o.id] ?? '') + o.data }) })
  afterEach(async () => { await t.closeAll(); rmSync(path.dirname(folder), { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) })
  const until = async (test: () => boolean, what: string): Promise<void> => { for (const end = Date.now() + 15_000; !test();) { if (Date.now() > end) throw new Error(`Waited too long: ${what}. ${JSON.stringify(out).slice(-400)}`); await new Promise((ok) => setTimeout(ok, 10)) } }
  const open = async () => { const x = await t.open({ folder, columns: 200, rows: 30 }); await until(() => (out[x.id] ?? '').length > 0, 'prompt'); return x }
  const alive = (pid: number): boolean => { try { process.kill(pid, 0); return true } catch { return false } }
  const script = (text: string): void => writeFileSync(path.join(folder, 's.cjs'), text)

  it('start in the folder, take input and new sizes, and keep what was shown', async () => {
    script('console.log("in[" + process.cwd() + "]", "w" + process.stdout.columns, "tty" + process.stdin.isTTY, "own" + process.env.APP_DATA_DIR)')
    const x = await open()
    expect(x).toMatchObject({ folder, state: 'open', exitCode: null })
    t.write(x.id, 'node s.cjs\r')
    await until(() => out[x.id]!.includes('ownundefined'), 'script')
    expect(out[x.id]).toContain(`in[${folder}] w200 ttytrue`)
    t.resize(x.id, 90, 20)
    t.write(x.id, 'node s.cjs\r')
    await until(() => out[x.id]!.includes('w90'), 'new size')
    expect(t.read(x.id)).toBe(out[x.id])
  }, 30_000)
  it('end with everything that runs in them, and leave the others alone', async () => {
    script('process.on("SIGHUP", () => {}); process.on("SIGINT", () => {}); console.log("pid=" + process.pid + ";"); setInterval(() => {}, 1000)')
    const [a, b] = [await open(), await open()]
    expect([a.title === b.title, b.title.endsWith(' 2')]).toEqual([false, true])
    const pids: number[] = []
    for (const x of [a, b]) { t.write(x.id, 'node s.cjs\r'); await until(() => /pid=\d+;/.test(out[x.id]!), 'child'); pids.push(Number(/pid=(\d+);/.exec(out[x.id]!)![1])) }
    t.close(a.id)
    expect(t.list().map((x) => x.id)).toEqual([b.id])
    await until(() => !alive(pids[0]!), 'end of the child')
    expect(alive(pids[1]!)).toBe(true)
    await t.closeAll()
    expect(alive(pids[1]!)).toBe(false)
    expect(t.list()).toEqual([])
    await expect(t.open({ folder, columns: 80, rows: 24 })).rejects.toThrow(/closing/)
  }, 40_000)
  it('stay in the list with their code when the shell ends itself', async () => {
    const seen: string[] = []
    t.onChange((all) => seen.push(all.map((x) => x.state).join()))
    const x = await open()
    t.write(x.id, 'exit 7\r')
    await until(() => t.list()[0]!.state === 'closed', 'exit')
    expect(t.list()[0]!.exitCode).toBe(7)
    t.write(x.id, 'x'); t.resize(x.id, 10, 10) // nothing happens
    expect(t.read(x.id).length).toBeGreaterThan(0)
    t.close(x.id); t.close(x.id)
    expect(seen).toEqual(['open', 'closed', ''])
    expect(() => t.read(x.id)).toThrow(/no longer there/)
  }, 30_000)
  it('say plainly why one can\'t be opened', async () => {
    await expect(t.open({ folder: path.join(folder, 'missing'), columns: 80, rows: 24 })).rejects.toThrow('This folder was not found.')
    await expect(t.open({ folder: 'relative', columns: 80, rows: 24 })).rejects.toThrow('This folder was not found.')
    const broken = openTerminals(() => ({ program: path.join(folder, 'nothing.exe'), args: [], name: 'Nothing' }))
    if (process.platform === 'win32') await expect(broken.open({ folder, columns: 80, rows: 24 })).rejects.toThrow('Nothing could not be started.')
    await broken.closeAll()
    expect(t.list()).toEqual([])
  })
  it('take odd sizes without falling over', async () => {
    const x = await t.open({ folder, columns: Number.NaN, rows: -5 })
    t.resize(x.id, 1e9, 0.4)
    expect(t.list().length).toBe(1)
  })
})
