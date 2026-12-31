import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { findPrograms, Programs } from '../../src/programs/programs.ts'
import { PROGRAMS } from '../../src/programs/table.ts'

let base: string
const end = process.platform === 'win32' ? '.exe' : '', kept = process.env.PATH
const put = (dir: string, ...names: string[]): string => { const at = path.join(base, dir); mkdirSync(at, { recursive: true }); for (const n of names) writeFileSync(path.join(at, n + end), 'x'); return at }
beforeAll(() => { base = mkdtempSync(path.join(tmpdir(), 'programs-')) })
afterAll(() => { process.env.PATH = kept; rmSync(base, { recursive: true, force: true }) })

it('finds names in PATH, by whole paths only, the first one wins', () => {
  const a = put('a', 'git'), b = put('b', 'git', 'ffmpeg', 'unknown-thing')
  const f = findPrograms(['.', 'b', a, b, path.join(base, 'gone')].join(path.delimiter))
  expect([...f.keys()].sort()).toEqual(['ffmpeg', 'git']); expect(f.get('git')).toBe(path.join(a, `git${end}`))
})
it('starts nothing but the question who is signed in, and never asks for the key', async () => {
  const at = put('c', 'gh', 'git'), asked: string[][] = []
  const p = new Programs({ paths: async () => at, ask: async (f, args) => { asked.push([f, ...args]); return 'Logged in to github.com account sam' } })
  await p.look()
  expect(asked).toEqual([[path.join(at, `gh${end}`), 'auth', 'status', '--hostname', 'github.com']]); expect(p.signedIn).toBe(true); expect(p.line()).toContain('gh (GitHub, signed in)')
})
it('looks again after an install or an unknown name, and says only what is new', async () => {
  const at = put('d', 'git'), p = new Programs({ paths: async () => at, ask: async () => null })
  await p.look(); put('d', 'ffmpeg')
  expect(await p.after('git status', 'clean')).toBe('')
  expect(await p.after('ffmpeg -i x', 'ffmpeg: command not found')).toContain('ffmpeg')
  expect(await p.after('ffmpeg -i x', 'ffmpeg: command not found')).toBe('')
})
it('the line stays short with every program there is', async () => {
  const at = put('e', ...PROGRAMS.keys()), p = new Programs({ paths: async () => at, ask: async () => null })
  await p.look()
  expect(p.names().length).toBeGreaterThan(50); expect(p.line().length).toBeLessThan(260)
})
