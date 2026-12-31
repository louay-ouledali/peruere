import { z } from 'zod'
import { define, type Tool } from '../agent/tool.ts'
import { offeredBy, OWN_TOOL } from './own.ts'
import { FIND_TOOL, listOf, SERVICES, type Field, type Service } from './services.ts'

const FIELDS: Record<Exclude<Field, 'item'>, z.ZodType<string>> = { text: z.string().max(20_000), title: z.string().max(300), to: z.string().max(500).describe('Mail address'), start: z.string().max(40).describe('Such as 2026-12-31 14:00'), end: z.string().max(40) }
/** One tool for each service, with a list of what it can do. In our own test this was right 20 of 20 times, and looking the actions up first only 10 of 14. */
/** The sentences speak to the user. The model reads them as being about the user. */
const forModel = (what: string): string => what.replace(/\bYour\b/g, 'The user\'s').replace(/\byour\b/g, 'the user\'s')
function toolOf(s: Service): Tool {
  const used = new Set(Object.values(s.actions).flatMap((a) => a.fields)), some = Object.fromEntries((Object.keys(FIELDS) as (keyof typeof FIELDS)[]).filter((f) => used.has(f)).map((f) => [f, FIELDS[f].optional()]))
  const input = z.object({ do: z.string().min(1).max(200), ...(used.has('item') ? { item: z.coerce.number().int().min(1).max(100_000).optional().describe(`Number of the ${s.thing}, from a list you got here`) } : {}), ...some }) as unknown as z.ZodType<{ do: string; item?: number }>
  return define({
    free: true, about: `${s.name}: ${forModel(s.what)} do is one of: ${listOf(s)}.`, input, wish: () => ({}), line: (i) => `${s.name}: ${i.do.slice(0, 60)}`,
    plan: async (i, d) => d.services?.plan(s.tool, i) ?? { line: `${s.name}: ${i.do.slice(0, 60)}`, verdict: { risk: 'read', runs: false, why: null, keys: [] }, no: 'This service is not connected in this chat.' },
    run: async (i, d) => {
      const seen = await d.services!.run(s.tool, i, { signal: d.signal, max: Math.max(1_500, d.max - 200) })
      if (d.web && seen.videos) return d.web.films(seen.videos, d.signal, seen.text)
      return d.web && seen.pages.length ? d.web.told(seen) : seen.text
    },
  })
}
/** For the instructions: which services could join this chat. Only the first words of what each is, or the instructions grow with every service. */
export const withServices = (all: readonly Service[]): string => `\n\nServices the user could connect to this chat when a request needs one, with connect_service: ${all.map((s) => `${s.id} (${s.own ? `${s.name}, a server the user added, for ${offeredBy(s.own).map((t) => t.name).join(' ').slice(0, 200)}` : forModel(s.what).split(/[:,.]/)[0]!.replace(/^The user's /, '')})`).join(', ')}.`
export const SERVICE_TOOLS: Record<string, Tool> = {
  ...Object.fromEntries(SERVICES.map((s) => [s.tool, toolOf(s)])),
  [OWN_TOOL]: define({
    free: true, about: 'Uses a server the user added. Which ones there are, what each can do and what it wants as input stands next to a message in this chat.',
    input: z.object({ server: z.string().max(100).describe('Name of the server').optional(), do: z.string().min(1).max(200).describe('Name of the action'), input: z.record(z.string().max(100), z.unknown()).describe('Its input, by the names in the list').optional() }),
    // Small models often write the inner part as text.
    mend: (v) => { const o = v as { input?: unknown } | null; if (typeof o?.input !== 'string') return v; try { return { ...o, input: JSON.parse(o.input || '{}') as unknown } } catch { return v } },
    wish: () => ({}), line: (i) => `${i.server ?? 'Your server'}: ${i.do.slice(0, 60)}`,
    plan: async (i, d) => d.services?.plan(OWN_TOOL, i) ?? { line: `Your server: ${i.do.slice(0, 60)}`, verdict: { risk: 'read', runs: false, why: null, keys: [] }, no: 'No server of the user is connected in this chat.' },
    run: async (i, d) => (await d.services!.run(OWN_TOOL, i, { signal: d.signal, max: Math.max(1_500, d.max - 200) })).text,
  }),
  [FIND_TOOL]: define({
    free: true, about: 'Looks for words in all the services connected to this chat that can search, at once. For where something is; read one of the results with the tool of its service.',
    input: z.object({ words: z.string().trim().min(1).max(200) }), wish: () => ({}), line: (i) => `Search everywhere: ${i.words.slice(0, 60)}`,
    plan: async (i, d) => ({ line: `Search everywhere: ${i.words.slice(0, 60)}`, verdict: { risk: 'read', runs: false, why: null, keys: [] }, ...(d.services ? {} : { no: 'No service is connected in this chat.' }) }),
    run: async (i, d) => { const found = await d.services!.find(i.words, { signal: d.signal, max: Math.max(1_500, d.max - 200) }); return d.web && found.pages.length ? d.web.told(found) : found.text },
  }),
  connect_service: define({
    free: true, about: 'Asks the user to connect one of their services to this chat, when their request needs it. Which ones there are stands next to a message in this chat.',
    input: z.object({ service: z.string().min(1).max(60) }), wish: () => ({}), line: (i) => `Connect ${i.service}`,
    settle: async (i, d) => {
      const id = i.service.trim().toLowerCase().replace(/[\s_]+/g, '-'), all = d.services?.offers() ?? [], s = all.find((x) => x.id === id || x.name.toLowerCase() === i.service.trim().toLowerCase())
      if (!s) throw new Error(`${i.service} can't be connected here.${all.length ? ` These can: ${all.map((x) => x.id).join(', ')}.` : ''}`)
      return { line: `Connect ${s.name}`, show: { service: s.id }, why: s.own ? `A server you added, at ${s.own.site}.` : s.what }
    },
    run: async (_, d) => d.services!.join((d.agreed as { service: string }).service),
  }),
}
