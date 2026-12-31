/** Finds boxes in boxes: something with a background, a frame or a shadow of its own inside something else with one. */
export interface Box { inner: string; outer: string; size: string; around: string }

/** Runs inside the page, so it has to stand alone. A single line above or below is no frame: all four sides are. */
export function boxes(): Box[] {
  const out: Box[] = [], name = (x: Element): string => `${x.tagName.toLowerCase()}${typeof x.className === 'string' && x.className.trim() ? `.${x.className.trim().split(/\s+/).join('.')}` : ''}`
  const clear = (c: string): boolean => c === 'transparent' || /rgba\([^)]*,\s*0\)$|\/\s*0\)$/.test(c)
  const boxed = (x: Element): boolean => {
    const s = getComputedStyle(x)
    if (s.backgroundImage !== 'none' || !clear(s.backgroundColor) || s.boxShadow !== 'none') return true
    return ['Top', 'Right', 'Bottom', 'Left'].every((side) => parseFloat(s[`border${side}Width` as 'borderTopWidth']) > 0 && s[`border${side}Style` as 'borderTopStyle'] !== 'none' && !clear(s[`border${side}Color` as 'borderTopColor']))
  }
  const big = (r: DOMRect): boolean => r.width >= 24 && r.height >= 24
  // What may well have a look of its own, with all that is inside of it.
  const let_be = 'button, input, select, textarea, a, [role=button], [role=slider], label.switch, img, picture, video, canvas, svg, pre, code, .xterm, [inert], [aria-hidden=true], .wall, .logo, .lane-bar'
  const size = (r: DOMRect): string => `${Math.round(r.width)}x${Math.round(r.height)}`
  for (const x of document.body.querySelectorAll('*')) {
    const r = x.getBoundingClientRect()
    if (x.closest(let_be) || !big(r) || !x.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || !boxed(x)) continue
    for (let up = x.parentElement; up && up !== document.body; up = up.parentElement) {
      const o = up.getBoundingClientRect()
      // What fills the window is the ground, not a box.
      if (o.width >= innerWidth * 0.95 && o.height >= innerHeight * 0.95) break
      if (big(o) && boxed(up)) { out.push({ inner: name(x), outer: name(up), size: size(r), around: size(o) }); break }
    }
  }
  return out
}

/** One line for each pair of names, the most frequent first. */
export function tally(found: (Box & { page: string })[]): string[] {
  const all = new Map<string, { n: number; pages: Set<string>; sizes: string }>()
  for (const b of found) {
    const key = `${b.inner} in ${b.outer}`, one = all.get(key) ?? { n: 0, pages: new Set<string>(), sizes: `${b.size} in ${b.around}` }
    one.n++; one.pages.add(b.page); all.set(key, one)
  }
  return [...all].sort((a, b) => b[1].n - a[1].n).map(([key, x]) => `${x.n}x ${key} (${x.sizes}), on ${[...x.pages].join(', ')}`)
}
