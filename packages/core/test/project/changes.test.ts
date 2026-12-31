import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { aboutLines, type AppEvent } from '@app/shared'
import { Place } from '../../src/agent/place.ts'
import { Changes, type KeptPieces } from '../../src/project/changes.ts'
import { piecesOf, without } from '../../src/project/pieces.ts'
import { openUndo } from '../../src/undo/index.ts'

const TEN = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`)
const change = (at: number, to: string[]): string[] => TEN.flatMap((l, i) => (i + 1 === at ? to : [l]))
describe('one piece', () => {
  it('goes back as it was, and the others stay', () => {
    const old = `${TEN.join('\n')}\n`, now = `${change(3, ['THREE', 'more']).map((l) => (l === 'line 25' ? 'NEW' : l)).join('\n')}\n`, all = piecesOf(old, now)!
    expect(all).toHaveLength(2); expect(without(old, now, all[0]!)).toBe(old.replace('line 25\n', 'NEW\n')); expect(without(old, now, all[1]!)).toBe(now.replace('NEW\n', 'line 25\n'))
    expect(piecesOf(old, `first\n${now}`)!.at(-1)!.id).toBe(all[1]!.id); expect(() => without(old, `x\n${now}`, all[0]!)).toThrow('no longer there')
  })
  it('keeps line ends, and a last line without one', () => {
    for (const [old, now] of [['a\r\nb\r\n', 'a\r\nB\r\n'], ['a\nb', 'a\nb\nc'], ['a\nb\nc', 'a\nb'], ['a\nb', 'b'], ['', 'a\nb'], ['a\n', '']] as const) { const p = piecesOf(old, now)!; expect(p).toHaveLength(1); expect(without(old, now, p[0]!), JSON.stringify([old, now])).toBe(old) }
  })
  it('compares only the words when all lines end in another way now', () => {
    const plain = 'a\nb\nc\n', windows = plain.replaceAll('\n', '\r\n')
    expect(piecesOf(windows, plain)).toEqual([])
    const now = 'a\nB\nc\n', p = piecesOf(windows, now)!
    expect(p).toHaveLength(1); expect(p[0]!.lines.filter((l) => l.sign !== ' ')).toEqual([{ sign: '-', text: 'b' }, { sign: '+', text: 'B' }]); expect(without(windows, now, p[0]!)).toBe(plain)
    expect(without(plain, 'a\r\nB\r\nc\r\n', piecesOf(plain, 'a\r\nB\r\nc\r\n')![0]!)).toBe(windows)
  })
})
describe('all changes', () => {
  let base: string, root: string, kept: KeptPieces, events: AppEvent[]
  const put = (n: string, t: string): void => { mkdirSync(path.dirname(path.join(root, n)), { recursive: true }); writeFileSync(path.join(root, n), t) }, get = (n: string): string => readFileSync(path.join(root, n), 'utf8'), git = (...a: string[]): void => { execFileSync('git', ['-c', 'user.name=a', '-c', 'user.email=a@b.c', '-c', 'core.autocrlf=false', ...a], { cwd: root, stdio: 'ignore' }) }
  const make = async (): Promise<Changes> => { const undo = await openUndo(path.join(base, 'undo')); return new Changes({ place: () => new Place(root), events: () => events, undo: () => undo, read: () => kept, write: (k) => { kept = k } }) }
  const save = async (_: Place, __: string, go: () => void): Promise<string> => { go(); return 'id' }
  beforeEach(() => { base = mkdtempSync(path.join(tmpdir(), 'changes-')); root = path.join(base, 'p'); mkdirSync(root); kept = {}; events = [] })
  afterEach(() => { rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) })
  it('go back only to the state the user looked at', async () => {
    put('a.txt', 'one\n'); git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'x'); put('a.txt', 'two\n'); git('add', '-A'); put('a.txt', 'three\n')
    const c = await make(), seen = await c.one('s', 'a.txt'); git('commit', '-qm', 'y'); await expect(c.piece('s', 'a.txt', seen.mark, undefined, 'back', save)).rejects.toThrow('changed since'); expect(get('a.txt')).toBe('three\n')
    await c.piece('s', 'a.txt', (await c.one('s', 'a.txt')).mark, undefined, 'back', save); /* With the line ends that Git gives out on this computer. */ expect(get('a.txt').replace('\r\n', '\n')).toBe('two\n')
  })
  it('come from git, with new files, and secret ones by name only', async () => {
    put('a.txt', `${TEN.join('\n')}\n`); put('gone.txt', 'x\n'); git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'x')
    put('a.txt', `${change(3, ['THREE']).join('\n')}\n`); rmSync(path.join(root, 'gone.txt')); put('new/b.txt', 'one\ntwo\n'); put('.env', 'KEY=1\n'); put('c.bin', 'a\0b')
    const c = await make(), all = (await c.list('s'))!; expect(all.from).toBe('git')
    expect(all.files).toEqual([{ path: '.env', kind: 'added', added: 0, removed: 0, only: 'closed' }, { path: 'a.txt', kind: 'changed', added: 1, removed: 1 }, { path: 'c.bin', kind: 'added', added: 0, removed: 0, only: 'binary' }, { path: 'gone.txt', kind: 'deleted', added: 0, removed: 1 }, { path: 'new/b.txt', kind: 'added', added: 2, removed: 0 }])
    await expect(c.one('s', '.env')).rejects.toThrow('doesn\'t open'); await expect(c.one('s', '../x')).rejects.toThrow()
    const a = await c.one('s', 'a.txt'); await c.piece('s', 'a.txt', a.mark, a.pieces[0]!.id, 'keep', save); expect((await c.list('s'))!.files[1]).toMatchObject({ kept: true })
    await expect(c.piece('s', 'a.txt', 'other', a.pieces[0]!.id, 'back', save)).rejects.toThrow('changed since'); expect(get('a.txt')).toContain('THREE')
    expect(await c.piece('s', 'a.txt', a.mark, a.pieces[0]!.id, 'back', save)).toEqual({ taken: 'id' }); expect(get('a.txt')).toBe(`${TEN.join('\n')}\n`)
    const b = await c.one('s', 'new/b.txt'); await c.piece('s', 'new/b.txt', b.mark, undefined, 'back', save); expect(existsSync(path.join(root, 'new/b.txt'))).toBe(false); const g = await c.one('s', 'gone.txt'); await c.piece('s', 'gone.txt', g.mark, undefined, 'back', save); /* With the line ends that Git gives out on this computer. */ expect(get('gone.txt').replace('\r\n', '\n')).toBe('x\n')
  })
  it('count the same lines as they show when a program writes other line ends', async () => {
    const saved = `${TEN.join('\r\n')}\r\n`; put('a.txt', saved); put('b.txt', saved); git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'x'); put('a.txt', `${change(3, ['THREE']).join('\n')}\n`); put('b.txt', `${TEN.join('\n')}\n`)
    const c = await make(); expect((await c.list('s'))!.files).toEqual([{ path: 'a.txt', kind: 'changed', added: 1, removed: 1 }, { path: 'b.txt', kind: 'changed', added: 0, removed: 0 }]); expect((await c.one('s', 'a.txt')).file).toMatchObject({ added: 1, removed: 1 }); expect((await c.one('s', 'b.txt')).pieces).toEqual([])
  })
  it('without git come from what the chat began with', async () => {
    const undo = await openUndo(path.join(base, 'undo')); put('a.txt', 'one\n'); put('b.txt', 'mine\n')
    const before = (await undo.snapshot(root, ['a.txt'])).id; put('a.txt', 'two\n'); const after = (await undo.snapshot(root, ['a.txt'])).id
    events = [{ type: 'answer.started', messageId: 'a', modelId: 'm', effort: 'low' }, { type: 'answer.step', messageId: 'a', text: '', thinking: '', calls: [{ callId: 'c', tool: 'edit_file', input: '{}' }], stats: {} }, { type: 'tool.saved', callId: 'c', before, after }].map((e, i) => ({ ...e, seq: i + 1, at: '', sessionId: 's' }) as AppEvent)
    const c = new Changes({ place: () => new Place(root), events: () => events, undo: () => undo, read: () => kept, write: (k) => { kept = k } }); put('a.txt', 'two\nthree\n')
    expect(await c.list('s')).toEqual({ from: 'chat', files: [{ path: 'a.txt', kind: 'changed', added: 2, removed: 1 }], more: 0 }); const f = await c.one('s', 'a.txt'); await c.piece('s', 'a.txt', f.mark, f.pieces[0]!.id, 'back', save); expect(get('a.txt')).toBe('one\n'); expect((await c.list('s'))!.files).toEqual([])
  })
})
it('a word about lines can\'t be broken by what stands in them', () => { expect(aboutLines('a.md', 2, 3, ['```', 'x'], ' Why? ')).toBe('In `a.md`, lines 2 to 3:\n````\n```\nx\n````\nWhy?') })
