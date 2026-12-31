/** A source can describe a new kind of part without changing the register. */
export interface PartDescription {
  kind: string
  id: string
  name: string
  abilities: readonly string[]
  here: boolean
  fit?: string | undefined
  asks?: string | undefined
  source?: string | undefined
  measured?: Readonly<Record<string, number>> | undefined
  bytes?: number | undefined
}

type Source = () => readonly PartDescription[] | Promise<readonly PartDescription[]>

export class PartRegister {
  readonly #sources = new Set<Source>()

  add(source: Source): void { this.#sources.add(source) }

  async list(): Promise<PartDescription[]> {
    const sources = await Promise.allSettled([...this.#sources].map(async (source) => source()))
    return sources.flatMap((source) => source.status === 'fulfilled' ? source.value : [])
  }
}

const common = new Set(['the', 'and', 'that', 'this', 'here', 'with', 'what', 'which', 'where', 'were', 'your', 'for', 'now', 'from', 'have', 'can', 'you', 'its', 'about', 'give', 'call', 'please'])
const tokens = (text: string): Set<string> => new Set(text.toLowerCase().match(/[\p{L}\p{N}]+/gu)?.filter((word) => word.length > 2 && !common.has(word))
  .map((word) => word.replace(/(?:ing|istic|graphy|s)$/, '')) ?? [])

/** Match terms from source descriptions. Exact terms and longer terms carry more weight. */
export function relevance(wish: string, description: string): number {
  const wanted = tokens(wish), offered = tokens(description)
  let score = 0
  for (const word of wanted) {
    if (offered.has(word)) score += Math.min(word.length, 12)
    else if (word.length >= 4 && [...offered].some((term) => term.startsWith(word) || term.endsWith(word) || (term.length >= 4 && word.startsWith(term)))) score += Math.min(word.length, 8) / 2
  }
  return score
}

/** What people call the kinds. Without it a question for models would leave out the ones that draw. */
const KINDS: Record<string, string> = { models: 'chat language models', pictures: 'image generation models, draws pictures', loras: 'image styles for picture models', voices: 'voice models that speak', hearing: 'speech transcription models that hear' }
export const kindWords = (kind: string): string => `${kind} ${KINDS[kind] ?? ''}`

export function describePart(part: PartDescription): string {
  return [
    `${part.name} (${part.kind}, ${part.id})`, part.here ? 'available' : 'not installed, the store has it',
    part.abilities.join(', '), part.fit, part.asks && `input: ${part.asks}`,
    part.measured && Object.entries(part.measured).map(([key, value]) => `${key}: ${value}`).join(', '),
  ].filter(Boolean).join(' | ')
}
