/*
 * What the app knows and a model may be told when it is asked: what is being downloaded, which programs are open,
 * and which model of the store a name said aloud means.
 */
import type { Download, ModelSpec } from '@app/shared'

export type Fetched = Download & { /** When it was done, in this run of the app. */ finishedAt?: number }

const gb = (bytes: number): string => (bytes >= 2 ** 30 ? `${(bytes / 2 ** 30).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 2 ** 20))} MB`)
const left = (seconds: number): string => (seconds < 90 ? 'about a minute' : seconds < 5_400 ? `about ${Math.round(seconds / 60)} minutes` : `about ${Math.round(seconds / 3_600)} hours`)
const HOUR = 3_600_000

export function downloadsText(all: readonly Fetched[], now = Date.now()): string {
  const part = (d: Fetched): string => `${d.totalBytes ? `${Math.min(100, Math.floor((d.bytes / d.totalBytes) * 100))}% of ${gb(d.totalBytes)}` : gb(d.bytes)}`
  const lines = all.flatMap((d) => {
    if (d.state === 'running') return [`${d.label}: ${part(d)}${d.bytesPerSecond > 0 ? `, ${gb(d.bytesPerSecond)} a second${d.totalBytes ? `, ${left((d.totalBytes - d.bytes) / d.bytesPerSecond)} left` : ''}` : ''}.`]
    if (d.state === 'checking') return [`${d.label}: all of it is here and is being checked.`]
    if (d.state === 'waiting') return [`${d.label}: waits for its turn.`]
    if (d.state === 'paused') return [`${d.label}: paused at ${part(d)}.`]
    if (d.state === 'failed') return [`${d.label}: stopped with a fault at ${part(d)}.${d.error ? ` ${d.error}` : ''}`]
    return d.state === 'done' && d.finishedAt !== undefined && now - d.finishedAt < HOUR ? [`${d.label}: finished ${Math.max(1, Math.round((now - d.finishedAt) / 60_000))} minutes ago.`] : []
  })
  return lines.length ? lines.join('\n') : 'Nothing is being downloaded.'
}

export function programsText(names: readonly string[] | null): string {
  if (!names) return 'The app can only see which programs are open on Windows.'
  const all = [...new Set(names)]
  return all.length ? `Programs with a window open now: ${all.join(', ')}.` : 'No program has a window open.'
}

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen']
const TENS = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']
/** "gemma twelve b" and "Gemma 4 12B" come out as the same kind of pieces. */
function pieces(name: string): string[] {
  const spoken = name.toLowerCase()
    .replace(new RegExp(`\\b(${TENS.join('|')})(?:[ -](${ONES.slice(1, 10).join('|')}))?\\b`, 'g'), (_, t: string, o?: string) => String((TENS.indexOf(t) + 2) * 10 + (o ? ONES.indexOf(o) : 0)))
    .replace(new RegExp(`\\b(${ONES.join('|')})\\b`, 'g'), (w) => String(ONES.indexOf(w)))
    .replace(/(\d) point (\d)/g, '$1.$2').replace(/(\d) ?(?:b|billion)\b/g, '$1b')
  return spoken.match(/\d+(?:\.\d+)?b\b|\d+(?:\.\d+)?|[a-z]+/g) ?? []
}
/** The models a name said aloud can mean: every piece of it stands in theirs. One with exactly these pieces wins. */
export function meant<T extends { name: string }>(said: string, all: readonly T[]): T[] {
  const asked = pieces(said).filter((p) => !['the', 'model', 'install', 'download'].includes(p))
  if (!asked.length) return []
  const found = all.filter((m) => { const has = new Set(pieces(m.name)); return asked.every((p) => has.has(p)) })
  const exact = found.filter((m) => pieces(m.name).join(' ') === asked.join(' '))
  return exact.length === 1 ? exact : found
}

/** What the store shows before a download. */
export function offerText(spec: ModelSpec, fits: boolean): string {
  return `${spec.name} by ${spec.maker}: ${gb(spec.files.reduce((n, f) => n + f.bytes, 0))} to download, licence ${spec.license.name}${spec.license.commercialUse ? '' : ' (not for commercial use)'}. ${fits ? 'It fits on this computer.' : 'It does not fit on this computer.'}`
}
