const LINES = 60, LETTERS = 6_000
/** The end of what a program printed: there stands what went wrong. */
export function endOf(text: string): string {
  const lines = text.replace(/\s+$/, '').split('\n').map((l) => l.trimEnd()), some = lines.slice(-LINES).join('\n').replace(/^\n+/, '').replace(/\n{3,}/g, '\n\n')
  return some.length > LETTERS ? some.slice(-LETTERS).replace(/^[^\n]*\n/, '') : some
}
/** What a program printed as a block. One that prints such signs itself doesn't end it. */
export function block(text: string): string {
  const longest = Math.max(2, ...[...text.matchAll(/`{3,}/g)].map((m) => m[0].length)), sign = '`'.repeat(longest + 1)
  return `${sign}\n${text}\n${sign}`
}
/** What goes to the AI about a command that did not work. */
export const aboutCommand = (command: string, how: string, output: string): string => { const said = endOf(output); return `\`${command.replace(/\s*\n\s*/g, '; ')}\` ${how}.${said ? `\n\n${block(said)}` : ''}\n\nFind out why, and mend it.` }
