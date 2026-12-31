export interface Piece { text: string; /** Code between two fences, with its language if one was named. */ code?: true; of?: string }
/** What a user wrote, with the code in it apart, so the marks around it need not be read. A fence that is never closed stays text. */
export function fenced(text: string): Piece[] {
  const out: Piece[] = []
  let at = 0
  for (const m of text.matchAll(/(^|\n)(`{3,})([\w+#-]*)[ \t]*\r?\n([\s\S]*?)\r?\n\2`*[ \t]*(?=\r?\n|$)/g)) {
    const before = text.slice(at, m.index).replace(/^(\r?\n)+|\s+$/g, '')
    if (before.trim()) out.push({ text: before })
    out.push({ text: m[4]!, code: true, ...(m[3] ? { of: m[3] } : {}) })
    at = m.index + m[0].length
  }
  const rest = at ? text.slice(at).replace(/^(\r?\n)+/, '') : text
  if (rest.trim()) out.push({ text: rest })
  return out
}
