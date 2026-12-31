import { keep, kept } from './native.ts'

const NAME = 'storage'
/**
 * The desktop's screens keep small things in `localStorage`. The phone's page has none, because it would lie on the phone for anybody to read.
 * Here it is the vault, which is encrypted. Everything is read once, and each change is written at once, since the page may be loaded anew right after it.
 */
export function storageOf(had: Record<string, string>, write: (all: Record<string, string>) => void): Storage {
  const all = new Map(Object.entries(had)), save = (): void => write(Object.fromEntries(all))
  return {
    get length() { return all.size },
    key: (i) => [...all.keys()][i] ?? null,
    getItem: (name) => all.get(String(name)) ?? null,
    setItem: (name, value) => { const now = String(value); if (all.get(String(name)) === now) return; all.set(String(name), now); save() },
    removeItem: (name) => { if (all.delete(String(name))) save() },
    clear: () => { all.clear(); save() },
  }
}
export async function bringStorage(): Promise<void> {
  // In a browser, for the walks, there is one already.
  if (window.localStorage) return
  const had = await kept<Record<string, string>>(NAME)
  Object.defineProperty(window, 'localStorage', { configurable: true, value: storageOf(had && typeof had === 'object' ? had : {}, (all) => keep(NAME, all)) })
}
