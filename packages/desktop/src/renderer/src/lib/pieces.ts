/** A long text in pieces the service takes, cut between words. */
export function inPieces(text: string, most = 18_000): string[] {
  const out: string[] = []
  for (let rest = text.trim(); rest;) {
    const at = rest.length > most ? rest.lastIndexOf(' ', most) : rest.length, end = at > 0 ? at : most
    out.push(rest.slice(0, end)); rest = rest.slice(end).trimStart()
  }
  return out
}
