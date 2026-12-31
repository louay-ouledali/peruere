import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Place } from '../../src/agent/place.ts'
import { copyOffer, dropCopy, lookCopy, makeCopy, takeCopy } from '../../src/plan/copy.ts'
import { numbered, openChanges, partsOf, reviewOrder } from '../../src/plan/review.ts'
import { gitProgram } from '../../src/team/git.ts'

let base: string, project: string
const git = (at: string, ...args: string[]): string => execFileSync(gitProgram()!, args, { cwd: at, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
const put = (at: string, name: string, text: string): void => writeFileSync(join(at, name), text), read = (at: string, name: string): string => readFileSync(join(at, name), 'utf8')
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'copy-')); project = join(base, 'tea'); mkdirSync(join(project, 'plans'), { recursive: true }); git(project, 'init', '-q'); git(project, 'config', 'user.name', 'Tester'); git(project, 'config', 'user.email', 'tester@localhost'); git(project, 'config', 'core.autocrlf', 'false')
})
afterEach(() => { rmSync(base, { recursive: true, force: true, maxRetries: 5 }) })
const commit = (): void => { put(project, 'a.txt', 'one\n'); git(project, 'add', '-A'); git(project, 'commit', '-qm', 'first') }

describe.skipIf(!gitProgram())('a copy of the project', () => {
  it('is only offered where it can work', async () => {
    expect(await copyOffer(base)).toHaveProperty('problem'); expect(await copyOffer(project)).toHaveProperty('problem'); commit(); expect(await copyOffer(project)).toEqual({ left: 0 }); put(project, 'b.txt', 'x'); expect(await copyOffer(project)).toEqual({ left: 1 })
    writeFileSync(join(project, '.git', 'MERGE_HEAD'), ''); expect(await copyOffer(project)).toMatchObject({ problem: expect.stringContaining('merge') as string })
  })
  it('takes the plan along, works beside the project, and comes back with a click', async () => {
    commit(); put(project, 'plans/tea.md', '- [ ] x\n'); const { kept, folder } = await makeCopy(project, 'Sell more Tea!', 'plans/tea.md'); expect(kept.branch).toBe('work/sell-more-tea'); expect(existsSync(join(folder, 'plans', 'tea.md'))).toBe(true)
    put(folder, 'a.txt', 'two\n'); put(folder, 'new.txt', 'n\n'); expect(read(project, 'a.txt')).toBe('one\n'); expect((await lookCopy(kept)).files).toEqual(['a.txt', 'new.txt', 'plans/tea.md'])
    rmSync(join(project, 'plans', 'tea.md')); expect(await takeCopy(kept, 'Tea')).toEqual({ files: 3 }); expect(read(project, 'a.txt')).toBe('two\n'); expect(git(project, 'log', '-1', '--format=%s')).toBe('Tea')
    const now = await lookCopy(kept); await dropCopy(kept, { files: now.files.length, commits: now.commits }); expect(existsSync(kept.folder)).toBe(false); expect(git(project, 'branch', '--list', 'work/*')).toBe(''); expect(read(project, 'a.txt')).toBe('two\n')
  })
  it('leaves the project as it was when both changed the same place', async () => {
    commit(); const { kept, folder } = await makeCopy(project, 'x'); put(folder, 'a.txt', 'copy\n'); put(project, 'a.txt', 'mine\n'); git(project, 'commit', '-qam', 'mine')
    await expect(takeCopy(kept, 'x')).rejects.toThrow('the same places: a.txt'); expect(read(project, 'a.txt')).toBe('mine\n'); expect(git(project, 'status', '--porcelain')).toBe(''); expect(await copyOffer(project)).toEqual({ left: 0 })
  })
  it('commits no keys, and deletes only what the user has seen', async () => {
    commit(); const { kept, folder } = await makeCopy(project, 'x'); put(folder, '.env', 'KEY=1'); await expect(takeCopy(kept, 'x')).rejects.toThrow('.env')
    await expect(dropCopy(kept, { files: 0, commits: 0 })).rejects.toThrow('Look again'); expect(existsSync(folder)).toBe(true); await expect(dropCopy({ ...kept, folder: kept.of }, { files: 0, commits: 0 })).rejects.toThrow('not a copy'); expect(existsSync(project)).toBe(true)
  })
  it('starts no hook of the project', async () => { commit(); writeFileSync(join(project, '.git', 'hooks', 'post-checkout'), '#!/bin/sh\ntouch "$(git rev-parse --git-common-dir)/ran"\n', { mode: 0o755 }); await makeCopy(project, 'x'); expect(existsSync(join(project, '.git', 'ran'))).toBe(false) })
})

describe('a look at the changes', () => {
  it.skipIf(!gitProgram())('gives a model only the lines with other words, not those with other ends', async () => {
    put(project, 'w.txt', 'one\r\ntwo\r\n'); commit(); put(project, 'w.txt', 'one\n2\n'); put(project, 'new.txt', 'x\r\ny\r\n'); const parts = (await openChanges(new Place(project)))!
    expect(parts.find((p) => p.file === 'w.txt')!.text).not.toContain('-one'); expect(parts.find((p) => p.file === 'new.txt')!.text).toBe('new file new.txt\n+x\n+y\n+')
  })
  it.skipIf(!gitProgram())('reads what is not committed and new files, but no secrets', async () => {
    commit(); put(project, 'a.txt', 'two\n'); put(project, 'new.txt', 'fresh\n'); put(project, '.env', 'KEY=hidden'); const parts = (await openChanges(new Place(project)))!
    expect(parts.map((p) => p.file).sort()).toEqual(['a.txt', 'new.txt']); const all = parts.map((p) => p.text).join('\n'); expect(all).toContain('+two'); expect(all).toContain('+fresh'); expect(all).not.toContain('hidden'); expect(await openChanges(new Place(base))).toBeNull()
  })
  it('splits by file, and says what did not fit', () => {
    expect(partsOf('diff --git a/x.ts b/x.ts\n--- a/x.ts\n+++ b/x.ts\n@@ -1 +1 @@\n-a\n+b\ndiff --git a/gone.ts b/gone.ts\ndeleted file mode 100644\n--- a/gone.ts\n+++ /dev/null\n').map((p) => p.file)).toEqual(['x.ts', 'gone.ts'])
    expect(numbered('diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -3,2 +10,3 @@ f\n one\n-two\n+TWO\n+three')).toBe('diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -3,2 +10,3 @@ f\n  10  one\n     -two\n  11 +TWO\n  12 +three'); expect(numbered('new file a\n+x\n+y')).toBe('new file a\n   1 +x\n   2 +y')
    const { order, left } = reviewOrder([{ file: 'big', text: 'x'.repeat(500) }, { file: 'small', text: 'tiny' }], 100); expect(left).toEqual(['big']); expect(order).toContain('tiny'); expect(order).not.toContain('xxxxx')
  })
})
