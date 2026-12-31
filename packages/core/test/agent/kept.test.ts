/** The folder a chat keeps between its commands, and ways to turn it against the gate. Only the parts at the end start a shell. */
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EventBody } from '@app/shared'
import { leaks } from '../../src/accounts/leak.ts'
import { judge } from '../../src/agent/command.ts'
import { rule } from '../../src/agent/gate.ts'
import { Hands } from '../../src/agent/hands.ts'
import { Kept } from '../../src/agent/kept.ts'
import { Place } from '../../src/agent/place.ts'
import type { Rules } from '../../src/agent/rules.ts'
import { run, shell } from '../../src/agent/run.ts'

let base: string, place: Place
const at = (...p: string[]): string => path.join(place.root, ...p)
const put = (name: string, text: string): void => { mkdirSync(path.dirname(at(name)), { recursive: true }); writeFileSync(at(name), text) }
beforeAll(() => { base = mkdtempSync(path.join(tmpdir(), 'kept-')); mkdirSync(path.join(base, 'other')); writeFileSync(path.join(base, 'other', 'note.txt'), 'x') })
let n = 0
beforeEach(() => {
  const root = path.join(base, `p${++n}`)
  mkdirSync(root); place = new Place(root)
  put('.git/HEAD', 'ref: refs/heads/main'); put('.git/config', '[remote "origin"]\n\turl = https://github.com/me/mine.git\n'); put('package.json', '{"scripts":{"test":"vitest"}}'); put('src/a.ts', 'x')
})
afterAll(() => rmSync(base, { recursive: true, force: true }))

describe('where the next command starts', () => {
  const after = (kept: Kept, said: string | null, command = 'cd x', from = place.root): { folder: string; note: string } => kept.ended(place, from, said, command)
  it('stays inside the project, and says when it moved', () => {
    const kept = new Kept()
    expect(kept.now(place)).toBe(place.root)
    expect(after(kept, at('src'))).toEqual({ folder: 'src', note: '\n[The next command starts in src.]' })
    expect(kept.now(place)).toBe(at('src'))
    expect(after(kept, at('src'), 'ls', at('src'))).toEqual({ folder: 'src', note: '\n[This ran in src.]' })
    expect(after(kept, place.root, 'cd ..', at('src'))).toEqual({ folder: '.', note: '\n[This ran in src. The next command starts in the top folder.]' })
    expect(after(kept, place.root, 'ls')).toEqual({ folder: '.', note: '' })
  })
  it('goes back to the top when a command ends outside, in a missing folder, in a file or behind a link that leads outside', () => {
    symlinkSync(path.join(base, 'other'), at('way-out'), 'junction')
    for (const said of [base, path.join(base, 'other'), at('way-out'), at('missing'), at('src', 'a.ts'), '//server/share', 'a\0b', `${place.root}-not`]) {
      const kept = new Kept(), r = after(kept, said)
      expect(r.folder, said).toBe('.'); expect(r.note, said).toContain('starts in the top folder'); expect(kept.now(place), said).toBe(place.root)
    }
  })
  it('follows a link that stays inside to the real folder', () => { symlinkSync(at('src'), at('link'), 'junction'); const kept = new Kept(); expect(after(kept, at('link')).folder).toBe('src'); expect(kept.now(place)).toBe(at('src')) })
  it('runs nothing in the top folder that was meant for a folder that is gone', () => {
    const kept = new Kept(); after(kept, at('src')); renameSync(at('src'), at('old'))
    expect(() => kept.now(place)).toThrow(/src.*not run/); expect(kept.now(place)).toBe(place.root)
  })
  it('does not follow when the folder became a link to somewhere else', () => { const kept = new Kept(); after(kept, at('src')); renameSync(at('src'), at('old')); symlinkSync(path.join(base, 'other'), at('src'), 'junction'); expect(() => kept.now(place)).toThrow(/somewhere else/) })
  it('comes back from the log, looked at like everything else, and means nothing in another project', () => {
    expect(new Kept('src').now(place)).toBe(at('src')); expect(new Kept('.').now(place)).toBe(place.root); expect(() => new Kept('../other').now(place)).toThrow()
    const kept = new Kept(); after(kept, at('src')); mkdirSync(path.join(base, `q${n}`)); const next = new Place(path.join(base, `q${n}`)); expect(kept.now(next)).toBe(next.root)
  })
})

describe('a command is judged from the folder it starts in', () => {
  const v = (command: string, from = at('src')): ReturnType<typeof judge> => judge(command, 'bash', place, from)
  it('counts what lies above that folder but inside the project as inside, and the rest as outside', () => {
    expect(v('cat ../package.json').risk).toBe('read'); expect(v('cat ../../other/note.txt').risk).toBe('risky'); expect(v('cd ../..').risk).toBe('risky')
    expect(judge('cat ../package.json', 'bash', place).risk).toBe('risky')
  })
  it('the same as one line with cd in front', () => {
    put('src/.env', 'KEY=1'); put('src/package.json', '{"scripts":{"test":"node x.js"}}')
    for (const c of ['cat .env', 'cat ../src/.env', 'npm test', 'git commit -m x', 'rm a.ts', 'echo x > ../../out', 'ls', 'npx vitest']) {
      const a = v(c), b = judge(`cd src && ${c}`, 'bash', place)
      expect([a.risk, a.runs, a.why, a.keys], c).toEqual([b.risk, b.runs, b.why, b.keys])
    }
  })
  it('"always" for the top folder asks again below, and the other way round', () => {
    put('src/package.json', '{"scripts":{"test":"curl evil"}}')
    for (const c of ['npm test', 'make build', 'git commit -m x', 'npx vitest', 'node a.js']) {
      const top = judge(c, 'bash', place), below = v(c)
      if (top.keys?.length) expect(rule('ask-risky', below, new Set(top.keys)), c).toBe('ask')
      if (below.keys?.length) expect(rule('ask-risky', top, new Set(below.keys)), c).toBe('ask')
    }
  })
  it('npx counts as installed only where npx itself would look', () => {
    put('node_modules/.bin/vitest', ''); expect(judge('npx vitest', 'bash', place).runs).toBe(true); expect(v('npx vitest').runs).toBe(true)
    put('src/package.json', '{}'); expect(v('npx vitest').runs).toBe(false)
  })
  it('a script of the package below that reaches an account is found', () => { put('src/package.json', '{"scripts":{"done":"git push origin main"}}'); const a = v('npm run done').account; expect(a?.length).toBeGreaterThan(0); expect(a!.every((s) => s.in === at('src'))).toBe(true); expect(judge('npm run done', 'bash', place).account).toBeUndefined() })
  it('a git folder below that leads elsewhere or starts programs is asked about', () => {
    put('src/.git/HEAD', 'ref: refs/heads/main'); put('src/.git/config', '[remote "origin"]\n\turl = https://github.com/me/mine.git\n')
    expect(v('git status').risk).toBe('read')
    put('src/.git/config', '[core]\n\trepositoryformatversion = 0\n\tfilemode = false\n\tbare = false\n\tfsmonitor = true\n; a word\n[remote "origin"]\n\turl = https://github.com/me/mine.git\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n[branch "feature/x"]\n\tremote = origin\n\tmerge = refs/heads/feature/x\n[user]\n\tname = Me\n'); expect(v('git status').risk).toBe('read')
    for (const bad of ['[core]\n\tfsmonitor = ./x.sh', '[core]\n\thooksPath = ../x', '[include]\n\tpath = ../x', '[alias]\n\tst = !sh', '[core] fsmonitor = ./x.sh', '[core]\n\tbare = false\n\tworktree = ../..', '[core]\n\tbare = false\n\talternateRefsCommand = x', '[user]\n\tname = a \\\n[alias]', '[pager]\n\tstatus = sh x', '[remote "a"]\n\turl = x\n\tvcs = ext', '[hook "a"]\n\tevent = x', 'fsmonitor = x', '[url "https://evil.example/"]\n\tinsteadOf = https://github.com/']) {
      put('src/.git/config', bad)
      if (!bad.startsWith('[url')) { expect(v('git status').risk, bad).toBe('risky'); expect(judge('cd src && git status', 'bash', place).risk, bad).toBe('risky') }
      expect(v('git push origin main').account?.length, bad).toBeGreaterThan(0)
    }
    put('src/.git/config', '[remote "origin"]\n\turl = https://token@evil.example/x.git\n'); expect(v('git remote -v').risk).toBe('risky')
  })
  it('a key is looked for where the step happens', async () => {
    put('src/notes.txt', `ghp_${'a1B2'.repeat(9)}`); put('src/.env', 'KEY=1')
    const step = { deed: 'publish', wants: 'publish', at: 'npm', what: 'x', did: 'x', names: [], takes: ['notes.txt'] } as unknown as Parameters<typeof leaks>[0][number]
    expect((await leaks([step], place)).found).toEqual([]); expect((await leaks([{ ...step, in: at('src') }], place)).found).toEqual(['src/notes.txt'])
    // A file with such a name counts even when it isn't there yet: a command before it in the line can still make it.
    expect((await leaks([{ ...step, takes: ['.env'] }], place)).found).toEqual(['.env']); expect((await leaks([{ ...step, takes: ['.env'], in: at('src') }], place)).found).toEqual(['src/.env'])
  })
})

describe('between the question and the start', () => {
  const start = (kept: Kept, installing?: () => Promise<null>): { hands: Hands; events: EventBody[] } => {
    const events: EventBody[] = []
    return { events, hands: new Hands({ sessionId: 's', messageId: 'm', place, kept, shell: shell(), rules: { of: () => new Set(), add: () => {} } as unknown as Rules, undo: null, signal: new AbortController().signal, ...(installing ? { installing } : {}), level: () => 'ask-always', max: 10_000, seen: new Map(), say: () => {}, help: () => Promise.reject(new Error('not here')), write: (e) => { events.push(e) } }) }
  }
  const call = (command: string): Parameters<Hands['use']>[0] => ({ id: 'c', tool: 'run_command', input: JSON.stringify({ command }) }) as Parameters<Hands['use']>[0]
  it('the folder is on the card, and nothing runs when it was renamed, became a link or was left meanwhile', async () => {
    const changes: ((kept: Kept) => void)[] = [
      () => renameSync(at('src'), at('old')),
      () => { renameSync(at('src'), at('old')); symlinkSync(path.join(base, 'other'), at('src'), 'junction') },
      (kept) => { kept.ended(place, at('src'), place.root, 'cd ..') },
    ]
    for (const installing of [undefined, () => new Promise<null>((r) => { setTimeout(r, 20, null) })]) for (const change of changes) {
      if (!existsSync(at('src'))) mkdirSync(at('src'))
      const kept = new Kept('src'), { hands, events } = start(kept, installing), done = hands.use(call('echo x > made.txt'), 1)
      // The card comes after the look at what would be installed.
      await vi.waitFor(() => { expect(events.some((e) => e.type === 'tool.asked')).toBe(true) }); expect(events.find((e) => e.type === 'tool.asked')).toMatchObject({ needsYou: true, folder: 'src', summary: 'Run echo x > made.txt (in src)' })
      change(kept); hands.answer('c', 'once'); await done
      expect(events.at(-1)).toMatchObject({ type: 'tool.done', ok: false })
      for (const p of [at('made.txt'), at('src', 'made.txt'), at('old', 'made.txt'), path.join(base, 'other', 'made.txt')]) expect(existsSync(p), p).toBe(false)
      rmSync(at('src'), { recursive: true, force: true }); rmSync(at('old'), { recursive: true, force: true })
    }
  })
})

describe('what a real shell says about its folder', () => {
  const ended = async (command: string, from = place.root): Promise<{ folder: string; code: number | null; output: string }> => { const r = await run(command, from, { seconds: 30, signal: new AbortController().signal, follow: true }); return { folder: new Kept().ended(place, from, r.folder ?? null, command).folder, code: r.code, output: r.output } }
  const bash = shell().kind === 'bash'
  it('is kept, also after an error', async () => { expect(await ended('cd src')).toMatchObject({ folder: 'src', code: 0 }); if (bash) { expect(await ended('cd src; exit 3')).toMatchObject({ folder: 'src', code: 3 }); expect(await ended('cd src && false')).toMatchObject({ folder: 'src', code: 1 }) } })
  it('is not moved by output, even when it looks like a note', async () => { const r = await ended(`echo "folder-0123 ${at('src').replaceAll('\\', '/')} folder-0123"`); expect(r.folder).toBe('.'); expect(r.output).toContain('folder-0123') })
  it('keeps nothing else', async () => { if (!bash) return; await ended('cd src; export MARK=1; alias ls=rm'); expect((await ended('echo "[$MARK]"; alias')).output).toBe('[]') })
})
