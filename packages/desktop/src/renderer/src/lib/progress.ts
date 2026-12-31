import type { Research, ResearchSize } from '@app/shared'

export const SIZE: Record<ResearchSize, string> = { quick: 'Quick', normal: 'Normal', deep: 'Deep' }
/** A guess, said like one: "about 12 minutes", "about 1 h 30 min". */
export function aboutTime(seconds: number): string {
  const min = seconds / 60
  if (min < 1.5) return 'about a minute'
  if (min < 10) return `about ${Math.round(min)} minutes`
  const five = Math.round(min / 5) * 5
  if (five < 60) return `about ${five} minutes`
  const ten = Math.round(min / 10) * 10, h = Math.floor(ten / 60)
  return `about ${h} h${ten % 60 ? ` ${ten % 60} min` : ''}`
}
/** The five things a research does, one after the other. */
export const STAGES = ['Task', 'Plan', 'Read', 'Write', 'Check'] as const
export const stageOf = (r: Research): number => (r.state === 'done' ? STAGES.length : { task: 0, plan: 1, read: 2, outline: 3, write: 3, check: 4 }[r.phase])
/** How far it is, in one sentence. */
export function progressText(r: Research): string {
  const found = r.pagesRead === 1 ? `1 page read${r.sourcesUsed ? '' : ', nothing useful in it'}` : r.pagesRead ? `${r.pagesRead} pages read, ${r.sourcesUsed} of them useful` : ''
  const left = r.state === 'working' && r.secondsLeft !== null ? `${aboutTime(r.secondsLeft)} left` : ''
  return [found, left].filter(Boolean).join(', ').replace(/^./, (c) => c.toUpperCase())
}
