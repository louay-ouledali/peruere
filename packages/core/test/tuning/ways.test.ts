import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { guessedBy, guessOf } from '../../src/engine/args.ts'
import { Preferences } from '../../src/settings.ts'

// How fast a model is with a small one guessing ahead says nothing about how fast it is without.
const seen = (read: number, write: number) => ({ readTokens: 2_000, readPerSecond: read, writtenTokens: 100, writePerSecond: write })

describe('measured speeds know the way of guessing ahead', () => {
  it('never mixes two ways, and gives the one asked for', () => {
    const p = new Preferences(new DatabaseSync(':memory:'), '.')
    p.learn('m', seen(500, 40), 'none'); p.learn('m', seen(600, 100), 'mtp-2')
    expect(p.get('m', 8_192, 'none')).toEqual({ read: 500, write: 40, from: 'measured' })
    expect(p.get('m', 8_192, 'mtp-2')).toMatchObject({ write: 100 })
    expect(p.get('m', 8_192, 'dflash-4')).toBeNull()
    expect(p.get('m')).toMatchObject({ write: 100 })
    p.learn('m', seen(500, 40), 'none'); expect(p.get('m')).toMatchObject({ write: 40 })
    p.forget('m'); expect(p.get('m')).toBeNull()
  })
  it('reads what was kept before as unknown, and does not mix new numbers into it', () => {
    const db = new DatabaseSync(':memory:')
    new Preferences(db, '.')
    db.prepare('INSERT INTO kept (key, value) VALUES (?, ?)').run('speeds', JSON.stringify({ m: { read: 300, write: 20 } }))
    const p = new Preferences(db, '.')
    expect(p.get('m', 8_192, 'mtp-2')).toMatchObject({ write: 20 }); expect(p.get('m')).toMatchObject({ write: 20 })
    p.learn('m', seen(600, 100), 'mtp-2')
    expect(p.get('m', 8_192, 'mtp-2')).toMatchObject({ write: 100 }); expect(p.get('m', 8_192, 'none')).toMatchObject({ write: 20 })
    expect(new Preferences(db, '.').get('m', 8_192, 'mtp-2')).toMatchObject({ write: 100 })
  })
  it('names the way the same from the start of the engine and from the settings', () => {
    expect(guessedBy(['-c', '8192'])).toBe('none')
    expect(guessedBy(['--spec-type', 'draft-dflash2', '--spec-draft-n-max', '4'])).toBe('dflash2-4')
    expect(guessOf({ drafts: 'built-in' }, { drafts: true })).toBe(guessedBy(['--spec-type', 'draft-mtp', '--spec-draft-n-max', '2']))
    expect(guessOf({ drafts: 'file', draft: { kind: 'dflash2', tokens: 4 } }, { drafts: true })).toBe('dflash2-4')
    expect(guessOf({ drafts: 'built-in' }, { drafts: false })).toBe('none'); expect(guessOf({ drafts: 'none' }, { drafts: true })).toBe('none')
  })
})
