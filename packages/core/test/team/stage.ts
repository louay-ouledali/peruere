import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { AppEvent, EventBody, Message, TeamView } from '@app/shared'
import { Teams, type TeamDesk, type TeamsOptions } from '../../src/team/team.ts'

/** Several people with a computer each, played on this disk: a bare repository as the Git place, a clone and an app folder per person. */
export const git = (at: string, ...args: string[]): string => execFileSync('git', ['-c', 'core.autocrlf=false', ...args], { cwd: at, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }).trim()
export const put = (at: string, files: Record<string, string>): void => { for (const [f, text] of Object.entries(files)) { mkdirSync(path.dirname(path.join(at, f)), { recursive: true }); writeFileSync(path.join(at, f), text) } }

export interface Someone {
  name: string; folder: string; app: string; teams: Teams; views: TeamView[]
  desk(session?: string): TeamDesk
  view(): Promise<TeamView>
  /** Changes files the way a session does. */
  work(files: Record<string, string>, session?: string): Promise<void>
  event(body: EventBody, session?: string): void
  sync(): Promise<TeamView>
  again(): Promise<void>
}
let made: string | undefined
/** Built once and copied for each test, because every call of git takes a moment on Windows. */
function model(): string {
  if (made) return made
  const base = made = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'team-model-'))), first = path.join(base, 'first')
  process.once('exit', () => rmSync(base, { recursive: true, force: true }))
  git(base, 'init', '-q', '--bare', '-b', 'main', 'place.git')
  git(base, 'clone', '-q', 'place.git', 'first')
  git(first, 'remote', 'set-url', 'origin', '../place.git')
  git(first, 'config', 'user.name', 'Somebody'); git(first, 'config', 'user.email', 'nobody@example.invalid'); git(first, 'config', 'core.autocrlf', 'false')
  git(first, 'checkout', '-q', '-B', 'main')
  put(first, { 'src/a.ts': 'one\ntwo\nthree\nfour\nfive\nsix\nseven\n', 'src/users.ts': 'export {}\n', 'docs/readme.md': 'hello\n' })
  git(first, 'add', '-A'); git(first, 'commit', '-qm', 'Start'); git(first, 'push', '-q', '-u', 'origin', 'main')
  return base
}
export class Stage {
  readonly base = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'team-')))
  readonly place = path.join(this.base, 'place.git')
  now = Date.parse('2026-12-25T12:00:00Z')
  all: Someone[] = []
  #data: DatabaseSync[] = []
  constructor() { cpSync(model(), this.base, { recursive: true }) }
  person(name: string, more: Partial<TeamsOptions> = {}): Someone {
    const folder = path.join(this.base, name), app = path.join(this.base, `${name}-app`)
    cpSync(path.join(this.base, 'first'), folder, { recursive: true }); mkdirSync(app)
    const data = (): DatabaseSync => { const d = new DatabaseSync(path.join(app, 'app.db')); this.#data.push(d); return d }
    const open = (): Teams => new Teams({
      db: data(), folder: app, onChange: (v) => { me.views.push(v) }, session: (id) => (id.startsWith('s') ? { id, folder: id === 'sub' ? path.join(folder, 'src') : folder, kind: 'code' } : null),
      /** It goes on from another session, whose notes nobody shared. */
      messages: () => [{ role: 'assistant', text: 'Notes about the old session', continues: { id: 's0', title: 'Old' } }, { role: 'user', text: 'My secret plan' }, { role: 'assistant', text: 'Fine.' }] as Message[], ai: () => 'Small', workingIn: () => false, everyMs: 3_600_000, now: () => this.now, ...more,
    })
    const me: Someone = {
      name, folder, app, teams: null as unknown as Teams, views: [],
      desk: (s = 's1') => me.teams.desk(s)!, view: () => me.teams.view(folder), sync: () => me.teams.sync(folder),
      event: (body, s = 's1') => me.teams.onEvent({ ...body, sessionId: s, seq: 1, at: new Date(this.now).toISOString() } as AppEvent),
      work: async (changed, s = 's1') => { put(folder, changed); me.event({ type: 'answer.changed', messageId: 'm', files: Object.keys(changed).map((f) => ({ path: f, kind: 'changed', addedLines: 1, removedLines: 0 })) }, s); await me.sync() },
      again: async () => { await me.teams.close(); me.teams = open() },
    }
    me.teams = open()
    this.all.push(me)
    return me
  }
  /** Ana makes the team, the others join it. */
  async team(names: string[], code = false, more: Partial<TeamsOptions> = {}): Promise<Someone[]> {
    const [first, ...rest] = names.map((n) => this.person(n, more))
    await first!.teams.start({ folder: first!.folder, team: 'Shop', name: first!.name, place: 'origin', code })
    for (const p of rest) await p.teams.join({ folder: p.folder, link: (await first!.teams.invite(first!.folder, 'member')).link, name: p.name, place: 'origin', code })
    await first!.sync()
    for (const p of rest) await p.sync()
    return [first!, ...rest]
  }
  refs(): string[] { return git(this.place, 'for-each-ref', '--format=%(refname)').split('\n').filter(Boolean) }
  async end(): Promise<void> { await Promise.all(this.all.map((p) => p.teams.close().catch(() => {}))); for (const d of this.#data) d.close(); rmSync(this.base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) }
}
/** Every file below a folder with its content, to see that nothing changed. */
export function print(at: string): Record<string, string> {
  const out: Record<string, string> = {}
  const look = (d: string): void => { for (const e of readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) look(f); else out[path.relative(at, f)] = createHash('sha256').update(readFileSync(f)).digest('hex') } }
  if (existsSync(at)) look(at)
  return out
}
