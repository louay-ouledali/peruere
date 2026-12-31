import { spawn } from 'node:child_process'
import { chmodSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Undo } from '../../src/parts.ts'
import { openUndo } from '../../src/undo/index.ts'
import * as lists from '../../src/store/files.ts'

let base: string
let work: string
let store: string
let undo: Undo
beforeEach(async () => { base = mkdtempSync(path.join(tmpdir(), 'undo-')); work = path.join(base, 'work'); store = path.join(base, 'app', 'undo'); mkdirSync(work); undo = await openUndo(store) })
afterEach(() => rmSync(base, { recursive: true, force: true, maxRetries: 5 }))

const put = (name: string, data: string | Buffer = name): void => { const f = path.join(work, name); mkdirSync(path.dirname(f), { recursive: true }); writeFileSync(f, data) }
const get = (name: string): string => readFileSync(path.join(work, name), 'utf8')
const has = (name: string): boolean => existsSync(path.join(work, name))
const remove = (name: string): void => rmSync(path.join(work, name), { recursive: true })
/** Everything in the folder, byte by byte. */
const state = (): Record<string, string> => Object.fromEntries((readdirSync(work, { recursive: true }) as string[]).sort().map((n) => { const f = path.join(work, n); const s = lstatSync(f); return [n.replaceAll('\\', '/'), s.isFile() ? readFileSync(f).toString('base64') : 'folder'] }))
const snap = async (): Promise<string> => (await undo.snapshot(work)).id
/** Snapshot, work, snapshot. */
const around = async (act: () => void): Promise<[string, string]> => { const before = await snap(); act(); return [before, await snap()] }
const back = (ids: [string, string]) => undo.restore(work, ...ids)
const link = (to: string, name: string): void => symlinkSync(to, path.join(work, name), 'junction')

it('opens without reading lists, and finds the retained predecessor when needed', async () => {
  put('a.txt', 'one')
  const first = await snap()
  put('a.txt', 'two')
  const second = await snap()
  const read = vi.spyOn(lists, 'readState')
  try {
    undo = await openUndo(store)
    expect(read).not.toHaveBeenCalled()
    const third = await snap()
    expect(read).toHaveBeenCalledTimes(2)
    await snap()
    expect(read).toHaveBeenCalledTimes(2)
    await undo.keepOnly([first])
    expect(existsSync(path.join(store, 'snapshots', `${second}.json`))).toBe(false)
    expect(existsSync(path.join(store, 'snapshots', `${third}.json`))).toBe(false)
    read.mockClear()
    await snap()
    expect(read).toHaveBeenCalledTimes(1)
    expect(read.mock.calls[0]?.[0]).toBe(path.join(store, 'snapshots', `${first}.json`))
  } finally { read.mockRestore() }
})

describe('bringing back', () => {
  it('changed, added, deleted and renamed files, exactly as they were', async () => {
    put('crlf.txt', 'one\r\ntwo\r\n'); put('bom.txt', '\uFEFFhello'); put('old.txt', Buffer.from([0x63, 0x61, 0x66, 0xe9])); put('picture.bin', Buffer.from([0, 1, 2, 255])); put('empty', '')
    put('deep/down/here.txt'); put('name.txt'); put('same.txt'); mkdirSync(path.join(work, 'nothing inside'))
    const before = state()
    const ids = await around(() => {
      put('crlf.txt', 'one\ntwo\n'); put('bom.txt', 'hello'); put('old.txt', 'café'); put('picture.bin', 'x'); put('empty', 'no more')
      remove('deep'); remove('nothing inside'); renameSync(path.join(work, 'name.txt'), path.join(work, 'other name.txt')); put('new/folder/added.txt')
    })
    const r = await back(ids)
    expect(r).toEqual({ restored: ['bom.txt', 'crlf.txt', 'deep/down/here.txt', 'empty', 'name.txt', 'new/folder/added.txt', 'old.txt', 'other name.txt', 'picture.bin'], left: [] })
    expect(state()).toEqual(before)
    expect(await back(ids)).toEqual({ restored: [], left: [] })
  })
  it('names with accents, spaces and other scripts', async () => {
    const names = ['Été à la plage.txt', 'dossier français/leçon 1.md', '日本語.txt', 'e\u0301 apart.txt', '#hash %20 [x] {y}.txt', "it's.txt"]
    for (const n of names) put(n)
    const before = state()
    const r = await back(await around(() => { for (const n of names) put(n, 'changed') }))
    expect(r.restored.length).toBe(names.length)
    expect(state()).toEqual(before)
  })
  it('a name that only changed its capitals', async () => {
    put('Readme.md', 'text')
    await back(await around(() => { renameSync(path.join(work, 'Readme.md'), path.join(work, 'x')); renameSync(path.join(work, 'x'), path.join(work, 'README.md')) }))
    expect(readdirSync(work)).toEqual(['Readme.md'])
  })
  it('a file that became a folder, and the other way round', async () => {
    put('a'); put('b/inside')
    const before = state()
    const r = await back(await around(() => { remove('a'); put('a/inside'); remove('b'); put('b') }))
    expect(r.left).toEqual([])
    expect(state()).toEqual(before)
  })
  it('an empty folder', async () => {
    const ids = await around(() => {})
    expect(await undo.changes(...ids)).toEqual([])
    expect(await back(ids)).toEqual({ restored: [], left: [] })
    const more = await around(() => put('first.txt'))
    expect((await back(more)).restored).toEqual(['first.txt'])
    expect(readdirSync(work)).toEqual([])
  })
  it.skipIf(process.platform === 'win32')('the right to run a program', async () => {
    put('run.sh'); chmodSync(path.join(work, 'run.sh'), 0o755)
    await back(await around(() => put('run.sh', 'x')))
    expect(statSync(path.join(work, 'run.sh')).mode & 0o777).toBe(0o755)
    await back(await around(() => chmodSync(path.join(work, 'run.sh'), 0o600)))
    expect(statSync(path.join(work, 'run.sh')).mode & 0o777).toBe(0o755)
  })
  it('still works after the app was started again', async () => {
    put('a.txt', 'old')
    const ids = await around(() => put('a.txt', 'new'))
    undo = await openUndo(store)
    expect(await undo.changes(...ids)).toMatchObject([{ path: 'a.txt', kind: 'changed' }])
    expect((await back(ids)).restored).toEqual(['a.txt'])
    expect(get('a.txt')).toBe('old')
  })
})

describe('what the user did afterwards stays', () => {
  it('in every combination', async () => {
    for (const n of ['changed', 'deleted by both', 'made again', 'gone', 'brought back', 'untouched']) put(n, 'old')
    const ids = await around(() => { put('changed', 'agent'); remove('deleted by both'); remove('made again'); put('gone', 'agent'); put('brought back', 'agent'); put('added', 'agent'); put('added and removed', 'agent'); put('with/more.txt', 'agent') })
    put('changed', 'user'); put('made again', 'user'); remove('gone'); put('brought back', 'old'); put('added', 'user'); remove('added and removed'); put('untouched', 'user'); put('with/mine.txt', 'user')
    const r = await back(ids)
    expect(r.restored).toEqual(['deleted by both', 'with/more.txt'])
    expect(r.left.map((l) => [l.path, l.why])).toEqual([['added', 'This file was changed again afterwards.'], ['changed', 'This file was changed again afterwards.'], ['gone', 'This file was deleted afterwards.'], ['made again', 'A new file with this name was made afterwards.']])
    expect([get('changed'), get('made again'), has('gone'), get('added'), get('untouched'), get('with/mine.txt')]).toEqual(['user', 'user', false, 'user', 'user', 'user'])
  })
  it('also when something else took the place', async () => {
    put('a', 'old'); put('b/c', 'old')
    const ids = await around(() => { put('a', 'agent'); put('b/c', 'agent') })
    remove('a'); put('a/mine', 'user'); remove('b'); put('b', 'user')
    expect((await back(ids)).left.map((l) => l.path)).toEqual(['a', 'b/c'])
    expect([get('a/mine'), get('b')]).toEqual(['user', 'user'])
  })
  it('and no helper file is left behind', async () => {
    put('a', 'old')
    const ids = await around(() => put('a', 'agent'))
    await back(ids)
    expect(readdirSync(work)).toEqual(['a'])
  })
})

describe('links', () => {
  it('are named and never followed', async () => {
    const outside = path.join(base, 'outside'); mkdirSync(outside); writeFileSync(path.join(outside, 'secret'), 'mine')
    link(outside, 'way out'); put('a')
    const s = await undo.snapshot(work)
    expect(s.skipped).toEqual([{ path: 'way out', why: 'This is a link to another place.' }])
    writeFileSync(path.join(outside, 'secret'), 'changed')
    const after = await snap()
    expect(await undo.changes(s.id, after)).toEqual([])
    expect(await undo.restore(work, s.id, after)).toEqual({ restored: [], left: [] })
    expect(readFileSync(path.join(outside, 'secret'), 'utf8')).toBe('changed')
  })
  it('that replace a folder later lead nowhere', async () => {
    put('dir/a', 'old'); put('dir/b', 'old')
    const ids = await around(() => { put('dir/a', 'agent'); remove('dir/b'); put('dir/new', 'agent') })
    const outside = path.join(base, 'outside')
    renameSync(path.join(work, 'dir'), outside)
    link(outside, 'dir')
    const r = await back(ids)
    expect(r.restored).toEqual([])
    expect(r.left.map((l) => l.path)).toEqual(['dir/a', 'dir/b', 'dir/new'])
    expect(readdirSync(outside).sort()).toEqual(['a', 'new'])
    expect(readFileSync(path.join(outside, 'a'), 'utf8')).toBe('agent')
  })
  it('of the second kind don\'t carry the change to the other name', async () => {
    put('a', 'old')
    const ids = await around(() => { put('a', 'agent') })
    linkSync(path.join(work, 'a'), path.join(base, 'twin'))
    await back(ids)
    expect(get('a')).toBe('old')
    expect(readFileSync(path.join(base, 'twin'), 'utf8')).toBe('agent')
  })
})

describe('what is left out', () => {
  it('is named only when a person would miss it', async () => {
    put('.gitignore', 'ignored/\n*.secret\n*.log\n!keep.secret\n'); put('ignored/x'); put('a.secret'); put('keep.secret'); put('x.log'); put('sub/.gitignore', '!sub.secret\nlocal\n'); put('sub/sub.secret'); put('sub/local')
    put('.git/config'); put('node_modules/a/index.js'); put('package.json'); put('dist/out.js'); put('notes/dist/mine.txt'); put('.env')
    const { id, skipped } = await undo.snapshot(work)
    expect(skipped.map((s) => s.path)).toEqual(['a.secret', 'dist', 'ignored', 'sub/local'])
    for (const n of ['keep.secret', 'sub/sub.secret', 'notes/dist/mine.txt', '.env', '.git/config', 'ignored/x']) put(n, 'agent')
    const r = await undo.restore(work, id, await snap())
    expect(r.restored).toEqual(['.env', 'keep.secret', 'notes/dist/mine.txt', 'sub/sub.secret'])
    expect(get('.git/config')).toBe('agent')
  })
  it('never counts as added or deleted when .gitignore itself changes', async () => {
    put('.gitignore', 'private\n'); put('private', 'mine'); put('code/a', 'old')
    const ids = await around(() => { put('.gitignore', 'code\n'); put('code/a', 'agent') })
    expect((await undo.changes(...ids)).map((c) => [c.path, c.kind])).toEqual([['.gitignore', 'changed'], ['code/a', 'changed']])
    expect((await back(ids)).restored).toEqual(['.gitignore', 'code/a'])
    expect([get('private'), get('code/a')]).toEqual(['mine', 'old'])
  })
  it('holds for large files, a full memory and too many files', async () => {
    undo = await openUndo(store, { fileBytes: 100, totalBytes: 250, files: 5 })
    put('a', 'x'.repeat(100)); put('b', 'x'.repeat(101)); put('c', 'y'.repeat(100)); put('d', 'z'.repeat(100)); put('e', 'e')
    const s = await undo.snapshot(work)
    expect(s.skipped.map((x) => x.path)).toEqual(['b', 'd'])
    put('b', 'small'); put('d', 'small')
    expect(await undo.restore(work, s.id, await snap())).toEqual({ restored: [], left: [] })
    expect(get('b')).toBe('small')
    put('f'); put('g')
    const many = await undo.snapshot(work)
    expect(many.skipped).toEqual([{ path: '.', why: 'This folder holds more than 5 files. Only the first ones are remembered.' }])
    remove('a')
    await undo.restore(work, many.id, await snap())
    expect(has('f') && has('g')).toBe(true)
  })
  it('never puts anything into the folder, and leaves its own folder out', async () => {
    put('a')
    const before = state()
    const times = statSync(work).mtimeMs
    await snap()
    expect(state()).toEqual(before)
    expect(statSync(work).mtimeMs).toBe(times)
    await expect(undo.snapshot(store)).rejects.toThrow(/belongs to the app/)
    const all = await undo.snapshot(base)
    writeFileSync(path.join(work, 'a'), 'agent')
    const r = await undo.changes(all.id, (await undo.snapshot(base)).id)
    expect(r.map((c) => c.path)).toEqual(['work/a'])
  })
})

describe('single files', () => {
  const only = async (...names: string[]): Promise<string> => (await undo.snapshot(work, names)).id
  it('are changed, added and deleted, and nothing else is looked at', async () => {
    put('.gitignore', '.env\n'); put('.env', 'old'); put('sub/b', 'old'); put('other', 'old')
    const names = ['.env', 'sub/b', 'new/deep/c', 'never']
    const a = await only(...names)
    put('.env', 'agent'); remove('sub/b'); put('new/deep/c', 'agent'); put('other', 'user')
    const b = await only(...names)
    expect((await undo.changes(a, b)).map((c) => [c.path, c.kind])).toEqual([['.env', 'changed'], ['new/deep/c', 'added'], ['sub/b', 'deleted']])
    undo = await openUndo(store)
    expect(await undo.restore(work, a, b)).toEqual({ restored: ['.env', 'new/deep/c', 'sub/b'], left: [] })
    expect([get('.env'), get('sub/b'), has('new'), get('other')]).toEqual(['old', 'old', false, 'user'])
  })
  it('go together with a full look, either way round', async () => {
    put('a', 'old'); put('b', 'old'); put('dir/x', 'old')
    const full = await snap()
    put('a', 'agent'); put('b', 'user'); remove('dir'); put('c', 'agent')
    const some = await only('a', 'dir/x', 'c')
    expect((await undo.changes(full, some)).map((c) => c.path)).toEqual(['a', 'c', 'dir/x'])
    expect((await undo.restore(work, full, some)).restored).toEqual(['a', 'c', 'dir/x'])
    expect([get('a'), get('b'), has('c'), get('dir/x')]).toEqual(['old', 'user', false, 'old'])
    const before = await only('a')
    put('a', 'agent'); put('d', 'user')
    expect((await undo.restore(work, before, await snap())).restored).toEqual(['a'])
    expect(has('d')).toBe(true)
  })
  it('are brought back step by step, and what the user did in between stays', async () => {
    put('a', '1'); put('mine', '1')
    const pairs: [string, string][] = []
    const step = async (names: string[], act: () => void): Promise<void> => { const x = await only(...names); act(); pairs.unshift([x, await only(...names)]) }
    await step(['a'], () => put('a', '2'))
    put('mine', 'user')
    await step(['a', 'b'], () => { put('a', '3'); put('b', '1') })
    await step(['b'], () => remove('b'))
    for (const p of pairs) expect((await back(p)).left).toEqual([])
    expect([get('a'), has('b'), get('mine')]).toEqual(['1', false, 'user'])
    // An edit of the user between two steps: the newer step comes back, the older one is left.
    pairs.length = 0
    await step(['a'], () => put('a', '2'))
    put('a', 'user')
    await step(['a'], () => put('a', '3'))
    expect((await back(pairs[0]!)).restored).toEqual(['a'])
    expect((await back(pairs[1]!)).left.map((l) => l.path)).toEqual(['a'])
    expect(get('a')).toBe('user')
  })
  it('don\'t mislead the next full look', async () => {
    put('a', 'old'); put('b', 'old')
    const x = await snap()
    await only('a')
    const y = await snap()
    expect(await undo.changes(x, y)).toEqual([])
    remove('b')
    expect(await undo.changes(x, await snap())).toMatchObject([{ path: 'b', kind: 'deleted' }])
  })
  it('that are links, inside .git or too large are named and left alone', async () => {
    undo = await openUndo(store, { fileBytes: 10 })
    const outside = path.join(base, 'outside'); mkdirSync(outside); writeFileSync(path.join(outside, 'x'), 'mine')
    link(outside, 'way'); put('.git/config', 'old'); put('big', 'x'.repeat(11))
    const names = ['way/x', '.git/config', 'big', 'way']
    const s = await undo.snapshot(work, names)
    expect(s.skipped.map((k) => k.path)).toEqual(['.git/config', 'big', 'way', 'way'])
    writeFileSync(path.join(outside, 'x'), 'new'); put('.git/config', 'new'); put('big', 'new')
    expect(await undo.restore(work, s.id, await only(...names))).toEqual({ restored: [], left: [] })
    expect([readFileSync(path.join(outside, 'x'), 'utf8'), get('.git/config'), get('big')]).toEqual(['new', 'new', 'new'])
  })
  it('must be inside the folder; full paths are fine', async () => {
    for (const bad of ['../x', '..', '.', '', path.join(base, 'x'), 'a/../../x']) await expect(undo.snapshot(work, [bad]), bad).rejects.toThrow(/not a file inside/)
    put('a', 'old')
    const x = await only(path.join(work, 'a'))
    put('a', 'agent')
    expect((await back([x, await only('./a')])).restored).toEqual(['a'])
    expect(await undo.changes(await only(), await only())).toEqual([])
  })
  it('may turn into folders and back', async () => {
    put('a', 'old')
    const x = await only('a', 'a/b')
    remove('a'); put('a/b', 'agent')
    const y = await only('a', 'a/b')
    expect((await back([x, y])).restored).toEqual(['a', 'a/b'])
    expect(get('a')).toBe('old')
  })
  it.skipIf(process.platform === 'linux')('are the same file with other capitals', async () => {
    put('Src/Readme.md', 'old')
    const x = await only('src/README.md')
    remove('Src/Readme.md')
    const y = await only('SRC/readme.md')
    expect((await back([x, y])).restored).toEqual(['Src/Readme.md'])
    put('Src/Readme.md', 'agent')
    await back([x, await only('src/readme.md')])
    expect([readdirSync(path.join(work, 'Src')), get('Src/Readme.md')]).toEqual([['Readme.md'], 'old'])
  })
  it.runIf(process.platform === 'win32')('are not reached by odd Windows names', async () => {
    put('a', 'old')
    expect((await undo.snapshot(work, ['./a:stream', 'sub/a:stream', 'a. ', 'a.'])).skipped.length).toBe(4)
    await expect(undo.snapshot(work, ['a:stream'])).rejects.toThrow(/not a file inside/) // drive A
  })
})

describe('changes', () => {
  it('are shown as unified diffs with counted lines', async () => {
    put('a b.txt', 'one\ntwo\nthree\n'); put('gone.txt', 'x\ny'); put('p.bin', Buffer.from([0, 1])); put('latin.txt', Buffer.from([0xe9, 10])); put('big.txt', 'x\n'.repeat(600_000)); put('ends.txt', 'a\r\n')
    const c = await undo.changes(...await around(() => { put('a b.txt', 'one\n2\nthree\n--four\n'); remove('gone.txt'); put('p.bin', Buffer.from([0, 2])); put('latin.txt', Buffer.from([0xe8, 10])); put('big.txt', 'y'); put('new.txt', 'é\n'); put('ends.txt', 'a\n'); put('none', '') }))
    expect(c.map(({ diff, ...x }) => [x.path, x.kind, x.addedLines, x.removedLines, diff === null])).toEqual([['a b.txt', 'changed', 2, 1, false], ['big.txt', 'changed', 0, 0, true], ['ends.txt', 'changed', 1, 1, false], ['gone.txt', 'deleted', 0, 2, false], ['latin.txt', 'changed', 1, 1, false], ['new.txt', 'added', 1, 0, false], ['none', 'added', 0, 0, false], ['p.bin', 'changed', 0, 0, true]])
    expect(c[0]!.diff).toBe('--- a/a b.txt\n+++ b/a b.txt\n@@ -1,3 +1,4 @@\n one\n-two\n+2\n three\n+--four\n')
    expect(c[4]!.diff).toContain('-é\n+è')
    expect(c[5]!.diff).toMatch(/^--- \/dev\/null\n\+\+\+ b\/new.txt\n/)
  })
  it('show other line ends only when nothing else is different', async () => {
    put('a.txt', 'one\r\ntwo\r\nthree\r\n'); put('b.txt', 'one\r\ntwo\r\n'); const c = await undo.changes(...await around(() => { put('a.txt', 'one\n2\nthree\n'); put('b.txt', 'one\ntwo\n') }))
    expect(c.map((x) => [x.path, x.addedLines, x.removedLines])).toEqual([['a.txt', 1, 1], ['b.txt', 2, 2]])
  })
  it('end in time for two long texts that share nothing', async () => {
    const lines = (seed: number) => Array.from({ length: 40_000 }, (_, i) => String((i * seed) % 99_991)).join('\n')
    put('a', lines(7))
    const ids = await around(() => put('a', lines(13)))
    const t = Date.now()
    expect(await undo.changes(...ids)).toHaveLength(1)
    expect(Date.now() - t).toBeLessThan(5_000)
  })
})

describe('the memory itself', () => {
  it('notices a change of the same size with the same time', async () => {
    put('a', 'old')
    const before = await snap()
    const { atime, mtime } = statSync(path.join(work, 'a'))
    put('a', 'new'); utimesSync(path.join(work, 'a'), atime, mtime)
    expect(await undo.changes(before, await snap())).toMatchObject([{ path: 'a', kind: 'changed' }])
  })
  it('keeps only what is asked for and gives the room back', async () => {
    put('a', 'A'.repeat(50_000)); put('b', 'B'.repeat(1_000))
    const first = await snap()
    remove('a')
    const second = await snap()
    put('b', 'agent')
    const third = await snap()
    await undo.keepOnly([second, third])
    expect(readdirSync(path.join(store, 'snapshots')).length).toBe(2)
    const size = readdirSync(path.join(store, 'contents')).reduce((n, f) => n + statSync(path.join(store, 'contents', f)).size, 0)
    expect(size).toBeLessThan(3_000)
    await expect(undo.changes(first, second)).rejects.toThrow(/missing or damaged/)
    undo = await openUndo(store)
    expect((await undo.restore(work, second, third)).restored).toEqual(['b'])
    expect(get('b')).toBe('B'.repeat(1_000))
    await undo.keepOnly([])
    expect(readdirSync(path.join(store, 'contents'))).toEqual([])
    const again = await around(() => put('b', 'x'))
    expect((await back(again)).restored).toEqual(['b'])
  })
  it('says which copies are damaged and changes nothing for them', async () => {
    put('a', 'old A'); put('b', 'old B')
    const ids = await around(() => { put('a', 'agent'); put('b', 'agent') })
    for (const f of readdirSync(path.join(store, 'contents')).filter((n) => n.endsWith('.pack'))) {
      const file = path.join(store, 'contents', f); const data = readFileSync(file); const at = data.indexOf('old A')
      if (at >= 0) { data[at] = 88; writeFileSync(file, data) }
    }
    const r = await back(ids)
    expect(r).toEqual({ restored: ['b'], left: [{ path: 'a', why: 'The remembered copy is damaged.' }] })
    expect(get('a')).toBe('agent')
    // The next snapshot stores the content anew.
    put('a', 'old A')
    const more = await around(() => put('a', 'agent'))
    expect((await back(more)).restored).toEqual(['a'])
  })
  it('survives missing and broken parts', async () => {
    put('a', 'old')
    const ids = await around(() => put('a', 'agent'))
    const lists = path.join(store, 'snapshots', `${ids[0]}.json`)
    const good = readFileSync(lists, 'utf8')
    for (const bad of ['{"half', '{}', 'null', good.replace('"a"', '"../a"'), good.replace('"a"', '""')]) {
      writeFileSync(lists, bad)
      undo = await openUndo(store)
      await expect(back(ids)).rejects.toThrow(/missing or damaged/)
    }
    writeFileSync(lists, good)
    rmSync(path.join(store, 'contents'), { recursive: true })
    undo = await openUndo(store)
    expect((await back(ids)).left).toEqual([{ path: 'a', why: 'The remembered copy is damaged.' }])
    expect(get('a')).toBe('agent')
    for (const id of ['', '../x', 'nothing']) await expect(undo.changes(id, ids[1])).rejects.toThrow()
  })
  it('keeps a copy whose list can\'t be read just now', async () => {
    put('a.txt', 'one'); const ids = await around(() => put('a.txt', 'two')), folder = readdirSync(store, { recursive: true, encoding: 'utf8' }).filter((f) => /[0-9a-f]{16}\.json$/.test(f)).map((f) => path.join(store, f)).filter((f) => existsSync(f.replace(/json$/, 'pack')))
    expect(folder.length).toBeGreaterThan(0)
    // A folder in its place can't be read as a file, like a list another program holds.
    for (const f of folder) { renameSync(f, `${f}.kept`); mkdirSync(f) }
    await openUndo(store); for (const f of folder) { expect(existsSync(f.replace(/json$/, 'pack'))).toBe(true); rmSync(f, { recursive: true }); writeFileSync(f, readFileSync(`${f}.kept`)) }
    undo = await openUndo(store); expect((await back(ids)).restored).toEqual(['a.txt']); expect(get('a.txt')).toBe('one')
  })
  it('brings back only the files that are named', async () => {
    put('a.txt', 'a'); put('b.txt', 'b'); const ids = await around(() => { put('a.txt', 'A'); put('b.txt', 'B'); put('new/c.txt', 'c'); put('other/d.txt', 'd') })
    expect(await undo.restore(work, ...ids, new Set(['a.txt', 'new/c.txt']))).toEqual({ restored: ['a.txt', 'new/c.txt'], left: [] }); expect([get('a.txt'), get('b.txt'), has('new'), has('other/d.txt')]).toEqual(['a', 'B', false, true])
  })
  it('refuses to mix folders', async () => {
    put('a')
    const other = path.join(base, 'other'); mkdirSync(other)
    const [mine, theirs] = [await snap(), (await undo.snapshot(other)).id]
    await expect(undo.restore(work, mine, theirs)).rejects.toThrow(/different folders/)
    await expect(undo.restore(other, mine, mine)).rejects.toThrow(/another folder/)
    await expect(undo.snapshot(path.join(base, 'missing'))).rejects.toThrow(/not found/)
    await expect(undo.snapshot('work')).rejects.toThrow(/full path/)
  })
  it('keeps order when many things are asked at once', async () => {
    put('a', 'old')
    const before = await snap()
    const all = await Promise.all([snap(), undo.keepOnly([before]), snap(), snap()])
    expect(new Set(all).size).toBe(4)
    put('a', 'agent')
    expect((await back([before, await snap()])).restored).toEqual(['a'])
  })
})

it.runIf(process.platform === 'win32')('leaves a file that another program keeps closed, and names it', async () => {
  put('open.txt', 'old'); put('free.txt', 'old')
  const hold = async (): Promise<() => Promise<void>> => {
    const p = spawn('powershell.exe', ['-NoProfile', '-Command', '$f = [IO.File]::Open($env:HOLD, "Open", "Read", "None"); Write-Output held; [void][Console]::In.ReadLine(); $f.Close()'], { env: { ...process.env, HOLD: path.join(work, 'open.txt') }, stdio: ['pipe', 'pipe', 'inherit'] })
    const ended = new Promise<void>((ok) => p.once('exit', () => ok()))
    await new Promise<void>((ok, no) => { p.stdout.once('data', () => ok()); p.once('exit', () => no(new Error('The holder ended early.'))) })
    return async () => { p.stdin.end('\n'); await ended }
  }
  const ids = await around(() => { put('open.txt', 'agent'); put('free.txt', 'agent') })
  const release = await hold()
  const s = await undo.snapshot(work)
  const r = await back(ids)
  await release()
  expect(s.skipped.map((x) => x.path)).toEqual(['open.txt'])
  expect(r.restored).toEqual(['free.txt'])
  expect(r.left).toEqual([{ path: 'open.txt', why: 'Another program is using this file, or the app may not change it.' }])
  expect(get('open.txt')).toBe('agent')
  expect(readdirSync(work).sort()).toEqual(['free.txt', 'open.txt'])
  expect((await back(ids)).restored).toEqual(['open.txt'])
}, 30_000)

it('is quick with 5,000 files', async () => {
  for (let i = 0; i < 5_000; i++) put(`d${i % 100}/f${i}.ts`, `export const n${i} = ${i}\n`.repeat(40))
  for (let i = 0; i < 5_000; i++) utimesSync(path.join(work, `d${i % 100}/f${i}.ts`), 1e9, 1e9)
  await new Promise((ok) => setTimeout(ok, 3_200)) // files changed just before a snapshot are read twice on purpose
  const time = async (): Promise<[string, number]> => { const t = performance.now(); const id = await snap(); return [id, Math.round(performance.now() - t)] }
  const [a, first] = await time()
  put('d1/f1.ts', 'agent')
  const [b, second] = await time()
  const t = performance.now()
  expect((await undo.restore(work, a, b)).restored).toEqual(['d1/f1.ts'])
  console.log(`5,000 files: first snapshot ${first} ms, second ${second} ms, undo ${Math.round(performance.now() - t)} ms`)
  expect(second).toBeLessThan(first + 500)
}, 60_000)
