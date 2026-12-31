/** Settings that can't work together. The app keeps what the user chose and only says that it does nothing at the moment. */
import type { Settings } from './api.ts'

export interface Clash {
  id: 'tries-learns' | 'tries-model' | 'checks-model' | 'better-model' | 'small-turns' | 'cloud-none' | 'unload-soon'
  /** The setting it stands below. `better` is the page that improves models. */
  setting: 'learns' | 'tries' | 'checks' | 'better' | 'smallModelId' | 'autoCloud' | 'unloadAfterMinutes'
  /** What it does not go with. */
  with: string
  says: string
  /** The words of the one press that solves it. */
  press?: string
}
export interface ClashState {
  settings: Pick<Settings, 'learns' | 'tries' | 'checks' | 'autoCloud' | 'smallModelId' | 'mainModelId' | 'unloadAfterMinutes'>
  /** The models the app runs itself. */
  own: readonly string[]
  /** Models of another program on this computer. */
  beside: number
  /** Models that run elsewhere. */
  away: number
  /** Those of them that Auto may ask: at a company, not in the home network. */
  cloud: number
}

export function clashes({ settings: s, own, beside, away, cloud }: ClashState): Clash[] {
  const out: Clash[] = [], main = s.mainModelId ?? own[0]
  // Small tasks are only tried with a model the app has loaded itself.
  const noOwn = !own.length && beside + away > 0
  if (s.tries && !s.learns) out.push({ id: 'tries-learns', setting: 'learns', with: 'tries', says: 'Small tasks are only tried while the app learns from your answers.', press: 'Turn learning on' })
  if (s.tries && noOwn) out.push({ id: 'tries-model', setting: 'tries', with: 'models', says: 'Small tasks can only be tried with a model that the app runs on this computer. Download one and it starts by itself.', press: 'Open the store' })
  if (noOwn) out.push({ id: 'better-model', setting: 'better', with: 'models', says: 'The app can only improve a model that it runs on this computer itself. A model elsewhere stays as it is.', press: 'Open the store' })
  if (s.checks && !own.length && !beside && away) out.push({ id: 'checks-model', setting: 'checks', with: 'models', says: 'Work is only checked by itself with a model on this computer. Below an answer you can still ask for the check.', press: 'Open the store' })
  if (s.smallModelId && s.smallModelId !== main && !away && !beside && own.includes(s.smallModelId)) out.push({ id: 'small-turns', setting: 'smallModelId', with: 'mainModelId', says: 'Two models on this computer would have to take turns, so the main model does the simple work itself. This works when one of the two runs elsewhere.', press: 'Connect a model' })
  if (s.autoCloud === 'own' && !cloud) out.push({ id: 'cloud-none', setting: 'autoCloud', with: 'connections', says: 'No model in the cloud is connected, so there is nobody to ask. Connect one.', press: 'Connect a model' })
  // Quiet work begins after three minutes, so a model that leaves by then is never there for it.
  if (s.unloadAfterMinutes > 0 && s.unloadAfterMinutes <= 3 && own.length) out.push({ id: 'unload-soon', setting: 'unloadAfterMinutes', with: 'quiet', says: 'The model leaves before the app gets a quiet moment, so it looks at nothing again by itself. 5 minutes or more works.', press: 'Keep it 5 minutes' })
  return out
}
