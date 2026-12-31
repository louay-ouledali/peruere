/** The one with this name, however the model wrote it: Qwen 3.5 4b finds Qwen3.5 4B. */
export function named<T extends { id: string; name: string }>(all: T[], wanted: string): T {
  const plain = (t: string): string => t.toLowerCase().replace(/[^a-z0-9]+/g, ''), w = plain(wanted)
  const found = all.find((m) => m.id === wanted || plain(m.name) === w) ?? (w ? all.find((m) => plain(m.name).includes(w)) : undefined)
  if (!found) throw new Error(`There is no model called ${wanted}. There are: ${all.map((m) => m.name).slice(0, 30).join(', ')}.`)
  return found
}
