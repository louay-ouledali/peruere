import { asked, list, MANY, object, read, some, word, type Ends, type Obj } from './door.ts'
import { counted, GLANCE } from './glance.ts'
import { SaidNo, type Brought, type Item, type Line } from './line.ts'

/** GitLab's REST interface v4 (docs.gitlab.com/api/rest, read on 29 December 2026), at gitlab.com or a GitLab of one's own. Nothing is deleted or closed. */
const NAME = 'GitLab', PROJECT = /^p:(\d{1,12})$/, ISSUE = /^i:(\d{1,12}):(\d{1,9})$/

export class GitLab implements Line {
  #e: Ends
  constructor(e: Ends) { this.#e = e }
  async connect(): Promise<void> { /* each question stands alone */ }
  async close(): Promise<void> { /* nothing stays open */ }

  async #ask(path: string, signal: AbortSignal, body?: Obj): Promise<unknown> {
    const r = await asked(NAME, this.#e.fetch, `${await this.#e.address()}/api/v4/${path}`, { ...(body ? { method: 'POST' as const, body } : {}), headers: { 'private-token': await this.#e.key() }, signal })
    return read(NAME, r.text)
  }
  async glance(signal: AbortSignal): Promise<string | null> {
    return counted(list(await this.#ask(`todos?state=pending&per_page=${GLANCE.most + 1}`, signal)).length, (n) => `${n} to do`, GLANCE.most)
  }
  async call(action: string, i: Readonly<Record<string, string>>, signal: AbortSignal): Promise<Brought> {
    const project = (): string => { const m = PROJECT.exec(i['item'] ?? ''); if (!m) throw new SaidNo('Give the number of a project. list_projects shows them.'); return m[1]! }
    const issue = (): [string, string] => { const m = ISSUE.exec(i['item'] ?? ''); if (!m) throw new SaidNo('Give the number of an issue. list_issues shows them.'); return [m[1]!, m[2]!] }
    const q = (o: Record<string, string>): string => new URLSearchParams(o).toString(), search: Record<string, string> = i['text'] ? { search: i['text'] } : {}
    const newest = { order_by: i['sort'] === 'created' ? 'created_at' : 'updated_at', per_page: '20' }
    switch (action) {
      case 'list_projects': return { items: list(await this.#ask(`projects?${q({ membership: 'true', order_by: 'last_activity_at', per_page: '30', ...search })}`, signal)).map(projectOf) }
      case 'list_issues': {
        const where = i['item'] ? `projects/${project()}/issues?${q({ state: 'opened', ...newest, ...search })}` : `issues?${q({ scope: 'assigned_to_me', state: 'opened', ...newest, ...search })}`
        return { items: list(await this.#ask(where, signal)).map(issueOf) }
      }
      case 'read_issue': {
        const [p, n] = issue(), it = object(await this.#ask(`projects/${p}/issues/${n}`, signal))
        const notes = list(await this.#ask(`projects/${p}/issues/${n}/notes?${q({ sort: 'asc', per_page: '40' })}`, signal)).filter((x) => x['system'] !== true)
        const text = [word(it['description'], 20_000), ...notes.map((x) => `${word(object(x['author'])['name']) ?? 'Somebody'} wrote: ${word(x['body'], 4_000) ?? ''}`)].filter(Boolean).join('\n\n').slice(0, MANY)
        return { items: [{ ...issueOf(it), text }] }
      }
      case 'list_merge_requests': return { items: list(await this.#ask(`projects/${project()}/merge_requests?${q({ state: 'opened', ...newest })}`, signal)).map((m) => ({ id: `m:${Number(m['project_id'])}:${Number(m['iid'])}`, title: word(m['title']) ?? 'A merge request', ...some({ by: word(object(m['author'])['name']), date: word(m['updated_at'])?.slice(0, 10), text: `${word(m['source_branch']) ?? '?'} into ${word(m['target_branch']) ?? '?'}, ${word(m['detailed_merge_status']) ?? word(m['state']) ?? ''}`, address: word(m['web_url'], 2_000) }) })) }
      case 'list_pipelines': return { items: list(await this.#ask(`projects/${project()}/pipelines?${q({ per_page: '15' })}`, signal)).map((x) => ({ id: `l:${Number(x['id'])}`, title: `Pipeline on ${word(x['ref']) ?? '?'}: ${word(x['status']) ?? 'unknown'}`, ...some({ date: word(x['updated_at'])?.slice(0, 16).replace('T', ' '), address: word(x['web_url'], 2_000) }) })) }
      case 'list_failed_pipelines': {
        // There is no list over all projects, so the ones that moved last are asked one by one.
        const mine = list(await this.#ask(`projects?${q({ membership: 'true', order_by: 'last_activity_at', per_page: '8' })}`, signal))
        const all = await Promise.all(mine.map(async (p) => list(await this.#ask(`projects/${Number(p['id'])}/pipelines?${q({ status: 'failed', per_page: '5' })}`, signal).catch((e: unknown) => { if (e instanceof SaidNo) return []; throw e })).map((x) => ({ id: `l:${Number(x['id'])}`, title: `Pipeline failed in ${word(p['name_with_namespace']) ?? 'a project'} on ${word(x['ref']) ?? '?'}`, ...some({ date: word(x['updated_at'])?.slice(0, 16).replace('T', ' '), address: word(x['web_url'], 2_000) }) }))))
        return { items: all.flat().sort((a, b) => String(b.date).localeCompare(String(a.date))) }
      }
      case 'create_issue': { const p = project(); await this.#ask(`projects/${p}/issues`, signal, { title: plain(i['title']!), ...(i['text'] ? { description: plain(i['text']) } : {}) }); return {} }
      case 'comment': { const [p, n] = issue(); await this.#ask(`projects/${p}/issues/${n}/notes`, signal, { body: plain(i['text']!) }); return {} }
    }
    throw new SaidNo(`${NAME} can't do that here.`)
  }
}
/** A line that begins with a slash is an order to GitLab, such as /close or /merge. What the user agrees to is words and nothing else. */
function plain(text: string): string {
  if (/^\s*\/[a-z_]+/im.test(text)) throw new SaidNo('A line that begins with a slash is an order to GitLab, so it is not sent. Write it without the slash.')
  return text
}
function projectOf(p: Obj): Item {
  return { id: `p:${Number(p['id'])}`, title: word(p['name_with_namespace']) ?? 'A project', ...some({ date: word(p['last_activity_at'])?.slice(0, 10), text: word(p['description'], 500), address: word(p['web_url'], 2_000) }) }
}
function issueOf(x: Obj): Item {
  return { id: `i:${Number(x['project_id'])}:${Number(x['iid'])}`, title: word(x['title']) ?? 'An issue', ...some({ by: word(object(x['author'])['name']), date: word(x['updated_at'])?.slice(0, 10), text: `#${Number(x['iid'])} ${word(x['state']) ?? ''}`.trim(), address: word(x['web_url'], 2_000) }) }
}
