const NAMES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', nbsp: ' ', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', sbquo: '‚', ldquo: '“', rdquo: '”', bdquo: '„', lsaquo: '‹', rsaquo: '›', hellip: '…', bull: '•', euro: '€', trade: '™', minus: '−', infin: '∞', ne: '≠', le: '≤', ge: '≥', asymp: '≈', larr: '←', rarr: '→', uarr: '↑', darr: '↓', prime: '′', Prime: '″', frasl: '⁄', ensp: ' ', emsp: ' ', thinsp: ' ', zwnj: '', zwj: '', shy: '', OElig: 'Œ', oelig: 'œ', Scaron: 'Š', scaron: 'š', Yuml: 'Ÿ', fnof: 'ƒ', dagger: '†', permil: '‰', frac13: '⅓', frac23: '⅔', frac15: '⅕', frac18: '⅛' }
// The names of U+00A0 to U+00FF, in their order.
const LATIN = 'nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml'.split(' ')
LATIN.forEach((n, i) => { NAMES[n] ??= String.fromCharCode(0xa0 + i) })
const GREEK = 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigmaf sigma tau upsilon phi chi psi omega'.split(' ')
GREEK.forEach((n, i) => { NAMES[n] = String.fromCharCode(0x3b1 + i); if (n !== 'sigmaf') NAMES[n[0]!.toUpperCase() + n.slice(1)] = String.fromCharCode(0x391 + i) })

/** `&eacute;` and `&#233;` as the letter they stand for. An unknown name stays as it is. */
export function plain(text: string): string {
  if (!text.includes('&')) return text
  return text.replace(/&(?:#(\d{1,7})|#[xX]([\da-fA-F]{1,6})|([A-Za-z][\dA-Za-z]{1,9}));?/g, (all, ten?: string, hex?: string, name?: string) => {
    if (name) return Object.hasOwn(NAMES, name) ? NAMES[name]! : all
    const n = ten ? Number(ten) : parseInt(hex!, 16)
    return n > 31 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : ' '
  })
}
