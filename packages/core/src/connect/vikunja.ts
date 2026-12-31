import { asked, list, MANY, object, read, some, word, type Ends, type Obj } from './door.ts'
import { counted, GLANCE } from './glance.ts'
import { SaidNo, type Brought, type Item, type Line } from './line.ts'

/** Vikunja's interface /api/v1 (vikunja.io/docs/api-documentation and its description, read on 29 December 2026). Tasks are listed, added and ticked off, never deleted. */
const NAME = 'Vikunja', TASK = /^k:(\d{1,15})$/, PROJECT = /^j:(\d{1,15})$/

export class Vikunja implements Line {
  #e: Ends
  constructor(e: Ends) { this.#e = e }
  async connect(): Promise<void> { /* each question stands alone */ }
  async close(): Promise<void> { /* nothing stays open */ }

  async #ask(path: string, signal: AbortSignal, o: { method?: 'PUT' | 'POST'; body?: Obj } = {}): Promise<unknown> {
    const r = await asked(NAME, this.#e.fetch, `${await this.#e.address()}/api/v1/${path}`, { ...o, headers: { authorization: `Bearer ${await this.#e.key()}` }, signal })
    return read(NAME, r.text)
  }
  async glance(signal: AbortSignal): Promise<string | null> {
    // A task without a day has the year 1 there, which would count as long overdue.
    const q = new URLSearchParams({ filter: 'done = false && due_date > 2000-01-01 && due_date < now/d+1d', per_page: String(GLANCE.most + 1) })
    return counted(list(await this.#ask(`tasks?${q}`, signal)).length, (n) => `${n} due today`, GLANCE.most)
  }
  async call(action: string, i: Readonly<Record<string, string>>, signal: AbortSignal): Promise<Brought> {
    switch (action) {
      case 'list_projects': return { items: list(await this.#ask('projects?per_page=50', signal)).map((p) => ({ id: `j:${Number(p['id'])}`, title: word(p['title']) ?? 'A project', ...some({ text: word(p['description'], 500) }) })) }
      case 'list_tasks': {
        const q = new URLSearchParams({ filter: 'done = false', per_page: '30', sort_by: i['sort'] === 'created' ? 'created' : 'updated', order_by: 'desc', ...(i['text'] ? { s: i['text'] } : {}) })
        return { items: list(await this.#ask(`tasks?${q}`, signal)).map(taskOf) }
      }
      case 'add_task': {
        const project = PROJECT.exec(i['item'] ?? '')?.[1]
        if (!project) throw new SaidNo('Give the number of a project. list_projects shows them.')
        await this.#ask(`projects/${project}/tasks`, signal, { method: 'PUT', body: { title: i['title']!, ...(i['text'] ? { description: i['text'] } : {}) } })
        return {}
      }
      case 'tick_off': {
        const task = TASK.exec(i['item'] ?? '')?.[1]
        if (!task) throw new SaidNo('Give the number of a task. list_tasks shows them.')
        // What is left out might be emptied, so the task goes back as it was, only done.
        const now = object(await this.#ask(`tasks/${task}`, signal))
        await this.#ask(`tasks/${task}`, signal, { method: 'POST', body: { ...now, done: true } })
        return {}
      }
    }
    throw new SaidNo(`${NAME} can't do that here.`)
  }
}
function taskOf(t: Obj): Item {
  const due = word(t['due_date'])
  return { id: `k:${Number(t['id'])}`, title: word(t['title']) ?? 'A task', ...some({ date: due && !due.startsWith('0001') ? due.slice(0, 16).replace('T', ' ') : undefined, text: word(t['description']?.toString().replace(/<[^>]*>/g, ' '), MANY)?.slice(0, 500) }) }
}
