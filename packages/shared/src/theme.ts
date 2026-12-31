/**
 * How the app looks: a colour, the ground behind everything, and what is drawn on it. It starts as it always was: black, white words, the dark red of the logo, nothing drawn.
 * The colour marks what the user chose or what needs them, and the logo with its ring wears it too. `area` is for areas with white words on them, `line` for lines, `text` for words on a dark ground, `deep` for words on a light one. `second` only stands beside it in backgrounds.
 */
export interface Accent { name: string; area: string; up: string; line: string; text: string; deep: string; second: string; /** Holds it back where it shines on a dark ground: 0.92 is a touch dimmer and darker. */ calm?: number }
type Rgb = [number, number, number]
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb
const hex = (c: Rgb): string => `#${c.map((x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, '0')).join('')}`
const mixed = (a: Rgb, b: Rgb, k: number): Rgb => a.map((x, i) => x + (b[i]! - x) * k) as Rgb
const light = (c: Rgb): number => { const [r, g, b] = c.map((x) => { const v = x / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }) as Rgb; return 0.2126 * r + 0.7152 * g + 0.0722 * b }
/** How well one colour can be read on the other: 4.5 is needed for words, 3 for lines. */
export function contrast(a: string, b: string): number { const [x, y] = [light(rgb(a)), light(rgb(b))]; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
/** Makes the shades out of one colour. Each is moved towards black or white only as far as it takes until it can be read where it is used, so no choice makes the app unreadable. */
function shades(name: string, from: `#${string}`, beside?: `#${string}`): Accent {
  const own = rgb(from), until = (a: Rgb, to: Rgb, good: (c: string) => boolean): string => { for (let k = 0; k < 1; k += 0.02) { const c = hex(mixed(a, to, k)); if (good(c)) return c } return hex(to) }
  const white: Rgb = [255, 255, 255], black: Rgb = [0, 0, 0], dark = '#1d2025', bright = '#e6ebe6'
  const area = until(own, black, (c) => contrast('#ffffff', c) >= 7), up = hex(mixed(rgb(area), white, 0.1)), seen = until(own, black, (c) => contrast(c, bright) >= 3)
  const line = until(rgb(seen), white, (c) => contrast(c, dark) >= 3), text = until(own, white, (c) => contrast(c, dark) >= 7)
  // The neighbour for backgrounds: the same colour, turned a little on the circle of colours.
  const [r, g, b] = rgb(area), second = beside ?? hex([r * 0.62 + g * 0.38, g * 0.62 + b * 0.38, b * 0.62 + r * 0.38])
  // Words on the darkest of the light grounds need a little more than white words on the area do.
  const deep = until(rgb(area), black, (c) => contrast('#ffffff', c) >= 7.6)
  return { name, area, up, line, text, deep, second }
}
export const ACCENTS = {
  crimson: { name: 'Crimson', area: '#850f22', up: '#a3142c', line: '#c22a45', text: '#e0637a', deep: '#850f22', second: '#b4501e', calm: 0.92 },
  tyrian: { name: 'Tyrian', area: '#54195f', up: '#6d2579', line: '#a456b6', text: '#cf96dc', deep: '#5f1d6c', second: '#24308a' },
  lapis: { name: 'Lapis', area: '#24308a', up: '#3140ad', line: '#5c6be0', text: '#a3adf5', deep: '#24308a', second: '#6d2579' },
  aegean: { name: 'Aegean', area: '#124468', up: '#1a5a87', line: '#2f86bf', text: '#7bbbe6', deep: '#124c76', second: '#1f7f79' },
  verdigris: { name: 'Verdigris', area: '#0f4d4a', up: '#176461', line: '#2b918c', text: '#74c7c2', deep: '#0e4f4c', second: '#2f7a4a' },
  laurel: { name: 'Laurel', area: '#1d5233', up: '#286b44', line: '#35915a', text: '#77c698', deep: '#1b5733', second: '#7d7a1c' },
  olive: { name: 'Olive', area: '#4c4f14', up: '#62661d', line: '#858b2c', text: '#c6cb72', deep: '#4b4e12', second: '#8a5a12' },
  gold: { name: 'Gold', area: '#6b5208', up: '#836610', line: '#a5811c', text: '#e0bf60', deep: '#664e06', second: '#9a4a14' },
  bronze: { name: 'Bronze', area: '#7a4a12', up: '#935c1a', line: '#b57830', text: '#dfae6c', deep: '#75450d', second: '#8a1f2f' },
  ember: { name: 'Ember', area: '#8f3206', up: '#ad4310', line: '#cf5a20', text: '#f09a66', deep: '#8c3105', second: '#a8780f' },
  rose: { name: 'Rose', area: '#8a1f55', up: '#a62c69', line: '#d04f8d', text: '#f09bc0', deep: '#861c51', second: '#c0602e' },
  ash: { name: 'Ash', area: '#4a4a52', up: '#5d5d66', line: '#85858f', text: '#bdbdc6', deep: '#46464e', second: '#2f3a4a' },
  cinnabar: shades('Cinnabar', '#a3230f', '#b0700c'), coral: shades('Coral', '#9c3a3a', '#a8581c'), copper: shades('Copper', '#8a3f1e', '#5f2350'), fig: shades('Fig', '#5c2348', '#8a2a2a'),
  amethyst: shades('Amethyst', '#4a2d8f', '#8a2a78'), cornflower: shades('Cornflower', '#2c50a8', '#1f7f8f'), lagoon: shades('Lagoon', '#0d5663', '#1d6f4a'), steel: shades('Steel', '#35516b', '#4a4a80'),
  moss: shades('Moss', '#3f5a1c', '#7a6a14'), jade: shades('Jade', '#136049', '#14607a'), honey: shades('Honey', '#7d5a0a', '#8f3206'), sand: shades('Sand', '#6b5640', '#7a3f2a'),
  raspberry: shades('Raspberry', '#93163f', '#5f2379'), ultramarine: shades('Ultramarine', '#1d2fa0', '#0f6a8a'), malachite: shades('Malachite', '#0b5e3c', '#6a6a12'), peacock: shades('Peacock', '#0a5a78', '#4a3a9a'),
  heather: shades('Heather', '#6a4a7c', '#8a3f5a'), mahogany: shades('Mahogany', '#64281c', '#7a5a14'), saffron: shades('Saffron', '#8a5200', '#96281a'), pewter: shades('Pewter', '#50565e', '#5a4a52'),
} satisfies Record<string, Accent>
export type AccentId = keyof typeof ACCENTS
type Hsl = [h: number, s: number, l: number]
const toHsl = (colour: string): Hsl => {
  const [r, g, b] = rgb(colour).map((x) => x / 255) as Rgb, most = Math.max(r, g, b), least = Math.min(r, g, b), wide = most - least, l = (most + least) / 2
  const h = !wide ? 0 : most === r ? ((g - b) / wide + 6) % 6 : most === g ? (b - r) / wide + 2 : (r - g) / wide + 4
  return [h * 60, wide ? wide / (1 - Math.abs(2 * l - 1)) : 0, l]
}
const fromHsl = ([h, s, l]: Hsl): string => hex([0, 8, 4].map((n) => { const k = (n + h / 30) % 12; return 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))) }) as Rgb)
/** The words that stand on a colour too bright for white ones. */
const DARK_ON = '#141008'
/** On a dark ground the colour has to shine: the same hue and saturation, only lighter. Gold and its neighbours turn brown that way while white can be read on them, so they become bright and take dark words. */
function shining(a: Accent, g: Ground): Record<'area' | 'up' | 'line' | 'text' | 'on' | 'flame' | 'flameUp', string> {
  const [h, full, from] = toHsl(a.area), k = a.calm ?? 1, s = Math.min(full, 0.8), bright = h >= 33 && h <= 75 && full > 0.3
  const at = (l: number): string => fromHsl([h, s, Math.min(1, l)])
  /** The darkest lightness from `l` on that is good. */
  const raised = (l: number, good: (c: string) => boolean): number => { while (l < 1 && !good(at(l))) l += 0.002; return l }
  let l = from
  if (bright) l = raised(l, (c) => contrast(c, '#000000') >= 8 * k)
  else while (contrast('#ffffff', at(l + 0.002)) >= 6.2 / k) l += 0.002
  let up = l + (bright ? 0.05 : 0.04)
  while (!bright && contrast('#ffffff', at(up)) < 4.5) up -= 0.002
  const line = raised(l, (c) => contrast(c, g.ground) >= 5 * k), flame = bright ? l : raised(from, (c) => contrast(c, g.ground) >= 4.3 * k)
  return { area: at(l), up: at(up), line: at(line), text: at(raised(line, (c) => contrast(c, g.ground) >= (bright ? 10.5 : 6.2) * k)), on: bright ? DARK_ON : '#ffffff', flame: at(flame), flameUp: at(flame + 0.035) }
}
const over = (top: string, under: string, k: number): string => hex(mixed(rgb(under), rgb(top), k))
/** How much of a colour can lie on the ground and on what is raised from it, with the words on it still clear, and those in the colour (`coloured`) too. In percent. */
const tint = (colour: string, g: Ground, most: number, coloured?: string): number => { let k = most; while (k > 0 && [g.ground, g.raise].some((under) => { const on = over(colour, under, k / 100); return contrast(g.ink, on) < 7 || (!!coloured && contrast(coloured, on) < 4.5) })) k--; return k }

export interface Ground { name: string; light: boolean; ground: string; raise: string; ink: string; text: string; soft: string; faint: string }
export const GROUNDS = {
  black: { name: 'Black', light: false, ground: '#000000', raise: '#0e0e10', ink: '#ffffff', text: '#f6f6f8', soft: '#bcbcc5', faint: '#92929c' },
  ink: { name: 'Ink', light: false, ground: '#07090f', raise: '#11141d', ink: '#ffffff', text: '#f3f5fa', soft: '#b9becd', faint: '#9197a6' },
  wine: { name: 'Wine', light: false, ground: '#0d0406', raise: '#1a0b0f', ink: '#ffffff', text: '#faf3f3', soft: '#c9bbbf', faint: '#9f8f93' },
  pine: { name: 'Pine', light: false, ground: '#040a07', raise: '#0d1712', ink: '#ffffff', text: '#f2f8f3', soft: '#b8c5be', faint: '#8e9c94' },
  umber: { name: 'Umber', light: false, ground: '#0b0704', raise: '#18110b', ink: '#ffffff', text: '#faf5ef', soft: '#c9c0b8', faint: '#9f958d' },
  slate: { name: 'Slate', light: false, ground: '#121417', raise: '#1d2025', ink: '#ffffff', text: '#f2f4f6', soft: '#bfc5cf', faint: '#9ba2ac' },
  marble: { name: 'Marble', light: true, ground: '#f1eeee', raise: '#ffffff', ink: '#17090c', text: '#2a2023', soft: '#5f5457', faint: '#6f6266' },
  mist: { name: 'Mist', light: true, ground: '#e9edf1', raise: '#ffffff', ink: '#0b1118', text: '#1d252d', soft: '#4f5a65', faint: '#5f6a75' },
  linen: { name: 'Linen', light: true, ground: '#f3eee4', raise: '#fffdf8', ink: '#19130a', text: '#2b241a', soft: '#5f5545', faint: '#6e6351' },
  midnight: { name: 'Midnight', light: false, ground: '#050817', raise: '#0f1429', ink: '#ffffff', text: '#f1f4fe', soft: '#b8bfd7', faint: '#9199b5' },
  plum: { name: 'Plum', light: false, ground: '#0c0611', raise: '#191020', ink: '#ffffff', text: '#f9f3fb', soft: '#c6bbce', faint: '#9d91a6' },
  sea: { name: 'Deep sea', light: false, ground: '#030b0d', raise: '#0c181b', ink: '#ffffff', text: '#f0f8f9', soft: '#b6c6cb', faint: '#8b9da2' },
  graphite: { name: 'Graphite', light: false, ground: '#18181a', raise: '#232326', ink: '#ffffff', text: '#f5f5f7', soft: '#c6c6ce', faint: '#a4a4ad' },
  forest: { name: 'Forest', light: false, ground: '#0e1712', raise: '#18231d', ink: '#ffffff', text: '#f2f8f3', soft: '#becbc4', faint: '#99a79f' },
  cocoa: { name: 'Cocoa', light: false, ground: '#17110e', raise: '#241b17', ink: '#ffffff', text: '#fbf5f0', soft: '#cfc4be', faint: '#a99d95' },
  white: { name: 'White', light: true, ground: '#ffffff', raise: '#f6f5f5', ink: '#101012', text: '#232327', soft: '#5b5b63', faint: '#6e6e77' },
  blush: { name: 'Blush', light: true, ground: '#f8ecee', raise: '#fffafa', ink: '#1c0a0f', text: '#2f1f23', soft: '#65525a', faint: '#74606a' },
  sage: { name: 'Sage', light: true, ground: '#e8eee6', raise: '#fbfdfa', ink: '#0b140c', text: '#1e281f', soft: '#4f5b50', faint: '#5e6a5f' },
  lilac: { name: 'Lilac', light: true, ground: '#eeebf6', raise: '#fdfcff', ink: '#110c1c', text: '#252030', soft: '#5a5468', faint: '#696278' },
  petrol: { name: 'Petrol', light: false, ground: '#08161b', raise: '#11222a', ink: '#ffffff', text: '#f0f7f9', soft: '#b9c8d0', faint: '#94a5ae' },
  rosewood: { name: 'Rosewood', light: false, ground: '#190c0d', raise: '#281618', ink: '#ffffff', text: '#fdf3f2', soft: '#d2c1c2', faint: '#ad9b9b' },
  apricot: { name: 'Apricot', light: true, ground: '#faede2', raise: '#fffaf5', ink: '#1c1009', text: '#2e2119', soft: '#61524a', faint: '#6e5f56' },
  stone: { name: 'Stone', light: true, ground: '#edebe7', raise: '#fbfaf7', ink: '#131210', text: '#262420', soft: '#54514a', faint: '#625e56' },
  butter: { name: 'Butter', light: true, ground: '#f7f2d9', raise: '#fffdf2', ink: '#17150a', text: '#2a2718', soft: '#5b5640', faint: '#68634b' },
  sky: { name: 'Sky', light: true, ground: '#e5eff7', raise: '#fafdff', ink: '#08131c', text: '#1a2630', soft: '#4b5a68', faint: '#5a6977' },
  indigo: { name: 'Indigo', light: false, ground: '#0b0a1f', raise: '#171632', ink: '#ffffff', text: '#f2f2fb', soft: '#bfbfdb', faint: '#9998bf' },
  mulberry: { name: 'Mulberry', light: false, ground: '#16091a', raise: '#251429', ink: '#ffffff', text: '#f9f2fa', soft: '#cbbed1', faint: '#a998b0' },
  bottle: { name: 'Bottle green', light: false, ground: '#04120f', raise: '#0d201c', ink: '#ffffff', text: '#f0f7f4', soft: '#b9c7c1', faint: '#8ea298' },
  tobacco: { name: 'Tobacco', light: false, ground: '#1a130d', raise: '#281f17', ink: '#ffffff', text: '#fbf6ef', soft: '#d0c7be', faint: '#ada091' },
  porcelain: { name: 'Porcelain', light: true, ground: '#f4f6f9', raise: '#ffffff', ink: '#101317', text: '#22272c', soft: '#53585f', faint: '#636971' },
  peach: { name: 'Peach', light: true, ground: '#fdebe2', raise: '#fff9f5', ink: '#190f0b', text: '#2c201a', soft: '#604c44', faint: '#725b51' },
  pistachio: { name: 'Pistachio', light: true, ground: '#eef3da', raise: '#fcfef4', ink: '#13150b', text: '#25281a', soft: '#525740', faint: '#61674b' },
  seafoam: { name: 'Sea foam', light: true, ground: '#e2f2ee', raise: '#f9fefc', ink: '#0a1412', text: '#1b2825', soft: '#455753', faint: '#516863' },
  pearl: { name: 'Pearl', light: true, ground: '#f0ecf2', raise: '#fdfcfe', ink: '#120f15', text: '#26222a', soft: '#55505a', faint: '#65606b' },
} as const satisfies Record<string, Ground>
export type GroundId = keyof typeof GROUNDS

/** What can stand behind the messages. All but `picture` are drawn by the app, in the colour of the theme. */
export const ARTS = {
  none: 'None', 'live-embers': 'Living embers', 'live-galaxy': 'Galaxy', 'live-lights': 'Falling lights', 'live-swarm': 'Swarm',
  glow: 'Fade', dawn: 'Two colours', dusk: 'Dusk', veil: 'Veil', haze: 'Haze', corners: 'Corners', aurora: 'Northern lights', beams: 'Light beams', grain: 'Grain', halo: 'Halo', clouds: 'Clouds', folds: 'Folds',
  hills: 'Hills', mountains: 'Mountains', horizon: 'Horizon', moon: 'Moon', waves: 'Waves', silk: 'Silk', lines: 'Map lines', ripples: 'Ripples', rings: 'Rings', arches: 'Arches', columns: 'Columns', leaves: 'Laurel', stones: 'City wall', scales: 'Scales', reeds: 'Reeds',
  night: 'Night sky', snow: 'Snow', rain: 'Rain', bubbles: 'Bubbles', shards: 'Shards', marble: 'Marble', mosaic: 'Mosaic', weave: 'Weave', dots: 'Dots',
  dome: 'Dome', meander: 'Meander', labyrinth: 'Labyrinth', tracery: 'Tracery', lanterns: 'Lanterns', pines: 'Pine forest', strata: 'Layers of rock', brush: 'Brush', opal: 'Opal', terrazzo: 'Terrazzo', paper: 'Cut paper', flame: 'Flame', picture: 'Your picture',
} as const
export type ArtId = keyof typeof ARTS
/** The backgrounds that live: thousands of sparks that move, and answer to what happens. They always stand behind the whole window. Where they can't run, such as on a phone, a still drawing of the same stands in. */
export const LIVING = { 'live-embers': 'embers', 'live-galaxy': 'galaxy', 'live-lights': 'lights', 'live-swarm': 'swarm' } as const satisfies Partial<Record<ArtId, string>>
export type World = (typeof LIVING)[keyof typeof LIVING]
export const worldOf = (art: ArtId | undefined): World | null => (art && art in LIVING ? LIVING[art as keyof typeof LIVING] : null)
/** The background of the chats, or of one. */
export interface Wall {
  art: ArtId
  /** How clearly it shows, from 1 to 3. */
  clear: 1 | 2 | 3
  /** One of the user's own pictures. Only with `picture`. */
  picture?: string
  /** Out of focus, so words stand out. Only for a picture. */
  soft?: boolean
  /** It drifts, very slowly. It stands still while the window isn't in use and for whoever asked Windows for less movement. */
  moves?: boolean
  /** Only for one that lives: it moves by itself, but nothing flies in the chat and nothing leaps. */
  calm?: boolean
}
export type Words = 'small' | 'usual' | 'large' | 'largest'
export type Letters = 'usual' | 'windows' | 'book'
export interface Theme {
  /** A colour like #850f22 is one of the user's own. */
  accent: AccentId | `#${string}`
  ground: GroundId
  /** The ground while Windows is set to light. null: always the same. */
  day: GroundId | null
  wall: Wall
  /** The background also lies behind the list and the settings, not only behind the messages. */
  everywhere: boolean
  /** The size of the words in chats. */
  words: Words
  /** The kind of letters in chats. */
  letters: Letters
  /** New words of an answer fade in instead of standing there at once. */
  fades: boolean
}
export const THEME: Theme = { accent: 'crimson', ground: 'black', day: null, wall: { art: 'none', clear: 2 }, everywhere: false, words: 'usual', letters: 'usual', fades: true }
/** In pixels. */
export const WORDS: Record<Words, number> = { small: 14, usual: 15, large: 17, largest: 20 }
/** Only what comes with the app or with every computer, so nothing is loaded for it. */
export const LETTERS: Record<Letters, { name: string; font: string }> = {
  usual: { name: 'Usual', font: "'Inter Variable', 'Segoe UI', sans-serif" }, windows: { name: 'Like Windows', font: "'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif" }, book: { name: 'Like a book', font: "Georgia, 'Noto Serif', serif" },
}

/** Ready ones. Choosing one sets the colour, the ground and the background together. */
const ready = (name: string, accent: AccentId, ground: GroundId, art: ArtId): { name: string; accent: AccentId; ground: GroundId; art: ArtId } => ({ name, accent, ground, art })
export const THEMES = [
  ready('Peruere', 'crimson', 'black', 'none'), ready('Living embers', 'ember', 'black', 'live-embers'), ready('Galaxy', 'amethyst', 'black', 'live-galaxy'), ready('Falling lights', 'jade', 'midnight', 'live-lights'), ready('Swarm', 'crimson', 'black', 'live-swarm'), ready('White fade', 'aegean', 'mist', 'glow'), ready('Tyrian evening', 'tyrian', 'ink', 'dawn'), ready('Night sky', 'ash', 'black', 'night'), ready('Laurel hills', 'laurel', 'pine', 'hills'), ready('Rose dawn', 'rose', 'blush', 'dawn'), ready('Lapis veil', 'lapis', 'midnight', 'veil'), ready('Bronze', 'bronze', 'umber', 'grain'),
  ready('Northern lights', 'jade', 'midnight', 'aurora'), ready('Verdigris', 'verdigris', 'slate', 'lines'), ready('Horizon', 'ember', 'wine', 'horizon'), ready('Flame', 'crimson', 'wine', 'flame'), ready('Rain', 'aegean', 'slate', 'rain'), ready('Silk', 'crimson', 'black', 'silk'), ready('Mosaic', 'lapis', 'slate', 'mosaic'), ready('Alps', 'steel', 'ink', 'mountains'),
  ready('Full moon', 'cornflower', 'midnight', 'moon'), ready('Amethyst', 'amethyst', 'plum', 'corners'), ready('Lagoon', 'lagoon', 'sea', 'waves'), ready('Dusk', 'copper', 'plum', 'dusk'), ready('Aqueduct', 'sand', 'cocoa', 'arches'), ready('Winter', 'steel', 'graphite', 'snow'), ready('Moss', 'moss', 'forest', 'leaves'), ready('Cinnabar', 'cinnabar', 'cocoa', 'beams'),
  ready('Night flight', 'aegean', 'sea', 'live-swarm'), ready('Forge', 'crimson', 'wine', 'live-embers'), ready('Red galaxy', 'crimson', 'black', 'live-galaxy'), ready('Violet rain', 'heather', 'indigo', 'live-lights'), ready('Golden swarm', 'gold', 'black', 'live-swarm'), ready('Blue flames', 'cornflower', 'ink', 'live-embers'), ready('Blue galaxy', 'lapis', 'midnight', 'live-galaxy'), ready('Red curtain', 'crimson', 'black', 'live-lights'),
  ready('Ripples', 'verdigris', 'sea', 'ripples'), ready('Fig', 'fig', 'plum', 'bubbles'), ready('Honey', 'honey', 'umber', 'weave'), ready('Shards', 'cornflower', 'graphite', 'shards'), ready('Columns', 'gold', 'black', 'columns'), ready('Olive grove', 'olive', 'forest', 'hills'), ready('Embers', 'cinnabar', 'black', 'glow'), ready('Black and white', 'ash', 'black', 'none'),
  ready('Linen', 'gold', 'linen', 'glow'), ready('Marble', 'ash', 'marble', 'marble'), ready('Olive hills', 'olive', 'linen', 'hills'), ready('Haze', 'verdigris', 'mist', 'haze'), ready('Paper', 'crimson', 'white', 'none'), ready('Lilac', 'amethyst', 'lilac', 'veil'), ready('Clear sky', 'cornflower', 'sky', 'dusk'), ready('Sage', 'laurel', 'sage', 'leaves'),
  ready('Coral', 'coral', 'blush', 'waves'), ready('Morning', 'honey', 'linen', 'beams'), ready('Snowfall', 'steel', 'sky', 'mountains'), ready('White dunes', 'sand', 'white', 'hills'), ready('Rose petals', 'rose', 'white', 'bubbles'), ready('Mint', 'jade', 'sage', 'corners'), ready('Drawing', 'aegean', 'white', 'lines'), ready('Forum', 'copper', 'marble', 'arches'),
  ready('Eclipse', 'ember', 'black', 'halo'), ready('Night clouds', 'cornflower', 'ink', 'clouds'), ready('Curtain', 'crimson', 'rosewood', 'folds'), ready('City wall', 'sand', 'umber', 'stones'), ready('Scales', 'lagoon', 'petrol', 'scales'), ready('Reeds', 'moss', 'pine', 'reeds'), ready('Petrol', 'aegean', 'petrol', 'silk'), ready('Rosewood', 'copper', 'rosewood', 'grain'),
  ready('Clouds', 'steel', 'sky', 'clouds'), ready('Apricot', 'coral', 'apricot', 'halo'), ready('Stone', 'sand', 'stone', 'stones'), ready('Shells', 'lagoon', 'mist', 'scales'), ready('Meadow', 'olive', 'butter', 'reeds'), ready('Linen folds', 'fig', 'lilac', 'folds'), ready('Buttercup', 'honey', 'butter', 'glow'), ready('Gravel', 'ash', 'stone', 'grain'),
  ready('Pantheon', 'sand', 'black', 'dome'), ready('Meander', 'crimson', 'ink', 'meander'), ready('Labyrinth', 'pewter', 'graphite', 'labyrinth'), ready('Cathedral', 'ultramarine', 'indigo', 'tracery'), ready('Lanterns', 'saffron', 'tobacco', 'lanterns'), ready('Black forest', 'malachite', 'bottle', 'pines'), ready('Canyon', 'mahogany', 'cocoa', 'strata'), ready('Ink brush', 'pewter', 'black', 'brush'),
  ready('Opal', 'peacock', 'indigo', 'opal'), ready('Mulberry', 'raspberry', 'mulberry', 'silk'), ready('Peacock', 'peacock', 'petrol', 'scales'), ready('Heather', 'heather', 'mulberry', 'hills'), ready('Raspberry', 'raspberry', 'black', 'paper'), ready('Malachite', 'malachite', 'black', 'marble'), ready('Tobacco', 'saffron', 'tobacco', 'weave'), ready('Deep blue', 'ultramarine', 'black', 'glow'),
  ready('Old theatre', 'crimson', 'mulberry', 'folds'), ready('Quarry', 'pewter', 'slate', 'strata'), ready('Night train', 'saffron', 'ink', 'rain'), ready('Emerald', 'malachite', 'bottle', 'shards'), ready('Mahogany', 'mahogany', 'umber', 'columns'), ready('Violet hour', 'heather', 'indigo', 'dusk'),
  ready('Porcelain', 'ultramarine', 'porcelain', 'brush'), ready('Terrazzo', 'coral', 'porcelain', 'terrazzo'), ready('Peach', 'coral', 'peach', 'paper'), ready('Pistachio', 'moss', 'pistachio', 'leaves'), ready('Sea foam', 'peacock', 'seafoam', 'waves'), ready('Pearl', 'heather', 'pearl', 'opal'), ready('White dome', 'sand', 'marble', 'dome'), ready('Mosaic floor', 'mahogany', 'linen', 'meander'),
  ready('Maze', 'ash', 'white', 'labyrinth'), ready('White cathedral', 'pewter', 'pearl', 'tracery'), ready('Forest in the mist', 'malachite', 'mist', 'pines'), ready('Raspberry ice', 'raspberry', 'blush', 'opal'), ready('Desert', 'saffron', 'apricot', 'strata'), ready('Lagoon at noon', 'lagoon', 'seafoam', 'ripples'), ready('Spring', 'malachite', 'pistachio', 'glow'), ready('Festival', 'saffron', 'butter', 'lanterns'),
  ready('First snow', 'cornflower', 'porcelain', 'snow'), ready('Pure fade', 'ash', 'white', 'glow'), ready('Pink fade', 'raspberry', 'pearl', 'dawn'), ready('Caramel fade', 'honey', 'butter', 'dusk'), ready('Mint fade', 'jade', 'seafoam', 'veil'), ready('Blue fade', 'lapis', 'sky', 'glow'),
  ready('Peach fade', 'copper', 'peach', 'halo'), ready('Bay', 'lagoon', 'sky', 'waves'), ready('Dew', 'laurel', 'sage', 'bubbles'), ready('Rings in the water', 'aegean', 'porcelain', 'rings'), ready('Confetti', 'raspberry', 'white', 'dots'), ready('Harvest', 'honey', 'linen', 'horizon'),
  ready('Polar night', 'jade', 'indigo', 'aurora'), ready('Harvest moon', 'ember', 'cocoa', 'moon'), ready('Moon over the sea', 'cornflower', 'sea', 'moon'), ready('Blue snow', 'steel', 'midnight', 'snow'), ready('Starry forest', 'malachite', 'forest', 'night'), ready('Red horizon', 'cinnabar', 'mulberry', 'horizon'),
  ready('Mosaic at night', 'lagoon', 'petrol', 'mosaic'), ready('Vinyl', 'gold', 'graphite', 'rings'), ready('Fireflies', 'honey', 'bottle', 'dots'), ready('Volcano', 'ember', 'black', 'strata'), ready('Velvet', 'rose', 'plum', 'folds'),
]
/** One that nobody has thought of yet. `dice` gives numbers from 0 to 1. */
export function mixTheme(dice: () => number = Math.random): Pick<Theme, 'accent' | 'ground' | 'wall'> {
  const one = <T,>(all: T[]): T => all[Math.min(all.length - 1, Math.floor(dice() * all.length))]!
  return { accent: one(Object.keys(ACCENTS) as AccentId[]), ground: one(Object.keys(GROUNDS) as GroundId[]), wall: { art: one((Object.keys(ARTS) as ArtId[]).filter((a) => a !== 'none' && a !== 'picture')), clear: 2 } }
}
/** The colour and the ground that go with a picture, from its pixels (red, green, blue, and how solid). The colour is the one that is seen most among the clear ones, the ground the nearest that is as light or dark as the picture. */
export function fromPixels(all: ArrayLike<number>): Pick<Theme, 'accent' | 'ground'> {
  const bins = Array.from({ length: 24 }, () => ({ n: 0, c: [0, 0, 0] as Rgb })), sum: Rgb = [0, 0, 0]
  let count = 0
  for (let i = 0; i + 3 < all.length; i += 4) {
    if (all[i + 3]! < 128) continue
    const c: Rgb = [all[i]!, all[i + 1]!, all[i + 2]!], most = Math.max(...c), least = Math.min(...c), wide = most - least
    count++; c.forEach((x, k) => { sum[k]! += x })
    if (wide < 24) continue
    const turn = most === c[0] ? ((c[1] - c[2]) / wide + 6) % 6 : most === c[1] ? (c[2] - c[0]) / wide + 2 : (c[0] - c[1]) / wide + 4, bin = bins[Math.floor(turn * 4) % 24]!, k = wide * wide
    bin.n += k; c.forEach((x, j) => { bin.c[j]! += x * k })
  }
  const mean = sum.map((x) => x / Math.max(1, count)) as Rgb, bright = light(mean) > 0.3, best = bins.reduce((a, b) => (b.n > a.n ? b : a)), accent = best.n ? hex(best.c.map((x) => x / best.n) as Rgb) as `#${string}` : 'ash'
  const tint = (c: Rgb): Rgb => { const m = (c[0] + c[1] + c[2]) / 3 || 1; return c.map((x) => x / m) as Rgb }, want = tint(mean), far = (g: Ground): number => tint(rgb(g.light ? g.ground : g.raise)).reduce((n, x, i) => n + (x - want[i]!) ** 2, 0)
  const ground = (Object.keys(GROUNDS) as GroundId[]).filter((g) => GROUNDS[g].light === bright).sort((a, b) => far(GROUNDS[a]) - far(GROUNDS[b]))[0]!
  return { accent, ground }
}
/** The user's own pictures: how many are kept, how large one may be, and how it is made smaller before it is sent. */
export const WALL_LIMITS = { pictures: 12, bytes: 4 * 2 ** 20, side: 2_200 }

const isColour = (x: unknown): x is `#${string}` => typeof x === 'string' && /^#[0-9a-f]{6}$/i.test(x)

export const accentOf = (id: Theme['accent']): Accent => (isColour(id) ? shades('Your own', id) : ACCENTS[id as AccentId] ?? ACCENTS.crimson)
/** The ground that counts right now. */
export const groundOf = (theme: Pick<Theme, 'ground' | 'day'>, day: boolean): Ground => GROUNDS[(day && theme.day) || theme.ground] ?? GROUNDS.black

/** What was kept by an older or newer version may miss something or name a colour that isn't there. */
export function themeOf(kept: Partial<Theme> | null | undefined): Theme {
  const has = <T extends object>(all: T, id: unknown): boolean => typeof id === 'string' && Object.hasOwn(all, id), t = { ...THEME, ...kept }
  return {
    accent: has(ACCENTS, t.accent) || isColour(t.accent) ? t.accent : THEME.accent, ground: has(GROUNDS, t.ground) ? t.ground : THEME.ground, day: has(GROUNDS, t.day) ? t.day : null,
    wall: t.wall && has(ARTS, t.wall.art) && [1, 2, 3].includes(t.wall.clear) ? t.wall : THEME.wall, everywhere: t.everywhere === true, words: has(WORDS, t.words) ? t.words : THEME.words, letters: has(LETTERS, t.letters) ? t.letters : THEME.letters, fades: t.fades !== false,
  }
}
/** A look somebody put together and kept under a name. The size and the kind of the letters, and how words come, stay as they are when it is worn. */
export interface OwnLook extends Omit<Theme, 'words' | 'letters' | 'fades'> { name: string }
export const LOOK_LIMITS = { most: 40, name: 40 } as const
export const lookOf = (name: string, { accent, ground, day, wall, everywhere }: Omit<Theme, 'words' | 'letters' | 'fades'>): OwnLook => ({ name, accent, ground, day, wall, everywhere })
/** Read over at the start, as the theme is. One without a name is left out. */
export const looksOf = (kept: unknown): OwnLook[] => (Array.isArray(kept) ? kept as Partial<OwnLook>[] : []).flatMap((l) => (typeof l?.name === 'string' && l.name.trim() ? [lookOf(l.name, themeOf(l))] : [])).slice(0, LOOK_LIMITS.most)
const wallKey = (w: Wall): string => [w.art, w.clear, w.picture, !!w.soft, !!w.moves, !!w.calm].join(' ')
export const isWorn = (theme: Theme, l: OwnLook): boolean => l.accent === theme.accent && l.ground === theme.ground && l.day === theme.day && l.everywhere === theme.everywhere && wallKey(l.wall) === wallKey(theme.wall)
/** What a new look is called until somebody has a better name. */
export function nameFor(theme: Omit<Theme, 'words' | 'letters'>, taken: readonly string[] = []): string {
  const colour = theme.accent.startsWith('#') ? 'My colour' : ACCENTS[theme.accent as AccentId].name, name = `${colour} on ${GROUNDS[theme.ground].name.toLowerCase()}`
  for (let i = 1; ; i++) { const n = i === 1 ? name : `${name} ${i}`; if (!taken.includes(n)) return n }
}
/** The CSS variables of a theme. styles.css has the same names with the values it comes with. */
export function colours(theme: Pick<Theme, 'accent' | 'ground' | 'day' | 'words'> & { letters?: Letters }, day = false): Record<string, string> {
  const a = accentOf(theme.accent), g = groundOf(theme, day), [m1, m2, m3, m4, m5] = g.light ? ['#2b2023', '#3d3135', '#6d6064', '#b9adb0', '#d8cfd1'] : ['#f6f1f1', '#d9d1d2', '#cfc5c7', '#9c8d91', '#6a5a5e']
  // `flame` is the colour of the logo, and no words stand on it.
  const c = g.light ? { area: a.area, up: a.up, line: a.line, text: a.deep, on: '#ffffff', flame: a.area, flameUp: a.up } : shining(a, g)
  return {
    '--ground': g.ground, '--raise': g.raise, '--ink': g.ink, '--text': g.text, '--soft': g.soft, '--faint': g.faint,
    '--accent': c.area, '--accent-up': c.up, '--accent-line': c.line, '--accent-text': c.text, '--accent-second': a.second, '--on': c.on, '--flame': c.flame, '--flame-up': c.flameUp,
    '--accent-dim': `color-mix(in srgb, ${c.area} ${g.light ? 16 : tint(c.area, g, 36, c.text)}%, transparent)`, '--words': `${WORDS[theme.words]}px`, '--read': LETTERS[theme.letters ?? 'usual'].font,
    // What is chosen among several things.
    '--chosen': g.light ? 'color-mix(in srgb, var(--ink) 15%, transparent)' : `color-mix(in srgb, ${c.line} ${tint(c.line, g, 26, c.text)}%, transparent)`,
    // The letter of the logo: from its light side to its shadow. On a light ground it is dark.
    '--mark-1': m1!, '--mark-2': m2!, '--mark-3': m3!, '--mark-4': m4!, '--mark-5': m5!,
  }
}

export interface WallPicture { id: string; at: string }
export interface WallApi {
  /** The user's own pictures, the newest first. */
  'wall.list': { in: void; out: WallPicture[] }
  'wall.read': { in: { id: string }; out: { type: string; data: string } }
  /** Keeps a picture, in base64. The window made it smaller before, and what a camera writes into a file is gone by then. The oldest one that nobody uses goes when there are too many. */
  'wall.add': { in: { data: string }; out: WallPicture }
  'wall.remove': { in: { id: string }; out: WallPicture[] }
}
