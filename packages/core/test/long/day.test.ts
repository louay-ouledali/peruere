import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { LIGHT, world, type World } from '../mix/helpers.ts'

/** A long day of the service: `LONG=1 npx vitest run test/long --disableConsoleIntercept`. Not part of the usual run. */
let w: World
beforeEach(async () => { w = await world() })
afterEach(async () => { await w.close() })

setFlagsFromString('--expose-gc')
const gc = runInNewContext('gc') as () => void

it.runIf(process.env['LONG'])('keeps nothing of 5,000 requests and 300 answers but what belongs to the chats', async () => {
  const h = w.service.handlers, rows: { after: string; heap: number; handles: number }[] = []
  // What the stand-ins of the test note down of every answer is not the service's.
  const count = async (after: string): Promise<void> => {
    w.lightSeen.length = 0
    await new Promise((r) => setTimeout(r, 1_000))
    gc(); gc()
    const heap = process.memoryUsage().heapUsed / 1e6, handles = process.getActiveResourcesInfo().length
    rows.push({ after, heap, handles })
    console.log(`| ${after} | ${heap.toFixed(1)} MB | ${handles} |`)
  }
  const chats: string[] = []
  for (let i = 0; i < 10; i++) { const s = await w.session('chat', null); await h['sessions.update']({ id: s.id, modelId: LIGHT }); chats.push(s.id) }
  w.light = async () => 'Done, and here is a sentence to keep.'
  await count('the start')
  for (let round = 1; round <= 3; round++) {
    for (let i = 0; i < 100; i++) await w.say(chats[i % chats.length]!, `Question ${round}.${i}`)
    await count(`${round * 100} answers`)
  }
  for (let round = 1; round <= 3; round++) {
    for (let i = 0; i < 1_666; i++) {
      const id = chats[i % chats.length]!
      await [() => h['sessions.list'](), () => h['settings.get'](), () => h['bots.list'](), () => h['follow.list']({}), () => h['news.list']({}), () => h['sessions.context']({ id })][i % 6]!()
    }
    await count(`${round * 1_666} requests`)
  }
  // Requests change nothing, so they leave nothing.
  expect(rows.at(-1)!.heap - rows[3]!.heap).toBeLessThan(5)
  expect(rows.at(-1)!.handles).toBeLessThanOrEqual(rows[0]!.handles + 3)
}, 900_000)
