import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import type { EventBody } from '@app/shared'
import { EventLog } from '../../src/sessions/log.ts'

let folder: string, log: EventLog
beforeEach(() => { folder = mkdtempSync(join(tmpdir(), 'log-')); log = new EventLog(join(folder, 'log.db')) })
afterEach(() => { log.close(); rmSync(folder, { recursive: true, force: true }) })
const user = (messageId: string, text = 'x'): EventBody => ({ type: 'message.user', messageId, text, from: 'window' })
/** As somebody who opens the file anew reads it. */
const disk = (id: string): unknown => { const other = new EventLog(join(folder, 'log.db')); try { return other.ofSession(id) } finally { other.close() } }

it('what is kept at hand is always what is on the disk', () => {
  log.append('a', user('1')); expect(log.ofSession('a')).toEqual(disk('a'))
  log.append('a', { type: 'session.renamed', title: 'New' }); log.appendAll([['a', user('2')], ['b', user('3')], ['a', { type: 'session.settings', web: true }]])
  expect(log.ofSession('a')).toHaveLength(4); expect(log.ofSession('a')).toEqual(disk('a')); expect(log.ofSession('b')).toEqual(disk('b'))
  // Many others in between.
  for (let i = 0; i < 10; i++) { log.append(`s${i}`, user('x')); log.ofSession(`s${i}`) }
  log.append('a', user('4')); expect(log.ofSession('a')).toEqual(disk('a'))
  log.erase('a'); expect(log.ofSession('a')).toEqual([])
})
it('what did not get onto the disk is not at hand either', () => {
  log.append('a', user('1')); log.ofSession('a')
  expect(() => log.appendAll([['a', user('2')], ['a', { type: undefined } as unknown as EventBody]])).toThrow(); expect(log.ofSession('a')).toHaveLength(1)
})
it('a list that somebody shortens or an event that somebody changes stays whole for the next one', () => {
  log.append('a', user('1')); const all = log.ofSession('a'); (all[0] as { text: string }).text = 'other'; all.pop(); expect(log.ofSession('a')).toMatchObject([{ text: 'x' }])
})
