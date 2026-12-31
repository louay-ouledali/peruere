import { useEffect, useState, type ComponentType, type ReactNode } from 'react'

/** Pages that the start doesn't need. Each is fetched when it is first shown, and soon after the start all of them are, so nobody waits for one. */
const waiting: (() => Promise<unknown>)[] = []

export function later(load: () => Promise<ComponentType>): () => ReactNode {
  let got: ComponentType | null = null
  const get = async (): Promise<ComponentType> => (got ??= await load())
  waiting.push(get)
  // Not `lazy` of React: that shows nothing for a moment even when the page is there already.
  return function Later() {
    const [page, set] = useState(() => got)
    useEffect(() => { if (!page) void get().then((c) => set(() => c)) }, [page])
    const Page = page ?? got
    return Page ? <Page /> : null
  }
}

export const fetchLater = (): void => { for (const get of waiting) void get() }
