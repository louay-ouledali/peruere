import { asked, list, MANY, object, read, some, word, type Ends, type Obj } from './door.ts'
import { counted, GLANCE } from './glance.ts'
import { Gone, SaidNo, type Brought, type Item, type Line } from './line.ts'

/** Linear's GraphQL interface (linear.app/developers/graphql and its public schema, read on 29 December 2026). Nothing is deleted or closed. */
const NAME = 'Linear', URL_ = 'https://api.linear.app/graphql', ISSUE = /^i:([0-9a-f-]{36})$/, TEAM = /^t:([0-9a-f-]{36})$/
const FIELDS = 'id identifier title url updatedAt state { name } assignee { name } team { name }'

export class Linear implements Line {
  #e: Ends
  constructor(e: Ends) { this.#e = e }
  async connect(): Promise<void> { /* each question stands alone */ }
  async close(): Promise<void> { /* nothing stays open */ }

  async #ask(query: string, variables: Obj, signal: AbortSignal): Promise<Obj> {
    const r = await asked(NAME, this.#e.fetch, URL_, { method: 'POST', headers: { authorization: await this.#e.key() }, body: { query, variables }, signal, fine: [400] })
    const all = object(read(NAME, r.text)), errors = list(all['errors'])
    if (errors.length || r.status !== 200) {
      const codes = errors.map((e) => String(object(e['extensions'])['code']))
      if (codes.includes('AUTHENTICATION_ERROR')) throw new Gone(`${NAME} doesn't accept the key any more. Make a new one there and enter it again.`)
      if (codes.includes('RATELIMITED')) throw new SaidNo(`${NAME} was asked too often. Wait a minute, then try it once more.`)
      throw new SaidNo(`${NAME} said no: ${word(errors[0]?.['message'], 200) ?? r.status}`)
    }
    return object(all['data'])
  }
  async glance(signal: AbortSignal): Promise<string | null> {
    const all = await this.#ask(`query($f: IssueFilter) { viewer { assignedIssues(first: ${GLANCE.most + 1}, filter: $f) { nodes { id } } } }`, { f: { state: { type: { nin: ['completed', 'canceled', 'duplicate'] } } } }, signal)
    return counted(list(object(object(all['viewer'])['assignedIssues'])['nodes']).length, (n) => `${n} assigned to you`, GLANCE.most)
  }
  async call(action: string, i: Readonly<Record<string, string>>, signal: AbortSignal): Promise<Brought> {
    const of = (shape: RegExp, what: string): string => { const m = shape.exec(i['item'] ?? ''); if (!m) throw new SaidNo(`Give the number of ${what}.`); return m[1]! }
    const done = (d: Obj, field: string): Brought => { if (object(d[field])['success'] !== true) throw new SaidNo(`${NAME} did not do it.`); return {} }
    switch (action) {
      case 'list_teams': return { items: list(object((await this.#ask('query { teams(first: 40) { nodes { id name } } }', {}, signal))['teams'])['nodes']).map((t) => ({ id: `t:${String(t['id'])}`, title: word(t['name']) ?? 'A team' })) }
      case 'list_issues': {
        const open = { state: { type: { nin: ['completed', 'canceled', 'duplicate'] } } }
        if (!i['text']) return { items: list(object(object((await this.#ask(`query($f: IssueFilter) { viewer { assignedIssues(first: 30, orderBy: ${i['sort'] === 'created' ? 'createdAt' : 'updatedAt'}, filter: $f) { nodes { ${FIELDS} } } } }`, { f: open }, signal))['viewer'])['assignedIssues'])['nodes']).map(issueOf) }
        return { items: list(object((await this.#ask(`query($f: IssueFilter) { issues(first: 30, orderBy: updatedAt, filter: $f) { nodes { ${FIELDS} } } }`, { f: { title: { containsIgnoreCase: i['text'] } } }, signal))['issues'])['nodes']).map(issueOf) }
      }
      case 'read_issue': {
        const it = object((await this.#ask(`query($id: String!) { issue(id: $id) { ${FIELDS} description comments(first: 40) { nodes { body createdAt user { name } } } } }`, { id: of(ISSUE, 'an issue') }, signal))['issue'])
        const notes = list(object(it['comments'])['nodes']).sort((a, b) => String(a['createdAt']).localeCompare(String(b['createdAt']))).map((c) => `${word(object(c['user'])['name']) ?? 'Somebody'} wrote: ${word(c['body'], 4_000) ?? ''}`)
        return { items: [{ ...issueOf(it), text: [word(it['description'], 20_000), ...notes].filter(Boolean).join('\n\n').slice(0, MANY) }] }
      }
      case 'create_issue': return done(await this.#ask('mutation($input: IssueCreateInput!) { issueCreate(input: $input) { success } }', { input: { teamId: of(TEAM, 'a team. list_teams shows them'), title: i['title']!, ...(i['text'] ? { description: i['text'] } : {}) } }, signal), 'issueCreate')
      case 'comment': return done(await this.#ask('mutation($input: CommentCreateInput!) { commentCreate(input: $input) { success } }', { input: { issueId: of(ISSUE, 'an issue'), body: i['text']! } }, signal), 'commentCreate')
    }
    throw new SaidNo(`${NAME} can't do that here.`)
  }
}
function issueOf(x: Obj): Item {
  const state = word(object(x['state'])['name'], 60), team = word(object(x['team'])['name'], 60)
  return { id: `i:${String(x['id'])}`, title: `${word(x['identifier'], 30) ?? ''} ${word(x['title']) ?? 'An issue'}`.trim(), ...some({ by: word(object(x['assignee'])['name']), date: word(x['updatedAt'])?.slice(0, 10), text: [team, state].filter(Boolean).join(', ') || undefined, address: word(x['url'], 2_000) }) }
}
