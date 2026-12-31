const SMALL = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ')
const TENS = 'zero ten twenty thirty forty fifty sixty seventy eighty ninety'.split(' ')
const GROUPS = ['', 'thousand', 'million', 'billion', 'trillion', 'quadrillion']
const ORDINAL: Record<string, string> = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' }

function below1000(n: number): string[] {
  const out: string[] = []
  if (n >= 100) { out.push(SMALL[Math.floor(n / 100)]!, 'hundred'); n %= 100 }
  if (n >= 20) { out.push(TENS[Math.floor(n / 10)]!); n %= 10; if (n) out.push(SMALL[n]!) } else if (n || !out.length) out.push(SMALL[n]!)
  return out
}
const each = (digits: string): string[] => [...digits].map((d) => SMALL[Number(d)]!)

/** A whole number in words. Very long ones, and those that begin with 0, digit by digit. */
export function whole(digits: string): string {
  if (digits.length > 18 || (digits.length > 1 && digits[0] === '0')) return each(digits).join(' ')
  const out: string[] = []
  const groups = digits.replace(/\B(?=(\d{3})+$)/g, ',').split(',').map(Number)
  groups.forEach((g, i) => { const name = GROUPS[groups.length - 1 - i]!; if (g) out.push(...below1000(g), ...(name ? [name] : [])) })
  return out.length ? out.join(' ') : 'zero'
}
/** 1984: nineteen eighty four. 2005: two thousand five. */
export function year(digits: string): string {
  const high = Number(digits.slice(0, 2)), low = Number(digits.slice(2))
  if (high % 10 === 0 && low < 10) return whole(digits)
  return `${whole(String(high))} ${low === 0 ? 'hundred' : low < 10 ? `oh ${SMALL[low]}` : whole(String(low))}`
}
export function ordinal(digits: string): string {
  const words = whole(digits).split(' '), last = words.pop()!
  return [...words, ORDINAL[last] ?? (last.endsWith('y') ? `${last.slice(0, -1)}ieth` : last.endsWith('t') ? `${last}h` : `${last}th`)].join(' ')
}
/** 12,345.67 with its sign. */
export function number(text: string): string {
  const [front = '', back] = text.replace(/,/g, '').replace(/^[-\u2212]/, '').split('.')
  return `${/^[-\u2212]/.test(text) ? 'minus ' : ''}${whole(front || '0')}${back ? ` point ${each(back).join(' ')}` : ''}`
}
