import type { DrawModel, LoraOffer, StoreCard, StoreQuery } from '@app/shared'
import type { Draw } from '../draw/draw.ts'
import { pictureCard as picture, loraPart, picturePart } from '../draw/description.ts'
import { relevance } from '../app/register.ts'

export const cleanStoreText = (text: string, max = 75): string => text.replace(/[<>\p{Cc}]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, max)
const key = (word: string): string => word.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
export const storeMatches = (words: string, text: string): boolean => key(words).split(' ').every((word) => key(text).includes(word))
const size = (n: number): string => !n ? 'size unknown' : n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.ceil(n / 1e3)} kB`

interface Listing { card: StoreCard; here: boolean }
export class ChatStore {
  #recent = new Map<string, Map<string, Listing>>()
  private readonly draw: Draw
  private readonly other: (query: StoreQuery) => Promise<Listing[]>
  private readonly online: () => boolean
  private readonly detail: (card: StoreCard) => Promise<StoreCard>
  constructor(draw: Draw, other: (query: StoreQuery) => Promise<Listing[]>, online: () => boolean, detail: (card: StoreCard) => Promise<StoreCard> = async (card) => card) {
    this.draw = draw
    this.other = other
    this.online = online
    this.detail = detail
  }

  async ask(sessionId: string, query: StoreQuery): Promise<{ text: string; cards: StoreCard[] }> {
    const words = cleanStoreText(query.words ?? '', 100)
    // Whoever asks for pictures, styles or voices wants to see them, so their cards come at the first look.
    const recommend = query.recommend ?? ['pictures', 'loras', 'voices'].includes(query.what)
    const recent = this.#recent.get(sessionId) ?? new Map<string, Listing>()
    if (this.#recent.size >= 100 && !this.#recent.has(sessionId)) this.#recent.delete(this.#recent.keys().next().value!)
    this.#recent.set(sessionId, recent)
    const added = (rows: Listing[]) => {
      for (const row of rows) recent.set(row.card.id, row)
      while (recent.size > 60) recent.delete(recent.keys().next().value!)
    }
    let rows: Listing[] = [], note = '', paired = false
    if (!query.show?.length || words || query.show.some((id) => !recent.has(id))) {
      if (query.what !== 'pictures' && query.what !== 'loras') rows = await this.other({ ...query, words })
      else {
        const state = await this.draw.storeState(), installed = state.models.filter((m) => m.state === 'here' && !m.unavailable)
        const remote = (text: string) => this.online() ? this.draw.picturePage(text).then((p) => p.offers, () => []) : Promise.resolve([])
        if (query.what === 'pictures') {
          // People ask for what a model is good at. The hub only knows names, so its answer is joined with what the app knows of the rest, and what fits best comes first.
          const plain = words.replace(/\b(?:good|best|great|nice|new|image|images|picture|pictures|photo|generation|generator|generating|models?|ai|for|with|and|the|an?|local|that|draws?)\b/gi, ' ').replace(/\s+/g, ' ').trim()
          const [named, usual] = await Promise.all([plain ? remote(plain) : [], remote('')])
          const all = [...new Map([...named, ...state.models, ...usual].map((m) => [m.id, state.models.find((s) => s.id === m.id) ?? m])).values()].filter((m) => !m.unavailable && !m.gated && (m.recipe !== null || m.state === 'here'))
          const score = (m: DrawModel): number => (storeMatches(plain, [m.name, m.repo, m.about, ...m.good ?? []].join(' ')) ? 40 : 0) + relevance(plain, [m.name, ...picturePart(m).abilities].join(' ')) + (m.needs?.fits === 'no' ? -100 : 0) + (m.recommended ? 6 : 0) + (state.models.includes(m) ? 4 : 0) + (m.recipe === 'sd1' ? 0 : 3)
          const found = [...all].sort((a, b) => score(b) - score(a))
          if (plain && found.length && !found.some((m) => relevance(plain, [m.name, m.repo ?? '', ...picturePart(m).abilities].join(' ')) > 0)) note = 'None is made for exactly that. These are the best ones for this computer.'
          rows = found.map((m) => ({ card: picture(m), here: m.state === 'here' }))
        } else {
          const match = (m: DrawModel, id: string) => [m.id, m.name, m.repo].some((value) => value?.toLowerCase() === id.toLowerCase())
          const last = this.draw.lastWish(sessionId)?.modelId
          const wanted = query.for ?? last
          const known = [...state.models, ...[...recent.values()].filter((r) => r.card.what === 'pictures').flatMap((r) => {
            const m = this.draw.pictureOffer(r.card.id)
            return m ? [m] : []
          })]
          // A small model puts any word there. What names no model counts as nothing said: then it is the one last drawn with, one of those here, or the best of the store.
          const suits = (m: DrawModel): number => (m.lora ? 10 : 0) + relevance(words, picturePart(m).abilities.join(' '))
          const model = (wanted && (known.find((m) => match(m, wanted)) ?? (await remote(wanted)).find((m) => match(m, wanted)))) || known.find((m) => m.id === last)
            || [...installed].sort((a, b) => suits(b) - suits(a))[0] || state.models.filter((m) => m.lora && !m.unavailable && m.needs?.fits !== 'no').sort((a, b) => suits(b) - suits(a))[0]
          if (!model) note = 'No picture model here takes LoRAs yet. Search pictures first.'
          else {
            const forModel = async (target: DrawModel): Promise<Listing[]> => {
              if (!target.lora) return []
              const modelRef = { id: target.id, name: target.name, repo: target.repo }
              const here = state.loras.filter((l) => !l.unavailable && (!l.recipe || l.recipe === target.recipe))
              const local: Listing[] = here.map(loraPart).filter((part) => storeMatches(words, [part.name, ...part.abilities].join(' '))).map((part) => ({
                card: { what: 'loras', id: part.id, name: part.name, bytes: part.bytes ?? 0, about: part.abilities.join(', ') || 'Picture style',
                  fits: here.find((lora) => lora.id === part.id)?.recipe ? `Fits ${target.name}` : `Compatibility with ${target.name} unverified`, model: modelRef }, here: part.here,
              }))
              // The hub only finds names that hold all the words. So the words are tried alone too, and without their endings: "realis" finds realism as well.
              const alone = words.split(' ').filter((w) => w.length > 3).map((w) => w.slice(0, Math.max(5, w.length - 3))), seen = new Set<string>()
              let offers: LoraOffer[] = []
              if (this.online()) for (const text of new Set([words, ...alone.slice(0, 3)])) if ((offers = (await this.draw.loraPage(target.id, text).catch(() => null))?.offers ?? []).length) break
              // Many copy a style under the same name. The first one is the most used.
              offers = offers.filter((l) => !seen.has(l.name.toLowerCase()) && !!seen.add(l.name.toLowerCase()))
              return [...local, ...offers.filter((l) => l.terms && !l.gated && l.fits !== 'no' && !here.some((h) => h.from?.id === l.id)).map((l): Listing => ({
                card: { what: 'loras', id: l.id, name: l.name, repo: l.id, bytes: l.bytes, about: l.about || l.words.join(', ') || 'Picture style',
                  fits: l.fits === 'yes' ? `Fits ${target.name}` : `Compatibility with ${target.name} unverified`, model: modelRef }, here: false,
              }))]
            }
            rows = await forModel(model)
            const score = (m: DrawModel): number => relevance(words, picturePart(m).abilities.join(' '))
            if (words && !score(model)) {
              const candidates = [...installed, ...await remote('')]
              const suited = (m: DrawModel) => m.id !== model.id && m.lora && !picture(m).locked && score(m) > 0
              const others = candidates.some(suited) ? candidates : [...candidates, ...await remote(words)]
              const matches = [...new Map(others.filter(suited).map((m) => [m.id, m])).values()].sort((a, b) => score(b) - score(a)).slice(0, 2)
              const alternatives = await Promise.all(matches.map(async (better) => ({
                better, paired: (await forModel(better)).find((r) => r.card.fits.startsWith('Fits')),
              })))
              const choice = alternatives.find((p) => p.paired) ?? alternatives[0]
              if (choice) {
                const { better, paired: pair } = choice
                added([{ card: picture(better), here: better.state === 'here' }])
                if (pair) {
                  paired = true
                  note = `For this look: ${better.name} (${better.id}) with ${pair.card.name} (${pair.card.id}).`
                  rows = [pair, ...(recommend ? [{ card: picture(better), here: better.state === 'here' }] : []), ...rows.filter((r) => r.card.id !== pair.card.id)]
                } else note = `For this look: ${better.name} (${better.id}). No compatible LoRA found for it.`
              }
            }
            if (!rows.length && !note) note = `No matching LoRAs for ${model.name} (${model.id}).`
          }
        }
      }
      added(rows.slice(0, 6))
    }
    const open = rows.filter(({ card }) => !card.locked || card.part), near = open.filter(({ card }) => !words || relevance(words, `${card.name} ${card.about}`) > 0)
    const suggested = recommend && !query.show?.length ? paired ? open.slice(0, 2) : query.what === 'pictures' ? open.sort((a, b) => Number(a.here) - Number(b.here)) : near
      .sort((a, b) => Number(b.card.fits.startsWith('Fits')) - Number(a.card.fits.startsWith('Fits')) ||
        relevance(words, `${b.card.name} ${b.card.about}`) - relevance(words, `${a.card.name} ${a.card.about}`)) : []
    const selected = query.show?.length ? [...new Set(query.show)].slice(0, 3).flatMap((id) => recent.get(id) ?? []) : suggested.slice(0, 5)
    const looked = await Promise.all(selected.map(async ({ card: summary }) => ({ asked: summary, card: await this.detail(summary).catch(() => summary) })))
    // A look into the file can show that it doesn't run here. Then the next one takes its place.
    const good = query.show?.length ? looked : looked.filter(({ card }) => !card.locked || card.part)
    const cards = await Promise.all(good.slice(0, 3).map(async ({ card }) => {
      if (!this.online() || !card.repo || !['pictures', 'loras'].includes(card.what)) return card
      const preview = await (card.what === 'pictures' ? this.draw.lookPicture(card.id) : this.draw.look(card.id)).catch(() => null)
      return preview ? { ...card, picture: preview } : card
    }))
    const names = cards.map((card) => cleanStoreText(card.name)), told = names.length ? `The user sees ${names.length === 1 ? 'a card' : 'cards'} with a download button now: ${names.join(', ')}.` : ''
    const lines = (rows.length ? rows : selected).slice(0, note ? 5 : 6).map(({ card: listed, here }) => ({ card: looked.find((l) => l.card.id === listed.id)?.card ?? listed, here })).map(({ card, here }) =>
      `${card.id} | ${cleanStoreText(card.name)} | ${size(card.bytes)} | ${cleanStoreText(card.about)} | ${cleanStoreText(card.fits)} | ${here ? 'Here' : 'Not here'}`)
    return { cards, text: [note, ...lines, told].filter(Boolean).join('\n') || 'No matching store offers. Try a shorter capability term, or look in the app inventory for an available part that could help.' }
  }
}
