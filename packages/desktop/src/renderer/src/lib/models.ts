import { dollars, type Auto, type Balance, type ConnectedModel, type PairInput, type Price, type Session, type Where } from '@app/shared'
import { bytes } from './format.ts'
import { groupNote, listOf, placeName, placesOf } from './groups.ts'
import { client } from './client.ts'
import { useApp, useParts } from './store.ts'

/** A model the user can choose, wherever it runs. */
interface Choosable { id: string; name: string; /** The heading it stands under. */ group: string; /** Where it runs, by name. For a group all its places. */ place: string; /** It is a group of models. */ many?: true; where: Where; note: string; /** It understands pictures. */ sees: boolean; /** What is left at the provider, when it says so. */ left?: string }

/** An everyday question: two pages to read, one to write. Says more than a price per million tokens. */
export const perAnswer = (p: Price): number => (2_000 * p.input + 700 * p.output) / 1e6
export const NO_PRICE = 'Price unknown'
export function priceNote(m: ConnectedModel): string {
  if (m.where !== 'cloud' && !m.price) return m.bytes ? bytes(m.bytes) : 'Free'
  if (!m.price) return NO_PRICE
  return m.price.input === 0 && m.price.output === 0 ? 'Free' : `About ${dollars(perAnswer(m.price))} per answer`
}

export const money = (amount: number, currency: string): string => (currency === 'USD' ? `$${amount.toFixed(2)}` : `${amount.toFixed(2)} ${currency}`)
export const leftOf = (b: Balance | null | undefined): string | undefined => (b?.left ? money(b.left.amount, b.left.currency) : b?.limits.length ? `${Math.round(Math.min(...b.limits.map((l) => l.leftPercent)))}% of the limit` : undefined)

export function useModels(): Choosable[] {
  const { models, outside } = useParts('models', 'outside')
  return [
    ...models.map((m): Choosable => ({ id: m.id, name: m.name, group: 'On this computer', place: 'this computer', where: 'here', note: bytes(m.bytes), sees: m.files.some((f) => f.role === 'vision') })),
    ...outside.groups.flatMap((g): Choosable[] => {
      const m = outside.models.find((x) => x.id === g.modelId)
      return m ? [{ id: m.id, name: g.name, group: 'Groups', place: listOf(placesOf(g), 'or'), many: true, where: m.where, note: groupNote(g), sees: m.sees }] : []
    }),
    ...outside.models.filter((m) => m.connectionId !== 'group').map((m): Choosable => {
      const c = outside.connections.find((x) => x.id === m.connectionId)
      const place = placeName(c?.name ?? '', m.where)
      return { id: m.id, name: m.label, group: place, place, where: m.where, note: m.needsCredits ? 'Needs credits' : priceNote(m), sees: m.sees, ...(m.where === 'cloud' ? { left: leftOf(c?.balance) } : {}) }
    }),
  ]
}

/** Who goes on with a chat whose model is gone: the main model, else the first one here. Only one on this computer, so no chat goes out by itself. */
export function standIn(modelId: string | null | undefined): string | null {
  const { models, outside, settings } = useApp.getState()
  if (!modelId || !models.length || models.some((m) => m.id === modelId) || outside.models.some((m) => m.id === modelId) || outside.groups.some((g) => g.modelId === modelId)) return null
  return models.find((m) => m.id === settings?.mainModelId)?.id ?? models[0]!.id
}
/** Before something is sent: the chat gets the model that goes on with it. */
export async function giveStandIn(session: Session): Promise<void> {
  const to = standIn(session.modelId)
  if (to) await client.ask('sessions.update', { id: session.id, modelId: to })
}
/** A model that is gone still has a name in old sessions. */
export const plainName = (id: string): string => id.replace(/^@[^/]+\//, '')

/** What happens to the words of a session, in one sentence. */
export function useWhere(session: Pick<Session, 'kind'> & { folder?: string | null; web?: boolean; pair?: PairInput | null; auto?: Auto } | undefined, modelId: string | null, research = false): string {
  const all = useModels(), { settings } = useParts('settings')
  const m = all.find((x) => x.id === modelId)
  const work = session?.kind === 'work', files = work && !!session.folder, reads = files ? 'everything it reads in files, on pages and in windows' : 'everything it reads on pages and in windows'
  const light = session?.pair && all.find((x) => x.id === session.pair!.light)
  if (m && light) {
    const at = (x: Choosable): string => (x.where === 'here' ? 'on this computer' : x.where === 'network' && !x.many ? `at ${x.place}, in your own network` : `at ${x.place}`), out = [m, light].filter((x) => x.where !== 'here')
    if (session.pair!.leaves === 'words') return `${light.name} works on this computer. ${m.name} runs ${at(m)} and gets only what you write, the plan and short reports.`
    return `${m.name} runs ${at(m)}, and ${light.name} ${at(light)}. ${out.length > 1 ? 'They get' : `${out[0]?.name} gets`} what you write, and what the work needs.`
  }
  if (!m || m.where === 'here') {
    const small = files ? all.find((x) => x.id === settings?.smallModelId) : undefined
    if (small && small.where !== 'here') return `The main model runs on this computer. Simple work goes to ${small.place}.`
    // Auto may take the chat to the cloud by itself, so nothing here can be promised to stay.
    if (!research && session?.auto?.model && settings?.autoCloud === 'own' && all.some((x) => x.where !== 'here' && x.where !== 'network')) return `The model runs on this computer. When a task is too hard for it, Auto sends the chat to a model in the cloud${work ? `, with ${reads}` : ''}.`
    if (work) return 'The model runs on this computer.'
    return research ? 'The model runs on this computer. Search services see what it looks for, and nothing else you write.' : settings?.web && session?.web !== false ? 'What you write stays on this computer. Only the words of a search go out, when it needs one.' : 'Everything you write and add stays on this computer.'
  }
  if (m.many) {
    const start = `${m.name} asks models at ${m.place}.`
    return work ? `${start} Whichever answers gets what you write, and ${reads}.` : `${start} What you write and the files you add go to whichever answers.`
  }
  const to = m.where === 'network' ? `${m.place}, in your own network` : m.place
  return work ? `This model runs at ${to}. It gets what you write, and ${reads}.` : `This model runs at ${to}, so what you write and the files you add are sent there.`
}
