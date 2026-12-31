import type { ShopDetails, ShopFilters, ShopOption, ShopWork } from '@app/shared'

const WORK: Record<string, ShopWork> = { code: 'code', coding: 'code', programming: 'code', small: 'small', tiny: 'small', pictures: 'pictures', images: 'pictures', vision: 'pictures', talk: 'talk', talking: 'talk', chat: 'talk', chatting: 'talk' }

/** What was typed into the store. Words that only name a kind of model ask for that kind, not for the word in a name. */
export function asked(text: string): { text: string; filters: ShopFilters } {
  const all = text.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (!all.length || !all.every((w) => w === 'free' || Object.hasOwn(WORK, w))) return { text: text.trim(), filters: {} }
  const work = all.map((w) => WORK[w]).find(Boolean)
  return { text: '', filters: { ...(work ? { work } : {}), ...(all.includes('free') ? { free: true } : {}) } }
}

/** What a download of one size asks for. A size that needs a newer engine names that engine and the state of the files whose sizes were shown. */
export const wantedOf = (p: Pick<ShopDetails, 'repo' | 'revision'>, o: ShopOption): { repo: string; option: string; engineId?: string; revision?: string } =>
  ({ repo: p.repo, option: o.id, ...(o.compatibility?.state === 'newer' ? { engineId: o.compatibility.engineId, revision: p.revision } : {}) })
