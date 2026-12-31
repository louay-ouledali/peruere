/**
 * Puts made-up chats into a copy that was built from the source, so it isn't empty when somebody looks at it. `node packages/android/dev/samples.ts <data folder>`
 * No model runs and nothing is downloaded: every word stands here. It refuses a folder that holds anything already, so it can never touch the chats of a person.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import type { AnswerStats, EventBody } from '@app/shared'
import { Engine } from '../../core/src/engine/engine.ts'
import { Service } from '../../core/src/service.ts'
import { openTerminals } from '../../core/src/terminal/index.ts'
import { openUndo } from '../../core/src/undo/index.ts'
import { LAPTOP } from '../../core/test/tuning/samples.ts'

const folder = process.argv[2] ?? ''
if (!isAbsolute(folder)) { console.error('Name the whole path of the data folder.'); process.exit(2) }
if (existsSync(folder) && readdirSync(folder).length) { console.error(`${folder} holds something already, so nothing was written.`); process.exit(2) }
mkdirSync(folder, { recursive: true })
const no = async (): Promise<never> => { throw new Error('Nothing runs here.') }
const service = new Service({
  folder, undo: await openUndo(join(folder, 'undo')), version: '0', terminals: openTerminals(), readHardware: async () => LAPTOP, engine: new Engine(folder), tries: { every: 0 },
  shelf: { catalog: () => [], models: () => [], addModels: async () => [], removeModel: async () => {}, engineBuilds: () => [], bestEngine: () => null, engines: () => [], addEngine: no, downloads: () => [], download: no, pause: () => {}, resume: () => {}, cancel: () => {}, onDownload: () => {}, close: async () => {} },
})
const stats: AnswerStats = { readTokens: 900, cachedTokens: 0, writtenTokens: 300, readPerSecond: 900, writePerSecond: 60, seconds: 6 }
let n = 0
/** No such model is there. The window has to live with that, as with one that was removed. */
const MODEL = 'made-up-model'
const chat = async (title: string, said: [asked: string, answer: string][], more: { folder?: string; before?: EventBody[] } = {}): Promise<string> => {
  const { id } = service.sessions.create({ kind: more.folder ? 'work' : 'chat', modelId: MODEL, ...(more.folder ? { folder: more.folder } : {}) })
  for (const [i, [text, answer]] of said.entries()) {
    const messageId = `sample-answer-${++n}`
    service.log.append(id, { type: 'message.user', messageId: `sample-question-${n}`, text, from: 'window' }); service.log.append(id, { type: 'answer.started', messageId, modelId: MODEL, effort: 'low' })
    if (i === said.length - 1) for (const e of more.before ?? []) service.log.append(id, { ...e, ...('messageId' in e ? { messageId } : {}) } as EventBody)
    service.log.append(id, { type: 'answer.done', messageId, text: answer, thinking: '', stats })
  }
  service.sessions.update(id, { title }); return id
}
try {
  await service.ready
  await service.handlers['settings.set']({ level: 'between' })
  await chat('Letter to the landlord', [['Write to my landlord that the heating in the bedroom stays cold.', 'Dear Ms Weber,\n\nthe radiator in the bedroom has stayed cold since Monday, although it is turned up fully. The other rooms are warm.\n\nCould you send somebody this week? I am at home from 4 pm on every day.\n\nKind regards']])
  await chat('Quadratic equations', [['How do I solve a quadratic equation?', 'Bring everything to one side, then use the formula:\n\n$$x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$$\n\nWhat stands under the root says how many answers there are.\n\n| Under the root | Answers |\n|---|---|\n| more than 0 | two |\n| 0 | one |\n| less than 0 | none |']])
  await chat('How an order goes through', [['Draw how an order goes through a small shop.', '```mermaid\nflowchart TD\n  A[Order comes in] --> B{In stock?}\n  B -->|yes| C[Take the payment]\n  B -->|no| D[Offer another date]\n  D --> C\n  C --> E[Send the parcel]\n```\n\nThe only choice is whether it is in stock. Everything else follows from it.']])
  const trip = await chat('A weekend in Strasbourg', [
    ['Plan two days in Strasbourg for two people. We come by train and don’t want to spend much.', 'Two easy days, everything **on foot** from the station.\n\n## Saturday\n1. Petite France in the morning, before the groups arrive.\n2. Lunch at the market hall.\n3. The cathedral in the late afternoon.\n\n## Sunday\nThe Neustadt with its wide streets, then the Orangerie park.'],
    ['What should we pack?', '- Shoes for cobbles\n- A light rain jacket\n- An empty bottle, there are fountains in the old town'],
  ])
  service.sessions.mark(trip, { pinned: true, labels: ['travel'] })
  const shop = join(folder, 'sample project', 'shop'), git = (...args: string[]): void => { execFileSync('git', ['-c', 'user.name=Sample', '-c', 'user.email=sample@example.org', '-c', 'commit.gpgsign=false', ...args], { cwd: shop, stdio: 'ignore', windowsHide: true }) }
  mkdirSync(join(shop, 'src'), { recursive: true })
  writeFileSync(join(shop, 'README.md'), '# Shop\n\nA small shop.\n'); writeFileSync(join(shop, 'package.json'), '{\n  "name": "shop",\n  "scripts": { "test": "node --test" }\n}\n')
  writeFileSync(join(shop, 'src', 'prices.js'), 'export const prices = [4, 2, 9]\n\nexport function sorted(list) {\n  return list.sort()\n}\n')
  git('init', '-q', '-b', 'main'); git('add', '-A'); git('commit', '-q', '-m', 'A small shop'); git('branch', 'opening-hours')
  writeFileSync(join(shop, 'src', 'prices.js'), 'export const prices = [4, 2, 9]\n\n/** Cheapest first. The list itself stays as it is. */\nexport function sorted(list) {\n  return [...list].sort((a, b) => a - b)\n}\n')
  writeFileSync(join(shop, 'src', 'hours.html'), '<!doctype html>\n<title>Opening hours</title>\n<h1>Opening hours</h1>\n<p>Monday to Friday, 8 to 18</p>\n')
  await chat('Prices and opening hours', [['Sort the prices correctly, add a page with the opening hours, and put it into the menu.', 'The prices are sorted by their value now, and the original list stays untouched. The page with the opening hours is there.\n\nThe menu is still missing: the project has none yet. Shall I make one?']], {
    folder: shop,
    before: [{ type: 'work.changed', messageId: '', by: 'model', tasks: [{ id: '1', title: 'Sort the prices by value', state: 'done', seconds: 14 }, { id: '2', title: 'Add the page with the hours', state: 'done', seconds: 39 }, { id: '3', title: 'Put it into the menu', state: 'open' }] }],
  })
  console.log(`${service.sessions.list().length} sample chats are in ${folder}`)
} finally { await service.close() }
process.exit()
