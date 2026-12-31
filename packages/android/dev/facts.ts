/** Made-up entries for the memory: about the user and two projects, two that wait, a very long one and one in Arabic. Nothing is asked of a model. */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import type { Fact } from '@app/shared'
import type { Service } from '../../core/src/service.ts'

const LONG = 'When I ask about recipes, my daughter can\'t eat nuts, my son doesn\'t like mushrooms, we have a small oven that only gets to 220 degrees, we cook for four people on weekdays and for six on Sundays, and anything that takes longer than forty minutes has to wait for the weekend, please.'
export async function facts(s: Service, folder: string): Promise<{ from: string; asks: string }> {
  const h = s.handlers, garden = join(folder, 'garden'), prices = join(folder, 'price lists')
  for (const f of [garden, prices]) mkdirSync(f, { recursive: true })
  const { id: from } = await h['sessions.create']({ kind: 'chat' }); await s.say(from, `I live in Strasbourg and I like short answers. do ${JSON.stringify([[['remember', { text: 'The user lives in Strasbourg and likes short answers.' }]], 'I will keep that in mind.'])}`, 'window')
  while (s.chat.working(from)) await new Promise((r) => setTimeout(r, 20))
  s.sessions.update(from, { title: 'A first hello' })
  const add = (text: string, at: string | null = null): Promise<Fact> => h['memory.add']({ text, folder: at }) as Promise<Fact>
  for (const t of ['I am learning French and like it when mistakes are pointed out.', LONG, 'أفضل أن تكون الإجابات عن الطبخ باللغة العربية.', 'My sister Lina has her birthday on 14 March.', 'I write dates like 26 December 2026.', 'I don\'t drink coffee after noon.']) await add(t)
  for (const t of ['The beds are 120 cm wide and lie along the south wall.', 'Water only in the evening, the tap is shared with the neighbours.', 'Plans are drawn in metres.']) await add(t, garden)
  for (const t of ['Prices are in euros, with a comma before the cents.', 'The tests run with npm test.']) await add(t, prices)
  await h['settings.set']({ remembers: 'ask' })
  const { id: asks } = await h['sessions.create']({ kind: 'chat' }), entry = ((await h['memory.list']()) as Fact[]).find((f) => f.text.includes('Strasbourg'))!
  await s.say(asks, `We moved to Lyon last week, and the cat is called Minou. do ${JSON.stringify([[['remember', { text: 'The user lives in Lyon and likes short answers.', instead_of: entry.id }], ['remember', { text: 'The cat of the user is called Minou.' }]], 'Lyon is a good place to be.'])}`, 'window')
  while (s.chat.working(asks)) await new Promise((r) => setTimeout(r, 20))
  s.sessions.update(asks, { title: 'Moving to Lyon' }); await h['settings.set']({ remembers: 'self' })
  return { from, asks }
}
