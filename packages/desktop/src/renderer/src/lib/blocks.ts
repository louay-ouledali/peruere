/**
 * Splits markdown at places where one part surely ends. While an answer grows, only its last part has to be read again.
 * Every part shows on its own exactly what it shows inside the whole text. Where that is not certain, the text stays whole.
 */
export function blocks(text: string): string[] {
  const out: string[] = []
  let from = 0, at = 0, empty = false, html = false
  let fence: { mark: string; inset: number } | null = null
  while (at < text.length) {
    const end = text.indexOf('\n', at), next = end < 0 ? text.length : end + 1, line = text.slice(at, next).trimEnd()
    const f = /^( {0,3})(`{3,}|~{3,})(.*)$/.exec(line)
    if (fence) {
      // Code inside a list ends without a closing line when the list ends. From there on nothing is certain.
      if (line && line.search(/\S/) < fence.inset) break
      if (f && f[2]![0] === fence.mark[0] && f[2]!.length >= fence.mark.length && !f[3]!.trim()) fence = null
      empty = false
    } else if (!line) { empty = true; html = false }
    else {
      // A link target or a footnote counts for the whole text, also for what stands above it.
      if (/^[\s>]*\[[^\]]+\]:/.test(line)) return [text]
      // These may hold empty lines and go on after them.
      if (/^ {0,3}<(?:!|\?|(?:script|pre|style|textarea)\b)/i.test(line)) break
      // After an empty line, words at the very start of a line end every list and quote. Another list item may still belong to the list above,
      // and HTML is shown as plain words, with the space before it.
      if (empty && /^[^\s<]/.test(line) && !/^(?:[-+*]|\d{1,9}[.)])(?:\s|$)/.test(line)) { out.push(text.slice(from, at)); from = at }
      if (f && !(f[2]![0] === '`' && f[3]!.includes('`'))) { if (html) break; fence = { mark: f[2]!, inset: f[1]!.length } }
      // Up to the next empty line, a fence below HTML may be code or just part of the HTML.
      html ||= /^[\s>]*(?:(?:[-+*]|\d{1,9}[.)])\s+)*</.test(line)
      empty = false
    }
    at = next
  }
  // The rest is not looked at any more, but a link target in it still counts for everything.
  if (at < text.length && /^[\s>]*\[[^\]]+\]:/m.test(text.slice(at))) return [text]
  out.push(text.slice(from))
  return out
}
