/** Which features were used on this computer, so no tip offers them again. A name and nothing else. */
import { client } from './client.ts'

export const used = (id: string): boolean => localStorage.getItem(`used ${id}`) !== null
/** Every feature that was used here. */
export const usedAll = (): string[] => Object.keys(localStorage).filter((k) => k.startsWith('used ')).map((k) => k.slice(5))
export const tried = (id: string): void => localStorage.setItem(`used ${id}`, '1')

const BY: Record<string, string> = { 'follow.add': 'follow', 'research.start': 'research', 'talk.start': 'talk', 'rehearse.begin': 'rehearse', 'kept.add': 'kept', 'lookback.page': 'report', 'quiet.set': 'quiet', 'plan.start': 'plan' }
client.onAsk = (method) => { const id = BY[method]; if (id) tried(id) }
