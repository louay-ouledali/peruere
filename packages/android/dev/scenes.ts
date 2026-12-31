/** Scenes for looking at the screens: four assistants, what is in a folder, what stands beside a chat, and connected services. Everything is made up. */
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ScheduleInput } from '@app/shared'
import type { Service } from '../../core/src/service.ts'

const PICTURE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGO4IyICRAwQCgAhvgPx7a7GywAAAABJRU5ErkJggg==', 'base64')
const rested = async (service: Service, id: string): Promise<void> => { while (service.chat.working(id)) await new Promise((r) => setTimeout(r, 20)) }
const git = (at: string, ...args: string[]): void => { execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.org', '-c', 'commit.gpgsign=false', ...args], { cwd: at, stdio: 'ignore', windowsHide: true }) }

/** One woken by a page and quiet, one by a command whose script was changed since and is off, one with a cloud model that has reached its lid. */
export async function assistants(service: Service): Promise<void> {
  const h = service.handlers, day = new Date().toISOString().slice(0, 10)
  await Promise.resolve(h['connections.add']({ kind: 'deepseek', key: 'test-key-1234567890' })).catch(() => {})
  const plain = (more: Partial<ScheduleInput> & Pick<ScheduleInput, 'title' | 'task'>): ScheduleInput => ({ when: { kind: 'days', every: 1, start: day, times: ['23:59'] }, kind: 'chat', folder: null, modelId: 'm1', effort: 'low', permission: 'ask-risky', web: true, into: 'new', missed: 'skip', ...more })
  await h['schedules.add'](plain({ title: 'Watch the tea prices', task: 'Say what became cheaper.', quietly: true, begins: { kind: 'page', url: 'https://prices.example/tea', every: 60 } }))

  const folder = mkdtempSync(join(tmpdir(), 'app-scene-check-')), begins = { kind: 'check' as const, command: 'node new-orders.js', folder, every: 15 }
  writeFileSync(join(folder, 'new-orders.js'), 'console.log(1)\n')
  const check = await h['schedules.add'](plain({ title: 'New orders', task: 'Sum up the new orders.', begins }))
  writeFileSync(join(folder, 'new-orders.js'), 'console.log(2)\n')
  await h['schedules.change']({ id: check.id, begins })

  // Woken by something new in a service, and by a page as well. It has run once, so its list of runs has a line.
  await h['services.key']({ service: 'vikunja', key: 'made-up-token-1234', address: 'https://tasks.example' })
  const two = await h['schedules.add'](plain({ title: 'New tasks and the shop page', task: 'Say what is new and what to do first.', begins: { kind: 'service', service: 'vikunja', what: 'new-task', every: 15 }, also: [{ kind: 'page', url: 'https://prices.example/shop', every: 60 }] }))
  await h['schedules.run']({ id: two.id })

  const lid = await h['schedules.add'](plain({ title: 'Answer the reviews', task: 'Write answers to the new reviews.', modelId: '@deepseek/deepseek-v4-pro', most: { runs: 1, cost: 0.5 } }))
  await h['schedules.run']({ id: lid.id })
  // A lid stops only a planned time, which would take until tonight. So that one line is put into the list by hand.
  const list = h['schedules.list']
  h['schedules.list'] = async () => (await list()).map((s) => (s.id === lid.id ? { ...s, runs: [{ at: new Date().toISOString(), planned: new Date().toISOString(), state: 'missed' as const, why: 'It has run 1 time today, which is the most you set. It goes on tomorrow.' }, ...s.runs] } : s))
}

/** A folder with two repositories, six changed files, a terminal and a server that runs. */
export async function here(service: Service): Promise<{ id: string }> {
  const folder = mkdtempSync(join(tmpdir(), 'app-scene-here-'))
  for (const [name, files] of [['shop', ['index.html', 'prices.csv', 'old.css']], ['shop-app', ['main.ts', 'README.md', 'basket.ts']]] as const) {
    const at = join(folder, name); mkdirSync(at)
    for (const f of files.slice(0, 2)) writeFileSync(join(at, f), 'one\n')
    git(at, 'init', '-q', '-b', name === 'shop' ? 'main' : 'opening-hours'); git(at, 'add', '-A'); git(at, 'commit', '-q', '-m', 'Begin')
    for (const f of files) writeFileSync(join(at, f), 'two\n')
  }
  const { id } = await service.handlers['sessions.create']({ kind: 'work', folder })
  service.sessions.update(id, { title: 'The shop and its app' })
  await service.handlers['terminals.open']({ folder: join(folder, 'shop'), columns: 80, rows: 24 })
  const list = service.runs.list.bind(service.runs)
  service.runs.list = (sessionId) => [...list(sessionId), ...(sessionId === id ? [{ id: 'server', sessionId: id, command: 'npm run dev', folder: 'shop', kind: 'stays', state: 'running', text: 'Local: http://localhost:5173/' } as never] : [])]
  return { id }
}

/** A chat in a folder with two pictures and a file. `pins` puts them beside it, with a note. */
export async function besideChat(service: Service): Promise<{ id: string }> {
  const folder = mkdtempSync(join(tmpdir(), 'app-scene-side-'))
  writeFileSync(join(folder, 'front.png'), PICTURE); writeFileSync(join(folder, 'counter.png'), PICTURE); writeFileSync(join(folder, 'prices.txt'), 'Green tea 3.10\nBlack tea 2.80\n')
  const { id } = await service.handlers['sessions.create']({ kind: 'work', folder })
  service.sessions.update(id, { title: 'Pictures of the shop' })
  return { id }
}
/** Only when the chat is open: a window says by itself what stands beside it, and what is put there before that is lost. */
export async function pins(service: Service, id: string): Promise<void> {
  if (!service.beside.open(id)) await service.handlers['side.tell']({ sessionId: id, parts: [] })
  const all = [{ name: 'The front', file: 'front.png' }, { name: 'The counter', file: 'counter.png' }, { name: 'Prices', file: 'prices.txt' }, { name: 'For Friday', text: 'Order the green tea.\nAsk about the new sign.' }]
  await service.say(id, `Put them beside. do ${JSON.stringify([all.map((x) => ['pin_beside', x]), 'They stand beside the chat.'])}`, 'window'); await rested(service, id)
}

/** The fields of the services come with the list. Some are connected, so both looks can be seen, and two of them in one chat that searched all of them. */
export async function connectors(service: Service): Promise<{ id: string }> {
  const h = service.handlers
  await h['services.key']({ service: 'zotero', key: 'made-up-key-1234' })
  await h['services.key']({ service: 'ntfy', key: 'made-up-topic-1234' })
  await h['services.key']({ service: 'vikunja', key: 'made-up-token-1234', address: 'https://tasks.example' })
  await h['services.key']({ service: 'paperless', key: 'made-up-token-1234', address: 'https://papers.example' })
  const { id } = await h['sessions.create']({ kind: 'chat' })
  await h['sessions.update']({ id, title: 'Where the tea bill is', services: ['vikunja', 'paperless'] })
  await service.say(id, `Where is the tea bill? do ${JSON.stringify([[['find_everywhere', { words: 'tea' }]], 'It is in Paperless, and there is a task to pay it.'])}`, 'window'); await rested(service, id)
  return { id }
}
/** What the made-up services answer here. Nobody outside is asked. */
export const answered = async (url: string): Promise<{ status: number; text: string; retryAfter: null }> => {
  const { pathname: p } = new URL(url), day = '2026-12-01'
  const body = p.startsWith('/keys/') ? { userID: 42 } : p === '/v1/health' ? { healthy: true }
    : p === '/api/v1/tasks' ? [{ id: 7, title: 'Pay the tea bill', description: '' }]
      : p === '/api/documents/' ? { count: 1, results: [{ id: 3, title: 'Tea bill, December', content: 'Green tea, 2 kg. To pay until the 15th.', created: day }] } : []
  return { status: 200, retryAfter: null, text: JSON.stringify(body) }
}
