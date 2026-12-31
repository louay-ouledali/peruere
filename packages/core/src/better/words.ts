import type { Difference, ProfileValues, Tuning } from '@app/shared'
import { bytes, windowSize } from '../util/text.ts'

/** The names the window uses for the same switches. */
const NAMES: Record<keyof Tuning, string> = {
  contextTokens: 'Memory of a chat', gpuLayers: 'Layers on the card', expertsInRam: 'Expert layers in RAM', ramLimitBytes: 'Limit of the model\'s RAM', kvPrecision: 'Compression of the conversation memory',
  drafts: 'Draft words ahead', batchTokens: 'Reading batch', threads: 'Processor threads', backend: 'Run on', engine: 'Engine',
}
export const nameOf = (field: keyof Tuning): string => NAMES[field]
const AUTO = 'Chosen by the app'
const BACKEND: Record<string, string> = { cuda: 'NVIDIA card', vulkan: 'Graphics card, with Vulkan', metal: 'Apple chip', rocm: 'AMD card', sycl: 'Intel card', cpu: 'Processor' }
export function tuned(field: keyof Tuning, value: Tuning[keyof Tuning] | undefined): string {
  if (value === undefined || value === 'auto') return AUTO
  if (field === 'ramLimitBytes') return value === null ? 'No limit' : bytes(value as number)
  if (field === 'contextTokens') return windowSize(value as number)
  if (field === 'kvPrecision') return value === 'f16' ? 'Off' : value === 'q8' ? 'Light' : 'Strong'
  if (field === 'drafts') return value ? 'On' : 'Off'
  if (field === 'backend') return BACKEND[value as string] ?? String(value)
  return field === 'batchTokens' ? `${(value as number).toLocaleString('en-US')} tokens` : String(value)
}
const PATIENCE = { fast: '2 minutes', balanced: '10 minutes', patient: 'As long as it takes' }

export interface Naming { model: (id: string) => string; engine: (id: string) => string }
/** What differs between two profiles, in the order of the settings. */
export function differences(a: ProfileValues, b: ProfileValues, name: Naming): Difference[] {
  const out: Difference[] = []
  const line = (what: string, x: string, y: string): void => { if (x !== y) out.push({ what, a: x, b: y }) }
  const model = (id: string | null): string => (id ? name.model(id) : 'None chosen'), engine = (id: string | null): string => (id ? name.engine(id) : AUTO)
  // By id too: two models can carry the same name.
  const models = (what: string, x: string | null, y: string | null): void => { if (x !== y) out.push({ what, a: model(x), b: model(y) }) }
  if (a.engineId !== b.engineId) out.push({ what: 'Engine', a: engine(a.engineId), b: engine(b.engineId) })
  models('Main model', a.mainModelId, b.mainModelId)
  models('Small model', a.smallModelId, b.smallModelId)
  models('Model for chats', a.roles.chat, b.roles.chat)
  models('Model for work', a.roles.work, b.roles.work)
  line('Longest wait for a first answer', PATIENCE[a.patience], PATIENCE[b.patience])
  line('Go past the limits', a.overload ? 'On' : 'Off', b.overload ? 'On' : 'Off')
  const rest = (m: number): string => (m <= 0 ? 'Never' : m === 1 ? 'After 1 minute' : `After ${m} minutes`)
  line('Free the RAM', rest(a.unloadAfterMinutes), rest(b.unloadAfterMinutes))
  for (const id of new Set([...Object.keys(a.tuning), ...Object.keys(b.tuning)])) {
    for (const field of Object.keys(NAMES) as (keyof Tuning)[]) line(`${NAMES[field]}, ${name.model(id)}`, tuned(field, a.tuning[id]?.[field]), tuned(field, b.tuning[id]?.[field]))
  }
  return out
}
