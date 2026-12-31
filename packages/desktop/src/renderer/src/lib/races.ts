import { create } from 'zustand'
import type { EngineName, EngineRace, Fit, InstalledModel, ModelSpec } from '@app/shared'
import { client } from './client.ts'

/** Both engines with the same model, measured on this computer. null: not asked for yet. */
export const useRaces = create<{ all: EngineRace[] | null }>(() => ({ all: null }))
let hears = false
/** Asked for only where somebody shows them. After that they come by themselves. */
export function lookAtRaces(): void {
  if (!hears) { hears = true; client.on('engines.races', (all) => useRaces.setState({ all })) }
  void client.ask('engines.races').then((all) => useRaces.setState({ all }), () => {})
}

/** The second engine only helps a model whose experts wait in the RAM. The core goes by the same rule. */
export const gains = (m: InstalledModel, spec: ModelSpec | undefined, fit: Fit | undefined): boolean => fit?.placement === 'split' && ((spec?.layout ?? m.facts.layout)?.expertBytes ?? 0) > 0
export function raceSays(race: EngineRace | undefined): string {
  if (!race) return 'Not tested on this computer yet.'
  return `Tested on this computer: ${race.better ? `faster with ${race.better}` : 'both are about as fast'}.`
}
/** Under an answer it is only said where a test showed it, the other engine is there, and nobody chose it or waved it away yet. */
export const worthSaying = (race: EngineRace | undefined, chosen: EngineName | 'auto' | undefined, there: boolean): boolean => there && race?.better === 'ik_llama.cpp' && !race.told && chosen !== 'ik_llama.cpp'
