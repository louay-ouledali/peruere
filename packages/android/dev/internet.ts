/** A small made-up web on this computer, for the story of a research. One search service answers, its pages are served here, and nobody outside is asked. */
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { WebOptions } from '../../core/src/web/web.ts'

export const PAGES: [string, string, string][] = [
  ['kfw.example', 'Heating support for private people', 'The state pays up to 70 percent of the price of a heat pump in 2026.'],
  ['verbraucher.example', 'What a heat pump costs', 'A heat pump costs 12,000 euros on average in 2026, and more with new radiators.'],
  ['institute.example', 'Heat pumps in old houses', 'A heat pump works in an old house when the water in the radiators stays below 55 degrees.'],
  ['owners.example', 'What owners report', 'A heat pump is quiet enough for most owners, and the noise is the complaint of the rest.'],
  ['power.example', 'Running costs', 'A heat pump turns 1 kilowatt hour of power into 3 to 4 of heat.'],
]
const page = ([, title, fact]: [string, string, string]): string => `<html><head><title>${title}</title></head><body><article><h1>${title}</h1><p>This page is about the heat pump for a house.</p><p>${fact}</p><p>More about the heat pump is told by those who sell and by those who own one.</p></article></body></html>`
/** A calendar with one meeting, ten minutes from now and half an hour long. */
const stamp = (at: number): string => new Date(at).toISOString().replace(/[-:]|\.\d+/g, '')
const calendar = (): string => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'X-WR-CALNAME:Work', 'BEGIN:VEVENT', 'UID:spring@example', `DTSTART:${stamp(Date.now() + 10 * 60_000)}`, `DTEND:${stamp(Date.now() + 40 * 60_000)}`, 'SUMMARY:Spring offer with Maria', 'LOCATION:Room 2', 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n')
const wait = (ms: number): Promise<unknown> => new Promise((r) => setTimeout(r, ms))

export async function internet(): Promise<Partial<Omit<WebOptions, 'db' | 'folder'>>> {
  const server = createServer((q, r) => {
    const at = PAGES.find(([site]) => q.headers.host === site)
    if (q.headers.host === 'calendar.example') r.writeHead(200, { 'content-type': 'text/calendar; charset=utf-8' }).end(calendar()); else if (at) r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(page(at)); else r.writeHead(404).end()
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  server.unref()
  const { port } = server.address() as AddressInfo
  const found = JSON.stringify({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: JSON.stringify({ results: { web: PAGES.map(([site, title, fact]) => ({ url: `http://${site}/`, title, description: fact, snippets: [fact] })) } }) }] } })
  return {
    // Slow enough to watch, and to say a wish on the way.
    breath: 0, fetch: async (url) => { await wait(1_500); return { status: 200, text: new URL(url).hostname === 'api.you.com' ? found : '{"results":[]}', retryAfter: null } },
    net: { resolve: async () => ['93.184.215.14'], route: () => ({ host: '127.0.0.1', port }) },
  }
}
