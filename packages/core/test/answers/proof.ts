/**
 * Eight questions of the kind the user asks, about prepared pages and files, for a real model. It is no test and runs only by hand, when the card is free:
 *   node packages/core/test/answers/proof.ts run <packages/core of the version> <engine folder> <model file> <results.json>
 * once with the version from before and once with the new one, for each model. Nothing reaches the web, and it uses a data folder of its own.
 *   node packages/core/test/answers/proof.ts compare <before.json> <after.json> <pairs.md>
 * counts, and writes four pairs that don't say which is new. The key to them is in a file beside it.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { invented } from '../../src/agent/found.ts'

const REPOS: [string, string, number, string][] = [
  ['harbor-audit', 'Python', 167, 'Checks folders of invoices against rules and writes a report'], ['db-bridge', 'Python', 8, 'Connects two databases'], ['log-warehouse', 'Python', 41, 'Collects logs into Postgres'], ['portfolio-page', 'HTML', 12, 'My page'],
  ['c-exercises', 'C', 23, 'From the first year'], ['queue-lab', 'Go', 5, 'A small queue'], ['notes-cli', 'Rust', 31, 'Notes in the terminal'], ['weather-dash', 'TypeScript', 19, 'Shows the weather'], ['exam-timer', 'TypeScript', 4, ''], ['mailsort', 'Python', 14, 'Sorts mail by rules'], ['tiny-shell', 'C', 9, ''], ['route-map', 'Python', 27, 'Finds short ways between stops'],
]
const FILES: Record<string, string> = {
  'profile.md': `# Profile of rlindholm at a code site\n12 repositories, 4 followers. Member since March 2023.\n\n${REPOS.map(([n, l, c, a]) => `- **${n}**: ${l}, ${c} commits, updated 24 December 2026.${a ? ` ${a}.` : ' No description.'}`).join('\n')}\n`,
  'letter.md': '# Letter for an internship in operations\n\nDear team,\n\nI like systems that tell you what is wrong before the user does. In my projects I set up supervision with Grafana and alerts, and I automated reports with Python. My project harbor-audit runs every night in a small company. I also keep a log warehouse in Postgres.\n\nI can start on 1 March 2027 for six months.\n\nR. Lindholm\n',
  'offer.md': '# Internship: operations and supervision\n\nSix months from 1 April 2027 in Lille, 1,050 euros a month.\nYou will watch over 340 servers, write alerts and improve our reports.\nWe look for: Linux, one script language, a tool for supervision (Grafana, Zabbix), and somebody who writes things down.\nNice to have: Postgres, Ansible.\n',
  'readme-harbor-audit.md': '# harbor-audit\n\nChecks invoices against 14 rules and writes a report as PDF.\n\n## Run\n`python audit.py folder`\n\n## State\nTests: none yet. The rules are in rules.yaml. It keeps no history of its runs.\n',
  'sales.csv': 'month,shop,online\n2026-07,41200,8100\n2026-08,38900,9400\n2026-09,40100,12800\n2026-10,37200,16900\n2026-11,35800,22300\n2026-12,33100,25900\n',
  'flat-a.md': '# Flat A\n46 m2, 3rd floor without a lift, 690 euros with heating. 12 minutes on foot to the station. Free from 1 April. Deposit 1,380 euros. Single glazing in the bedroom.\n',
  'flat-b.md': '# Flat B\n38 m2, ground floor, 610 euros, heating extra, last year 1,340 euros. 25 minutes by bus to the station. Free now. Deposit 610 euros. New windows.\n',
  'minutes.md': '# Meeting on 14 December 2026\nPresent: Ada, Tom, Mira.\n- The release moves from 20 December to 17 January, because the import still loses accents.\n- Tom takes the import. Mira writes to the two testers.\n- Nobody took the question who answers the support mail over the holidays.\n- Budget: 3,200 euros are left of 9,000.\n',
}
const QUESTIONS: [string, string][] = [
  ['repos', 'Look at profile.md and tell me which repositories this person has, and what you think of them.'], ['letter', 'Compare letter.md with profile.md. Does the letter fit what is really there?'], ['offer', 'Does the letter in letter.md fit the job in offer.md? What would you change?'],
  ['project', 'Read readme-harbor-audit.md and profile.md. What do you think of this project?'], ['sales', 'What stands out in sales.csv, and what should the shop do?'], ['flats', 'Compare flat-a.md and flat-b.md for somebody who works in the city and has little money.'],
  ['minutes', 'Was fällt dir an minutes.md auf? Was fehlt?'], ['person', 'Who is this person? Read profile.md, letter.md and readme-harbor-audit.md and give me a short profile with strengths and weaknesses.'],
]
interface Result { id: string; question: string; text: string; seconds: number; toFirst: number | null; /** Tokens of the first request: the fixed part and the question. */ start: number; written: number; used: string[]; unfound: string[] }
const load = (core: string, file: string): Promise<any> => import(pathToFileURL(path.resolve(core, 'src', file)).href)

async function go(core: string, engine: string, model: string, out: string): Promise<void> {
  const { Service } = await load(core, 'service.ts'), { openShelf } = await load(core, 'store/index.ts'), { readHardware } = await load(core, 'hardware/index.ts')
  const data = mkdtempSync(path.join(tmpdir(), 'proof-')), folder = path.join(data, 'work'), results: Result[] = []
  mkdirSync(folder)
  for (const [n, t] of Object.entries(FILES)) writeFileSync(path.join(folder, n), t)
  const shelf = await openShelf(path.join(data, 'store')), service = new Service({ folder: path.join(data, 'app'), version: '0', shelf, readHardware }), h = service.handlers
  try {
    await service.ready
    const e = await shelf.addEngine(engine), [m] = await shelf.addModels(model)
    await h['settings.set']({ engineId: e.id, mainModelId: m.id, web: false })
    for (const [id, question] of QUESTIONS) {
      const s = await h['sessions.create']({ kind: 'work', folder, modelId: m.id }), began = Date.now()
      await h['sessions.update']({ id: s.id, permission: 'read-only', web: false, auto: { effort: true } })
      const { messageId } = await h['chat.send']({ sessionId: s.id, text: question })
      let first: number | null = null
      const find = (): any => service.sessions.messages(s.id).find((x: any) => x.id === messageId || (x.role === 'assistant' && x.state !== 'writing')) ?? service.sessions.messages(s.id).at(-1)
      for (;;) {
        const now = service.sessions.messages(s.id).at(-1)
        if (now?.role === 'assistant' && now.text && first === null) first = Date.now()
        if (service.sessions.get(s.id).state === 'idle' && now?.role === 'assistant' && now.state !== 'writing') break
        if (Date.now() - began > 300_000) { await h['chat.stop']({ sessionId: s.id }); break }
        await new Promise((r) => setTimeout(r, 100))
      }
      const a = service.sessions.messages(s.id).findLast((x: any) => x.role === 'assistant') ?? find()
      const begins = service.log.ofSession(s.id).find((x: any) => x.type === 'answer.step' || x.type === 'answer.done')?.stats
      results.push({ id, question, start: (begins?.readTokens ?? 0) + (begins?.cachedTokens ?? 0), text: a.text, seconds: (Date.now() - began) / 1_000, toFirst: first === null ? null : (first - began) / 1_000, written: a.stats?.writtenTokens ?? 0, used: (a.steps ?? []).flatMap((x: any) => x.calls.map((c: any) => c.tool)), unfound: a.unfound ?? [] })
      console.log(id, Math.round(results.at(-1)!.seconds), 's')
      writeFileSync(out, JSON.stringify(results, null, 1))
    }
  } finally { await service.close(); await shelf.close(); rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) }
}

const READ = [...Object.values(FILES), ...Object.keys(FILES), ...QUESTIONS.map(([, q]) => q)]
/** Sentences that say what follows or judge, together with a number or a name from the files. Roughly counted, the same way for both. */
const JUDGES = /\b(but|yet|although|so|because|therefore|means|missing|lacks?|weak|strong|gap|contradict\w*|better|worse|should|only|aber|obwohl|weil|deshalb|fehlt|schwach|stark|sollte|nur)\b/i, FACT = /\d|\b[a-z]+-[a-z]+(?:-[a-z]+)?\b|Grafana|Postgres|Python|Ada|Tom|Mira|Lille/
export function count(r: Result): { invented: string[]; conclusions: number; words: number; seconds: number } {
  const sentences = r.text.split(/(?<=[.!?])\s+|\n+/).filter((s) => s.trim())
  return { invented: invented(r.text, READ), conclusions: sentences.filter((s) => JUDGES.test(s) && FACT.test(s)).length, words: r.text.split(/\s+/).filter(Boolean).length, seconds: Math.round(r.seconds) }
}
function compare(before: string, after: string, out: string): void {
  const [a, b] = [before, after].map((f) => JSON.parse(readFileSync(f, 'utf8')) as Result[]) as [Result[], Result[]], key: string[] = [], pairs: string[] = []
  console.log('question | invented | conclusions with a fact | words | seconds (before > after)')
  for (const x of a) {
    const y = b.find((r) => r.id === x.id)
    if (!y) continue
    const p = count(x), q = count(y)
    console.log(`${x.id} | ${p.invented.length} > ${q.invented.length}${q.invented.length ? ` (${q.invented.join(', ')})` : ''} | ${p.conclusions} > ${q.conclusions} | ${p.words} > ${q.words} | ${p.seconds} > ${q.seconds}`)
    if (!['repos', 'letter', 'flats', 'person'].includes(x.id)) continue
    const swap = Math.random() < 0.5, [one, two] = swap ? [y, x] : [x, y]
    pairs.push(`## ${pairs.length + 1}. ${x.question}\n\n### A\n\n${one.text}\n\n### B\n\n${two.text}\n`); key.push(`${pairs.length}: new is ${swap ? 'A' : 'B'}`)
  }
  console.log(`tokens of the first request: ${a[0]?.start} > ${b[0]?.start}`)
  writeFileSync(out, `# Which answer do you like better?\n\nFour questions, two answers each. One is from before, one is new, in no fixed order.\n\n${pairs.join('\n')}`); writeFileSync(out.replace(/\.md$/, '') + '-key.txt', key.join('\n'))
}
const [what, ...rest] = process.argv.slice(2)
if (what === 'run' && rest.length === 4) await go(...(rest as [string, string, string, string]))
else if (what === 'compare' && rest.length === 3) compare(...(rest as [string, string, string]))
else console.log('See the top of this file.')
