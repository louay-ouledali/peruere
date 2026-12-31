/**
 * Formulas as models write them (TeX), for the window to draw. The browser inside the app draws MathML by itself, so nothing else is needed for it.
 * It never gives up: what it doesn't know is shown as it was written.
 */
export interface Node { is: string; how?: Record<string, string>; in: (Node | string)[] }
const n = (is: string, inside: (Node | string)[] = [], how?: Record<string, string>): Node => ({ is, in: inside, ...(how ? { how } : {}) })

const GREEK: Record<string, string> = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ϵ', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'ϑ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', omicron: 'ο', pi: 'π', varpi: 'ϖ', rho: 'ρ', varrho: 'ϱ', sigma: 'σ', varsigma: 'ς', tau: 'τ', upsilon: 'υ', phi: 'ϕ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Upsilon: 'Υ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
  hbar: 'ℏ', ell: 'ℓ', Re: 'ℜ', Im: 'ℑ', aleph: 'ℵ', infty: '∞', partial: '∂', nabla: '∇', emptyset: '∅', varnothing: '∅', degree: '°', wp: '℘', imath: 'ı', jmath: 'ȷ', top: '⊤', bot: '⊥', angle: '∠', triangle: '△', square: '□', Box: '□', blacksquare: '■', checkmark: '✓', ldots: '…', dots: '…', dotsc: '…', cdots: '⋯', dotsb: '⋯', vdots: '⋮', ddots: '⋱', forall: '∀', exists: '∃', nexists: '∄', neg: '¬', lnot: '¬', prime: '′', backslash: '\\', pounds: '£', euro: '€',
}
const SIGNS: Record<string, string> = {
  times: '×', cdot: '⋅', div: '÷', pm: '±', mp: '∓', ast: '∗', star: '⋆', circ: '∘', bullet: '∙', oplus: '⊕', ominus: '⊖', otimes: '⊗', odot: '⊙', wedge: '∧', land: '∧', vee: '∨', lor: '∨', cap: '∩', cup: '∪', setminus: '∖', uplus: '⊎', sqcup: '⊔', sqcap: '⊓', dagger: '†',
  le: '≤', leq: '≤', leqslant: '⩽', ge: '≥', geq: '≥', geqslant: '⩾', ne: '≠', neq: '≠', approx: '≈', equiv: '≡', sim: '∼', simeq: '≃', cong: '≅', propto: '∝', ll: '≪', gg: '≫', prec: '≺', succ: '≻', preceq: '⪯', succeq: '⪰', doteq: '≐', triangleq: '≜', coloneqq: '≔', asymp: '≍', lt: '<', gt: '>',
  in: '∈', notin: '∉', ni: '∋', subset: '⊂', subseteq: '⊆', subsetneq: '⊊', supset: '⊃', supseteq: '⊇', mid: '∣', nmid: '∤', parallel: '∥', perp: '⊥', models: '⊨', vDash: '⊨', vdash: '⊢', therefore: '∴', because: '∵',
  to: '→', rightarrow: '→', longrightarrow: '⟶', leftarrow: '←', gets: '←', longleftarrow: '⟵', leftrightarrow: '↔', Rightarrow: '⇒', Longrightarrow: '⟹', implies: '⟹', Leftarrow: '⇐', impliedby: '⟸', Leftrightarrow: '⇔', iff: '⟺', mapsto: '↦', uparrow: '↑', downarrow: '↓', updownarrow: '↕', nearrow: '↗', searrow: '↘', hookrightarrow: '↪', rightharpoonup: '⇀', rightleftharpoons: '⇌', leadsto: '⇝', colon: ':',
}
const FENCES: Record<string, string> = { langle: '⟨', rangle: '⟩', lfloor: '⌊', rfloor: '⌋', lceil: '⌈', rceil: '⌉', lvert: '|', rvert: '|', vert: '|', lVert: '‖', rVert: '‖', Vert: '‖', '|': '‖', '{': '{', '}': '}', lbrace: '{', rbrace: '}', lbrack: '[', rbrack: ']', uparrow: '↑', downarrow: '↓' }
const LARGE: Record<string, string> = { sum: '∑', prod: '∏', coprod: '∐', bigcup: '⋃', bigcap: '⋂', bigvee: '⋁', bigwedge: '⋀', bigoplus: '⨁', bigotimes: '⨂', bigsqcup: '⨆' }
const WHOLE: Record<string, string> = { int: '∫', iint: '∬', iiint: '∭', oint: '∮' }
const BELOW = new Set(['lim', 'limsup', 'liminf', 'max', 'min', 'sup', 'inf', 'argmax', 'argmin', 'det', 'gcd', 'Pr'])
const NAMED = new Set([...BELOW, 'sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'arcsin', 'arccos', 'arctan', 'sinh', 'cosh', 'tanh', 'coth', 'log', 'ln', 'lg', 'exp', 'dim', 'ker', 'deg', 'hom', 'arg', 'mod', 'lcm', 'sgn', 'tr', 'rank', 'diag', 'erf', 'Var', 'Cov'])
const ACCENTS: Record<string, string> = { hat: '^', widehat: '^', bar: '¯', vec: '→', overrightarrow: '→', overleftarrow: '←', dot: '˙', ddot: '¨', tilde: '~', widetilde: '~', check: 'ˇ', breve: '˘', acute: '´', grave: '`', mathring: '˚' }
const SPACES: Record<string, string> = { ',': '.17em', ':': '.22em', '>': '.22em', ';': '.28em', '!': '-.17em', ' ': '.25em', quad: '1em', qquad: '2em', enspace: '.5em', thinspace: '.17em', medspace: '.22em', thickspace: '.28em', negthinspace: '-.17em' }
const SIZES: Record<string, string> = { big: '1.2em', Big: '1.8em', bigg: '2.4em', Bigg: '3em' }
/** Change nothing that can be seen here. */
const QUIET = new Set(['limits', 'nolimits', 'displaystyle', 'textstyle', 'scriptstyle', 'nonumber', 'notag', 'hline', 'centering', 'protect', 'relax', 'allowbreak', 'nobreak', 'mathstrut', 'strut', 'rm', 'bf', 'it'])
const TABLES: Record<string, [string, string]> = { matrix: ['', ''], smallmatrix: ['', ''], pmatrix: ['(', ')'], bmatrix: ['[', ']'], Bmatrix: ['{', '}'], vmatrix: ['|', '|'], Vmatrix: ['‖', '‖'], cases: ['{', ''], array: ['', ''] }
const LINES = new Set(['aligned', 'align', 'alignat', 'alignedat', 'split', 'gather', 'gathered', 'equation', 'eqnarray', 'multline', 'displaymath', 'math'])

/** Letters of another kind, from the part of Unicode made for formulas. A few of them have stood elsewhere for longer. */
const KINDS: Record<string, { A: number; a?: number; 0?: number; but?: string }> = {
  mathbb: { A: 0x1d538, a: 0x1d552, 0: 0x1d7d8, but: 'CℂHℍNℕPℙQℚRℝZℤ' }, mathcal: { A: 0x1d49c, a: 0x1d4b6, but: 'BℬEℰFℱHℋIℐLℒMℳRℛeℯgℊoℴ' }, mathscr: { A: 0x1d49c, a: 0x1d4b6, but: 'BℬEℰFℱHℋIℐLℒMℳRℛeℯgℊoℴ' }, mathfrak: { A: 0x1d504, a: 0x1d51e, but: 'CℭHℌIℑRℜZℨ' },
  mathbf: { A: 0x1d400, a: 0x1d41a, 0: 0x1d7ce }, boldsymbol: { A: 0x1d468, a: 0x1d482, 0: 0x1d7ce }, bm: { A: 0x1d468, a: 0x1d482, 0: 0x1d7ce }, pmb: { A: 0x1d468, a: 0x1d482, 0: 0x1d7ce }, mathsf: { A: 0x1d5a0, a: 0x1d5ba, 0: 0x1d7e2 }, mathtt: { A: 0x1d670, a: 0x1d68a, 0: 0x1d7f6 },
}
const BOLD_GREEK: [number, number, number] = [0x3b1, 0x3c9, 0x1d736]
function turned(kind: string, c: string): string {
  const k = KINDS[kind]!, code = c.codePointAt(0)!, but = k.but ? [...k.but].indexOf(c) : -1
  if (but >= 0 && but % 2 === 0) return [...k.but!][but + 1]!
  if (c >= 'A' && c <= 'Z') return String.fromCodePoint(k.A + code - 65)
  if (c >= 'a' && c <= 'z' && k.a) return String.fromCodePoint(k.a + code - 97)
  if (c >= '0' && c <= '9' && k[0]) return String.fromCodePoint(k[0] + code - 48)
  if (/^bold|^bm|^pmb/.test(kind) && code >= BOLD_GREEK[0] && code <= BOLD_GREEK[1]) return String.fromCodePoint(BOLD_GREEK[2] + code - BOLD_GREEK[0])
  return c
}

const PIECE = /\\(?:[a-zA-Z]+\*?|[^])|\d+(?:[.,]\d+)*|%[^\n]*|\s+|[^]/gu
/** Deeper than this nobody writes, and a broken text could go on without an end. */
const DEEPEST = 60, /** The same for signs that hang on each other without braces, such as `\sqrt\sqrt`. */ LONGEST = 100

class Reader {
  #all: string[]
  #at = 0
  #deep = 0
  #hangs = 0
  constructor(text: string) { this.#all = (text.match(PIECE) ?? []).filter((t) => !(t.length > 1 && t[0] === '%')) }
  /** The next piece, without the space before it. */
  #see(): string | undefined { while (this.#all[this.#at] !== undefined && !this.#all[this.#at]!.trim()) this.#at++; return this.#all[this.#at] }
  #take(): string | undefined { const t = this.#see(); this.#at++; return t }

  whole(): Node[] { const out: Node[] = []; while (this.#see() !== undefined) { const from = this.#at; out.push(...this.#row(() => false)); if (this.#at === from) this.#at++ } return out }

  /** Up to a piece that ends it, which stays there. */
  #row(ends: (t: string) => boolean): Node[] {
    const out: Node[] = []
    if (++this.#deep > DEEPEST) { this.#deep--; this.#at = this.#all.length; return out }
    for (let t = this.#see(); t !== undefined && t !== '}' && !ends(t); t = this.#see()) {
      // Everything so far is above the line, the rest below it.
      if (t === '\\over' || t === '\\choose') { this.#take(); const below = this.#row(ends); this.#deep--; return [t === '\\over' ? n('mfrac', [one(out), one(below)]) : choose(one(out), one(below))] }
      const got = this.#atom()
      if (!got) continue
      out.push(this.#scripts(got))
      // A little room after "sin", unless a bracket follows.
      if (got.how?.['data-name'] && !/^(?:[()[\]|,;:=+\-^_&}]|\\left|\\[()[\]\\,;:! |]|\\(?:right|end|quad))/.test(this.#see() ?? ')')) out.push(n('mspace', [], { width: '.17em' }))
    }
    this.#deep--
    return out
  }
  /** What stands in braces, or the one piece that follows. */
  #group(): Node {
    const t = this.#see()
    if (t === undefined || t === '}') return n('mrow')
    if (t === '{') { this.#take(); const in_ = this.#row(() => false); if (this.#see() === '}') this.#take(); return one(in_) }
    // "\frac12" means one half.
    if (/^\d{2,}/.test(t)) { this.#all.splice(this.#at, 1, t[0]!, t.slice(1)); return n('mn', [this.#take()!]) }
    return this.#atom() ?? n('mrow')
  }
  /** Words in braces as they stand there, with their spaces. */
  #words(): string {
    if (this.#see() !== '{') return this.#take() ?? ''
    this.#at++
    let out = '', open = 1
    for (let t = this.#all[this.#at]; t !== undefined; t = this.#all[++this.#at]) {
      if (t === '{') open++
      else if (t === '}') { if (!--open) { this.#at++; break } }
      else if (t !== '$') out += t.startsWith('\\') && t.length === 2 ? (t === '\\\\' ? ' ' : t[1]) : t
    }
    return out
  }
  /** Something in square brackets that may be there. */
  #maybe(): Node | null {
    if (this.#see() !== '[') return null
    this.#take(); const in_ = this.#row((t) => t === ']'); if (this.#see() === ']') this.#take()
    return one(in_)
  }
  #scripts(base: Node): Node {
    let up: Node | null = null, down: Node | null = null, dashes = ''
    for (;;) {
      const t = this.#see()
      if (t === '^' && !up) { this.#take(); up = this.#group() } else if (t === '_' && !down) { this.#take(); down = this.#group() } else if (t === "'") { this.#take(); dashes += '′' }
      else if (t === '\\limits' || t === '\\nolimits') this.#take()
      else break
    }
    if (dashes) up = up ? n('mrow', [n('mo', [dashes]), up]) : n('mo', [dashes])
    if (!up && !down) return base
    const { 'data-below': below, ...how } = base.how ?? {}, b: Node = { ...base, ...(base.how ? { how } : {}) }
    if (below) return up && down ? n('munderover', [b, down, up]) : up ? n('mover', [b, up]) : n('munder', [b, down!])
    return up && down ? n('msubsup', [b, down, up]) : up ? n('msup', [b, up]) : n('msub', [b, down!])
  }
  #fence(): string { const t = this.#take() ?? '.'; return t === '.' ? '' : t.startsWith('\\') ? FENCES[t.slice(1)] ?? '' : t === '<' ? '⟨' : t === '>' ? '⟩' : t }

  #atom(): Node | null {
    const t = this.#take()
    if (t === undefined) return null
    if (t === '{') { this.#at--; return this.#group() }
    if (/^\d/.test(t)) return n('mn', [t])
    if (/^\p{L}$/u.test(t)) return n('mi', [t])
    if (t === '^' || t === '_') { this.#at--; return n('mrow') }
    if (t === '&') return null
    if (t === '~') return n('mspace', [], { width: '.25em' })
    if (!t.startsWith('\\')) return sign(t === '-' ? '−' : t === '*' ? '∗' : t)
    if (this.#hangs >= LONGEST) { this.#at = this.#all.length; return null }
    this.#hangs++
    const is = this.#command(t.slice(1).replace(/\*$/, ''))
    this.#hangs--
    return is
  }
  #command(c: string): Node | null {
    if (Object.hasOwn(GREEK, c)) return n('mi', [GREEK[c]!], /^[A-Z]|^nabla$|^infty$/.test(c) ? { mathvariant: 'normal' } : undefined)
    if (Object.hasOwn(SIGNS, c)) return n('mo', [SIGNS[c]!], c === 'colon' ? { lspace: '0', rspace: '.22em' } : undefined)
    if (Object.hasOwn(LARGE, c)) return n('mo', [LARGE[c]!], { movablelimits: 'true', 'data-below': '1' })
    if (Object.hasOwn(WHOLE, c)) return n('mo', [WHOLE[c]!])
    if (Object.hasOwn(SPACES, c)) return n('mspace', [], { width: SPACES[c]! })
    if (NAMED.has(c)) return BELOW.has(c) ? n('mo', [c === 'argmax' || c === 'argmin' ? `arg ${c.slice(3)}` : c === 'limsup' || c === 'liminf' ? `lim ${c.slice(3)}` : c], { movablelimits: 'true', 'data-below': '1', lspace: '0', rspace: '.17em' }) : n('mi', [c], { 'data-name': '1' })
    if (QUIET.has(c)) return null
    if (Object.hasOwn(KINDS, c)) return changed(this.#group(), c)
    if (Object.hasOwn(ACCENTS, c)) { const wide = /^(?:wide|over)/.test(c); return n('mover', [this.#group(), n('mo', [ACCENTS[c]!], { stretchy: wide ? 'true' : 'false' })], { accent: 'true' }) }
    const size = /^(big|Big|bigg|Bigg)[lrm]?$/.exec(c)
    if (size) { const f = this.#fence(); return f ? n('mo', [f], { stretchy: 'true', minsize: SIZES[size[1]!]!, maxsize: SIZES[size[1]!]!, ...TIGHT }) : null }
    switch (c) {
      case 'frac': case 'tfrac': case 'cfrac': case 'nicefrac': case 'sfrac': { const a = this.#group(); return n('mfrac', [a, this.#group()]) }
      case 'dfrac': { const a = this.#group(); return n('mstyle', [n('mfrac', [a, this.#group()])], { displaystyle: 'true' }) }
      case 'binom': case 'dbinom': case 'tbinom': { const a = this.#group(); return choose(a, this.#group()) }
      case 'sqrt': { const root = this.#maybe(), of = this.#group(); return root ? n('mroot', [of, root]) : n('msqrt', [of]) }
      case 'text': case 'textrm': case 'textnormal': case 'mbox': case 'hbox': case 'textsf': case 'texttt': return n('mtext', [this.#words().replace(/^ | $/g, '\u00a0')])
      case 'textbf': case 'textit': case 'emph': return n('mtext', [this.#words()], { class: c === 'textbf' ? 'tex-bold' : 'tex-slanted' })
      case 'mathrm': case 'mathnormal': case 'mathit': case 'operatorname': case 'mathop': return n('mi', [this.#words().trim() || ' '], { mathvariant: 'normal', ...(c === 'operatorname' ? { 'data-name': '1' } : {}) })
      case 'left': {
        const open = this.#fence(), in_: Node[] = []
        for (;;) {
          in_.push(...this.#row((t) => t === '\\right' || t === '\\middle' || t === '\\end'))
          if (this.#see() !== '\\middle') break
          this.#take(); in_.push(fence(this.#fence(), 'infix'))
        }
        let close = ''
        if (this.#see() === '\\right') { this.#take(); close = this.#fence() }
        return n('mrow', [...(open ? [fence(open, 'prefix')] : []), ...in_, ...(close ? [fence(close, 'postfix')] : [])])
      }
      case 'right': case 'middle': this.#fence(); return null
      case 'begin': return this.#table()
      case 'end': this.#words(); return null
      case 'overline': return n('mrow', [this.#group()], { class: 'tex-over' })
      case 'underline': return n('mrow', [this.#group()], { class: 'tex-under' })
      case 'overbrace': return { ...n('mover', [this.#group(), n('mo', ['⏞'], { stretchy: 'true' })]), how: { 'data-below': '1' } }
      case 'underbrace': return { ...n('munder', [this.#group(), n('mo', ['⏟'], { stretchy: 'true' })]), how: { 'data-below': '1' } }
      case 'overset': case 'stackrel': { const a = this.#group(); return n('mover', [this.#group(), a]) }
      case 'underset': { const a = this.#group(); return n('munder', [this.#group(), a]) }
      case 'xrightarrow': case 'xleftarrow': { const under = this.#maybe(), over = this.#group(), arrow = n('mo', [c === 'xrightarrow' ? '→' : '←'], { stretchy: 'true' }); return under ? n('munderover', [arrow, under, padded(over)]) : n('mover', [arrow, padded(over)]) }
      case 'substack': { if (this.#see() !== '{') return this.#group(); this.#take(); const rows = this.#rows((t) => t === '}'); if (this.#see() === '}') this.#take(); return table(rows, 'tex-close') }
      case 'boxed': case 'fbox': return n('mrow', [this.#group()], { class: 'tex-boxed' })
      case 'cancel': case 'bcancel': case 'xcancel': return n('mrow', [this.#group()], { class: 'tex-struck' })
      case 'color': this.#words(); return null
      case 'textcolor': case 'colorbox': this.#words(); return this.#group()
      case 'phantom': case 'hphantom': case 'vphantom': return n('mphantom', [this.#group()])
      case 'label': case 'ref': case 'hspace': case 'vspace': this.#words(); return null
      case 'tag': return n('mtext', [`\u2003(${this.#words()})`])
      case 'not': { const next = this.#see(), to = next === undefined || next === '}' ? null : this.#atom(); return to && typeof to.in[0] === 'string' ? { ...to, in: [`${to.in[0]}\u0338`] } : to }
      case 'pmod': return n('mrow', [n('mspace', [], { width: '.5em' }), sign('('), n('mi', ['mod']), n('mspace', [], { width: '.3em' }), this.#group(), sign(')')])
      case 'bmod': return n('mo', ['mod'], { lspace: '.28em', rspace: '.28em' })
      case 'ce': return chemistry(this.#words())
      case '\\': return null
      case '{': case '}': case '|': return sign(FENCES[c]!)
      case '(': case ')': case '[': case ']': return null
    }
    if (Object.hasOwn(FENCES, c)) return sign(FENCES[c]!)
    return c.length === 1 ? sign(c) : n('mtext', [`\\${c}`])
  }
  /** Rows of a table, cut at `\\`, and their cells, cut at `&`. */
  #rows(ends: (t: string) => boolean): Node[][] {
    const rows: Node[][] = [[]]
    for (;;) {
      const cell = this.#row((t) => ends(t) || t === '&' || t === '\\\\' || t === '\\cr'), t = this.#see()
      rows.at(-1)!.push(one(cell))
      if (t === '&') this.#take()
      else if (t === '\\\\' || t === '\\cr') { this.#take(); if (this.#all[this.#at] === '[') { while (this.#at < this.#all.length && this.#take() !== ']') { /* only a distance */ } } rows.push([]) }
      else break
    }
    const last = rows.at(-1)!
    if (rows.length > 1 && last.length <= 1 && !last.some((c) => c.in.length)) rows.pop()
    return rows
  }
  #table(): Node {
    const name = this.#words().replace(/\*$/, '')
    if (name === 'array' || name === 'alignat' || name === 'alignedat') this.#words()
    const rows = this.#rows((t) => t === '\\end')
    if (this.#see() === '\\end') { this.#take(); this.#words() }
    if (LINES.has(name)) return rows.length === 1 && rows[0]!.length === 1 ? rows[0]![0]! : table(rows, name === 'gather' || name === 'gathered' || name === 'multline' ? 'tex-lines' : 'tex-lines tex-sides')
    const [open, close] = TABLES[name] ?? ['', ''], t = table(rows, name === 'cases' ? 'tex-left' : '')
    return open || close ? n('mrow', [...(open ? [fence(open, 'prefix')] : []), t, ...(close ? [fence(close, 'postfix')] : [])]) : t
  }
}
const TIGHT = { lspace: '0', rspace: '0' }
/** Several pieces that count as one. */
const one = (all: Node[]): Node => (all.length === 1 && !all[0]!.how?.['data-below'] ? all[0]! : n('mrow', all))
const padded = (x: Node): Node => n('mrow', [n('mspace', [], { width: '.4em' }), x, n('mspace', [], { width: '.4em' })])
const fence = (f: string, form: string): Node => n('mo', [f], { stretchy: 'true', fence: 'true', form, ...(form === 'infix' ? { lspace: '.2em', rspace: '.2em' } : TIGHT) })
/** Brackets keep the size of the line here. Only `\left` and `\right` make them grow. */
const sign = (s: string): Node => n('mo', [s], /^[()[\]{}|‖⟨⟩⌊⌋⌈⌉]$/.test(s) ? { stretchy: 'false', ...TIGHT } : s === '/' ? TIGHT : s === ',' || s === ';' ? { lspace: '0', rspace: '.17em' } : undefined)
const choose = (a: Node, b: Node): Node => n('mrow', [fence('(', 'prefix'), n('mfrac', [a, b], { linethickness: '0' }), fence(')', 'postfix')])
const table = (rows: Node[][], kind: string): Node => n('mtable', rows.map((r) => n('mtr', r.map((c) => n('mtd', [c])))), { class: kind, ...(kind.includes('tex-lines') ? { displaystyle: 'true' } : {}) })
/** Every letter and number in it, of another kind. */
function changed(x: Node, kind: string): Node {
  const own = x.is === 'mi' || x.is === 'mn'
  return { ...x, ...(own ? { how: { ...x.how, mathvariant: 'normal' } } : {}), in: x.in.map((c) => (typeof c === 'string' ? (own ? [...c].map((l) => turned(kind, l)).join('') : c) : changed(c, kind))) }
}
/** H2O, SO4^2-, 2 H2 + O2 -> 2 H2O. */
function chemistry(text: string): Node {
  const out: Node[] = []
  for (const w of text.trim().split(/\s+/)) {
    if (out.length) out.push(n('mspace', [], { width: '.25em' }))
    if (/^(?:<=>|<->|->|<-|\+|=)$/.test(w)) { out.push(n('mo', [({ '<=>': '⇌', '<->': '↔', '->': '→', '<-': '←' } as Record<string, string>)[w] ?? w])); continue }
    for (const m of w.matchAll(/([A-Z][a-z]?|[()[\]])(\d*)(?:\^\{?(\d*[+-])\}?|([+-])$)?|\^\{?(\d*[+-])\}?|(\d+)|([^])/g)) {
      const base = n('mi', [m[1] ?? ''], { mathvariant: 'normal' }), up = m[3] ?? m[4], charge = up ? n('mtext', [up.replace('-', '−')]) : null, count = m[2] ? n('mn', [m[2]]) : null
      if (m[1]) out.push(count && charge ? n('msubsup', [base, count, charge]) : count ? n('msub', [base, count]) : charge ? n('msup', [base, charge]) : base)
      else if (m[5]) { const before = out.pop() ?? n('mrow'); out.push(n('msup', [before, n('mtext', [m[5].replace('-', '−')])])) }
      else if (m[6]) out.push(n('mn', [m[6]])); else out.push(n('mtext', [m[7]!]))
    }
  }
  return n('mrow', out)
}

export const formula = (tex: string): Node[] => { try { return new Reader(tex).whole() } catch { return [n('mtext', [tex])] } }

/** Stands before a formula inside an answer. It can't be seen, and nobody types it. */
const MARK = '\u2063', LARGE_ONE = '\u2064', BAR = '\ue000'
const kept = (tex: string, large: boolean): string => `\`${MARK}${large ? LARGE_ONE : ''}${tex.split('\n').map((l) => l.trim()).filter(Boolean).join(' ').replaceAll('|', BAR).replaceAll('`', '’')}\``
/** Whether a piece of code is a formula in truth, and whether it has a line of its own. */
export function isFormula(code: string): { tex: string; large: boolean } | null {
  if (!code.startsWith(MARK)) return null
  const large = code[1] === LARGE_ONE
  return { tex: code.slice(large ? 2 : 1).replaceAll(BAR, '|'), large }
}
const CODE = /(^ {0,3}|\n[ \t]*)(`{3,}|~{3,})[^]*?(?:\n[ \t]*\2[`~]*[ \t]*(?=\n|$)|$)|(?<!`)(`+)(?!`)[^]*?[^`]\3(?!`)/.source
// Each kind ends at the next one that opens in the same way. Otherwise a text full of openings would be read to its end again for every one of them.
const FOUND = new RegExp(`${CODE}|\\\\\\[((?:[^\\\\]|\\\\[^[\\]])+?)\\\\\\]|\\$\\$([^$]+?)\\$\\$|(\\\\begin\\{(equation|align|gather|multline|eqnarray|alignat)(\\*?)\\}(?:(?!\\\\begin\\{\\7\\8\\})[^])+?\\\\end\\{\\7\\8\\})|\\\\\\(((?:[^\\\\]|\\\\[^()])+?)\\\\\\)|(?<![\\\\$\\p{L}\\p{N}])\\$(?![\\s$])((?:\\\\.|[^$\\\\\\n\`])+?)(?<![\\s\\\\])\\$(?![\\p{L}\\p{N}$])`, 'gu')
/** Words after each other and nothing of a formula: that was about money. */
const MONEY = /^\d[\d.,]*\s+\p{L}{2,}|\p{L}{3,}\s+\p{L}{2,}/u
/** Puts formulas into a form that comes through the reading of the text unharmed. What stands in code stays as it is. */
export function withFormulas(text: string): string {
  if (!/\$|\\[([]|\\begin/.test(text)) return text
  return text.replace(FOUND, (all: string, ...m: (string | undefined)[]) => {
    const large = m[3] ?? m[4] ?? m[5], small = m[8] ?? m[9]
    if (large !== undefined) return kept(large, true)
    if (small === undefined || (m[9] !== undefined && !/[\\^_=]/.test(small) && MONEY.test(small))) return all
    return kept(small, false)
  })
}
