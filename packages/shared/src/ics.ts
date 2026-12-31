/** Words as iCalendar wants them written (RFC 5545). */
export const icsText = (s: string): string => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r\n|\r|\n/g, '\\n')
/** A line holds 75 bytes at most. The rest goes on after a space. */
export function icsFold(line: string): string {
  const out: string[] = [], enc = new TextEncoder()
  let now = '', size = 0
  for (const c of line) { const n = enc.encode(c).length; if (size + n > 74) { out.push(now); now = ' '; size = 1 } now += c; size += n }
  return [...out, now].join('\r\n')
}
