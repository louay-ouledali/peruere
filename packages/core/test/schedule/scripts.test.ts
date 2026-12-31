import { mkdirSync, mkdtempSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { SCRIPTS, scriptsOf, wordsOf } from '../../src/schedule/scripts.ts'

let base: string, folder: string
beforeEach(() => { base = mkdtempSync(join(tmpdir(), 'scripts-')); folder = join(base, 'own'); mkdirSync(folder); put('check.js', 'console.log(1)') })
afterEach(() => rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }))
const put = (name: string, text: string): void => { mkdirSync(join(folder, name, '..'), { recursive: true }); writeFileSync(join(folder, name), text) }
const is = (command = 'node check.js'): string => scriptsOf(command, folder)

it('is another one when a script or a setting is new, gone or changed', () => {
  const was = is(); expect(is()).toBe(was)
  put('check.js', 'console.log(2)'); expect(is()).not.toBe(was); put('check.js', 'console.log(1)'); expect(is()).toBe(was)
  put('lib/help.py', 'x'); const more = is(); expect(more).not.toBe(was)
  unlinkSync(join(folder, 'lib/help.py')); expect(is()).toBe(was)
  for (const name of ['package.json', 'a/b/run.PS1', 'Makefile', '.env']) { const before = is(); put(name, 'x'); expect(is(), name).not.toBe(before) }
})
it('does not mind other kinds of files, git and the installed packages', () => {
  const was = is()
  put('notes.txt', 'a'); put('data.csv', 'b'); put('.git/hooks/x.sh', 'c'); put('node_modules/p/i.js', 'd'); expect(is()).toBe(was)
})
it('watches every file the command names, of any kind, also by a whole path outside', () => {
  put('list of.txt', 'one'); put('node_modules/p/i.js', 'd'); const outside = join(base, 'other.txt'); writeFileSync(outside, 'x')
  const command = `node check.js --in="list of.txt" node_modules/p/i.js '${outside}'`, was = is(command)
  put('list of.txt', 'two'); expect(is(command)).not.toBe(was); put('list of.txt', 'one')
  put('node_modules/p/i.js', 'e'); expect(is(command)).not.toBe(was); put('node_modules/p/i.js', 'd')
  writeFileSync(outside, 'y'); expect(is(command)).not.toBe(was)
  expect(wordsOf('a.exe "b c.py"|d>e')).toEqual(['b c.py', 'a.exe', 'b', 'c.py', 'd', 'e'])
})
it('refuses a folder with too much in it', () => {
  for (let i = 0; i < SCRIPTS.files; i++) put(`n${i}.json`, '1')
  expect(() => is()).toThrow('Give this script a folder of its own.')
  rmSync(folder, { recursive: true }); mkdirSync(folder); put('big.json', 'x'.repeat(SCRIPTS.bytes + 1)); expect(() => is()).toThrow('a folder of its own')
})
it('refuses a link that leads out of the folder, and follows one that stays in it', () => {
  const away = join(base, 'away'); mkdirSync(away); writeFileSync(join(away, 'x.js'), '1')
  symlinkSync(away, join(folder, 'out'), 'junction'); expect(() => is()).toThrow('leads out of the folder'); rmSync(join(folder, 'out'), { recursive: false, force: true })
  put('node_modules/p/i.js', '1'); symlinkSync(join(folder, 'node_modules/p'), join(folder, 'lib'), 'junction'); const was = is()
  put('node_modules/p/i.js', '2'); expect(is()).not.toBe(was)
})
