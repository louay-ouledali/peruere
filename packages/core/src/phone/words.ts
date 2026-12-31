/** Words that came after the first phone app. An app that knows them says so when it connects. The others get something they can show. */
export const NEW_WORDS = ['short'] as const

/** The same news without the level "short", which an older app has no name for and would stumble over. */
export function forOlder(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(forOlder)
  if (typeof value !== 'object' || value === null) return value
  return Object.fromEntries(Object.entries(value).map(([k, v]) => {
    if (k === 'effort' && v === 'short') return [k, 'off']
    if (k === 'efforts' && Array.isArray(v)) return [k, v.filter((e) => e !== 'short')]
    if (k === 'cells' && Array.isArray(v)) return [k, v.filter((c: { effort?: unknown } | null) => c?.effort !== 'short')]
    // What a tool was given belongs to the tool, whatever its words are.
    return [k, k === 'input' ? v : forOlder(v)]
  }))
}
