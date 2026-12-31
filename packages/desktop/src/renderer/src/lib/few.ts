/** So many models stand in the small menu. All others are one press away. */
export const FEW = 5
/** The few that matter: the one that answers now, those used last, those used most, and only then what else is there. */
export function fewOf<M extends { id: string }>(models: M[], sessions: readonly { modelId: string | null; updatedAt: string }[], now: string | null, most = FEW): M[] {
  const used = new Map<string, { n: number; last: string }>()
  for (const s of sessions) if (s.modelId) { const u = used.get(s.modelId) ?? { n: 0, last: '' }; used.set(s.modelId, { n: u.n + 1, last: s.updatedAt > u.last ? s.updatedAt : u.last }) }
  const there = [...used].filter(([id]) => models.some((m) => m.id === id)), last = [...there].sort((a, b) => (a[1].last < b[1].last ? 1 : -1)).map(([id]) => id), often = [...there].sort((a, b) => b[1].n - a[1].n).map(([id]) => id)
  const ids = [...new Set([...(now ? [now] : []), ...last.slice(0, 3), ...often, ...models.map((m) => m.id)])]
  return ids.flatMap((id) => models.find((m) => m.id === id) ?? []).slice(0, most)
}
