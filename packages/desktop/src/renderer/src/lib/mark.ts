import mark from '../assets/mark.svg?raw'
import markSmall from '../assets/mark-small.svg?raw'
import ring from '../assets/ring.svg?raw'
import ringSmall from '../assets/ring-small.svg?raw'

/**
 * The logo in the colour of the theme. The files keep the colours it was made with, and here each of them becomes a variable of the stylesheet.
 * So it changes with the theme by itself, and a part of the page with variables of its own shows it in those.
 * What was black in it is the gap between flame and letter, so it takes the ground.
 */
const WEARS: [RegExp, string][] = [
  [/<g stroke="#000"/g, '<g fill="var(--ground)" stroke="var(--ground)"'],
  [/#850f22/g, 'var(--flame)'], [/#a0142c/g, 'var(--flame-up)'], [/#64091a/g, 'color-mix(in srgb, var(--flame) 80%, #000)'], [/#4d0815/g, 'color-mix(in srgb, var(--flame) 75%, #000)'],
  [/#93132a/g, 'color-mix(in srgb, var(--flame-up) 90%, #000)'], [/#b01a34/g, 'color-mix(in srgb, var(--flame-up) 60%, var(--accent-line))'],
  [/#f6f1f1/g, 'var(--mark-1)'], [/#d9d1d2/g, 'var(--mark-2)'], [/#8d8385/g, 'var(--mark-3)'], [/#4a3539/g, 'var(--mark-4)'], [/#1d1718/g, 'var(--mark-5)'],
]
const worn = (svg: string): string => WEARS.reduce((s, [from, to]) => s.replace(from, to), svg.trim())
/** The two stars of the ring apart, so the menu can show which one points. */
const stars = (svg: string): string => svg.replace(/<path d="(M507\.0 -32[^Z]*Z)(M507\.0 1698[^Z]*Z)"\/>/, '<path class="one" d="$1"/><path class="two" d="$2"/>')
/** The `-small` ones are bolder: the mark under 32 pixels, the ring up to 64. */
export const DRAWN = { mark: worn(mark), 'mark-small': worn(markSmall), ring: stars(worn(ring)), 'ring-small': worn(ringSmall) }
export type Drawing = keyof typeof DRAWN
/** Two drawings on one page must not share the names of their gradients: when the first is hidden, the second would lose its colours. */
export const drawing = (which: Drawing, id: string): string => DRAWN[which].replace(/id="(p[fls])"/g, `id="${id}$1"`).replace(/url\(#(p[fls])\)/g, `url(#${id}$1)`)
