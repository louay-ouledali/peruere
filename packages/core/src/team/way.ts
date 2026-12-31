import { MOST_BYTES } from './card.ts'
import type { Repo } from './git.ts'
import { SPACE } from './identity.ts'

/** Another person's page as it came in. Nothing about it has been checked. */
export interface Post { person: string; mark: string; data: Buffer }
/**
 * How pages travel between the members. Today through the Git place of the project. A relay could be a second way:
 * it needs nothing but these four, because the pages are signed and their order is in them.
 */
export interface Way {
  /** Pages of everybody. `known` holds the marks seen before, and what didn't change isn't brought again. `there` are all people with their marks. */
  read(known: ReadonlyMap<string, string>, pressed?: boolean): Promise<{ posts: Post[]; there: Map<string, string> }>
  /** Puts the own page there, with the conversations its owner shares. */
  write(person: string, page: Buffer, chats: Record<string, Buffer>, pressed?: boolean): Promise<string>
  chat(mark: string, card: string): Promise<Buffer | null>
  leave(person: string): Promise<void>
  /** Takes away the code of this person, except what these cards hold. */
  clear(person: string, except: string[]): Promise<void>
}
export const MOST_CHAT = 400_000, MOST_PEOPLE = 60

/** One reference per person, so nobody ever writes over somebody else. They are not branches: they show up in no list of branches. */
export class ByGit implements Way {
  #repo: Repo
  #place: string
  #below: string
  constructor(repo: Repo, place: string, team: string) { this.#repo = repo; this.#place = place; this.#below = `refs/${SPACE}/${team}` }
  async read(known: ReadonlyMap<string, string>, pressed = false): Promise<{ posts: Post[]; there: Map<string, string> }> {
    // Whoever can push could put many pages there. People who are known already keep their seat.
    const refs = (await this.#repo.list(this.#place, `${this.#below}/card`, pressed)).sort((a, b) => Number(known.has(b.name)) - Number(known.has(a.name))).slice(0, MOST_PEOPLE), fresh = refs.filter((r) => known.get(r.name) !== r.sha)
    await this.#repo.fetch(this.#place, fresh.map((r) => `${this.#below}/card/${r.name}`), pressed)
    const pages = await this.#repo.read(fresh.map((r) => r.sha), 'page.json', MOST_BYTES)
    return { posts: fresh.flatMap((r, i) => (pages[i] ? [{ person: r.name, mark: r.sha, data: pages[i] }] : [])), there: new Map(refs.map((r) => [r.name, r.sha])) }
  }
  async write(person: string, page: Buffer, chats: Record<string, Buffer>, pressed = false): Promise<string> {
    const sha = await this.#repo.pack({ 'page.json': page, ...Object.fromEntries(Object.entries(chats).map(([c, d]) => [`chat-${c}.json`, d])) })
    await this.#repo.push(this.#place, [{ ref: `${this.#below}/card/${person}`, sha }], pressed)
    return sha
  }
  async chat(mark: string, card: string): Promise<Buffer | null> { return (await this.#repo.read([mark], `chat-${card}.json`, MOST_CHAT))[0] ?? null }
  async clear(person: string, except: string[]): Promise<void> {
    const code = await this.#repo.list(this.#place, `${this.#below}/code`)
    await this.#repo.push(this.#place, code.filter((r) => r.name.startsWith(`${person}-`) && !except.includes(r.name.slice(person.length + 1))).map((r) => ({ ref: `${this.#below}/code/${r.name}`, sha: null })))
  }
  /** Takes away the own page and code, as far as they are there. */
  async leave(person: string): Promise<void> {
    const pages = await this.#repo.list(this.#place, `${this.#below}/card`, true), code = await this.#repo.list(this.#place, `${this.#below}/code`, true)
    await this.#repo.push(this.#place, [...pages.filter((r) => r.name === person).map((r) => ({ ref: `${this.#below}/card/${r.name}`, sha: null })), ...code.filter((r) => r.name.startsWith(`${person}-`)).map((r) => ({ ref: `${this.#below}/code/${r.name}`, sha: null }))], true)
  }
}
