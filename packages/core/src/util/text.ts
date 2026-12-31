/** Small helpers for sentences the user reads. */
export function bytes(n: number): string {
  const gb = n / 2 ** 30
  if (gb >= 0.995) return `${gb.toFixed(gb >= 9.95 ? 0 : 1).replace(/\.0$/, '')} GB`
  return `${Math.max(1, Math.round(n / 2 ** 20))} MB`
}
export function wait(seconds: number): string {
  if (seconds < 10) return 'a few seconds'
  if (seconds < 90) return `about ${Math.round(seconds / 10) * 10} seconds`
  const m = Math.round(seconds / 60)
  if (m < 90) return `about ${m} minutes`
  return `about ${Math.round(m / 60)} hours`
}
export function windowSize(tokens: number): string {
  if (tokens >= 900_000) return `${Math.round(tokens / 104_858) / 10}M`
  return `${Math.round(tokens / 1024)}K`
}
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
/** With the day of the week, because a model that has to work it out gets it wrong: Sunday, 27 December 2026. */
export const dayWords = (d: Date): string => `${DAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`
export function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
/** What a model wrote, without the thinking aloud that some put in front of it. */
export const unthought = (answer: string): string => answer.replace(/^\s*<think(?:ing)?>[\s\S]*?(?:<\/think(?:ing)?>|$)/i, '')
