import { afterEach, beforeEach, expect, it } from 'vitest'
import { world, type World } from '../mix/helpers.ts'

let w: World
beforeEach(async () => { w = await world() })
afterEach(async () => { await w.close() })
const offer = (explain = false) => w.service.handlers['strong.offer']({ explain })
const GOOD = 'I am quick and good at everyday things. This one works out long, hard tasks more surely, and I stay for the rest.'

it('the list picks the model, and the one that is here only finds the words, once', async () => {
  w.light = async () => GOOD
  const first = await offer(); expect(first).toMatchObject({ bytes: expect.any(Number) }); expect(w.lightSeen).toHaveLength(0)
  const told = await offer(true); expect(told).toMatchObject({ modelId: first!.modelId, name: first!.name, text: GOOD }); expect(w.lightSeen).toHaveLength(1)
  expect(w.lightSeen[0]!.turns.at(-1)!.content).toContain(first!.name)
  await offer(true); expect(w.lightSeen).toHaveLength(1)
})
it('words that are too short, too long or carry a link are not shown', async () => {
  const own = (await offer())!.text
  let n = 0
  for (const bad of ['Ok.', 'word '.repeat(200), `${GOOD} See https://evil.example/model.gguf`, `${GOOD} Go to www.evil.example`, 'It could complete your tasks up to 10–30 times faster during long conversations.', 'You would be far more capable of solving complex problems than most other models on your device.']) { w.light = async () => (n++, bad); w.service.preferences.keep('strong words', {}); expect((await offer(true))!.text).toBe(own) }
  // And it isn't tried again each time the page opens.
  await offer(true); expect(n).toBe(6)
})
it('nothing is downloaded by it, and "not now" ends it', async () => {
  w.light = async () => 'Download it now. '.repeat(5)
  await offer(true); expect(w.service.handlers['downloads.list']()).toEqual([])
  await w.service.handlers['strong.later'](); expect(await offer(true)).toBeNull(); await w.restart(); expect(await offer()).toBeNull()
})
it('made-up claims that were kept earlier are not shown either', async () => {
  const own = (await offer())!; w.service.preferences.keep('strong words', { [own.modelId]: 'It completes your tasks up to 10–30 times faster during long conversations.' }); expect((await offer())!.text).toBe(own.text)
})
