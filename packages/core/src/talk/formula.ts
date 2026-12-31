const NAMES: Record<string, string> = {
  times: 'times', cdot: 'times', div: 'divided by', pm: 'plus or minus', mp: 'minus or plus', leq: 'is at most', le: 'is at most', geq: 'is at least', ge: 'is at least', neq: 'is not', ne: 'is not', approx: 'is about', sim: 'is about', equiv: 'is the same as', propto: 'grows with',
  infty: 'infinity', to: 'to', rightarrow: 'to', Rightarrow: 'so', implies: 'so', iff: 'exactly when', sum: 'the sum of', prod: 'the product of', int: 'the integral of', lim: 'the limit of', partial: 'd', in: 'in', forall: 'for all', exists: 'there is', cup: 'or', cap: 'and', circ: 'degrees', degree: 'degrees', percent: 'percent', ldots: 'and so on', dots: 'and so on', cdots: 'and so on',
  left: '', right: '', big: '', Big: '', bigl: '', bigr: '', quad: '', qquad: '', displaystyle: '', limits: '', sin: 'sine of', cos: 'cosine of', tan: 'tangent of', ln: 'the natural log of', log: 'the log of', exp: 'e to the',
}
const power = (x: string): string => { const t = x.trim(); return t === '2' ? ' squared ' : t === '3' ? ' cubed ' : /^\\circ$/.test(t) ? ' degrees ' : ` to the power of ${t} ` }

/** A formula as somebody would say it. Short ones only: long ones stay in the chat. */
function sayFormula(tex: string): string {
  let s = tex
  // From the inside out, so that a fraction in a root is words before the root is.
  for (let i = 0, was = ''; i < 8 && was !== s; i++) {
    was = s
    s = s.replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, ' $1 over $2 ').replace(/\\sqrt\s*\{([^{}]*)\}/g, ' the root of $1 ').replace(/\\(?:text|mathrm|mathbf|mathbb|mathcal|operatorname|vec|hat|bar|overline|boxed)\s*\{([^{}]*)\}/g, ' $1 ').replace(/\^\s*\{([^{}]*)\}/g, (_, x: string) => power(x)).replace(/_\s*\{([^{}]*)\}/g, ' $1 ')
  }
  return s.replace(/\^\s*(\\[a-zA-Z]+|[^\s\\])/g, (_, x: string) => power(x)).replace(/_\s*(\S)/g, ' $1 ').replace(/\\([a-zA-Z]+)/g, (_, n: string) => ` ${Object.hasOwn(NAMES, n) ? NAMES[n]! : n} `).replace(/\\[,;:! ]/g, ' ').replace(/\\([%$&#])/g, '$1')
    .replace(/[{}\\&]/g, ' ').replace(/'/g, ' prime').replace(/=/g, ' equals ').replace(/\+/g, ' plus ').replace(/(?<![\p{L}\d)\s])\s*-\s*(?=[\p{L}\d(])/gu, ' minus ').replace(/-/g, ' minus ').replace(/</g, ' is less than ').replace(/>/g, ' is more than ').replace(/\*/g, ' times ').replace(/\//g, ' over ')
    // 4ac is four times a times c, and nobody says "forac".
    .replace(/(\d)(\p{L}{1,3})(?!\p{L})/gu, (_, d: string, l: string) => `${d} ${[...l].join(' ')}`).replace(/\s+/g, ' ').trim()
}
/** One letter, or something with a sign that prices don't have. */
const isFormula = (t: string): boolean => /^\p{L}'?$/u.test(t) || (/[\\^_=+<>{}()*/]|\d\p{L}|\p{L}\s*-|-\s*\p{L}/u.test(t) && !/^\d[\d.,]*\s+\p{L}{2,}/u.test(t))
/** Formulas between words. Money stays as it is: there a sign stands in front of a number and none after it. */
export const sayFormulas = (s: string): string => s.replace(/(?<![\\$\w])\$(?=[^\s$])([^$\n]{1,160}?)(?<=[^\s\\])\$(?![\w$])|\\\(([^\n]{1,160}?)\\\)/g, (all, a: string | undefined, b: string | undefined) => (a !== undefined && !isFormula(a) ? all : sayFormula(a ?? b!)))
