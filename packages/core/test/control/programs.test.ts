import { spawn, type ChildProcess } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { closed, closedApp } from '../../src/control/programs/closed.ts'
import { Busy, type Line } from '../../src/control/programs/line.ts'
import type { Order } from '../../src/control/programs/worker.ts'
import { setUp, until, type Script } from './desk.ts'

/** A practice window on the real screen. It shows for a few seconds, so it only runs when asked for: APP_TEST_WINDOW=1. */
describe.skipIf(process.env.APP_TEST_WINDOW !== '1' || process.platform !== 'win32')('a real window', () => {
  let p: ChildProcess, d: ReturnType<typeof setUp>
  const said: string[] = []
  beforeAll(async () => {
    const script = readFileSync(path.join(import.meta.dirname, 'practice-window.txt'), 'utf8')
    p = spawn('powershell.exe', ['-NoProfile', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { stdio: ['ignore', 'pipe', 'ignore'] })
    p.stdout!.on('data', (x: Buffer) => said.push(...String(x).trim().split(/\r?\n/)))
    await until(() => said.includes('ready'), 'the practice window')
    // The practice window runs in PowerShell, which is otherwise off limits. So are all others here.
    d = setUp({ closed: (program) => (program.toLowerCase() === 'powershell.exe' ? undefined : 'Not in a test.') })
  }, 30_000)
  afterAll(async () => { await d?.close(); p?.kill() })

  it('is used by name, without the mouse, and asks before it deletes', async () => {
    const s = d.start()
    let w = ''
    const steps: Script = [
      () => [['look', {}]],
      ({ text }) => { const m = /^(w\d+)  Powershell \(you would have to ask first\)$/m.exec(text); expect(text).not.toContain('Practice window'); w = m![1]!; return [['look', { where: w }]] },
      ({ text, n }) => {
        expect(text).toContain('window "Practice window" of Powershell')
        expect(text).toMatch(/\[\d+\] field "Password" \(only the user may fill this in\)/)
        return [['type', { number: n('field "Name"'), text: 'Ada Lovelace' }], ['press', { number: n('checkbox "Remember me"') }], ['type', { number: n('field "Password"'), text: 'x' }], ['press', { number: n('button "Save"') }]]
      },
      ({ text, n }) => { expect(text).toContain('saved Ada Lovelace'); return [['look', { where: w, find: 'Delete' }]] },
      ({ n }) => [['press', { where: w, number: n('button "Delete everything"') }]],
      ({ text, n }) => { expect(text).toContain('Really delete?'); expect(text).toMatch(/window "Question"/); return [['press', { number: n('button "No"') }]] },
      () => [['look', { where: w }]],
      ({ text, n }) => { expect(text).toContain('delete No'); return [['press', { number: n('button "Change the name"') }]] },
      ({ n }) => [['press', { number: n('button "Send to all"') }]],
    ]
    const end = d.go(s, 'x', steps)
    const seen: string[] = []
    // Agrees to everything, and writes down what was asked.
    while (d.chat.working(s.id)) {
      const q = d.calls(s).find((c) => c.state === 'asking')
      if (q) { seen.push(`${q.summary} | ${q.why}`); d.chat.decide(s.id, q.id, 'once') }
      await new Promise((r) => setTimeout(r, 20))
    }
    await end
    expect(seen.at(-1)).toMatch(/Send to all.*in your name/)
    expect(seen[0]).toMatch(/^Look at Powershell \|/)
    expect(seen).toEqual(expect.arrayContaining([expect.stringContaining('Press "Save"'), expect.stringContaining('This could delete')]))
    expect(said).toEqual(expect.arrayContaining(['remember True', 'saved Ada Lovelace', 'delete No']))
  }, 40_000)
})

describe('programs', () => {
  it('leaves alone what can run commands, change the hardware, or hold passwords', () => {
    for (const p of ['WindowsTerminal.exe', 'cmd.exe', 'regedit.exe', 'GHelper.exe', 'MSIAfterburner.exe', 'KeePassXC.exe', 'chrome.exe', 'Code.exe', 'SystemSettings.exe', 'LM Studio.exe', 'unknown']) expect(closed(p), p).toEqual(expect.any(String))
    for (const p of ['notepad.exe', 'WINWORD.EXE', 'mspaint.exe', 'Spotify.exe', 'constructor', '__proto__']) expect(closed(p), p).toBeUndefined()
    for (const name of ['Command Prompt', 'Windows PowerShell', 'Registry Editor', 'Uninstall Thing', 'Settings', 'Google Chrome', 'NVIDIA App', 'Task Manager']) expect(closedApp({ name, id: 'x' }), name).toEqual(expect.any(String))
    expect(closedApp({ name: 'Tool', id: '{6D809377}\\Tool\\cmd.exe' })).toEqual(expect.any(String))
    for (const name of ['Notepad', 'Calculator', 'Paint', 'Word']) expect(closedApp({ name, id: `${name}!App` }), name).toBeUndefined()
  })
  it('waits while the user uses the mouse, and goes on when they say so', async () => {
    let busy = 1
    const orders: Order['what'][] = []
    const line: Line = {
      halt: () => {},
      ask: async <T>(what: Order['what'], args: unknown[]): Promise<T> => {
        orders.push(what)
        if (what === 'list') return [{ hwnd: '7', title: 'Drawing', program: 'mspaint.exe', pid: 1, minimized: false }] as T
        if (what === 'read') return { items: [{ n: 1, kind: 'item', name: 'Brush' }], things: [{ n: 1, kind: 'item', name: 'Brush' }], hidden: false } as T
        if (what === 'press') return 'needs-mouse' as T
        if (what === 'clickThing' && busy-- > 0) throw new Busy()
        return args as T
      },
    }
    const d = setUp({ line })
    try {
      const s = d.start('free-in-folder')
      const end = d.go(s, 'x', [() => [['look', { where: 'w1' }]], () => [['press', { number: 1 }]]])
      await until(() => d.control.status().state === 'paused', 'the pause')
      expect(d.states.at(-1)).toMatchObject({ state: 'paused', doing: 'Press "Brush" on Paint' })
      d.control.resume()
      await end
      expect(orders.filter((o) => o === 'clickThing')).toHaveLength(2)
      expect(orders).toContain('forgive')
      expect(d.calls(s).at(-1)!.state).toBe('done')
      // Stopping while it waits ends it at once.
      busy = 1
      const again = d.go(s, 'x', [() => [['press', { where: 'w1', number: 1 }]]])
      await until(() => d.control.status().state === 'paused', 'the second pause')
      d.chat.stop(s.id)
      await again
      expect(d.control.status()).toMatchObject({ state: 'idle' })
    } finally { await d.close() }
  })
})
