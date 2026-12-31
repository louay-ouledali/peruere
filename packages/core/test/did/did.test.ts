import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { LIGHT, world, type World } from '../mix/helpers.ts'

let w: World
beforeEach(async () => { w = await world() })
afterEach(async () => { await w.close() })
const h = (): World['service']['handlers'] => w.service.handlers
type Call = [string, unknown]

it('lists what was done over all chats, newest first, and takes each back where it can', async () => {
  const steps: Call[] = [['write_file', { path: 'new.txt', text: 'hello' }], ['run_command', { command: 'echo hi' }], ['remember', { text: 'The user likes tea.', about: 'user' }], ['change_app', { changes: [{ key: 'theme.words', value: 'large' }] }]]
  w.light = async (s) => (steps[s.results.length] ? [steps[s.results.length]!] : 'Done.')
  const s = await h()['sessions.create']({ kind: 'work', modelId: LIGHT, folder: w.project })
  await h()['sessions.update']({ id: s.id, permission: 'free-in-folder' })
  await w.say(s.id, 'Remember that I like tea, write a file and say hi')
  const all = await h()['did.list']({})
  const of = (kind: string) => all.find((d) => d.kind === kind)!
  expect(all.map((d) => d.kind).sort()).toEqual(['command', 'files', 'memory', 'setting'])
  expect(all.every((d) => d.sessionId === s.id && d.title)).toBe(true)
  expect(of('files').text).toBe('Changed new.txt in project'); expect(of('memory').text).toBe('Remembered: The user likes tea.')
  expect(of('command').back).toContain('can\'t be taken back')
  await expect(async () => h()['did.back']({ id: of('command').id })).rejects.toThrow('can\'t be taken back')
  for (const kind of ['files', 'memory', 'setting']) expect((await h()['did.back']({ id: of(kind).id })).back).toBe('done')
  expect(existsSync(join(w.project, 'new.txt'))).toBe(false); expect(w.service.preferences.all().theme.words).toBe('usual')
  expect((await h()['did.list']({ sessionId: s.id })).filter((d) => d.back === 'can')).toEqual([])
  expect(await h()['did.list']({ most: 1 })).toHaveLength(1)
  await h()['sessions.delete']({ id: s.id })
  expect(await h()['did.list']({})).toEqual([])
})
it('says what holds after a change was taken back, brought back, and could not be taken back', async () => {
  w.light = async (s) => (s.results.length ? 'Done.' : [['write_file', { path: 'new.txt', text: 'hello' }]])
  const s = await h()['sessions.create']({ kind: 'work', modelId: LIGHT, folder: w.project }), at = join(w.project, 'new.txt')
  await h()['sessions.update']({ id: s.id, permission: 'free-in-folder' })
  await w.say(s.id, 'Write a file')
  const files = async (): Promise<{ id: string; back: string }> => (await h()['did.list']({})).find((d) => d.kind === 'files')!, { id } = await files(), ids = { sessionId: s.id, messageId: id.split(' ')[2]! }
  await h()['did.back']({ id }); expect((await files()).back).toBe('done'); await expect((async () => h()['did.back']({ id }))()).rejects.toThrow('already')
  // Brought back, it is there again, so it can be taken back once more.
  await h()['changes.redo'](ids); expect(existsSync(at)).toBe(true); expect((await files()).back).toBe('can')
  // Somebody wrote into it since: it stays, and so does the button.
  writeFileSync(at, 'mine'); await expect((async () => h()['did.back']({ id }))()).rejects.toThrow('Some files stay as they are: new.txt'); expect(readFileSync(at, 'utf8')).toBe('mine'); expect((await files()).back).toBe('can')
  writeFileSync(at, 'hello'); await h()['did.back']({ id }); expect(existsSync(at)).toBe(false); expect((await files()).back).toBe('done')
})
