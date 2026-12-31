import { asked, list, MANY, object, read, some, word, type Ends, type Obj } from './door.ts'
import { counted, GLANCE } from './glance.ts'
import { SaidNo, type Brought, type Item, type Line } from './line.ts'

/** Forgejo's interface /api/v1, which Gitea has too (forgejo.org/docs/latest/user/api-usage, read on 29 December 2026). Nothing is closed, merged or deleted. */
const NAME = 'Forgejo', REPO = /^r:([\w.-]+)\/([\w.-]+)$/, ISSUE = /^i:([\w.-]+)\/([\w.-]+)#(\d{1,9})$/

export class Forgejo implements Line {
  #e: Ends
  constructor(e: Ends) { this.#e = e }
  async connect(): Promise<void> { /* each question stands alone */ }
  async close(): Promise<void> { /* nothing stays open */ }

  async #ask(path: string, signal: AbortSignal, body?: Obj): Promise<unknown> {
    const r = await asked(NAME, this.#e.fetch, `${await this.#e.address()}/api/v1/${path}`, { ...(body ? { method: 'POST' as const, body } : {}), headers: { authorization: `token ${await this.#e.key()}` }, signal })
    return read(NAME, r.text)
  }
  async glance(signal: AbortSignal): Promise<string | null> {
    return counted(list(await this.#ask(`notifications?status-types=unread&limit=${GLANCE.most + 1}`, signal)).length, (n) => `${n} notifications`, GLANCE.most)
  }
  async call(action: string, i: Readonly<Record<string, string>>, signal: AbortSignal): Promise<Brought> {
    /** The two names of a repository go into the address, so neither may step up. */
    const path = (owner: string, repo: string): string => {
      if ([owner, repo].some((p) => p === '.' || p === '..')) throw new SaidNo('This is not there.')
      return `repos/${owner}/${repo}`
    }
    const repository = (): string => { const m = REPO.exec(i['item'] ?? ''); if (!m) throw new SaidNo('Give the number of a project. list_projects shows them.'); return path(m[1]!, m[2]!) }
    const issue = (): string => { const m = ISSUE.exec(i['item'] ?? ''); if (!m) throw new SaidNo('Give the number of an issue. list_issues shows them.'); return `${path(m[1]!, m[2]!)}/issues/${m[3]!}` }
    const q = (o: Record<string, string>): string => new URLSearchParams(o).toString(), words: Record<string, string> = i['text'] ? { q: i['text'] } : {}
    switch (action) {
      case 'list_projects': return { items: list(await this.#ask(`user/repos?${q({ limit: '30', order_by: 'recentupdate' })}`, signal)).map(projectOf) }
      case 'list_issues': {
        const where = i['item'] ? `${repository()}/issues?${q({ state: 'open', type: 'issues', limit: '30', ...words })}` : `repos/issues/search?${q({ state: 'open', type: 'issues', limit: '30', ...(i['text'] ? words : { assigned: 'true' }) })}`
        return { items: list(await this.#ask(where, signal)).map((x) => issueOf(x, 'i')) }
      }
      case 'list_pull_requests': {
        const where = repository(), full = where.slice('repos/'.length)
        return { items: list(await this.#ask(`${where}/pulls?${q({ state: 'open', limit: '30' })}`, signal)).map((x) => issueOf(x, 'm', full)) }
      }
      case 'read_issue': {
        const where = issue(), it = object(await this.#ask(where, signal)), notes = list(await this.#ask(`${where}/comments`, signal)).slice(-40).map((c) => `${word(object(c['user'])['login']) ?? 'Somebody'} wrote: ${word(c['body'], 4_000) ?? ''}`)
        return { items: [{ ...issueOf(it, 'i', /^repos\/(.+)\/issues\//.exec(where)![1]), text: [word(it['body'], 20_000), ...notes].filter(Boolean).join('\n\n').slice(0, MANY) }] }
      }
      case 'create_issue': await this.#ask(`${repository()}/issues`, signal, { title: i['title']!, ...(i['text'] ? { body: i['text'] } : {}) }); return {}
      case 'comment': await this.#ask(`${issue()}/comments`, signal, { body: i['text']! }); return {}
    }
    throw new SaidNo(`${NAME} can't do that here.`)
  }
}
function projectOf(p: Obj): Item {
  return { id: `r:${String(p['full_name'])}`, title: word(p['full_name']) ?? 'A project', ...some({ date: word(p['updated_at'])?.slice(0, 10), text: word(p['description'], 500), address: word(p['html_url'], 2_000) }) }
}
function issueOf(x: Obj, kind: 'i' | 'm', repo?: string): Item {
  const full = repo ?? String(object(x['repository'])['full_name']), n = Number(x['number'])
  return { id: `${kind}:${full}#${n}`, title: word(x['title']) ?? 'An issue', ...some({ by: word(object(x['user'])['login']), date: word(x['updated_at'])?.slice(0, 10), text: `${full} #${n} ${word(x['state']) ?? ''}`.trim(), address: word(x['html_url'], 2_000) }) }
}
