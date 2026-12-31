import { describe, expect, it } from 'vitest'
import { formula, isFormula, withFormulas, type Node } from '../src/renderer/src/lib/formula.ts'
import { best, fit, type Goal } from '../src/renderer/src/lib/find.ts'

/** The tree in one line, such as mfrac(mi a, mi b). */
const line = (x: Node | string): string => (typeof x === 'string' ? x : x.in.every((c) => typeof c === 'string') ? `${x.is} ${x.in.join('')}`.trim() : `${x.is}(${x.in.map(line).join(', ')})`)
const tex = (t: string): string => formula(t).map(line).join(' ')
/** The formulas that were found in a text. */
const found = (t: string): string[] => [...withFormulas(t).matchAll(/`([^`]*)`/g)].flatMap((m) => { const f = isFormula(m[1]!); return f ? [`${f.large ? 'large ' : ''}${f.tex}`] : [] })

describe('formulas', () => {
  it('reads fractions, roots, powers and names', () => {
    expect(tex(String.raw`\frac{a}{b}`)).toBe('mfrac(mi a, mi b)'); expect(tex(String.raw`\frac12`)).toBe('mfrac(mn 1, mn 2)'); expect(tex('a \\over b')).toBe('mfrac(mi a, mi b)')
    expect(tex('x_1^2')).toBe('msubsup(mi x, mn 1, mn 2)'); expect(tex(String.raw`\sqrt[3]{x}`)).toBe('mroot(mi x, mn 3)'); expect(tex(String.raw`\sum_{i=1}^n i`)).toBe('munderover(mo ∑, mrow(mi i, mo =, mn 1), mi n) mi i')
    expect(tex(String.raw`\sin x`)).toBe('mi sin mspace mi x'); expect(tex(String.raw`\sin(x)`)).toBe('mi sin mo ( mi x mo )'); expect(tex("f'(x)")).toBe('msup(mi f, mo ′) mo ( mi x mo )'); expect(tex(String.raw`\mathbb{R}`)).toBe('mi ℝ'); expect(tex(String.raw`\mathbf{A}`)).toBe('mi 𝐀')
  })
  it('reads brackets that grow, tables and cases', () => {
    expect(tex(String.raw`\left( a \right)`)).toBe('mrow(mo (, mi a, mo ))'); expect(tex(String.raw`\left. a \right|`)).toBe('mrow(mi a, mo |)')
    expect(tex(String.raw`\begin{pmatrix} a & b \\ c & d \end{pmatrix}`)).toBe('mrow(mo (, mtable(mtr(mtd(mi a), mtd(mi b)), mtr(mtd(mi c), mtd(mi d))), mo ))'); expect(tex(String.raw`\begin{cases} 1 & x \\ 0 \\ \end{cases}`)).toBe('mrow(mo {, mtable(mtr(mtd(mn 1), mtd(mi x)), mtr(mtd(mn 0))))')
  })
  it('never fails, whatever is missing or unknown', () => {
    for (const t of ['', '}', '{', '\\', '\\frac', '\\frac{a', '^', 'x^', '_{', '\\left(', '\\right)', '\\begin{pmatrix} a &', '\\end{x}', '\\sqrt[', '\\unknown{x}', '&&', '\\\\', '{'.repeat(300), '\\left('.repeat(300), 'x^'.repeat(300), '\\frac'.repeat(300), 'a \\not', '{\\not}', '\\sqrt'.repeat(20_000), '\\not'.repeat(20_000), '\\mathbf'.repeat(20_000)]) expect(() => formula(t), t.slice(0, 20)).not.toThrow()
    expect(tex(String.raw`\foo x`)).toBe(String.raw`mtext \foo mi x`)
  })
  it('reads chemistry', () => { expect(tex(String.raw`\ce{H2O}`)).toBe('mrow(msub(mi H, mn 2), mi O)'); expect(tex(String.raw`\ce{SO4^2-}`)).toBe('mrow(mi S, msubsup(mi O, mn 4, mtext 2−))') })
  it('finds them in a text', () => {
    expect(found(String.raw`So $x^2$ and \(y\).`)).toEqual(['x^2', 'y']); expect(found('$$a\n+ b$$')).toEqual(['large a + b']); expect(found(String.raw`\[ a \]`)).toEqual(['large a']); expect(found('\\begin{align*}\na &= b\n\\end{align*}')).toEqual(['large \\begin{align*} a &= b \\end{align*}']); expect(found('| $|x|$ | b |')).toEqual(['|x|'])
  })
  it('reads a text full of openings that never end in no time', () => {
    const at = performance.now()
    for (const t of ['\\[', '\\(', '\\begin{align}', '\\\\[', '$$ ', '`']) withFormulas(`a ${t.repeat(20_000)}$x^2$`)
    expect(performance.now() - at).toBeLessThan(2_000); expect(found(String.raw`\[ a \\[2pt] b \]`)).toEqual([String.raw`large a \\[2pt] b`])
  })
  it('leaves money, code and addresses alone', () => {
    for (const t of ['It costs $5 or $10.', 'From $5 to 10$ a day', 'between $5-$10', 'Set $HOME/$USER first', 'the $PATH and $HOME', '`$x^2$`', '```sh\necho $a $b$\n```', '~~~\n\\[ x \\]\n~~~', '5 $ und 6 $', 'US$5 and US$6', '```\n$x$ still open', 'costs $5 more than the 7$ one']) { expect(found(t), t).toEqual([]); expect(withFormulas(t)).toBe(t) }
  })
})
describe('the search for everything', () => {
  const g = (name: string, also?: string): Goal => ({ id: name, name, note: '', run: () => {}, ...(also ? { also } : {}) })
  it('puts names before other words, and beginnings before the middle', () => {
    expect(fit('dark', g('Dark sea'))).toBe(4); expect(fit('sea', g('Dark sea'))).toBe(3); expect(fit('sea dark', g('Dark sea'))).toBe(2); expect(fit('night', g('Dark sea', 'night'))).toBe(1); expect(fit('lamp', g('Dark sea'))).toBe(0); expect(fit(' ', g('Dark sea'))).toBe(0)
    expect(best('sea', [[g('Look', 'sea')], [g('Dark sea'), g('Sea at noon')]]).map((x) => x.name)).toEqual(['Sea at noon', 'Dark sea', 'Look'])
  })
  it('gives every kind its share', () => { expect(best('a', [Array.from({ length: 9 }, (_, i) => g(`a${i}`)), [g('a setting')]]).map((x) => x.name)).toEqual(['a0', 'a1', 'a2', 'a3', 'a setting']) })
})
