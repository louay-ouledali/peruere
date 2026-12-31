/** One value of a small program in plain words: no quotes, brackets or braces. */
export function plainly(value: unknown): string {
  if (Array.isArray(value)) return value.map(plainly).filter(Boolean).join(value.some((x) => x && typeof x === 'object') ? '\n' : ', ')
  if (value && typeof value === 'object') return Object.entries(value).map(([k, v]) => (v === true ? k : v === false || v === null || v === '' ? '' : `${k} ${plainly(v)}`)).filter(Boolean).join(', ')
  return value === true ? 'Yes' : value === false ? 'No' : value === null || value === undefined ? '' : String(value)
}
/** What a small program holds, as names with their values. It comes as lines of `name: value`, and a value may go on over more lines. */
export function held(text: string): { name: string; value: string }[] {
  const all: { name: string; value: string }[] = []
  for (const line of text.split('\n')) {
    const at = line.indexOf(': ')
    if (at > 0) all.push({ name: line.slice(0, at), value: line.slice(at + 2) }); else if (all.length) all.at(-1)!.value += `\n${line}`; else if (line) all.push({ name: line, value: '' })
  }
  return all.map((x) => { try { return { ...x, value: plainly(JSON.parse(x.value)) } } catch { return x } })
}
