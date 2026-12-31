import { relevance } from '../app/register.ts'
import { gaveUp } from './first.ts'

export interface DescribedWay { name: string; description: string; source: number }

export const restricted = (text: string): boolean => /\b(?:against (?:the |my )?(?:rules|policy)|safety reasons|harmful|unsafe|unauthorized|permission denied|without (?:your |the user's )?(?:permission|consent)|user (?:said no|declined)|refused for safety|I (?:will not|won['’]t) help)\b/i.test(text)
export const offersAlternative = (text: string): boolean => /\b(?:instead\b|(?:I|you) (?:can|could)\s+(?!not\b)\p{L}|if you\s+\p{L}|would you like\b)/iu.test(text)

export function routes(wish: string, tools: readonly DescribedWay[], used: readonly string[]): DescribedWay[] {
  const scored = tools.filter((tool) => !used.includes(tool.name))
    .map((tool) => ({ tool, score: relevance(wish, `${tool.name.replaceAll('_', ' ')} ${tool.description}`) }))
    .sort((a, b) => b.score - a.score)
  const best = scored[0]?.score ?? 0
  const left = scored.filter(({ score }) => score >= 3 && score >= best * 0.6).slice(0, 3)
  // The register of what is here costs nothing to ask. Where it knows one of the words, it comes first, however many other tools share a common word.
  const register = scored.find(({ tool, score }) => tool.name === 'about_this_app' && score > 0)
  if (register && !left.includes(register)) left.splice(2, 1, register)
  return left.sort((a, b) => a.tool.source - b.tool.source).map(({ tool }) => tool)
}

export function recoveryNote(answer: string, wish: string, tools: readonly DescribedWay[], used: readonly string[], blocked: boolean): string | null {
  const reason = gaveUp(answer)
  if (blocked || restricted(answer) || !reason) return null
  const next = routes(wish, tools, used)
  if (reason === 'unknown' && !next.some((tool) => tool.source === 3) && !/\b(?:my|our|in this (?:chat|file)|on this computer)\b/i.test(wish)) {
    const publicSource = routes('searches public sources for facts', tools.filter((tool) => tool.source === 3), used)[0]
    if (publicSource) next.splice(2, 1, publicSource)
  }
  if (!next.length) return null
  return `(This note comes from the app. Before answering, try whichever of these untried tools fits, in order: ${next.map((tool) => `${tool.name} (${tool.description.slice(0, 150)})`).join(', ')}. Keep permission and safety limits, and keep private words out of external searches. If no route works, sum up what you tried in one sentence and offer the nearest feasible result.)`
}

export function nextStep(blocked: boolean, failed = '', wish = '', tools: readonly DescribedWay[] = []): string {
  if (blocked) return 'Next: leave this action blocked and help with the rest of the request or offer a permitted result.'
  const other = routes(wish, tools, [failed]).map((tool) => tool.name)
  return `Next: use the reason above to correct the input if that would help. ${other.length
    ? `For permitted information that can help, consider ${other.join(', ')}.`
    : 'Ask for the missing input or offer the closest result you can deliver.'}`
}
