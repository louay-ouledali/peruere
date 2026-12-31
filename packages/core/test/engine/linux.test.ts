import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { surroundings } from '../../src/agent/run.ts'
import { family, SIGN, signedGroup } from '../../src/engine/linux.ts'
import { downloads } from '../../src/settings.ts'

let folder: string
beforeEach(() => { folder = mkdtempSync(join(tmpdir(), 'linux-')) })
afterEach(() => rmSync(folder, { recursive: true, force: true }))
const put = (pid: number, name: string, state: string, parent: number, env: string[]): void => {
  mkdirSync(join(folder, String(pid))); writeFileSync(join(folder, String(pid), 'stat'), `${pid} (${name}) ${state} ${parent} ${pid} 0 -1`); writeFileSync(join(folder, String(pid), 'environ'), env.map((e) => `${e}\0`).join(''))
}

describe('the programs of one command on Linux', () => {
  it('are all that carry its sign, and those below them that threw it away', () => {
    mkdirSync(join(folder, 'self')); const mine = `${SIGN}=one`
    put(10, 'bash', 'S', 1, [mine, 'A=1']); put(11, 'node', 'R', 10, ['A=1', mine]) // the command and its child
    put(12, 'a) S 1 (b', 'S', 11, []); put(13, 'deeper', 'S', 12, ['X=1']) // no surroundings, and a name made to confuse
    put(14, 'hidden', 'S', 1, [mine]) // it went away from its parent
    put(20, 'other', 'S', 1, [`${SIGN}=one-more`]); put(21, 'words', 'S', 1, [`X=${mine}`]); put(22, 'user', 'S', 1, []) // not of this command
    put(15, 'ended', 'Z', 10, []); put(process.pid, 'app', 'S', 10, [mine]) // over already, and the app itself
    expect(family('one', folder).sort((a, b) => a - b)).toEqual([10, 11, 12, 13, 14])
    expect(family('nobody', folder)).toEqual([])
  })
  it('each command has a sign of its own, on Linux only', () => {
    const [a, b] = [surroundings()[SIGN], surroundings()[SIGN]]
    if (process.platform === 'linux') expect(a && b && a !== b).toBe(true); else expect([a, b]).toEqual([undefined, undefined])
  })
  it.runIf(process.platform === 'linux')('end together, also one that hid itself, and nobody else does', async () => {
    const wait = 'setInterval(() => {}, 1000)', start = (sign: string, code: string) => spawn(process.execPath, ['-e', code], { env: { ...process.env, [SIGN]: sign }, stdio: 'ignore', detached: true })
    const a = start('one', `require('child_process').spawn(process.execPath, ['-e', '${wait}'], { detached: true, stdio: 'ignore' }).unref(); ${wait}`), b = start('two', wait)
    await expect.poll(() => family('one').length, { timeout: 5_000 }).toBe(2)
    const from = Date.now(); await signedGroup('one').end()
    expect(family('one')).toEqual([]); expect(Date.now() - from).toBeLessThan(2_000); expect(a.pid).toBeTruthy(); expect(family('two')).toEqual([b.pid])
    await signedGroup('two').end()
  })
})

describe('the folder for downloads', () => {
  it('has the name that Linux wrote down, in the language of the user', () => {
    const was = process.env.XDG_CONFIG_HOME; delete process.env.XDG_CONFIG_HOME
    try {
      const say = (line: string): string => { mkdirSync(join(folder, '.config'), { recursive: true }); writeFileSync(join(folder, '.config', 'user-dirs.dirs'), `# a word before\nXDG_DESKTOP_DIR="$HOME/Bureau"\n${line}\n`); return downloads(folder, true) }
      expect(downloads(folder, true)).toBe(join(folder, 'Downloads'))
      expect(say('XDG_DOWNLOAD_DIR="$HOME/Téléchargements"')).toBe(`${folder}/Téléchargements`); expect(say('XDG_DOWNLOAD_DIR="/data/got/"')).toBe('/data/got')
      for (const no of ['XDG_DOWNLOAD_DIR="$HOME/"', 'XDG_DOWNLOAD_DIR=""', 'XDG_DOWNLOAD_DIR="somewhere"', '']) expect(say(no), no).toBe(join(folder, 'Downloads'))
      say('XDG_DOWNLOAD_DIR="/data/got"'); expect(downloads(folder, false)).toBe(join(folder, 'Downloads'))
    } finally { if (was !== undefined) process.env.XDG_CONFIG_HOME = was }
  })
})
