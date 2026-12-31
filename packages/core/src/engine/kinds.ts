import type { InstalledEngine } from '@app/shared'
import { aside, copies, lacking, launchArgs, roomToSee, TIME_TO_ANSWER, type LaunchPlan } from './args.ts'

/** What differs between the engines. Both are llama-server at heart, with the same addresses and answers, so the rest of the app knows only one. */
export interface Kind {
  args(plan: LaunchPlan): string[]
  /** What of a command line this version doesn't know, by its own help text. */
  lacks(args: string[], help: string): string[]
  /** It reads its key from the environment. Otherwise the key stands in a file that is deleted as soon as the engine has read it. */
  keyInEnvironment: boolean
  /** It counts a conversation by itself. Otherwise it writes the conversation out, and the tokens of that are counted. */
  counts: boolean
}

/**
 * Command line for the llama-server of ik_llama.cpp. Its names were read in its own source on 30 December 2026.
 * The app decides how many layers of experts wait in RAM, the same way for both engines, so a comparison between them is fair.
 */
export function ikArgs({ model, tuning: t, placed, backend, experts, drafts, draft: plan, port, fixedBytes, pictures, keepIn, free }: LaunchPlan): string[] {
  const weights = model.files.filter((f) => f.role === 'weights').sort((a, b) => a.path.localeCompare(b.path))[0]
  if (!weights) throw new Error('The model file is missing.')
  const a = ['-m', weights.path, '-c', String(t.contextTokens), '-np', '1', '--jinja', '--host', '127.0.0.1', '--port', String(port), '--webui', 'none', '-cram', String(aside(placed, free)), '--ctx-checkpoints', String(copies(fixedBytes)), '-b', String(t.batchTokens < 512 ? 1_024 : t.batchTokens), '-ub', String(t.batchTokens)]
  // It takes these words only when it starts, not with each request.
  a.push('--reasoning-budget-message', TIME_TO_ANSWER)
  if (keepIn) a.push('--slot-save-path', keepIn)
  if (t.threads !== 'auto') a.push('-t', String(t.threads))
  if (t.kvPrecision !== 'f16') a.push('-ctk', `${t.kvPrecision}_0`, '-ctv', `${t.kvPrecision}_0`)
  if (placed.placement === 'processor' || backend === 'cpu') a.push('-ngl', '0')
  else {
    a.push('-fa', 'on')
    if (experts && placed.placement === 'split') a.push('-ngl', '99', '-ncmoe', String(placed.expertLayersInRam))
    else a.push('-ngl', placed.placement === 'card' ? '99' : String(placed.gpuLayers))
  }
  // Only the head inside the model file. How it takes the separate ones is not tried yet.
  if (t.drafts && drafts && !model.files.some((f) => f.role === 'draft')) a.push('--spec-type', `mtp:n_max=${plan?.tokens ?? 2}${plan?.sure === undefined ? '' : `,p_min=${plan.sure}`}`)
  const eyes = pictures && model.files.find((f) => f.role === 'vision')
  if (eyes) a.push('--mmproj', eyes.path, ...(roomToSee(placed, eyes.bytes, backend) ? [] : ['--no-mmproj-offload']))
  return a
}

const USUAL: Kind = { args: launchArgs, lacks: lacking, keyInEnvironment: true, counts: true }
/** Its help text doesn't say which words an option takes. */
const IK: Kind = { args: ikArgs, lacks: (args, help) => lacking(args, help, new Set()), keyInEnvironment: false, counts: false }

export const kindOf = (engine: Pick<InstalledEngine, 'engine'>): Kind => (engine.engine === 'ik_llama.cpp' ? IK : USUAL)
