import { describe, expect, it } from 'vitest'
import type { AppEvent, FileChange, RunTask } from '@app/shared'
import { compare } from '../../src/undo/compare.ts'
import { doubtful, doubtIn } from '../../src/plan/proof.ts'
import { readTasks } from '../../src/plan/read.ts'

const change = (path: string, kind: FileChange['kind'] = 'changed'): FileChange => ({ path, kind, addedLines: 1, removedLines: 1, diff: null })
const task = (more = '', check = 'npm test', title = 'Build it') => readTasks(`- [ ] ${title}\n${more}  - Check: \`${check}\`\n`).tasks[0]!
const none = (paths: string[], t = task(), kind?: FileChange['kind'], scripts?: Record<string, string>): string[] => doubtful(paths.map((p) => change(p, kind)), t, scripts)

describe('which changes make a check prove little', () => {
  it('tests and settings that were there', () => {
    const all = ['app.test.ts', 'src/app.spec.js', 'tests/data.json', 'test_app.py', 'pkg/app_test.go', 'src/AppTest.java', 'src/__snapshots__/a.snap', 'conftest.py', 'vitest.config.ts', 'tsconfig.build.json', '.eslintrc.json', 'Makefile', 'package.json', 'pyproject.toml']
    for (const p of all) { expect(none([p]), p).toEqual([p]); expect(none([p], task(), 'deleted'), p).toEqual([p]) }
    // Not even when the plan names them: the user looks once.
    expect(none(['tests/a.test.ts'], task('  - Files: `tests/a.test.ts`\n'))).toEqual(['tests/a.test.ts'])
  })
  it('not the work itself', () => { for (const p of ['src/app.ts', 'README.md', 'src/run.ts', 'src/latest.ts', 'src/contest.py', 'src/inspector.ts', 'src/attestation.ts']) expect(none([p], task('', 'npm run build')), p).toEqual([]) })
  it('new tests are fine, new settings and new check programs only when the plan asks for them', () => {
    expect(none(['tests/new.test.ts', 'src/a.ts'], task(), 'added')).toEqual([]); expect(none(['vitest.config.ts', 'conftest.py'], task(), 'added')).toEqual(['conftest.py', 'vitest.config.ts']); expect(none(['vitest.config.ts'], task('  - Files: `vitest.config.ts`\n'), 'added')).toEqual([])
    expect(none(['scripts/check.mjs'], task('', 'node scripts/check.mjs'), 'added')).toEqual(['scripts/check.mjs']); expect(none(['scripts/check.mjs'], task('  - Write `scripts/check.mjs` first.\n', 'node scripts/check.mjs'), 'added')).toEqual([])
  })
  it('follows the check into the scripts it starts', () => {
    const scripts = { test: 'npm run all', all: 'node ./tools/all.mjs', pretest: 'node tools/first', dev: 'node server.js' }
    expect(none(['tools/all.mjs', 'tools/first.js', 'server.js'], task(), 'changed', scripts)).toEqual(['tools/all.mjs', 'tools/first.js']); expect(none(['pkg/verify.py'], task('', 'python -m pkg.verify'))).toEqual(['pkg/verify.py'])
  })
  it('a program that is the work and the check at once is fine when the plan says so', () => { expect(none(['app.py'], task('', 'python app.py --selftest'))).toEqual(['app.py']); expect(none(['app.py'], task('  - Files: `app.py`\n', 'python app.py --selftest'))).toEqual([]) })
  it('a new package is fine, another script is not', () => {
    const was = '{\n  "scripts": {\n    "test": "vitest run"\n  },\n  "dependencies": {\n    "react": "^19.0.0"\n  }\n}\n', now = (a: string, b: string): string[] => doubtful([compare('package.json', Buffer.from(was), Buffer.from(was.replace(a, b)))], task())
    expect(now('"^19.0.0"', '"^19.0.0",\n    "zod": "~4.1.0"')).toEqual([]); expect(now('"vitest run"', '"echo ok"')).toEqual(['package.json']); expect(now('"vitest run"', '"vitest run",\n    "pretest": "node x.js"')).toEqual(['package.json']); expect(now('    "test": "vitest run"\n', '')).toEqual(['package.json'])
  })
})

describe('what stays in doubt', () => {
  const ev = (t: Partial<RunTask>): AppEvent => ({ type: 'plan.task', run: 'r', task: { key: 'a', title: 'a', state: 'failed', tries: 1, ...t } }) as unknown as AppEvent, undone = (restored: string[]): AppEvent => ({ type: 'answer.undone', messageId: 'm', restored, left: [] }) as unknown as AppEvent
  it('goes only with the word of the user at that task, or when it was taken back', () => {
    expect(doubtIn([ev({ tests: ['a', 'b'] }), ev({ key: 'b', tests: ['a', 'b', 'c'] })]).tests).toEqual(['a', 'b', 'c']); expect(doubtIn([ev({ tests: ['a', 'b'] }), ev({ state: 'done', settled: ['a'] })]).tests).toEqual(['b']); expect(doubtIn([ev({ tests: ['a', 'b'] }), undone(['b'])]).tests).toEqual(['a'])
    expect(doubtIn([ev({ tests: [], unsure: true }), ev({ state: 'done', settled: [] })]).unsure).toBe(true); expect(doubtIn([ev({ tests: [], unsure: true }), ev({ state: 'done', settled: [], unsure: true })]).unsure).toBe(false)
  })
  it('a task that the end of the app cut off was never compared', () => {
    const cut = [ev({ state: 'working', messageId: 'm' })]; expect(doubtIn(cut).unsure).toBe(true); expect(doubtIn(cut, 'm').unsure).toBe(false); expect(doubtIn([...cut, ev({ state: 'skipped', messageId: 'm' })]).unsure).toBe(true); expect(doubtIn([...cut, ev({ state: 'stopped', messageId: 'm', tests: [] })]).unsure).toBe(false)
  })
})
