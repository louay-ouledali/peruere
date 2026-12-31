import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clearCopy, leftCopies, makeCopy } from '../../src/plan/copy.ts'
import { gitProgram } from '../../src/team/git.ts'

let base: string, root: string
const git = (...a: string[]): string => execFileSync(gitProgram()!, a, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }), nobody = (): boolean => false
beforeEach(() => { base = mkdtempSync(path.join(tmpdir(), 'left-')); root = path.join(base, 'p'); mkdirSync(root); writeFileSync(path.join(root, 'a.txt'), 'one\n'); git('init', '-q'); git('config', 'user.name', 'a'); git('config', 'user.email', 'a@b.c'); git('add', '-A'); git('commit', '-qm', 'x') })
afterEach(() => { rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) })
describe.skipIf(!gitProgram())('copies nobody knows any more', () => {
  it('are named, and go only as the user saw them', async () => {
    const { kept } = await makeCopy(root, 'Do it try 1'); expect(await leftCopies(root, (at) => at === kept.folder)).toEqual([]); expect(await leftCopies(root, nobody)).toEqual([{ folder: kept.folder, branch: kept.branch, files: 0, commits: 0 }])
    writeFileSync(path.join(kept.folder, 'b.txt'), 'new\n'); await expect(clearCopy(root, kept.folder, { files: 0, commits: 0 }, nobody)).rejects.toThrow('Look again'); await expect(clearCopy(root, kept.folder, { files: 1, commits: 0 }, () => true)).rejects.toThrow('a chat uses it'); expect(existsSync(path.join(kept.folder, 'b.txt'))).toBe(true)
    await clearCopy(root, kept.folder, { files: 1, commits: 0 }, nobody); expect(existsSync(kept.folder)).toBe(false); expect(git('branch', '--list', 'work/*').trim()).toBe(''); expect(existsSync(path.join(root, 'a.txt'))).toBe(true)
  })
  it('one that was cut off while it was made goes too', async () => {
    const { kept } = await makeCopy(root, 'try 1'); git('worktree', 'lock', '--reason', 'initializing', kept.folder); rmSync(path.join(kept.folder, 'a.txt'))
    expect(await leftCopies(root, nobody)).toEqual([{ folder: kept.folder, branch: kept.branch, files: 0, commits: 0, cut: true }]); await clearCopy(root, kept.folder, { files: 0, commits: 0 }, nobody); expect(existsSync(kept.folder)).toBe(false)
  })
  it('those of the user are none, and half of one is not touched', async () => {
    git('worktree', 'add', '-q', '-b', 'work/other', path.join(base, 'mine')); git('worktree', 'add', '-q', '-b', 'side', path.join(base, 'p-side')); const locked = (await makeCopy(root, 'locked')).kept; git('worktree', 'lock', locked.folder); expect(await leftCopies(root, nobody)).toEqual([])
    const { kept } = await makeCopy(root, 'half'); rmSync(path.join(kept.folder, '.git')); expect(await leftCopies(root, nobody)).toMatchObject([{ folder: kept.folder, broken: true }]); await expect(clearCopy(root, kept.folder, { files: 0, commits: 0 }, nobody)).rejects.toThrow('yourself'); expect(existsSync(path.join(kept.folder, 'a.txt'))).toBe(true)
  })
})
