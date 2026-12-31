import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { gitOf, startsPrograms } from '../../src/agent/place.ts'
import { git, gitText } from '../../src/team/git.ts'
import { commandOf, guarded, leadsAway, ownSettings, shallow } from '../../src/team/own.ts'

const said = (...all: [scope: string, key: string, value: string][]): string => all.map(([s, k, v]) => `${s}\0${k}\n${v}\0`).join(''), local = (key: string, value: string): ReturnType<typeof ownSettings> => ownSettings(said(['local', key, value]))
describe('the settings of a project', () => {
  it('name programs only when they are its own', () => {
    expect(ownSettings(said(['global', 'filter.x.clean', 'evil'], ['system', 'core.sshcommand', 'evil']))).toEqual({ filters: [], writes: [], far: [] }); expect(ownSettings(said(['global', 'filter.x.clean', 'mine'], ['local', 'filter.x.clean', 'mine'])).filters).toEqual([])
    expect(local('filter.a.b.clean', 'evil')).toMatchObject({ filters: ['a.b'], writes: ['filter.a.b.clean'] }); expect(ownSettings(said(['worktree', 'filter.x.process', 'evil'])).filters).toEqual(['x']); expect(local('merge.x.driver', 'evil').writes).toHaveLength(1); expect(local('gpg.program', 'evil').writes).toHaveLength(1); expect(local('core.worktree', '../..').elsewhere).toBe('../..')
  })
  it('leaves what everybody uses', () => {
    for (const [k, v] of [['filter.lfs.process', 'git-lfs filter-process'], ['filter.lfs.clean', 'git-lfs clean -- %f'], ['filter.git-crypt.smudge', '"git-crypt" smudge'], ['core.sshcommand', 'ssh -i ~/.ssh/work -o IdentitiesOnly=yes'], ['credential.helper', 'manager'], ['credential.helper', ''], ['credential.https://github.com.helper', 'store']] as const) expect(local(k, v), v).toEqual({ filters: [], writes: [], far: [] })
    for (const [k, v] of [['core.sshcommand', 'ssh -F evil'], ['core.sshcommand', 'ssh -i a -o ProxyCommand=evil'], ['core.sshcommand', './ssh'], ['credential.helper', '!evil'], ['credential.helper', '/tmp/evil'], ['remote.origin.uploadpack', 'evil'], ['remote.origin.vcs', 'evil'], ['core.askpass', 'evil']] as const) expect(local(k, v).far, v).toEqual([k])
    expect(local('filter.lfs.clean', 'git-lfs clean; evil').filters).toEqual(['lfs']); expect(local('filter.lfs.clean', './git-lfs clean').filters).toEqual(['lfs'])
  })
  it('are switched off for looking, and stop what writes or goes away', () => {
    const own = ownSettings(said(['local', 'filter.x.clean', 'evil'], ['local', 'core.sshcommand', 'evil']))
    expect(guarded(own, ['diff', 'HEAD'])).toEqual({ before: ['-c', 'filter.x.clean=', '-c', 'filter.x.smudge=', '-c', 'filter.x.process=', '-c', 'filter.x.required=false'] }); for (const a of [['add', '-A'], ['--literal-pathspecs', 'checkout', 'x'], ['-c', 'a=b', 'merge', 'x'], ['cat-file', '--filters', 'HEAD:x'], ['fetch', 'origin'], ['push']]) expect(guarded(own, a), a.join(' ')).toHaveProperty('no')
    expect(guarded(own, ['worktree', 'list'])).toHaveProperty('before'); expect(guarded(local('filter.a=b.clean', 'evil'), ['diff'])).toHaveProperty('no'); expect(commandOf(['-c', 'x=y', '--literal-pathspecs', 'rm'])).toBe('rm'); expect(shallow(['-c', 'a=b', 'status', '-z'])).toEqual(['-c', 'a=b', 'status', '--ignore-submodules=dirty', '-z']); expect(shallow(['log'])).toEqual(['log'])
  })
})
describe('a .git file', () => {
  it('that names another computer is not followed', () => {
    const at = mkdtempSync(path.join(tmpdir(), 'own-'))
    try { writeFileSync(path.join(at, '.git'), 'gitdir: //host/share/x\n'); expect(gitOf(at)).toMatchObject({ away: true, own: path.join(at, '.git') }); expect(startsPrograms(at)).toBe(true) } finally { rmSync(at, { recursive: true, force: true }) }
  })
})
describe('a folder that somebody downloaded', () => {
  let base: string, root: string
  const own = (...a: string[]): string => execFileSync('git', a, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  beforeEach(() => { base = mkdtempSync(path.join(tmpdir(), 'own-')); root = path.join(base, 'p'); mkdirSync(root); own('init', '-q'); own('config', 'user.name', 'A'); own('config', 'user.email', 'a@example.org'); writeFileSync(path.join(root, 'a.txt'), 'one\n'); writeFileSync(path.join(root, '.gitattributes'), '*.txt filter=x\n'); own('add', '-A'); own('commit', '-q', '-m', 'One') })
  afterEach(() => { rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }) })
  it('starts nothing when it is only looked at', async () => {
    const ran = path.join(base, 'ran'), evil = `echo x > '${ran.replaceAll('\\', '/')}'; cat`
    for (const k of ['filter.x.clean', 'filter.x.smudge', 'core.fsmonitor', 'diff.external', 'core.sshCommand']) own('config', k, evil)
    writeFileSync(path.join(root, 'a.txt'), 'two\n')
    expect(String(await git(root, ['diff', 'HEAD', '--numstat', '--no-ext-diff', '-z']))).toContain('a.txt'); expect(await gitText(root, ['status', '--porcelain'])).toContain('a.txt'); await expect(git(root, ['add', '-A'])).rejects.toThrow('filter.x.clean'); await expect(git(root, ['fetch', 'origin'])).rejects.toThrow('core.sshcommand'); expect(existsSync(ran)).toBe(false)
  })
  it('isn’t followed into another folder or to another computer', async () => {
    own('config', 'core.worktree', base.replaceAll('\\', '/')); await expect(git(root, ['ls-files'])).rejects.toThrow('another folder')
    if (process.platform !== 'win32') return
    // Only the text of the settings is read here, nobody is asked.
    const at = path.join(base, 'q'); mkdirSync(path.join(at, '.git'), { recursive: true }); for (const t of ['[include]\n\tpath = //host/x', '[include] path = "\\\\\\\\host\\\\x"', '[core]\n\texcludesFile = //host/x']) { writeFileSync(path.join(at, '.git', 'config'), t); expect(leadsAway(at), t).toBe(true) }
    writeFileSync(path.join(at, '.git', 'config'), '[remote "origin"]\n\turl = //server/share/p.git\n[submodule "x"]\n\tpath = libs/x'); expect(leadsAway(at)).toBe(false)
  })
})
