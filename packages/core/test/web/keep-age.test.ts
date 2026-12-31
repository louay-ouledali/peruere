import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { AppEvent } from '@app/shared'
import { expect, it } from 'vitest'
import { WebDesk } from '../../src/web/desk.ts'
import { Keep } from '../../src/web/keep.ts'
import type { Web } from '../../src/web/web.ts'

it('what was read before a moment doesn\'t count when someone asks for newer, also in a file from before that was noted', () => {
  const folder = mkdtempSync(join(tmpdir(), 'keep-')); let now = 1_000
  const old = new DatabaseSync(join(folder, 'web.db'))
  old.exec('CREATE TABLE kept (kind TEXT NOT NULL, key TEXT NOT NULL, until INTEGER NOT NULL, used INTEGER NOT NULL, bytes INTEGER NOT NULL, type TEXT NOT NULL, data BLOB NOT NULL, PRIMARY KEY (kind, key)) STRICT, WITHOUT ROWID')
  old.prepare('INSERT INTO kept VALUES (?, ?, ?, ?, ?, ?, ?)').run('page', 'a', 9_000, 1, 1, 'json', Buffer.from('1')); old.close()
  const k = new Keep(folder, undefined, () => now)
  expect([k.json('page', 'a'), k.json('page', 'a', 500)]).toEqual([1, null])
  k.putJson('page', 'b', 2, 5_000); now = 2_000
  expect([k.json('page', 'b'), k.json('page', 'b', 1_000), k.json('page', 'b', 1_500)]).toEqual([2, 2, null])
  k.close(); rmSync(folder, { recursive: true, force: true })
})
it('an answer for a schedule asks for newer, and one for the user takes what is kept', () => {
  const said = (from: string): AppEvent[] => [{ type: 'message.user', messageId: 'm', text: 'x', from } as unknown as AppEvent]
  expect(new WebDesk({} as Web, said('schedule'), new Map()).trail.since).toBeGreaterThan(0); expect(new WebDesk({} as Web, said('window'), new Map()).trail.since).toBeUndefined()
})
