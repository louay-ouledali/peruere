/** A new model worth one line below the message box: a newer one of a maker the user already has, in facts the app knows itself. */
import type { InstalledModel, ModelNews, ShopFront } from '@app/shared'
import { isOpen } from '../better/look.ts'

const RUNS = { card: 'It runs on your graphics card.', split: 'It runs here, partly on the graphics card.', processor: 'It runs here, on the processor.' } as const

export function freshNews(front: Pick<ShopFront, 'newer'>, mine: readonly InstalledModel[]): ModelNews[] {
  return front.newer.flatMap(({ what, modelId, name, card: c }) => {
    const m = mine.find((x) => x.id === modelId), runs = c.numbers?.runs
    // Only a free licence, only what can be fetched, and only what runs on this computer.
    if (what !== 'model' || !m || c.installed || c.gated || !isOpen(c.license?.name ?? null) || !runs || runs === 'none' || runs === 'unknown') return []
    const says = [`Newer than your ${name}, ${(c.numbers!.bytes / 1e9).toFixed(1)} GB to download.`]
    const has = m.facts.contextMax
    if (has && c.contextMax && c.contextMax !== has) says.push(c.contextMax > has ? 'It can read more at once.' : 'It reads less at once.')
    if (c.good.includes('pictures') && !m.files.some((f) => f.role === 'vision')) says.push('It also sees pictures.')
    says.push(RUNS[runs])
    return [{ id: c.key, repo: c.repo, name: c.name, says: says.join(' ') }]
  }).slice(0, 3)
}
