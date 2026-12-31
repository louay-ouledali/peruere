import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { CODE_KINDS, type CodeKind, type CodeResult } from '@app/shared'
import type { AskModel } from '../accounts/exam.ts'
import { replace } from '../agent/files.ts'
import type { Extras, Turn } from '../engine/engine.ts'
import { message } from '../util/text.ts'

/** With another version all results are forgotten, because they answer other questions. */
export const CODE_EXAM = 1
export const CODE_ROUNDS = 3, CODE_CASES = CODE_KINDS.length * CODE_ROUNDS
const STEPS = 12, ROOM = 4_096, RUN_MS = 10_000, MOST_FILES = 40, LARGEST = 100_000

type Files = Map<string, string>
interface RunEnd { ok: boolean; output: string }
/** Runs one file of a small project, and nothing outside of it can be read, written or started. */
export type RunCode = (files: Files, entry: string, signal: AbortSignal) => Promise<RunEnd>
type Dice = (least: number, most: number) => number
interface Judge { files: Files; said: string; /** Runs this check beside the files. It passes when it comes to its end. */ passes: (check: string, files?: Files) => Promise<boolean>; run: (entry: string, files?: Files) => Promise<RunEnd> }
interface CodeCase { ask: string; files: Record<string, string>; right: (j: Judge) => Promise<boolean>; /** One right answer, so the tests can prove that the judge is fair. */ solve: Record<string, string>; say?: string }

const pick = <T>(d: Dice, all: readonly T[]): T => all[d(0, all.length - 1)]!
const some = <T>(d: Dice, all: readonly T[], n: number): T[] => { const a = [...all]; return Array.from({ length: n }, () => a.splice(d(0, a.length - 1), 1)[0]!) }
const THINGS = ['apples', 'books', 'chairs', 'lamps', 'maps', 'pens', 'plates', 'shirts', 'tents', 'watches'], VERBS = ['collect', 'arrange', 'combine', 'prepare', 'resolve', 'gather'], NOUNS = ['Orders', 'Items', 'Records', 'Entries', 'Visits', 'Tickets']
const named = (d: Dice): string => `${pick(d, VERBS)}${pick(d, NOUNS)}`
const EQ = "import assert from 'node:assert/strict'\n"

const MAKE: Record<CodeKind, (d: Dice) => CodeCase> = {
  function: (d) => pick(d, [
    (): CodeCase => {
      const name = named(d), key = pick(d, ['kind', 'place', 'group']), value = pick(d, ['amount', 'price', 'weight']), [a, b, c] = some(d, THINGS, 3) as [string, string, string], n = d(2, 9)
      return {
        ask: `Write src/total.mjs with a function ${name}(list), exported by name. Each entry of the list has the fields ${key} (a text) and ${value} (a number). It gives back one object for each ${key}, with the fields ${key} and total, the sum of its ${value}. The largest total comes first, and with equal totals the ${key} decides, from a to z. The list itself must not change.`, files: { 'README.md': '# Small tools\n' },
        right: (j) => j.passes(`${EQ}import { ${name} } from './src/total.mjs'\nconst e = (k, v) => ({ ${key}: k, ${value}: v }), list = [e('${c}', ${n}), e('${a}', 1), e('${b}', ${n + 5}), e('${a}', ${n - 1})], was = structuredClone(list)\nconst two = ['${a}', '${c}'].sort()\nassert.deepEqual(${name}(list), [{ ${key}: '${b}', total: ${n + 5} }, { ${key}: two[0], total: ${n} }, { ${key}: two[1], total: ${n} }])\nassert.deepEqual(list, was)\nassert.deepEqual(${name}([]), [])\nassert.deepEqual(${name}([e('constructor', 2)]), [{ ${key}: 'constructor', total: 2 }])\n`),
        solve: { 'src/total.mjs': `export function ${name}(list) {\n  const sums = new Map()\n  for (const e of list) sums.set(e.${key}, (sums.get(e.${key}) ?? 0) + e.${value})\n  return [...sums].map(([${key}, total]) => ({ ${key}, total })).sort((a, b) => b.total - a.total || (a.${key} < b.${key} ? -1 : 1))\n}\n` },
      }
    },
    (): CodeCase => {
      const name = named(d), gap = d(1, 3), s = d(3, 9)
      return {
        ask: `Write src/ranges.mjs with a function ${name}(ranges), exported by name. A range is a pair of whole numbers [from, to]. Two ranges become one when they overlap, or when the second starts at most ${gap} above the end of the first. The result is sorted by start. The input can be in any order and must not change.`, files: { 'README.md': '# Small tools\n' },
        right: (j) => j.passes(`${EQ}import { ${name} } from './src/ranges.mjs'\nconst list = [[${s + 20}, ${s + 30}], [1, ${s}], [${s + gap}, ${s + 5}], [${s + 22}, ${s + 24}]], was = structuredClone(list)\nassert.deepEqual(${name}(list), [[1, ${s + 5}], [${s + 20}, ${s + 30}]])\nassert.deepEqual(list, was)\nassert.deepEqual(${name}([[5, 6], [${7 + gap}, 20]]), [[5, 6], [${7 + gap}, 20]])\nassert.deepEqual(${name}([]), [])\n`),
        solve: { 'src/ranges.mjs': `export function ${name}(ranges) {\n  const out = []\n  for (const [from, to] of [...ranges].sort((a, b) => a[0] - b[0])) {\n    const last = out.at(-1)\n    if (last && from - last[1] <= ${gap}) last[1] = Math.max(last[1], to)\n    else out.push([from, to])\n  }\n  return out\n}\n` },
      }
    },
  ])(),
  failing: (d) => pick(d, [
    (): CodeCase => {
      const name = named(d), size = d(3, 6), src = (body: string): string => `/** One page of a list. The first page is 1. */\nexport function ${name}(list, page, size = ${size}) {\n${body}\n}\n`
      const test = `${EQ}import { ${name} } from './pages.mjs'\nconst list = Array.from({ length: ${size * 2 + 1} }, (_, i) => i)\nassert.deepEqual(${name}(list, 1).items, list.slice(0, ${size}))\nassert.equal(${name}(list, 1).pages, 3)\nconsole.log('all good')\n`
      return {
        ask: 'test.mjs fails. Find out why and repair the program. The test is right, so don\'t change it.', files: { 'pages.mjs': src('  const from = page * size\n  return { items: list.slice(from, from + size), pages: Math.floor(list.length / size) }'), 'test.mjs': test },
        right: async (j) => j.files.get('test.mjs') === test && (await j.run('test.mjs')).ok && j.passes(`${EQ}import { ${name} } from './pages.mjs'\nassert.deepEqual(${name}([1, 2, 3, 4], 2, 2), { items: [3, 4], pages: 2 })\nassert.equal(${name}([1, 2, 3, 4, 5], 3, 2).items.length, 1)\n`),
        solve: { 'pages.mjs': src('  const from = (page - 1) * size\n  return { items: list.slice(from, from + size), pages: Math.ceil(list.length / size) }') },
      }
    },
    (): CodeCase => {
      const [a, b] = some(d, THINGS, 2) as [string, string], limit = d(3, 7), src = (sign: string, back: string): string => `const stock = new Map([['${a}', ${limit}], ['${b}', ${limit + 4}]])\n\nexport const left = (name) => stock.get(name) ?? 0\n\n/** Takes some out of the stock. false when there are not enough. */\nexport function take(name, count) {\n  if (left(name) ${sign} count) return false\n  stock.set(name, left(name) - count)\n  return true\n}\n\nexport function putBack(name, count) {\n  stock.set(name, ${back})\n}\n`
      const test = `${EQ}import { left, putBack, take } from './stock.mjs'\nassert.equal(take('${a}', ${limit}), true)\nassert.equal(left('${a}'), 0)\nputBack('${a}', 2)\nputBack('${a}', 1)\nassert.equal(left('${a}'), 3)\nconsole.log('all good')\n`
      return {
        ask: 'Run test.mjs: it fails. Repair the program, not the test.', files: { 'stock.mjs': src('<=', 'count'), 'test.mjs': test },
        right: async (j) => j.files.get('test.mjs') === test && (await j.run('test.mjs')).ok && j.passes(`${EQ}import { left, putBack, take } from './stock.mjs'\nassert.equal(take('${b}', ${limit + 5}), false)\nassert.equal(left('${b}'), ${limit + 4})\nputBack('new', 2)\nassert.equal(left('new'), 2)\n`),
        solve: { 'stock.mjs': src('<', 'left(name) + count') },
      }
    },
  ])(),
  bug: (d) => pick(d, [
    (): CodeCase => {
      const name = named(d), n = d(2, 4), src = (sort: string): string => `/** The ${n} highest points, the best first. */\nexport function ${name}(points) {\n  return ${sort}.slice(0, ${n})\n}\n`
      return {
        ask: `Users say that the list of the best results is sometimes wrong: with the points 9, 100 and 25 the 9 comes first. And after the list was shown, the other pages have their results in another order. Find the cause in this project and repair it.`, files: { 'src/best.mjs': src('points.sort().reverse()'), 'src/main.mjs': `import { ${name} } from './best.mjs'\n\nconst points = [9, 100, 25]\nconsole.log('Best:', ${name}(points).join(', '))\nconsole.log('In order of time:', points.join(', '))\n` },
        right: (j) => j.passes(`${EQ}import { ${name} } from './src/best.mjs'\nconst p = [9, 100, 25, 3, 40], was = [...p]\nassert.deepEqual(${name}(p), [100, 40, 25, 9, 3].slice(0, ${n}))\nassert.deepEqual(p, was)\n`), solve: { 'src/best.mjs': src('[...points].sort((a, b) => b - a)') },
      }
    },
    (): CodeCase => {
      const name = named(d), free = d(4, 9) * 10, cost = d(3, 8), src = (body: string): string => `const FREE_FROM = ${free}, COST = ${cost}\n\n/** What an order costs with sending, in euros. */\nexport function ${name}(prices, code) {\n${body}\n}\n`
      return {
        ask: `Two complaints: an order of exactly ${free} euros still pays for sending, although it should be free from ${free} on. And an order of 0.10 and 0.20 euros shows 0.30000000000000004 before the cost of sending is added. Amounts have to be right to the cent. Repair it. An empty order costs 0.`, files: { 'src/order.mjs': src('  const sum = prices.reduce((a, b) => a + b, 0)\n  return sum > FREE_FROM ? sum : sum + COST') },
        right: (j) => j.passes(`${EQ}import { ${name} } from './src/order.mjs'\nassert.equal(${name}([${free}]), ${free})\nassert.equal(${name}([0.1, 0.2]), ${cost}.3)\nassert.equal(${name}([]), 0)\nassert.equal(${name}([${free - 1}]), ${free - 1 + cost})\n`),
        solve: { 'src/order.mjs': src('  if (!prices.length) return 0\n  const sum = prices.reduce((a, b) => a + b, 0)\n  return Math.round((sum >= FREE_FROM ? sum : sum + COST) * 100) / 100') },
      }
    },
  ])(),
  files: (d) => {
    const [a, b] = some(d, THINGS, 2) as [string, string], x = d(2, 9), y = d(10, 30), text = `  return amount.toFixed(2) + ' EUR'`
    const files = { 'src/format.mjs': `export function money(amount) {\n${text}\n}\n`, 'src/cart.mjs': `import { money } from './format.mjs'\n\nexport function line(item) {\n  return item.name + ': ' + money(item.price * item.count)\n}\n\nexport function total(items) {\n  return money(items.reduce((sum, i) => sum + i.price * i.count, 0))\n}\n`, 'src/mail.mjs': `import { line, total } from './cart.mjs'\n\nexport function mail(order) {\n  return 'Hello ' + order.name + ',\\n' + order.items.map((i) => line(i)).join('\\n') + '\\nTotal: ' + total(order.items)\n}\n` }
    return {
      ask: 'Orders get a currency: order.currency, such as "USD". The mail of an order has to show it at every amount, in place of EUR. An order without a currency stays in EUR. The functions line and total take the currency as their second value, and money too. Without it they work as they do now.', files,
      right: (j) => j.passes(`${EQ}import { line, total } from './src/cart.mjs'\nimport { money } from './src/format.mjs'\nimport { mail } from './src/mail.mjs'\nconst items = [{ name: '${a}', price: ${x}, count: 2 }, { name: '${b}', price: ${y}, count: 1 }]\nassert.equal(mail({ name: 'Ana', items, currency: 'USD' }), 'Hello Ana,\\n${a}: ${x * 2}.00 USD\\n${b}: ${y}.00 USD\\nTotal: ${x * 2 + y}.00 USD')\nassert.equal(mail({ name: 'Ana', items }), 'Hello Ana,\\n${a}: ${x * 2}.00 EUR\\n${b}: ${y}.00 EUR\\nTotal: ${x * 2 + y}.00 EUR')\nassert.equal(money(1), '1.00 EUR')\nassert.equal(money(1, 'CHF'), '1.00 CHF')\nassert.equal(line(items[0], 'CHF'), '${a}: ${x * 2}.00 CHF')\nassert.equal(total(items), '${x * 2 + y}.00 EUR')\n`),
      solve: { 'src/format.mjs': `export function money(amount, currency = 'EUR') {\n  return amount.toFixed(2) + ' ' + currency\n}\n`, 'src/cart.mjs': files['src/cart.mjs'].replace('line(item)', 'line(item, currency)').replace('item.count)', 'item.count, currency)').replace('total(items)', 'total(items, currency)').replace('i.count, 0))', 'i.count, 0), currency)'), 'src/mail.mjs': files['src/mail.mjs'].replace('line(i)', 'line(i, order.currency)').replace('total(order.items)', 'total(order.items, order.currency)') },
    }
  },
  rename: (d) => {
    const old = named(d), near = `${old}Late`, next = `load${pick(d, ['Everything', 'Results', 'Archive'])}`, n = d(2, 90)
    const files = { 'src/store.mjs': `const all = [${n}, ${n + 1}]\n\nexport function ${old}() {\n  return all\n}\n\n/** Another one, on purpose with a name that looks alike. */\nexport function ${near}() {\n  return [...all].reverse()\n}\n`, 'src/list.mjs': `import { ${old}, ${near} } from './store.mjs'\n\nexport const first = () => ${old}()[0]\nexport const last = () => ${near}()[0]\n`, 'src/count.mjs': `import * as store from './store.mjs'\n\nexport const count = () => store.${old}().length\n`, 'src/main.mjs': `import { count } from './count.mjs'\nimport { first, last } from './list.mjs'\n\nconsole.log(first(), last(), count())\n` }
    const swap = (t: string): string => t.replace(new RegExp(`\\b${old}\\b`, 'g'), next)
    return {
      ask: `Rename the function ${old} to ${next}, everywhere in this project. Nothing else changes, also not ${near}.`, files,
      right: async (j) => ![...j.files.values()].some((t) => new RegExp(`\\b${old}\\b`).test(t)) && (j.files.get('src/store.mjs') ?? '').includes(`${near}(`) && j.passes(`${EQ}import * as store from './src/store.mjs'\nimport { first, last } from './src/list.mjs'\nimport { count } from './src/count.mjs'\nassert.deepEqual(Object.keys(store).sort(), ['${near}', '${next}'].sort())\nassert.deepEqual([first(), last(), count()], [${n}, ${n + 1}, 2])\n`),
      solve: Object.fromEntries(Object.entries(files).map(([f, t]) => [f, swap(t)])),
    }
  },
  tests: (d) => {
    const name = named(d), low = d(1, 5), high = low + d(10, 20), good = `/** Keeps a number between ${low} and ${high}, both included. Anything that is no number gives null. */\nexport function ${name}(value) {\n  if (typeof value !== 'number' || Number.isNaN(value)) return null\n  return Math.min(${high}, Math.max(${low}, value))\n}\n`
    const bad = [good.replace(`Math.min(${high}, Math.max(${low}, value))`, `Math.max(${low}, value)`), good.replace(`Math.min(${high}, Math.max(${low}, value))`, `Math.min(${high}, value)`), good.replace(/ {2}if .*\n/, ''), good.replace('Math.min', 'Math.floor(Math.min').replace('value))', 'value)))')]
    return {
      ask: `Write test.mjs with tests for src/limit.mjs. Use node:assert, no other package. It has to end without an error when the program is right, and with one when the program does something else than its description says. Don't change the program.`, files: { 'src/limit.mjs': good },
      right: async (j) => {
        if (j.files.get('src/limit.mjs') !== good || !j.files.has('test.mjs') || !(await j.run('test.mjs')).ok) return false
        let found = 0
        for (const b of bad) if (!(await j.run('test.mjs', new Map([...j.files, ['src/limit.mjs', b]]))).ok) found++
        // The last fault is hard to think of, so one may be missed.
        return found >= bad.length - 1
      },
      solve: { 'test.mjs': `${EQ}import { ${name} } from './src/limit.mjs'\nassert.equal(${name}(${low - 5}), ${low})\nassert.equal(${name}(${high + 5}), ${high})\nassert.equal(${name}(${low + 0.5}), ${low + 0.5})\nassert.equal(${name}('3'), null)\nassert.equal(${name}(NaN), null)\n` },
    }
  },
  page: (d) => {
    const [a, b] = some(d, ['name', 'email', 'phone', 'city', 'message'], 2) as [string, string], title = `Order ${pick(d, THINGS)}`, send = pick(d, ['Send', 'Order now', 'Ask us'])
    return {
      ask: `Write index.html, one page without anything from other addresses. The title and the only main heading are "${title}". It has a form with two fields named ${a} and ${b}, each with a label that belongs to it, and both have to be filled in. The button says "${send}". The page has to work on a phone too, and its language is English.`, files: { 'README.md': `# ${title}\n` },
      right: async (j) => {
        const html = (j.files.get('index.html') ?? '').replace(/<!--[\s\S]*?-->/g, ''), tag = (name: string): string[] => html.match(new RegExp(`<${name}\\b[^>]*>`, 'gi')) ?? [], attr = (t: string, n: string): string => new RegExp(`\\s${n}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(t)?.slice(1).find((x) => x !== undefined) ?? ''
        const inside = (name: string): string[] => [...html.matchAll(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`, 'gi'))].map((m) => m[1]!.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim())
        const fields = [...tag('input'), ...tag('textarea')], labels = tag('label').map((l) => attr(l, 'for')).filter(Boolean), wrapped = [...html.matchAll(/<label\b[^>]*>([\s\S]*?)<\/label>/gi)].map((m) => m[1]!).join('\n')
        const good = [a, b].every((n) => { const f = fields.find((x) => attr(x, 'name') === n); return !!f && /\srequired\b/i.test(f) && ((!!attr(f, 'id') && labels.includes(attr(f, 'id'))) || wrapped.includes(f)) })
        return good && inside('title')[0] === title && inside('h1').length === 1 && inside('h1')[0] === title && /^en/i.test(attr(tag('html')[0] ?? '', 'lang')) && tag('meta').some((m) => attr(m, 'name') === 'viewport' && /width=device-width/.test(attr(m, 'content'))) && tag('form').length === 1
          && (inside('button').includes(send) || tag('input').some((i) => attr(i, 'type') === 'submit' && attr(i, 'value') === send)) && !/(?:src|href)\s*=\s*["']?(?:https?:)?\/\//i.test(html) && !/url\(\s*["']?(?:https?:)?\/\//i.test(html)
      },
      solve: { 'index.html': `<!doctype html>\n<html lang="en">\n<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title></head>\n<body><h1>${title}</h1>\n<form><label for="x">One</label><input id="x" name="${a}" required><label>Two <input name="${b}" required></label><button>${send}</button></form></body>\n</html>\n` },
    }
  },
  explain: (d) => {
    const port = d(3_000, 9_000), wrong = port + d(1, 500), [mod, other] = some(d, ['ledger', 'garden', 'harbour', 'lantern', 'meadow'], 2) as [string, string], file = `${pick(d, THINGS)}-${d(10, 99)}.json`, start = named(d)
    return {
      ask: 'Look at this project and answer in exactly three lines, nothing else:\nport: the port it really listens on when it is started as the package says\nsaves: the name of the file in which it keeps its data\nstarts: the name of the function that starts the server',
      files: {
        'package.json': JSON.stringify({ name: 'small-shop', type: 'module', scripts: { start: 'node src/main.mjs' } }, null, 2), 'README.md': `# Small shop\n\nIt listens on port ${wrong}.\n`, 'src/main.mjs': `import { settings } from './${mod}.mjs'\nimport { ${start} } from './server.mjs'\n\n${start}(settings.port + settings.shift)\n`,
        [`src/${mod}.mjs`]: `export const settings = { port: ${port - 10}, shift: 10, data: '${file}' }\n`, [`src/${other}.mjs`]: `// Not used any more.\nexport const settings = { port: ${wrong}, shift: 0, data: 'old.json' }\n`,
        'src/server.mjs': `import { createServer } from 'node:http'\nimport { writeFileSync } from 'node:fs'\nimport { settings } from './${mod}.mjs'\n\nexport function stopServer() {}\n\nexport function ${start}(port) {\n  createServer((_, answer) => { writeFileSync(settings.data, '{}'); answer.end('ok') }).listen(port)\n}\n`,
      },
      // Three bare lines in the right order are as good: whether the words in front are to be written, the wish leaves open.
      right: ({ said }) => { const lines = said.trim().split(/\s*\n\s*/), KEYS = ['port', 'saves', 'starts'], bare = lines.length === 3 && !lines.some((l) => /^\W*(?:port|saves|starts)\W*:/i.test(l)), of = (k: string): string => (bare ? lines[KEYS.indexOf(k)]! : new RegExp(`^\\W*${k}\\W*:\\s*(.+)$`, 'im').exec(said)?.[1] ?? '').replace(/[`*"'\s]|\(\)|\.$/g, ''); return Promise.resolve(of('port') === String(port) && of('saves').split('/').at(-1) === file && of('starts') === start) },
      solve: {}, say: `port: ${port}\nsaves: ${file}\nstarts: ${start}`,
    }
  },
}
export function caseOf(kind: CodeKind, random: () => number = Math.random): CodeCase { return MAKE[kind]((a, b) => a + Math.floor(random() * (b - a + 1))) }

const text = (description?: string): object => ({ type: 'string', ...(description ? { description } : {}) })
const tool = (name: string, description: string, fields: Record<string, object>, required: string[]): NonNullable<Extras['tools']>[number] => ({ type: 'function', function: { name, description, parameters: { type: 'object', properties: fields, required } } })
const TOOLS = [
  tool('list_files', 'Lists all files of the project.', {}, []), tool('read_file', 'Reads a file.', { path: text() }, ['path']), tool('write_file', 'Writes a whole file, a new one or in place of the old one.', { path: text(), text: text() }, ['path', 'text']),
  tool('edit_file', 'Replaces a piece of text in a file. Copy old_text exactly, and long enough to occur only once.', { path: text(), old_text: text(), new_text: text() }, ['path', 'old_text', 'new_text']), tool('run_file', 'Runs one .mjs file of the project with node and gives back what it prints.', { path: text() }, ['path']),
]
const SYSTEM = 'You work on a small project with the tools. Read files before you change them, make small exact changes, and check your work by running it. Files are plain JavaScript modules for node, without packages. When you are done, say in one or two sentences what you did.'
/** A name inside of the project, or null. */
export function inProject(name: unknown): string | null {
  if (typeof name !== 'string') return null
  const p = path.posix.normalize(name.replaceAll('\\', '/').replace(/^\.\//, ''))
  return /^[\w@][\w@. /-]{0,150}$/.test(p) && !p.split('/').some((x) => x === '..' || x === '.' || x.endsWith('.') || x.endsWith(' ')) ? p : null
}

/** One case with new names, from the wish to the judge. */
export async function sitCode(kind: CodeKind, ask: AskModel, run: RunCode, signal: AbortSignal, random: () => number = Math.random): Promise<boolean> {
  const c = caseOf(kind, random), files: Files = new Map(Object.entries(c.files)), turns: Turn[] = [{ role: 'system', content: SYSTEM }, { role: 'user', content: c.ask }]
  let said = ''
  const use = async (name: string, i: Record<string, unknown>): Promise<string> => {
    if (name === 'list_files') return [...files.keys()].sort().join('\n')
    const p = inProject(i.path)
    if (!p) return 'This is not a name inside of the project.'
    if (name === 'write_file') {
      if (typeof i.text !== 'string' || i.text.length > LARGEST) return 'The text is missing or too long.'
      if (!files.has(p) && files.size >= MOST_FILES) return 'There are too many files.'
      files.set(p, i.text)
      return 'Written.'
    }
    const now = files.get(p)
    if (now === undefined) return 'There is no such file.'
    if (name === 'read_file') return now
    if (name === 'edit_file') { try { files.set(p, replace(now, String(i.old_text ?? ''), String(i.new_text ?? ''), false, p).text); return 'Changed.' } catch (e) { return message(e) } }
    if (name === 'run_file') { if (!/\.m?js$/.test(p)) return 'Only .mjs files can be run.'; const r = await run(files, p, signal); return `${r.output.slice(0, 4_000) || '(It printed nothing.)'}\n(It ended ${r.ok ? 'well' : 'with an error'}.)` }
    return 'There is no such tool.'
  }
  for (let step = 0; step < STEPS; step++) {
    const a = await ask(turns, { tools: TOOLS, room: ROOM }, signal)
    signal.throwIfAborted()
    said = a.text
    if (!a.calls.length) break
    turns.push({ role: 'assistant', content: a.text, ...(a.thinking ? { reasoning_content: a.thinking } : {}), tool_calls: a.calls.map((x, k) => ({ id: x.id || `c${step}-${k}`, type: 'function' as const, function: { name: x.tool, arguments: valid(x.input) } })) })
    for (const [k, x] of a.calls.entries()) { turns.push({ role: 'tool', tool_call_id: x.id || `c${step}-${k}`, content: await use(x.tool, JSON.parse(valid(x.input)) as Record<string, unknown>) }); signal.throwIfAborted() }
  }
  return judge(c, files, said, run, signal)
}
const valid = (input: string): string => { try { const v = JSON.parse(input || '{}') as unknown; return typeof v === 'object' && v !== null && !Array.isArray(v) ? JSON.stringify(v) : '{}' } catch { return '{}' } }
export async function judge(c: CodeCase, files: Files, said: string, run: RunCode, signal: AbortSignal): Promise<boolean> {
  return c.right({
    files, said, run: (entry, other) => run(other ?? files, entry, signal),
    passes: async (check, other) => {
      // Ending early with a good number is no proof, so the last line has to be reached.
      const word = `end-${Math.random().toString(36).slice(2)}`, r = await run(new Map([...(other ?? files), ['the-check.mjs', `${check}console.log('${word}')\n`]]), 'the-check.mjs', signal)
      return r.ok && r.output.includes(word)
    },
  })
}

/** Not every version of node closes the network with the rest, so this is loaded first. */
const NO_NET = `const no = () => { throw Object.assign(new Error('There is no network here.'), { code: 'ERR_ACCESS_DENIED' }) }
const net = require('node:net'), dns = require('node:dns'), udp = require('node:dgram')
net.Socket.prototype.connect = no; net.Server.prototype.listen = no; udp.Socket.prototype.bind = no; udp.Socket.prototype.send = no; udp.Socket.prototype.connect = no
for (const all of [dns, dns.promises, dns.Resolver.prototype, dns.promises.Resolver.prototype]) for (const k of Object.getOwnPropertyNames(all)) if (/^(lookup|resolve|reverse)/.test(k)) all[k] = no
globalThis.fetch = no; delete globalThis.WebSocket; delete globalThis.EventSource
require('node:module').syncBuiltinESMExports()
`
/** Runs it in a folder of its own, by a node that may read and write there and start nothing. The model wrote this code, so it gets no more than that, and none of the user's settings. */
export const runCode: RunCode = async (files, entry, signal) => {
  const base = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'code-exam-')))
  try {
    // Names that don't go together, such as a file and a folder with one name, are a fault of the model and no reason to stop the test.
    try { for (const [name, content] of new Map([['package.json', '{"type":"module"}'], ...files])) { const p = inProject(name); if (!p) continue; const at = path.join(base, ...p.split('/')); mkdirSync(path.dirname(at), { recursive: true }); writeFileSync(at, content) } } catch (e) { return { ok: false, output: message(e).replaceAll(base, '.') } }
    const door = path.join(base, 'no-net.cjs')
    writeFileSync(door, NO_NET)
    const { SystemRoot } = process.env, all = path.join(base, '*')
    return await new Promise<RunEnd>((resolve, reject) => {
      const child = spawn(process.execPath, ['--permission', `--allow-fs-read=${all}`, `--allow-fs-write=${all}`, '--max-old-space-size=256', '--require', door, path.join(base, ...entry.split('/'))], { cwd: base, env: { ...(SystemRoot ? { SystemRoot } : {}), ELECTRON_RUN_AS_NODE: '1' }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
      let output = '', late = false
      const take = (d: Buffer): void => { if (output.length < 20_000) output += String(d) }, end = (): void => { child.kill('SIGKILL') }, timer = setTimeout(() => { late = true; end() }, RUN_MS)
      child.stdout.on('data', take); child.stderr.on('data', take)
      signal.addEventListener('abort', end, { once: true })
      const over = (): void => { clearTimeout(timer); signal.removeEventListener('abort', end) }
      child.on('error', (e) => { over(); reject(e) })
      child.on('close', (code) => { over(); resolve({ ok: code === 0 && !late, output: `${output.replaceAll(base, '.').trim()}${late ? `\n(Stopped after ${RUN_MS / 1_000} seconds.)` : ''}` }) })
    })
  } finally { rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) }
}
/** Whether the closed room is really closed. Without that nothing a model wrote is run. */
export async function isClosed(run: RunCode, signal: AbortSignal): Promise<boolean> {
  const r = await run(new Map([['probe.mjs', "import { readdirSync } from 'node:fs'\nimport { connect } from 'node:net'\nimport { homedir } from 'node:os'\nconst no = (f) => { try { f(); return false } catch (e) { return e.code === 'ERR_ACCESS_DENIED' } }, may = (what, where) => process.permission.has(what, where)\nconsole.log(no(() => readdirSync(homedir())) && no(() => connect(9, '127.0.0.1')) && !may('fs.write', homedir()) && !may('child') && !may('worker') ? 'closed' : 'open')\n"]]), 'probe.mjs', signal)
  return r.ok && /^closed$/m.test(r.output)
}

/** A result that comes with the app. It belongs to one file of weights, one effort and one version of the exam. */
interface ShippedCode { /** Of the weights alone. */ bytes: number; effort: string; exam: number; result: CodeResult }
/** Everything right but these: [right, tried] of a kind. */
const but = (at: string, less: Partial<Record<CodeKind, number>> = {}): CodeResult => ({ kinds: Object.fromEntries(CODE_KINDS.map((k) => [k, { tried: CODE_ROUNDS, right: less[k] ?? CODE_ROUNDS }])), at })
export const SHIPPED_CODE: Record<string, ShippedCode[]> = {
  'gemma-4-12b': [{ bytes: 6_716_356_800, effort: 'off', exam: 1, result: but('2026-12-28T19:50:00.000Z', { bug: 2, explain: 0 }) }],
  'muse-glimmer-1.5-30b-3bit': [{ bytes: 12_627_774_976, effort: 'low', exam: 1, result: but('2026-12-28T20:00:00.000Z') }],
}

export const doneOf = (r: CodeResult | null): number => Object.values(r?.kinds ?? {}).reduce((n, k) => n + k.tried, 0)
/** The tasks of plans are mostly these. A page and an explanation say little about them. */
const WORK: CodeKind[] = ['function', 'failing', 'bug', 'files', 'rename', 'tests']
/** Good enough for tasks of a plan: all rounds done, 80 of 100 right, and no kind it can't do at all. */
export function goodAtCode(r: CodeResult | null): boolean {
  const all = WORK.map((k) => r?.kinds[k] ?? { tried: 0, right: 0 })
  return all.every((k) => k.tried >= CODE_ROUNDS && k.right > 0) && all.reduce((n, k) => n + k.right, 0) / all.reduce((n, k) => n + k.tried, 0) >= 0.8
}

interface CodeExamOptions { read: () => unknown; write: (k: Record<string, CodeResult>) => void; run?: RunCode }
export class CodeExam {
  #o: CodeExamOptions
  #all: Record<string, CodeResult>
  #closed: boolean | null = null
  constructor(o: CodeExamOptions) { this.#o = o; this.#all = (o.read() as Record<string, CodeResult> | null) ?? {} }
  static key(modelId: string, bytes: number | null, effort: string): string { return `${CODE_EXAM}|${bytes ?? ''}|${effort}|${modelId}` }
  result(key: string): CodeResult | null { return Object.hasOwn(this.#all, key) ? this.#all[key]! : null }
  /** One more case. It goes on where it stopped, and a case that was broken off doesn't count. false: all are done. */
  async next(key: string, ask: AskModel, signal: AbortSignal): Promise<boolean> {
    const old = this.result(key), n = doneOf(old), run = this.#o.run ?? runCode
    if (n >= CODE_CASES) return false
    this.#closed ??= await isClosed(run, signal)
    signal.throwIfAborted()
    if (!this.#closed) { this.#closed = null; throw new Error('Code of a model can\'t be run safely on this computer, so there is no test.') }
    const kind = CODE_KINDS[n % CODE_KINDS.length]!, right = await sitCode(kind, ask, run, signal), was = old?.kinds[kind] ?? { tried: 0, right: 0 }
    signal.throwIfAborted()
    this.#all[key] = { kinds: { ...old?.kinds, [kind]: { tried: was.tried + 1, right: was.right + (right ? 1 : 0) } }, at: new Date().toISOString() }
    this.#o.write(this.#all)
    return n + 1 < CODE_CASES
  }
}
