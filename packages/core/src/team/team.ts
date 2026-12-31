import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync, realpathSync, rmSync } from 'node:fs'
import path from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { TEAM_STOP } from '@app/shared'
import type { AppEvent, Message, SharedChat, SharedPart, TeamCard, TeamClash, TeamInvitation, TeamPerson, TeamRole, TeamView, TrialMerge } from '@app/shared'
import type { Shell } from '../agent/run.ts'
import { openSafe, type Safe } from '../connector/keys.ts'
import { message } from '../util/text.ts'
import { clashKey, meet, MOST_CARDS, MOST_FILES, MOST_PARTS, MOST_PROPOSALS, part, partKey, pathOf, plain, proposalId, seal, unseal, type Card, type PageOf, type Proposal } from './card.ts'
import { Offline, Repo, topOf } from './git.ts'
import { accept, idOf, invite, makeKeys, readLink, roleBy, SPACE, teamOf, writeLink, type Pass } from './identity.ts'
import { testCommand, tryOut } from './trial.ts'
import { ABOUT_CARDS, cardLines, partWords, tagOf } from './words.ts'
import { ByGit, MOST_CHAT, type Way } from './way.ts'

export interface TeamsOptions {
  db: DatabaseSync
  folder: string
  onChange: (v: TeamView) => void
  session: (id: string) => { id: string; folder: string | null; kind: string } | null
  messages: (id: string) => Message[]
  /** Which AI works in a session, in words teammates understand. */
  ai: (id: string) => string
  workingIn: (folder: string) => boolean
  shell?: Shell
  way?: (repo: Repo, place: string, team: string) => Way
  /** How often it looks at the Git place while somebody works or watches. */
  everyMs?: number
  now?: () => number
}
/** `changed` are the files the AI really changed. Only those travel, not what a card merely names. */
interface MyCard extends Card { changed: string[] }
interface Known { mark: string; page: PageOf }
/** Everything the app keeps about the team of one project. */
interface Held {
  team: string; name: string; place: string; key: string; secret: string; id: string; me: string
  owner: string; pass: Pass | null; code: boolean; command: string | null
  number: number; dirty: boolean
  cards: Record<string, MyCard>
  chats: Record<string, string>
  proposals: Proposal[]; agreed: string[]; wentOn: string[]
  /** The owner's list, and the invitations that let nobody in any more. Only used when this is the owner's computer. */
  roles: Record<string, 'member' | 'viewer' | null>
  closed: string[]
  people: Record<string, Known>
  /** Where the own page was seen last. */
  mark: string | null
  /** Code may be at the Git place that has no card any more. */
  loose: boolean
  /** Changed files that stayed here, by session. */
  kept: Record<string, string[]>
}
const DAY = 86_400_000, INVITED_DAYS = 7, FRESH_DAYS = 14, LOOK_MS = 60_000, WATCHED_MS = 120_000, ACTIVE_MS = 30 * 60_000, MOST_CHANGED = 2_000
const chatShape = z.array(z.object({ who: z.enum(['person', 'ai']), text: z.string().max(200_000) })).max(2_000)
/** A name as a whole word, so "User" is not found in "userland". */
const names = (text: string, name: string): boolean => { for (let at = text.indexOf(name); at >= 0; at = text.indexOf(name, at + 1)) if (!/[\p{L}\p{N}_]/u.test(text[at - 1] ?? '') && !/[\p{L}\p{N}_]/u.test(text[at + name.length] ?? '')) return true; return false }
const clean = (t: string): string => t.replace(/[^\P{C}\n\t]/gu, '')

/** What a session may do with its team while it works. */
export interface TeamDesk {
  card(i: { goal: string; files: string[]; parts: SharedPart[]; done?: boolean }): Promise<string>
  propose(i: { card: string; text: string }): Promise<string>
  /** Why this change has to wait, or null. A file that isn't on the card yet is put there. */
  check(tool: string, file?: string): string | null
  /** What the session should hear once, after a change went through. */
  news(text?: string): string
}

export class Teams {
  #o: TeamsOptions
  #safe: Promise<Safe>
  #held = new Map<string, Held>()
  #repos = new Map<string, Repo>()
  #turns = new Map<string, Promise<unknown>>()
  #synced = new Map<string, { at: string | null; problem: string | null; busy: boolean; tried: number }>()
  #watched = new Map<string, number>()
  #active = new Map<string, number>()
  #soon = new Map<string, NodeJS.Timeout>()
  #trials = new Map<string, Map<string, TrialMerge & { mine: string; theirs: string; tree: string | null }>>()
  #testing = new Map<string, AbortController>()
  #told = new Map<string, Set<string>>()
  #looked = new Map<string, { at: number; seen: Pick<TeamView, 'places' | 'branch' | 'main'> }>()
  #codeProblem = new Map<string, string>()
  #telling = new Map<string, NodeJS.Timeout>()
  #end = new AbortController()
  #timer: NodeJS.Timeout
  #closed = false

  constructor(o: TeamsOptions) {
    this.#o = o
    this.#safe = openSafe(o.folder)
    this.#safe.catch(() => {})
    o.db.exec('CREATE TABLE IF NOT EXISTS teams (folder TEXT PRIMARY KEY, json TEXT NOT NULL) STRICT')
    for (const r of o.db.prepare('SELECT folder, json FROM teams').all()) this.#held.set(r.folder as string, JSON.parse(r.json as string) as Held)
    // Nothing works right after a start, whatever the cards said when the app ended.
    for (const [top, h] of this.#held) for (const c of Object.values(h.cards)) if (c.state === 'working') { c.state = 'resting'; h.dirty = true; this.#active.set(top, this.#now()) }
    const every = o.everyMs ?? LOOK_MS
    this.#timer = setInterval(() => {
      for (const top of this.#held.keys()) {
        const now = this.#now(), watched = now - (this.#watched.get(top) ?? 0) < WATCHED_MS, active = now - (this.#active.get(top) ?? 0) < ACTIVE_MS
        if ((watched || active) && now - (this.#synced.get(top)?.tried ?? 0) >= every) void this.#sync(top).catch(() => {})
      }
    }, Math.min(every, 5_000))
    this.#timer.unref()
  }
  #now(): number { return (this.#o.now ?? Date.now)() }
  #time(): string { return new Date(this.#now()).toISOString() }
  #keep(top: string): void { const h = this.#held.get(top); if (h) this.#o.db.prepare('INSERT OR REPLACE INTO teams VALUES (?, ?)').run(top, JSON.stringify(h)) }
  #store(top: string): string { return path.join(this.#o.folder, 'teams', createHash('sha256').update(top).digest('hex').slice(0, 16)) }
  #repo(top: string): Repo {
    let r = this.#repos.get(top)
    if (!r) {
      const store = this.#store(top)
      mkdirSync(store, { recursive: true, mode: 0o700 })
      this.#repos.set(top, r = new Repo(top, store, this.#end.signal))
    }
    return r
  }
  #way(top: string, h: Held): Way { return (this.#o.way ?? ((r, p, t) => new ByGit(r, p, t)))(this.#repo(top), h.place, h.team) }
  #top(folder: string): string { const t = topOf(folder); if (!t) throw new Error('This folder is not a Git project, so there is no place to meet a team.'); return t }
  #of(folder: string): { top: string; h: Held } { const top = this.#top(folder), h = this.#held.get(top); if (!h) throw new Error('This project has no team here yet.'); return { top, h } }
  /** One thing after the other for each project. */
  #inTurn<T>(top: string, run: () => Promise<T>): Promise<T> { const p = (this.#turns.get(top) ?? Promise.resolve()).then(run); this.#turns.set(top, p.catch(() => {})); return p }

  // Who belongs to the team

  #role(h: Held, id: string, p: PageOf): TeamRole | null {
    if (id === idOf(h.owner)) return 'owner'
    const said = h.people[idOf(h.owner)]?.page.owner, list = this.#mine(h) ? h.roles : said?.people
    const listed = list && Object.hasOwn(list, id) ? list[id] : undefined
    if (listed === null) return null
    const by = p.pass && roleBy(h.owner, p.pass, p.key)
    if (!by) return null
    // Who isn't on the owner's list yet has to come while the invitation is good.
    if (listed) return listed
    const closed = this.#mine(h) ? h.closed : said?.closed ?? []
    return Date.parse(p.pass!.invitation.until) > this.#now() && !closed.includes(p.pass!.invitation.key) ? by : null
  }
  #mine(h: Held): boolean { return h.key === h.owner }
  #removed(h: Held): boolean { const l = h.people[idOf(h.owner)]?.page.owner?.people; return !this.#mine(h) && !!l && l[h.id] === null }
  #myRole(h: Held): TeamRole { return this.#mine(h) ? 'owner' : h.people[idOf(h.owner)]?.page.owner?.people[h.id] ?? h.pass?.invitation.role ?? 'viewer' }
  /** People whose cards count, with the names told apart when two are the same. */
  #others(h: Held): { id: string; name: string; role: TeamRole; page: PageOf; mark: string }[] {
    const all = Object.entries(h.people).flatMap(([id, k]) => { const role = this.#role(h, id, k.page); return role && id !== h.id ? [{ id, name: k.page.name, role, page: k.page, mark: k.mark }] : [] })
    const names = [h.me, ...all.map((p) => p.name)].map((n) => n.toLowerCase())
    return all.map((p) => (names.filter((n) => n === p.name.toLowerCase()).length > 1 ? { ...p, name: `${p.name} ${p.id.slice(0, 4)}` } : p))
  }
  /** A clock may be a little wrong, but nobody works next month. */
  #live(c: Card): boolean { const at = Date.parse(c.at); return at > this.#now() - FRESH_DAYS * DAY && at < this.#now() + DAY }

  // Where two pieces of work meet

  #clashes(h: Held, only?: string): TeamClash[] {
    const out: TeamClash[] = []
    for (const [sessionId, mine] of Object.entries(h.cards)) {
      if ((only && sessionId !== only) || mine.state === 'done') continue
      for (const p of this.#others(h)) {
        if (p.role === 'viewer') continue
        for (const c of p.page.cards) {
          if (c.state === 'done' || !this.#live(c)) continue
          const before = out.length
          for (const m of meet(mine, c)) {
            const key = clashKey(mine.id, c.id, m)
            // The id is made from the words. Otherwise somebody could put other words under a yes that was already given.
            const theirs = p.page.proposals.filter((x) => x.id === proposalId(x.key, p.id, x.text))
            const proposals = [...h.proposals.map((x) => ({ x, mine: true })), ...theirs.map((x) => ({ x, mine: false }))].filter(({ x }) => x.key === key)
              .map(({ x, mine: own }) => ({ id: x.id, from: own ? h.me : p.name, mine: own, text: x.text, agreed: { me: h.agreed.includes(x.id), them: p.page.agreed.includes(x.id) } }))
            out.push({ key, kind: m.kind, sessionId, person: p.name, card: { id: c.id, goal: c.goal }, about: m.about.slice(0, 12), proposals, settled: null, theyWentOn: p.page.wentOn.includes(key) })
          }
          // Between the same two pieces of work, the same words are one proposal: a yes to them on one card answers the others too.
          const pair = out.slice(before), all = pair.flatMap((x) => x.proposals)
          const yes = (who: 'me' | 'them'): Set<string> => new Set(all.filter((x) => x.agreed[who]).map((x) => x.text))
          const me = yes('me'), them = yes('them')
          for (const x of pair) {
            for (const q of x.proposals) q.agreed = { me: me.has(q.text), them: them.has(q.text) }
            x.settled = x.proposals.some((q) => q.agreed.me && q.agreed.them) ? 'agreed' : h.wentOn.includes(x.key) ? 'went-on' : null
          }
        }
      }
    }
    const order = { part: 0, file: 1, area: 2 }
    return out.sort((a, b) => order[a.kind] - order[b.kind])
  }

  /** `soon` may use what git said a moment ago, because it is only news about the cards. */
  async view(folder: string, look = false, soon = false): Promise<TeamView> {
    const top = topOf(folder), none = { team: null, places: [], branch: null, main: null, suggested: { name: '', command: null } }
    if (!top) return { folder, ...none, problem: 'This folder is not a Git project. A team meets at the Git place its project already has.' }
    const repo = this.#repo(top), h = this.#held.get(top)
    if (look) { this.#watched.set(top, this.#now()); if (h && this.#now() - (this.#synced.get(top)?.tried ?? 0) > 15_000) void this.#sync(top).catch(() => {}) }
    const wrong = h ? null : await repo.problem()
    if (wrong) return { folder: top, ...none, problem: wrong }
    const known = this.#looked.get(top)
    if (!soon || !known || Date.now() - known.at > 15_000) {
      const places = await repo.places(), place = h?.place ?? places.find((p) => p.name === 'origin')?.name ?? places[0]?.name
      const [branch, main] = await Promise.all([repo.branch(), place ? repo.main(place) : null])
      this.#looked.set(top, { at: Date.now(), seen: { places, branch, main } })
    }
    const { places, branch, main } = this.#looked.get(top)!.seen, name = h ? null : await repo.name()
    return {
      folder: top, places, branch, main, suggested: { name: plain(name ?? '', 40), command: testCommand(top) },
      problem: places.length ? null : 'This project has no shared Git place yet, such as a repository at GitHub, GitLab or in your company. Add one with Git first.',
      team: h ? this.#team(top, h) : null,
    }
  }
  #team(top: string, h: Held): NonNullable<TeamView['team']> {
    const card = (c: Card): TeamCard => ({ id: c.id, goal: c.goal, files: c.files, parts: c.parts, state: c.state, ai: c.ai, at: c.at, code: !!c.code, chat: !!c.chat })
    const newest = (all: Card[]): TeamCard[] => all.filter((c) => this.#live(c)).sort((a, b) => b.at.localeCompare(a.at)).map(card)
    const people: TeamPerson[] = [
      { id: h.id, name: h.me, role: this.#myRole(h), me: true, at: this.#time(), cards: newest(Object.values(h.cards)) },
      ...this.#others(h).map((p) => ({ id: p.id, name: p.name, role: p.role, me: false, at: p.page.at < this.#time() ? p.page.at : this.#time(), cards: p.role === 'viewer' ? [] : newest(p.page.cards) })),
    ]
    const s = this.#synced.get(top)
    return {
      id: h.team, name: h.name, role: this.#myRole(h), removed: this.#removed(h), mine: Object.entries(h.cards).map(([sessionId, c]) => ({ card: c.id, sessionId })), people, clashes: this.#clashes(h), code: h.code, kept: h.code ? [...new Set(Object.values(h.kept).flat())].slice(0, 50) : [], codeProblem: h.code ? this.#codeProblem.get(top) ?? null : null, command: h.command,
      trials: [...(this.#trials.get(top)?.values() ?? [])].map(({ mine: _, theirs: __, tree: ___, ...t }) => t), sync: { at: s?.at ?? null, problem: s?.problem ?? null, busy: s?.busy ?? false },
    }
  }
  /** Each view asks git a few things, so changes right after each other are told once. */
  #changed(top: string): void {
    if (this.#closed || this.#telling.has(top)) return
    this.#telling.set(top, setTimeout(() => { this.#telling.delete(top); if (!this.#closed) this.view(top, false, true).then((v) => { if (!this.#closed) this.#o.onChange(v) }, () => {}) }, 80))
  }

  // What the user does

  async start(i: { folder: string; team: string; name: string; place: string; code: boolean }): Promise<TeamView> {
    const top = this.#top(i.folder)
    const keys = makeKeys()
    await this.#enter(top, i, { team: teamOf(keys.key), name: this.#name(i.team, 60), owner: keys.key, pass: null }, keys)
    return this.view(top)
  }
  read(text: string): TeamInvitation {
    const l = readLink(text)
    return { team: plain(l.team, 60), from: plain(l.from, 40), role: l.invitation.role, until: l.invitation.until }
  }
  async join(i: { folder: string; link: string; name: string; place: string; code: boolean }): Promise<TeamView> {
    const l = readLink(i.link), top = this.#top(i.folder)
    if (Date.parse(l.invitation.until) <= this.#now()) throw new Error('This invitation is too old. Ask for a new one.')
    const keys = makeKeys()
    await this.#enter(top, i, { team: teamOf(l.owner), name: this.#name(l.team, 60), owner: l.owner, pass: accept(l.invitation, l.secret, keys.key) }, keys)
    return this.view(top)
  }
  #name(t: string, max: number): string { const n = plain(t, max); if (!n) throw new Error('Write a name first.'); return n }
  async #enter(top: string, i: { name: string; place: string; code: boolean }, about: Pick<Held, 'team' | 'name' | 'owner' | 'pass'>, keys: { key: string; secret: string }): Promise<void> {
    if (this.#held.has(top)) throw new Error('This project already has a team here. Leave it first.')
    if (!(await this.#repo(top).places()).some((p) => p.name === i.place)) throw new Error('This Git place is not in the project any more.')
    const h: Held = {
      ...about, place: i.place, key: keys.key, secret: (await this.#safe).hide(keys.secret), id: idOf(keys.key), me: this.#name(i.name, 40), code: i.code && about.pass?.invitation.role !== 'viewer', command: testCommand(top),
      number: 0, dirty: true, cards: {}, chats: {}, proposals: [], agreed: [], wentOn: [], roles: {}, closed: [], people: {}, mark: null, loose: false, kept: {},
    }
    await this.#inTurn(top, async () => {
      if (about.pass) {
        const { posts } = await this.#way(top, h).read(new Map(), true)
        for (const p of posts) this.#take(h, p)
        if (!h.people[idOf(h.owner)]) throw new Error('This team is not at the Git place of this project. Open the project the invitation is for.')
      }
      // A viewer may have no right to write there. Reading is enough for them.
      try { await this.#send(top, h, true) } catch (e) { if (about.pass?.invitation.role !== 'viewer') throw e; h.dirty = false }
      this.#held.set(top, h)
      this.#synced.set(top, { at: this.#time(), problem: null, busy: false, tried: this.#now() })
      this.#watched.set(top, this.#now())
      this.#keep(top)
    })
  }
  async invite(folder: string, role: 'member' | 'viewer'): Promise<{ link: string; until: string }> {
    const { h } = this.#of(folder)
    if (!this.#mine(h)) throw new Error('Only the person who made the team can invite.')
    const until = new Date(this.#now() + INVITED_DAYS * DAY).toISOString(), made = invite((await this.#safe).show(h.secret), role, until)
    return { link: writeLink({ v: 1, team: h.name, from: h.me, owner: h.owner, ...made }), until }
  }
  async setRole(folder: string, person: string, role: 'member' | 'viewer' | null): Promise<TeamView> {
    const { top, h } = this.#of(folder)
    if (!this.#mine(h)) throw new Error('Only the person who made the team can change this.')
    if (!Object.hasOwn(h.people, person)) throw new Error('This person is not in the team.')
    h.roles[person] = role
    // Without this, whoever was removed could come back with the same link.
    const link = h.people[person]!.page.pass?.invitation.key
    if (role === null && link && !h.closed.includes(link)) h.closed = [...h.closed, link].slice(-200)
    return this.#push(top, h)
  }
  /** The page and the code of this computer go away at the Git place. Copies others already fetched stay with them. */
  async leave(folder: string, anyway = false): Promise<TeamView> {
    const { top, h } = this.#of(folder)
    await this.#inTurn(top, async () => {
      await this.#way(top, h).leave(h.id).catch((e: unknown) => { if (!anyway && !this.#removed(h) && this.#myRole(h) !== 'viewer') throw new Error(`Your cards couldn't be taken back, so you are still in the team. ${message(e)}`) })
      for (const [k, t] of this.#testing) if (k.startsWith(`${top} `)) t.abort()
      this.#held.delete(top); this.#trials.delete(top); this.#synced.delete(top); this.#codeProblem.delete(top)
      clearTimeout(this.#soon.get(top)); this.#soon.delete(top)
      for (const s of Object.keys(h.cards)) this.#told.delete(s)
      for (const s of [...this.#sent]) if (s.startsWith(`${top} `)) this.#sent.delete(s)
      // What teammates sent goes with the team.
      const store = this.#store(top)
      this.#repos.delete(top)
      try { rmSync(store, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) } catch (e) { console.error('team folder:', message(e)) }
      this.#o.db.prepare('DELETE FROM teams WHERE folder = ?').run(top)
    })
    const v = await this.view(top)
    this.#o.onChange(v)
    return v
  }
  async set(folder: string, change: { code?: boolean; command?: string }): Promise<TeamView> {
    const { top, h } = this.#of(folder)
    if (change.command !== undefined) h.command = change.command.trim() || null
    if (change.code !== undefined) {
      h.code = change.code
      if (!h.code) { h.loose = true; h.kept = {}; for (const c of Object.values(h.cards)) c.code = null } else await this.#inTurn(top, async () => { for (const s of Object.keys(h.cards)) await this.#step(top, h, s) })
    }
    return this.#push(top, h)
  }
  async sync(folder: string): Promise<TeamView> { const { top } = this.#of(folder); await this.#sync(top, true); return this.view(top) }
  async #push(top: string, h: Held): Promise<TeamView> { h.dirty = true; this.#keep(top); await this.#sync(top, true).catch(() => {}); return this.view(top) }

  #forSession(id: string): { top: string; h: Held } {
    const s = this.#o.session(id)
    if (!s?.folder) throw new Error('This chat has no folder.')
    return this.#of(s.folder)
  }
  agree(sessionId: string, proposal: string): Promise<TeamView> {
    const { top, h } = this.#forSession(sessionId)
    if (!this.#clashes(h, sessionId).some((c) => c.proposals.some((p) => p.id === proposal))) throw new Error('This proposal changed meanwhile. Read the new one.')
    if (!h.agreed.includes(proposal)) h.agreed = [...h.agreed, proposal].slice(-200)
    return this.#push(top, h)
  }
  goOn(sessionId: string, key: string): Promise<TeamView> {
    const { top, h } = this.#forSession(sessionId)
    if (!this.#clashes(h, sessionId).some((c) => c.key === key)) throw new Error('This is settled already.')
    if (!h.wentOn.includes(key)) h.wentOn = [...h.wentOn, key].slice(-200)
    return this.#push(top, h)
  }
  /** The user says that this piece of work is over. */
  finish(sessionId: string): Promise<TeamView> {
    const { top, h } = this.#forSession(sessionId), c = h.cards[sessionId]
    if (!c) throw new Error('This chat has no card.')
    this.#done(h, sessionId, c)
    return this.#push(top, h)
  }
  #done(h: Held, sessionId: string, c: MyCard): void { c.state = 'done'; c.at = this.#time(); c.code = null; c.chat = null; h.loose = true; delete h.chats[c.id]; delete h.kept[sessionId] }
  /** Only what was written, no steps, no thoughts, as it is now. Later messages stay private until it is shared again. */
  share(sessionId: string, on: boolean): Promise<TeamView> {
    const { top, h } = this.#forSession(sessionId), c = h.cards[sessionId]
    if (!c) throw new Error('This chat has no card yet, so teammates would not find it.')
    if (on) {
      const data = JSON.stringify(this.#o.messages(sessionId).filter((m) => m.text.trim() && !m.continues).map((m) => ({ who: m.role === 'user' ? 'person' : 'ai', text: m.text })))
      if (Buffer.byteLength(data) > MOST_CHAT) throw new Error('This conversation is too long to share.')
      h.chats[c.id] = data; c.chat = createHash('sha256').update(data).digest('hex')
    } else { delete h.chats[c.id]; c.chat = null }
    return this.#push(top, h)
  }
  async chat(folder: string, person: string, card: string): Promise<SharedChat> {
    const { top, h } = this.#of(folder), p = this.#others(h).find((x) => x.id === person), c = p?.page.cards.find((x) => x.id === card)
    if (!p || !c?.chat) throw new Error('This conversation is not shared any more.')
    const data = await this.#way(top, h).chat(p.mark, c.id)
    if (!data || createHash('sha256').update(data).digest('hex') !== c.chat) throw new Error('This conversation is damaged.')
    return { goal: c.goal, from: p.name, lines: chatShape.parse(JSON.parse(data.toString('utf8'))).map((l) => ({ who: l.who, text: clean(l.text) })) }
  }
  async branch(folder: string, name: string): Promise<TeamView> {
    const top = this.#top(folder)
    if (this.#o.workingIn(top)) throw new Error('A chat is still working in this project. Stop it first, or wait.')
    await this.#repo(top).start(name.trim())
    return this.view(top)
  }

  // What travels

  /** Looks at a page from outside. What isn't in order is left out, and an older one never replaces a newer one. */
  #take(h: Held, post: { person: string; mark: string; data: Buffer }): void {
    if (post.person === h.id) return
    try {
      const page = unseal(post.data, h.team), known = h.people[post.person]
      if (idOf(page.key) !== post.person || (known && page.number < known.page.number)) return
      if (page.owner && page.key !== h.owner) return
      // Kept even without a role, because the owner's page that gives one may come later. Only people with a role are ever shown.
      h.people[post.person] = { mark: post.mark, page }
      const role = this.#role(h, post.person, page)
      if (!role) return
      // The owner's app writes down who came in time. From then on it doesn't depend on the invitation.
      if (this.#mine(h) && role !== 'owner' && !Object.hasOwn(h.roles, post.person) && Object.keys(h.roles).length < 200) { h.roles[post.person] = role; h.dirty = true }
    } catch { /* Not a page of this team. */ }
  }
  async #send(top: string, h: Held, pressed = false): Promise<void> {
    const role = this.#myRole(h), repo = this.#repo(top), way = this.#way(top, h)
    for (const [s, c] of Object.entries(h.cards)) if (!this.#live(c)) { delete h.cards[s]; delete h.chats[c.id]; delete h.kept[s]; h.loose = true }
    const all = role === 'viewer' ? [] : Object.values(h.cards).sort((x, y) => y.at.localeCompare(x.at)).slice(0, MOST_CARDS)
    const number = ++h.number
    h.dirty = false
    this.#keep(top)
    try {
      const code = all.flatMap((c) => (c.code && !this.#sent.has(`${top} ${c.code}`) ? [{ ref: `refs/${SPACE}/${h.team}/code/${h.id}-${c.id}`, sha: c.code }] : []))
      try {
        if (h.loose) { await way.clear(h.id, all.filter((c) => c.code).map((c) => c.id)); h.loose = false; for (const s of this.#sent) if (s.startsWith(`${top} `) && !all.some((c) => s === `${top} ${c.code}`)) this.#sent.delete(s) }
        await repo.push(h.place, code, pressed)
        for (const c of code) this.#sent.add(`${top} ${c.sha}`)
        if (code.length) this.#codeProblem.delete(top)
      } catch (e) {
        // A Git place may refuse the files. The cards still have to arrive.
        if (e instanceof Offline) throw e
        this.#codeProblem.set(top, message(e))
      }
      const cards = all.map(({ changed: _, ...c }) => ({ ...c, code: c.code && this.#sent.has(`${top} ${c.code}`) ? c.code : null }))
      const page = seal({ v: 1, team: h.team, key: h.key, name: h.me, number, at: this.#time(), pass: h.pass, cards, proposals: h.proposals.slice(-MOST_PROPOSALS), agreed: h.agreed, wentOn: h.wentOn, owner: this.#mine(h) ? { team: h.name, people: h.roles, closed: h.closed } : null }, (await this.#safe).show(h.secret))
      h.mark = await way.write(h.id, page, Object.fromEntries(cards.flatMap((c) => (c.chat && h.chats[c.id] ? [[c.id, Buffer.from(h.chats[c.id]!)]] : []))), pressed)
    } catch (e) { h.dirty = true; throw e }
  }
  #sent = new Set<string>()
  #sync(top: string, pressed = false): Promise<void> {
    return this.#inTurn(top, async () => {
      const h = this.#held.get(top)
      if (!h || this.#closed) return
      const was = this.#synced.get(top)
      this.#synced.set(top, { at: was?.at ?? null, problem: was?.problem ?? null, busy: true, tried: this.#now() })
      if (pressed) this.#changed(top)
      try {
        const known = new Map(Object.entries(h.people).map(([id, k]) => [id, k.mark]))
        const { posts, there } = await this.#way(top, h).read(known, pressed)
        for (const p of posts) this.#take(h, p)
        // Who took their page away has left. The owner's list stays: whoever can push could take it away to undo a removal.
        for (const id of Object.keys(h.people)) if (!there.has(id) && id !== idOf(h.owner)) delete h.people[id]
        // Somebody took the own page away or wrote over it. It is put there again, with its code.
        if (h.mark && there.get(h.id) !== h.mark) { h.dirty = true; for (const c of Object.values(h.cards)) this.#sent.delete(`${top} ${c.code}`) }
        if (this.#closed) return
        if (h.dirty && !this.#removed(h)) await this.#send(top, h, pressed).catch((e: unknown) => { if (this.#myRole(h) !== 'viewer') throw e; h.dirty = false })
        await this.#merge(top, h)
        this.#synced.set(top, { at: this.#time(), problem: null, busy: false, tried: this.#now() })
      } catch (e) {
        const problem = e instanceof Offline ? `${e.message} Work goes on, and your cards go out when it is back.` : message(e)
        this.#synced.set(top, { at: was?.at ?? null, problem, busy: false, tried: this.#now() })
        if (pressed) throw new Error(problem, { cause: e })
      } finally { if (!this.#closed && this.#held.has(top)) { this.#keep(top); this.#changed(top) } }
    })
  }
  /** Several small changes go out together. */
  #later(top: string): void {
    this.#active.set(top, this.#now())
    if (this.#soon.has(top) || this.#closed) return
    this.#soon.set(top, setTimeout(() => { this.#soon.delete(top); void this.#sync(top).catch(() => {}) }, Math.min(1_500, this.#o.everyMs ?? 1_500)))
  }

  // Trial merges

  /** Merges the changed files of each session here with those of each teammate, in memory. No code runs. */
  async #merge(top: string, h: Held): Promise<void> {
    const repo = this.#repo(top), old = this.#trials.get(top) ?? new Map<string, TrialMerge & { mine: string; theirs: string; tree: string | null }>(), next: typeof old = new Map()
    const theirs = this.#others(h).flatMap((p) => (p.role === 'viewer' ? [] : p.page.cards.filter((c) => c.code && this.#live(c)).map((c) => ({ p, c })))).slice(0, 40)
    const mine = Object.entries(h.cards).filter(([, c]) => c.code)
    if (mine.length) for (const { p, c } of theirs) {
      if (!(await repo.has(c.code!))) await repo.fetch(h.place, [`refs/${SPACE}/${h.team}/code/${p.id}-${c.id}`]).catch(() => {})
      for (const [sessionId, m] of mine) {
        const key = `${sessionId} ${c.id}`, was = old.get(key)
        if (was && was.mine === m.code && was.theirs === c.code) { next.set(key, was); continue }
        const about = { person: p.name, card: c.id, goal: c.goal, sessionId, at: this.#time(), tests: null, mine: m.code!, theirs: c.code! }
        try {
          if (!(await repo.has(c.code!))) throw new Error('Their files are not at the Git place yet.')
          const r = await repo.merge(m.code!, c.code!)
          next.set(key, { ...about, state: r.clashes.length ? 'clash' : 'clean', files: r.clashes.map((f) => plain(f, 240)), tree: r.tree })
        } catch (e) { next.set(key, { ...about, state: 'failed', files: [], why: message(e), tree: null, theirs: '' }) }
      }
    }
    this.#trials.set(top, next)
  }
  /** The user said yes to running this person's code. */
  async test(i: { folder: string; card: string; sessionId: string; command: string }): Promise<TeamView> {
    const { top, h } = this.#of(i.folder), key = `${i.sessionId} ${i.card}`, t = this.#trials.get(top)?.get(key), command = i.command.trim()
    if (!command) throw new Error('Write the command that runs your tests.')
    if (!t?.tree || t.state !== 'clean') throw new Error('These two don\'t merge, so there is nothing to test yet.')
    if (this.#testing.size) throw new Error('Tests are running already. Wait until they are done.')
    h.command = command; this.#keep(top)
    const abort = new AbortController(), id = `${top} ${key}`
    this.#testing.set(id, abort)
    t.tests = { state: 'running', command, output: '', at: this.#time() }
    void tryOut(this.#repo(top), t.tree, command, abort.signal, this.#o.shell).then((r) => { t.tests = { state: r.ok ? 'passed' : 'failed', command, output: r.output, at: this.#time() } }, (e: unknown) => { t.tests = { state: 'failed', command, output: message(e), at: this.#time() } })
      .finally(() => { this.#testing.delete(id); this.#changed(top) })
    return this.view(top)
  }

  // What sessions do

  onEvent(e: AppEvent): void {
    for (const [top, h] of this.#held) {
      // Files can change without a card, through a command. Teammates hear of it all the same, without a word from the chat.
      if (e.type === 'answer.changed' && !h.cards[e.sessionId] && this.#inside(top, e.sessionId) !== null && !this.#removed(h) && this.#myRole(h) !== 'viewer') h.cards[e.sessionId] = { id: randomBytes(8).toString('hex'), goal: 'No description yet', files: [], parts: [], state: 'working', ai: plain(this.#o.ai(e.sessionId), 60), at: this.#time(), code: null, chat: null, changed: [] }
      const c = h.cards[e.sessionId]
      if (!c) continue
      if (e.type === 'session.deleted') { delete h.cards[e.sessionId]; delete h.chats[c.id]; delete h.kept[e.sessionId]; h.loose = true; this.#told.delete(e.sessionId) }
      else if (e.type === 'answer.started') { if (c.state === 'done') continue; c.state = 'working'; c.at = this.#time() }
      else if (e.type === 'answer.done' || e.type === 'answer.failed' || e.type === 'answer.stopped') { if (c.state === 'done') continue; c.state = 'resting'; c.at = this.#time() }
      else if (e.type === 'answer.changed' || e.type === 'answer.undone' || e.type === 'answer.redone') {
        const root = this.#inside(top, e.sessionId)
        if (e.type === 'answer.changed' && root !== null) for (const f of e.files) { const at = path.posix.join(root, f.path); this.#add(c, at); if (!c.changed.includes(at)) c.changed = [...c.changed, at].slice(-MOST_CHANGED) }
        c.at = this.#time()
        void this.#inTurn(top, () => this.#step(top, h, e.sessionId)).then(() => this.#later(top), () => {})
      } else continue
      h.dirty = true
      this.#keep(top); this.#changed(top); this.#later(top)
    }
  }
  /** The way from the top of the project to the folder of a session. */
  #inside(top: string, sessionId: string): string | null {
    const folder = this.#o.session(sessionId)?.folder
    if (!folder || topOf(folder) !== top) return null
    // The top is a real path, and the folder of a session may lead through a link.
    return path.relative(top, realpathSync.native(folder)).replaceAll('\\', '/')
  }
  #add(c: MyCard, file: string): void { const f = pathOf(file); if (f && !c.files.some((x) => x.toLowerCase() === f.toLowerCase())) c.files = [...c.files, f].slice(-MOST_FILES) }
  /** A copy of the changed files for the team, when the user shares code. */
  async #step(top: string, h: Held, sessionId: string): Promise<void> {
    const c = h.cards[sessionId]
    if (!c || !h.code || c.state === 'done' || !c.changed.length || this.#myRole(h) === 'viewer') return
    try {
      const made = await this.#repo(top).copy(h.place, c.changed)
      if ('why' in made) { this.#codeProblem.set(top, made.why); return }
      c.code = made.sha; h.kept[sessionId] = made.left; this.#codeProblem.delete(top)
    } catch (e) { this.#codeProblem.set(top, message(e)) }
    h.dirty = true
  }

  /** null: this session works alone. */
  desk(sessionId: string): TeamDesk | null {
    const folder = this.#o.session(sessionId)?.folder, top = folder ? topOf(folder) : null, h = top ? this.#held.get(top) : undefined
    if (!top || !h || this.#removed(h) || this.#myRole(h) === 'viewer') return null
    const told = this.#told.get(sessionId) ?? new Set<string>()
    this.#told.set(sessionId, told)
    const mine = (): MyCard | undefined => h.cards[sessionId]
    const there = (file: string): string => path.posix.join(this.#inside(top, sessionId) ?? '', file)
    const quote = (t: string): string => JSON.stringify(t)
    const stop = (c: TeamClash): string => {
      const own = c.proposals.find((p) => p.mine), their = c.proposals.find((p) => !p.mine)
      return `${TEAM_STOP}: ${quote(c.person)} (card ${tagOf(c.card.id)}) and you both touch the shared part ${c.about.map(quote).join(', ')}. Their goal: ${quote(c.card.goal)}. ${their ? `They propose: ${quote(their.text)}. ` : ''}${own ? 'Your proposal is with them.' : `Write with team_propose how both can fit together.`} Then tell the user that both people have to agree first, and end your answer. Change nothing until then. ${ABOUT_CARDS}`
    }
    const agreed = (c: TeamClash): string => `Your user and ${quote(c.person)} (card ${tagOf(c.card.id)}) agreed about ${c.about.map(quote).join(', ')}: ${quote(c.proposals.find((p) => p.agreed.me && p.agreed.them)!.text)}. Keep to that.`
    const gone = (): boolean => this.#held.get(top) !== h
    return {
      card: async (i) => {
        if (gone()) return 'This project has no team any more. Go on alone.'
        // After "done" comes a new piece of work, with nothing of the old one.
        const old = mine(), was = old?.state === 'done' && !i.done ? undefined : old, id = was?.id ?? randomBytes(8).toString('hex')
        const parts = i.parts.slice(0, MOST_PARTS).flatMap((p) => { const r = part.safeParse(p); return r.success ? [{ kind: r.data.kind, name: r.data.name, how: r.data.how, ...(r.data.change ? { change: r.data.change } : {}) }] : [] })
        const goal = plain(i.goal, 160)
        if (!goal) throw new Error('Say in a few words what you are going to do.')
        const c: MyCard = { id, goal, files: was?.files ?? [], parts, state: i.done ? 'done' : 'working', ai: plain(this.#o.ai(sessionId), 60), at: this.#time(), code: was?.code ?? null, chat: was?.chat ?? null, changed: was?.changed ?? [] }
        const bad: string[] = []
        for (const f of i.files.slice(0, MOST_FILES)) { const p = pathOf(there(f.replaceAll('\\', '/'))); if (p) this.#add(c, p); else bad.push(f) }
        if (i.done) this.#done(h, sessionId, c)
        h.cards[sessionId] = c
        h.dirty = true
        this.#keep(top)
        this.#active.set(top, this.#now())
        await this.#sync(top).catch(() => {})
        if (i.done) return 'Your card says that it is done.'
        const s = this.#synced.get(top), clashes = this.#clashes(h, sessionId)
        for (const x of clashes) if (x.kind === 'area') told.add(x.key)
        const meets = new Set(clashes.map((x) => x.card.id))
        const all = this.#others(h).flatMap((p) => (p.role === 'viewer' ? [] : p.page.cards.filter((x) => x.state !== 'done' && this.#live(x)).map((x) => ({ person: p.name, card: { ...x, code: !!x.code, chat: !!x.chat }, meets: meets.has(x.id) }))))
        const lines = ['Your card is up.', ...(s?.problem ? [`The Git place can't be reached, so what follows is from ${s.at ? s.at.slice(0, 16).replace('T', ' ') : 'before'}.`] : []), ...(bad.length ? [`Left out, because it is not in the project: ${bad.map(quote).join(', ')}.`] : [])]
        if (!all.length) return [...lines, 'No teammate works on anything right now.'].join('\n')
        lines.push(`Cards of teammates, with files from the top of the project. ${ABOUT_CARDS}`, cardLines(all))
        for (const x of clashes) {
          if (x.settled === 'agreed') { told.add(`agreed ${x.key}`); lines.push(agreed(x)) }
          if (x.settled) continue
          if (x.kind === 'part') lines.push(stop(x))
          else if (x.kind === 'file') lines.push(`Same file as ${quote(x.person)} (card ${tagOf(x.card.id)}): ${x.about.map(quote).join(', ')}. Before you change it, say with team_propose which part each of you takes. Then do only your part.`)
          else lines.push(`Near ${quote(x.person)}: you both work in ${x.about.map(quote).join(', ')}. Keep away from their files.`)
        }
        return lines.join('\n')
      },
      propose: async ({ card, text }) => {
        const all = this.#clashes(h, sessionId).filter((c) => c.kind !== 'area' && (tagOf(c.card.id) === card.trim().toLowerCase() || c.card.id === card.trim()))
        if (!all.length) throw new Error('You and this card don\'t get in each other\'s way. Use the six letters and digits of a card you clash with.')
        const open = all.filter((c) => c.settled !== 'agreed')
        if (!open.length) return 'Both people agreed already. Keep to that.'
        const words = plain(text, 400)
        if (!words) throw new Error('Write your proposal in a few sentences.')
        for (const c of open) { h.proposals = [...h.proposals.filter((p) => p.key !== c.key), { id: proposalId(c.key, h.id, words), key: c.key, text: words, at: this.#time() }].slice(-MOST_PROPOSALS) }
        h.dirty = true
        this.#keep(top)
        await this.#sync(top).catch(() => {})
        return open.some((c) => c.kind === 'part') ? 'Your proposal is with them. Both people have to agree now. Tell the user so, with your proposal, and end your answer. Change nothing until then.' : 'Your proposal is with them. Go on with your part only.'
      },
      check: (tool, file) => {
        if (gone()) return null
        const c = mine(), edits = tool === 'edit_file' || tool === 'write_file'
        if (edits && (!c || c.state === 'done')) return 'This project is shared with a team. Say first with team_card what you are going to do, in which files, and which endpoints, tables or exported types you change or rely on. Then make this change again.'
        if (!c) return null
        if (edits && file) { const n = c.files.length; this.#add(c, there(file)); if (c.files.length !== n) { h.dirty = true; c.at = this.#time(); this.#keep(top); this.#later(top) } }
        const met = this.#clashes(h, sessionId), fresh = met.find((x) => x.settled === 'agreed' && !told.has(`agreed ${x.key}`))
        // Said once, before the first change after it, because the AI has not seen what was agreed.
        if (fresh) { told.add(`agreed ${fresh.key}`); return `${agreed(fresh)} Make this change again now, in line with it. ${ABOUT_CARDS}` }
        const clashes = met.filter((x) => !x.settled), part = clashes.find((x) => x.kind === 'part')
        if (part) return stop(part)
        if (!edits || !file) return null
        const at = pathOf(there(file))?.toLowerCase(), same = clashes.find((x) => x.kind === 'file' && !x.proposals.some((p) => p.mine) && x.about.some((f) => f.toLowerCase() === at))
        const their = same?.proposals[0]
        return same ? `${quote(same.person)} works in this file too (card ${tagOf(same.card.id)}): ${quote(same.card.goal)}. ${their ? `They propose: ${quote(their.text)}. ` : ''}Say first with team_propose which part of it you take and which they take. Then make this change again, for your part only. ${ABOUT_CARDS}` : null
      },
      news: (text) => {
        const c = mine(), out: string[] = []
        if (!c || gone()) return ''
        for (const x of this.#clashes(h, sessionId)) if (x.kind === 'area' && !told.has(x.key)) { told.add(x.key); out.push(`${quote(x.person)} works near you, in ${x.about.map(quote).join(', ')}: ${quote(x.card.goal)}. Keep away from their files.`) }
        for (const t of this.#trials.get(top)?.values() ?? []) {
          const key = `trial ${t.card} ${t.files.join()}`
          if (t.sessionId === sessionId && t.state === 'clash' && !told.has(key)) { told.add(key); out.push(`Your changes and those of ${quote(t.person)} no longer merge in ${t.files.slice(0, 5).map(quote).join(', ')}. Tell the user.`) }
        }
        if (text) for (const p of this.#others(h)) for (const o of p.page.cards) for (const s of o.parts) {
          const key = partKey(s), named = /\/[\w/{}:.-]+/.exec(s.name)?.[0] ?? s.name
          if (s.how !== 'changes' || o.state === 'done' || !this.#live(o) || p.role === 'viewer' || named.length < 4 || told.has(`${o.id} ${key}`) || c.parts.some((m) => partKey(m) === key) || !names(text, named)) continue
          told.add(`${o.id} ${key}`)
          out.push(`This change mentions ${quote(named)}. ${quote(p.name)} ${partWords(s)}. If you rely on it, put it on your card with how "uses".`)
        }
        return out.length ? `\n[Team: ${out.join(' ')} ${ABOUT_CARDS}]` : ''
      },
    }
  }
  stopTest(folder: string): Promise<TeamView> { const { top } = this.#of(folder); for (const [k, a] of this.#testing) if (k.startsWith(`${top} `)) a.abort(); return this.view(top) }
  has(folder: string): boolean { const t = topOf(folder); return !!t && this.#held.has(t) }

  async close(): Promise<void> {
    this.#closed = true
    clearInterval(this.#timer)
    for (const t of [...this.#soon.values(), ...this.#telling.values()]) clearTimeout(t)
    this.#end.abort()
    for (const a of this.#testing.values()) a.abort()
    await Promise.all(this.#turns.values())
    for (let i = 0; this.#testing.size && i < 100; i++) await new Promise((r) => setTimeout(r, 50))
  }
}
