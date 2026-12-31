import { describe, expect, it } from 'vitest'
import { ACCENTS, accentOf, ARTS, colours, contrast, fromPixels, GROUNDS, mixTheme, THEME, themeOf, THEMES } from '../src/theme.ts'

const over = (top: string, under: string, k: number): string => `#${[1, 3, 5].map((i) => Math.round(parseInt(top.slice(i, i + 2), 16) * k + parseInt(under.slice(i, i + 2), 16) * (1 - k)).toString(16).padStart(2, '0')).join('')}`
describe('themes', () => {
  it('can be read in every colour on every ground, the own ones too', () => {
    const own = ['#ffff00', '#00ff00', '#ffffff', '#000000', '#0000ff', '#ff00ff', '#7f7f7f', '#ff8800', '#88ccff', '#102030'] as const, bad: string[] = [], need = (x: number, least: number, what: string): void => { if (x < least) bad.push(`${what} ${x.toFixed(2)}`) }
    for (const [name, a] of [...Object.entries(ACCENTS), ...own.map((h) => [h, accentOf(h)] as const)]) {
      need(contrast('#ffffff', a.area), 4.5, `white on ${name}`); need(contrast('#ffffff', a.up), 4.5, `white on the lighter ${name}`)
      for (const [id, g] of Object.entries(GROUNDS)) {
        const words = g.light ? a.deep : a.text, dim = over(a.area, g.ground, g.light ? 0.16 : 0.36)
        for (const under of [g.ground, g.raise, dim]) need(contrast(words, under), 4.5, `${name} words on ${id}`)
        need(contrast(a.line, g.ground), 3, `${name} lines on ${id}`); need(contrast(g.ink, dim), 7, `ink on ${name} on ${id}`)
      }
    }
    for (const [id, g] of Object.entries(GROUNDS)) for (const c of ['ink', 'text', 'soft', 'faint'] as const) for (const under of [g.ground, g.raise]) need(contrast(g[c], under), c === 'faint' ? 4.4 : 4.5, `${c} on ${id}`)
    expect(bad).toEqual([])
  })
  it('can be read in every ready theme and ground, also on the main button, in a field and in its empty words', () => {
    const bad: string[] = [], need = (x: number, least: number, what: string): void => { if (x < least) bad.push(`${what} ${x.toFixed(2)}`) }
    const all = [...THEMES.map((t) => ({ ...THEME, accent: t.accent, ground: t.ground })), ...Object.keys(GROUNDS).flatMap((ground) => Object.keys(ACCENTS).map((accent) => ({ ...THEME, accent, ground }) as typeof THEME))]
    for (const t of all) {
      const c = colours(t), name = `${t.accent} on ${t.ground}`, ink = c['--ink']!, ground = c['--ground']!
      need(contrast(c['--on']!, c['--accent']!), 4.5, `main button ${name}`); need(contrast(c['--on']!, c['--accent-up']!), 4.5, `main button under the pointer ${name}`)
      need(contrast(c['--accent-text']!, ground), 4.5, `accent words ${name}`)
      for (const [fill, k] of [['a field', 0.055], ['a field in use', 0.1]] as const) {
        const under = over(ink, ground, k)
        need(contrast(c['--text']!, under), 4.5, `words in ${fill} ${name}`); need(contrast(c['--faint']!, under), 3, `empty words in ${fill} ${name}`); need(contrast(c['--soft']!, under), 3, `soft words in ${fill} ${name}`)
      }
    }
    expect(bad).toEqual([])
  })
  it('shines on every dark ground, in every colour and the own ones too', () => {
    const own = ['#ffff00', '#00ff00', '#ffffff', '#000000', '#0000ff', '#ff00ff', '#7f7f7f', '#ff8800', '#88ccff', '#102030', '#c9a227'], bad: string[] = [], need = (x: number, least: number, what: string): void => { if (x < least) bad.push(`${what} ${x.toFixed(2)}`) }
    for (const accent of [...Object.keys(ACCENTS), ...own]) for (const [ground, g] of Object.entries(GROUNDS)) {
      if (g.light) continue
      const c = colours({ ...THEME, accent: accent as typeof THEME.accent, ground: ground as typeof THEME.ground }), name = `${accent} on ${ground}`, on = c['--on']!, dark = on !== '#ffffff', k = accentOf(accent as typeof THEME.accent).calm ?? 1
      const mixedOf = (value: string): string => { const [, colour, percent] = /(#[0-9a-f]{6}) (\d+)%/.exec(value)!; return over(colour!, g.ground, Number(percent) / 100) }
      need(contrast(on, c['--accent']!), dark ? 7 : 6.15 / k, `words on ${name}`); need(contrast(on, c['--accent-up']!), 4.5, `words on the lighter ${name}`)
      if (dark) need(contrast('#000000', c['--accent']!), 8, `brightness of ${name}`)
      need(contrast(c['--accent-line']!, g.ground), 5 * k, `lines ${name}`); need(contrast(c['--accent-text']!, g.ground), 6.2 * k, `accent words ${name}`)
      for (const under of [g.raise, mixedOf(c['--accent-dim']!), mixedOf(c['--chosen']!)]) need(contrast(c['--accent-text']!, under), 4.5, `accent words on a plate, ${name}`)
      need(contrast(c['--flame']!, g.ground), 4.3 * k, `the logo ${name}`); need(contrast(c['--flame-up']!, c['--flame']!), 1.05, `the lighter part of the logo ${name}`)
      need(contrast(g.ink, mixedOf(c['--accent-dim']!)), 7, `ink on the soft colour ${name}`); need(contrast(g.ink, mixedOf(c['--chosen']!)), 7, `ink on what is chosen ${name}`)
    }
    expect(bad).toEqual([])
  })
  it('holds back only Crimson: every other colour is what it was, to the digit', () => {
    let sum = 0x811c9dc5
    for (const accent of [...Object.keys(ACCENTS).filter((a) => a !== 'crimson'), '#ffff00', '#2244cc', '#c9a227']) for (const ground of Object.keys(GROUNDS)) {
      for (const ch of JSON.stringify(colours({ ...THEME, accent: accent as typeof THEME.accent, ground: ground as typeof THEME.ground }))) sum = Math.imul(sum ^ ch.charCodeAt(0), 0x01000193) >>> 0
    }
    // Taken before Crimson got its number. A new accent or ground changes it too.
    expect(sum.toString(16)).toBe('bea19702')
    expect(Object.entries(ACCENTS).filter(([, a]) => 'calm' in a).map(([id]) => id)).toEqual(['crimson'])
  })
  it('gives gold and its neighbours dark words, and leaves light grounds as they were', () => {
    for (const accent of ['gold', 'honey', 'olive', 'saffron', '#c9a227'] as const) expect(colours({ ...THEME, accent })['--on']).toBe('#141008')
    for (const accent of ['crimson', 'bronze', 'lapis', 'ash', 'moss'] as const) expect(colours({ ...THEME, accent })['--on']).toBe('#ffffff')
    for (const [accent, a] of Object.entries(ACCENTS)) expect(colours({ ...THEME, accent: accent as typeof THEME.accent, ground: 'white' })).toMatchObject({ '--accent': a.area, '--accent-up': a.up, '--accent-line': a.line, '--accent-text': a.deep, '--on': '#ffffff', '--flame': a.area, '--flame-up': a.up, '--chosen': 'color-mix(in srgb, var(--ink) 15%, transparent)' })
  })
  it('has ready ones with names of their own, light and dark, made of parts that are there', () => {
    expect(new Set(THEMES.map((t) => t.name)).size).toBe(THEMES.length); expect(new Set(THEMES.map((t) => `${t.accent} ${t.ground} ${t.art}`)).size).toBe(THEMES.length)
    expect(THEMES.filter((t) => !(t.accent in ACCENTS) || !(t.ground in GROUNDS) || !(t.art in ARTS))).toEqual([]); expect(THEMES.filter((t) => GROUNDS[t.ground].light).length).toBeGreaterThan(10)
  })
  it('begins as the app always was', () => { expect(colours(THEME)).toMatchObject({ '--ground': '#000000', '--ink': '#ffffff', '--text': '#f6f6f8', '--accent': '#b5142e', '--flame': '#d41836', '--words': '15px' }) })
  it('puts what is missing or unknown in what was kept back to how it comes', () => {
    expect(themeOf(null)).toEqual(THEME); expect(themeOf({ accent: 'pink' as never, ground: 'mist', wall: { art: 'gone' as never, clear: 2 } })).toEqual({ ...THEME, ground: 'mist' })
    expect(themeOf({ accent: '#12ab9f', wall: { art: 'hills', clear: 3 }, everywhere: true })).toEqual({ ...THEME, accent: '#12ab9f', wall: { art: 'hills', clear: 3 }, everywhere: true })
  })
  it('takes the ground for the day only while it is day', () => { const t = { ...THEME, day: 'marble' as const }; expect(colours(t, true)['--ground']).toBe(GROUNDS.marble.ground); expect(colours(t, false)['--ground']).toBe('#000000') })
  it('mixes only from what is there', () => { for (const d of [0, 0.3, 0.7, 0.999, 1]) { const m = mixTheme(() => d); expect(themeOf(m)).toMatchObject(m); expect(['none', 'picture']).not.toContain(m.wall.art) } })
  it('finds the colour and the ground that go with a picture', () => {
    const picture = (...all: [r: number, g: number, b: number, count: number][]): number[] => all.flatMap(([r, g, b, count]) => Array.from({ length: count }, () => [r, g, b, 255]).flat())
    expect(fromPixels(picture([10, 30, 60, 50], [20, 90, 140, 20]))).toEqual({ accent: '#145a8c', ground: 'midnight' }); expect(GROUNDS[fromPixels(picture([220, 210, 150, 40], [120, 160, 60, 30], [180, 210, 240, 30])).ground].light).toBe(true)
    expect(fromPixels(picture([90, 90, 90, 10])).accent).toBe('ash'); expect(fromPixels([]).accent).toBe('ash')
  })
  it('knows kinds of letters', () => { expect(colours(THEME)['--read']).toContain('Inter'); expect(colours({ ...THEME, letters: 'book' })['--read']).toContain('Georgia'); expect(themeOf({ letters: 'runes' as never }).letters).toBe('usual') })
})
