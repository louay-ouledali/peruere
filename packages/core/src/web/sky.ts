import type { WebDay, WebWeather } from '@app/shared'
import { at, json, list, text } from './shape.ts'
import type { Spot } from './places.ts'

/** The forecast of MET Norway in plain words. Their signs are names such as "lightrainshowers_day". */
export function skyWords(sign: unknown): string | undefined {
  const s = text(sign, 60)?.replace(/_(?:day|night|polartwilight)$/, '')
  if (!s) return undefined
  const own: Record<string, string> = { clearsky: 'clear', fair: 'mostly clear', partlycloudy: 'partly cloudy', cloudy: 'cloudy', fog: 'fog' }
  if (own[s]) return own[s]
  const m = /^(lights?|heavy)?(rain|sleet|snow)(showers)?(andthunder)?$/.exec(s)
  return m ? `${m[1] ? (m[1].startsWith('light') ? 'light ' : 'heavy ') : ''}${m[2]!}${m[3] ? ' showers' : ''}${m[4] ? ' and thunder' : ''}` : undefined
}
/** How far the clock there is from world time, in hours. They don't tell, so it is taken from the sun, or from this computer when that fits. */
export function clock(lon: number, mine = -new Date().getTimezoneOffset() / 60): number { const sun = Math.round(lon / 15); return Math.abs(mine - sun) <= 2 ? mine : sun }

export function forecast(raw: string, spot: Spot, hours: number, most = 7): Omit<WebWeather, 'n'> | null {
  const all = list(at(json(raw), 'properties', 'timeseries')).flatMap((x) => { const ms = Date.parse(String(x['time'])), degrees = at(x, 'data', 'instant', 'details', 'air_temperature'); return Number.isNaN(ms) || typeof degrees !== 'number' ? [] : [{ ms, degrees, x }] })
  if (!all.length) return null
  const days = new Map<string, WebDay & { near: number }>(), wind = (x: unknown): number => Math.round(Number(at(x, 'data', 'instant', 'details', 'wind_speed') ?? 0) * 3.6)
  // One amount of rain covers one hour or six. Those that overlap count once.
  let until = 0
  for (const { ms, degrees, x } of all) {
    const there = new Date(ms + hours * 3_600_000), date = there.toISOString().slice(0, 10), d = days.get(date) ?? { date, low: degrees, high: degrees, rain: 0, wind: 0, near: 99 }
    days.set(date, d)
    d.low = Math.min(d.low, degrees); d.high = Math.max(d.high, degrees); d.wind = Math.max(d.wind, wind(x))
    const one = at(x, 'data', 'next_1_hours'), six = at(x, 'data', 'next_6_hours'), rain = (v: unknown): number => Number(at(v, 'details', 'precipitation_amount') ?? 0)
    if (ms >= until && (one || six)) { d.rain += rain(one ?? six); until = ms + (one ? 1 : 6) * 3_600_000 }
    // The sky of the day is the one of its middle.
    const far = Math.abs(there.getUTCHours() - 10), sky = skyWords(at(six ?? one, 'summary', 'symbol_code'))
    if (sky && far < d.near) { d.sky = sky; d.near = far }
  }
  const first = all[0]!, sky = skyWords(at(first.x, 'data', 'next_1_hours', 'summary', 'symbol_code') ?? at(first.x, 'data', 'next_6_hours', 'summary', 'symbol_code'))
  return {
    place: [spot.name, spot.address?.split(', ').at(-1)].filter((p, i, a) => p && a.indexOf(p) === i).join(', '), now: { degrees: Math.round(first.degrees), wind: wind(first.x), ...(sky ? { sky } : {}) },
    days: [...days.values()].slice(0, most).map(({ near: _, ...d }) => ({ ...d, low: Math.round(d.low), high: Math.round(d.high), rain: Math.round(d.rain * 10) / 10 })),
  }
}
/** The days as the model reads them, with the names people use. */
export function weatherWords(w: Omit<WebWeather, 'n'>, today = new Date()): string {
  const day = (d: string): string => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }), iso = (n: number): string => { const x = new Date(today); x.setDate(x.getDate() + n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}` }
  const near = new Map([[iso(0), 'today'], [iso(1), 'tomorrow']])
  return [`${w.place}, now: ${[w.now.sky, `${w.now.degrees} °C`, `wind ${w.now.wind} km/h`].filter(Boolean).join(', ')}`, ...w.days.map((d) => `${day(d.date)}${near.has(d.date) ? ` (${near.get(d.date)!})` : ''}: ${[d.sky, `${d.low} to ${d.high} °C`, d.rain ? `${d.rain} mm of rain or snow` : 'dry', `wind up to ${d.wind} km/h`].filter(Boolean).join(', ')}`)].join('\n')
}
/** Words that ask about the weather and name no place. */
const ASKS = /(?<![\p{L}])(?:weather|forecast|temperatures?|rain(?:ing|y)?|snow(?:ing)?|sunny|sun|wind(?:y)?|hot|cold|warm|degrees|umbrella|now|today|tonight|tomorrow|this|next|week(?:end)?|days?|morning|afternoon|evening|monday|tuesday|wednesday|thursday|friday|saturday|sunday|will|it|is|be|what|how|the|in|at|for|of|like|do|i|need|an?|météo|temps|quel(?:le)?|fait|fera|il|à|en|wie|wird|das|demain|aujourd['’]hui|wetter|morgen|heute|vorhersage|tiempo|mañana|hoy|clima|meteo|domani|oggi|january|february|march|april|may|june|july|august|september|october|november|december|\d{1,2}|20\d\d)(?![\p{L}])/giu
export const placeOf = (question: string): string => question.replace(ASKS, ' ').replace(/[?!.;:]+/g, ' ').replace(/\s+/g, ' ').replace(/^[\s,]+|[\s,]+$/g, '')
