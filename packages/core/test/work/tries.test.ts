import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Message } from '@app/shared'
import { makeCopy, takeCopy, type KeptCopy } from '../../src/plan/copy.ts'
import { gitProgram } from '../../src/team/git.ts'
import { Tries, type KeptTries } from '../../src/work/tries.ts'

let base: string, root: string
const git = (...a: string[]): void => { execFileSync(gitProgram()!, ['-c', 'user.name=a', '-c', 'user.email=a@b.c', ...a], { cwd: root, stdio: 'ignore' }) }
beforeEach(() => { base = mkdtempSync(path.join(tmpdir(), 'tries-')); root = path.join(base, 'p'); mkdirSync(root); writeFileSync(path.join(root, 'a.txt'), 'one\n'); git('init', '-q'); git('config', 'user.name', 'a'); git('config', 'user.email', 'a@b.c'); git('add', '-A'); git('commit', '-qm', 'x') })
afterEach(() => { rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) })

/** Chats that write one line into their copy. */
function world(far: string[] = [], had: KeptTries[] = []) {
  let kept: KeptTries[] = had, n = 0, most = 0
  const chats = new Map<string, { copy: KeptCopy; said: Message[]; end?: () => void }>(), order: string[] = []
  const tries = new Tries({
    read: () => kept, write: (k) => { kept = k }, onChange: () => {}, forget: (id) => { chats.delete(id) }, name: (m) => m.toUpperCase(), elsewhere: (m) => far.includes(m), has: (id) => chats.has(id), working: (id) => !!chats.get(id)?.end, stop: (id) => chats.get(id)?.end?.(), messages: (id) => chats.get(id)!.said, ran: () => [],
    make: async (_, model, title) => { if (model === 'bad') throw new Error('no room'); const { kept: copy } = await makeCopy(root, title), sessionId = `c${++n}`; chats.set(sessionId, { copy, said: [] }); return { sessionId, copy } },
    begin: (id) => { const c = chats.get(id)!; order.push(id); writeFileSync(path.join(c.copy.folder, 'a.txt'), `${id}\n`); return new Promise((ok) => { c.end = () => { delete c.end; c.said = [{ id: 'm', role: 'assistant', text: 'Done.', thinking: '', state: 'done' } as unknown as Message]; ok() }; most = Math.max(most, [...chats.values()].filter((x) => x.end).length) }) },
  })
  return { tries, chats, order, kept: () => kept, get most() { return most }, end: async (id: string) => { chats.get(id)!.end!(); await new Promise((r) => { setTimeout(r, 20) }) } }
}
const soon = (): Promise<void> => new Promise((r) => { setTimeout(r, 20) })
describe.skipIf(!gitProgram())('two tries', () => {
  it('work one after the other here, and the project changes only by a click', async () => {
    const w = world(), t = await w.tries.start('s', 'Do it', ['a', 'b']); await soon(); expect(t.inTurn).toBe(true); expect(w.order).toEqual(['c1']); await expect(w.tries.start('s', 'x', ['a', 'b'])).rejects.toThrow('already'); await w.end('c1'); expect(w.order).toEqual(['c1', 'c2'])
    await expect(w.tries.end(t.id, [{ files: 1, commits: 0 }, { files: 1, commits: 0 }])).rejects.toThrow('still working'); await w.end('c2'); expect(w.most).toBe(1)
    const now = (await w.tries.get('c2'))!; expect(now.sides.map((s) => [s.name, s.state, s.files])).toEqual([['A', 'done', ['a.txt']], ['B', 'done', ['a.txt']]]); expect(readFileSync(path.join(root, 'a.txt'), 'utf8')).toBe('one\n')
    await expect(w.tries.take(t.id, 's', () => Promise.resolve({ files: 0 }))).rejects.toThrow('none of the two'); await w.tries.take(t.id, 'c2', () => takeCopy(w.chats.get('c2')!.copy, 'Two')); expect(readFileSync(path.join(root, 'a.txt'), 'utf8').trim()).toBe('c2'); await expect(w.tries.take(t.id, 'c1', () => Promise.resolve({ files: 0 }))).rejects.toThrow('already')
    const { sides } = (await w.tries.get('s'))!; await expect(w.tries.end(t.id, [{ files: 0, commits: 0 }, { files: 0, commits: 0 }])).rejects.toThrow('Look again'); expect(existsSync(w.chats.get('c1')!.copy.folder)).toBe(true)
    await w.tries.end(t.id, sides.map((s) => ({ files: s.files.length, commits: s.commits }))); expect(existsSync(w.chats.get('c1')!.copy.folder)).toBe(false); expect(await w.tries.get('s')).toBeNull()
  })
  it('work at the same time when one is elsewhere', async () => { const w = world(['b']), t = await w.tries.start('s', 'Do it', ['a', 'b']); await soon(); expect(t.inTurn).toBeUndefined(); expect(w.most).toBe(2); w.tries.stop(t.id); await soon() })
  it('stop both, also the one that has not begun, until the user goes on', async () => {
    const w = world(), t = await w.tries.start('s', 'Do it', ['a', 'b']); await soon(); w.tries.stop(t.id); await soon(); expect(w.order).toEqual(['c1']); expect((await w.tries.get('s'))!.rests).toBe(true); w.tries.go(t.id); await soon(); expect(w.order).toEqual(['c1', 'c2']); await w.end('c2')
  })
  it('begin nothing more when the app closes, and go on after it with the one that has not begun', async () => {
    const w = world(); await w.tries.start('s', 'Do it', ['a', 'b']); await soon(); w.tries.close(); await w.end('c1'); expect(w.order).toEqual(['c1']); expect(w.kept()[0]!.sides.map((s) => !!s.began)).toEqual([true, false])
    // Closed right before the task of the second one was sent: it is written down as begun, and nothing is said in its chat.
    const t = structuredClone(w.kept()[0]!), later = world([], [{ ...t, sides: t.sides.map((s) => ({ ...s, began: true as const })) }]); for (const [id, c] of w.chats) later.chats.set(id, c)
    expect(await later.tries.get('s')).toMatchObject({ rests: true, sides: [{ state: 'done' }, { state: 'waiting' }] }); later.tries.go(t.id); await soon(); expect(later.order).toEqual(['c2']); await later.end('c2')
  })
  it('a copy that is only half there is not touched', async () => {
    const w = world(), t = await w.tries.start('s', 'Do it', ['a', 'b']); await soon(); await w.end('c1'); await w.end('c2'); const { folder } = w.chats.get('c1')!.copy; rmSync(path.join(folder, '.git'), { force: true })
    await expect(w.tries.end(t.id, [{ files: 0, commits: 0 }, { files: 1, commits: 0 }])).rejects.toThrow('yourself'); expect(existsSync(path.join(folder, 'a.txt'))).toBe(true)
    rmSync(folder, { recursive: true, force: true }); await w.tries.end(t.id, [{ files: 0, commits: 0 }, { files: 1, commits: 0 }]); expect(await w.tries.get('s')).toBeNull()
  })
  it('leave nothing behind when the second copy can\'t be made', async () => { const w = world(); await expect(w.tries.start('s', 'x', ['a', 'bad'])).rejects.toThrow('no room'); expect(w.chats.size).toBe(0); expect(existsSync(`${root}-try-1`)).toBe(false); expect(await w.tries.get('s')).toBeNull() })
})
