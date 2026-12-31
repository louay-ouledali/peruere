import { expect, it } from 'vitest'
import { when } from '../../src/connector/group.ts'
import { nextMidnight, restOf, roomsOf, timeOf } from '../../src/connector/limits.ts'

const NOW = Date.parse('2026-12-26T15:00:00Z'), none = (): null => null
const head = (h: Record<string, string>) => (n: string): string | null => h[n] ?? null
const ANY = 'https://api.example.com/v1', GOOGLE = 'https://generativelanguage.googleapis.com/v1beta/openai'
const inSeconds = (ms: number | null | undefined): number | null => (ms == null ? null : Math.round((ms - NOW) / 100) / 10)

it('reads a time the way each provider writes it', () => {
  expect(['2m59.56s', '7.66s', '120ms', '12', '1h2m3s', '1d', '34.07s'].map((t) => inSeconds(timeOf(t, NOW)))).toEqual([179.6, 7.7, 0.1, 12, 3723, 86_400, 34.1])
  expect(timeOf('1798297200000', NOW)).toBe(1_798_297_200_000)
  expect(timeOf('1798297200', NOW)).toBe(1_798_297_200_000)
  expect(timeOf('2026-12-26T15:01:00Z', NOW)).toBe(NOW + 60_000)
  expect(timeOf('Sat, 26 Dec 2026 15:00:30 GMT', NOW)).toBe(NOW + 30_000)
  expect([null, '', 'soon'].map((t) => timeOf(t, NOW))).toEqual([null, null, null])
})
it('reads what is left next to an answer', () => {
  const groq = roomsOf(head({ 'x-ratelimit-limit-requests': '14400', 'x-ratelimit-remaining-requests': '14370', 'x-ratelimit-reset-requests': '2m59.56s', 'x-ratelimit-limit-tokens': '18000', 'x-ratelimit-remaining-tokens': '17997', 'x-ratelimit-reset-tokens': '7.66s' }), NOW)
  expect(groq).toEqual({ requests: { left: 14_370, of: 14_400, until: '2026-12-26T15:02:59.560Z' }, tokens: { left: 17_997, of: 18_000, until: '2026-12-26T15:00:07.660Z' } })
  const claude = roomsOf(head({ 'anthropic-ratelimit-requests-limit': '50', 'anthropic-ratelimit-requests-remaining': '49', 'anthropic-ratelimit-requests-reset': '2026-12-26T15:00:01Z', 'anthropic-ratelimit-input-tokens-limit': '30000', 'anthropic-ratelimit-input-tokens-remaining': '29000', 'anthropic-ratelimit-input-tokens-reset': '2026-12-26T15:00:02Z', 'anthropic-ratelimit-output-tokens-limit': '8000', 'anthropic-ratelimit-output-tokens-remaining': '100', 'anthropic-ratelimit-output-tokens-reset': '2026-12-26T15:00:59Z' }), NOW)
  expect(claude.tokens).toEqual({ left: 100, of: 8_000, until: '2026-12-26T15:00:59.000Z' })
  // Per day and per minute: the one nearest to its end counts.
  expect(roomsOf(head({ 'x-ratelimit-limit-requests-day': '100', 'x-ratelimit-remaining-requests-day': '3', 'x-ratelimit-reset-requests-day': '33000', 'x-ratelimit-limit-requests-minute': '30', 'x-ratelimit-remaining-requests-minute': '29', 'x-ratelimit-reset-requests-minute': '30' }), NOW).requests).toMatchObject({ left: 3, of: 100 })
  expect(roomsOf(none, NOW)).toEqual({ requests: null, tokens: null })
})
it('knows from a refusal when to come back', () => {
  const rest = (address: string, h: Record<string, string>, raw: string, status = 429) => { const r = restOf(status, address, head(h), raw, NOW); return r && [r.kind, inSeconds(r.until)] }
  expect(rest(ANY, { 'retry-after': '2' }, '')).toEqual(['limit', 2])
  expect(rest(ANY, {}, 'Rate limit reached for model `gpt-oss-120b` on tokens per day (TPD): Limit 200000, Used 199000, Requested 2500. Please try again in 10m48s.')).toEqual(['limit', 648])
  expect(rest(ANY, {}, '{"error":{"message":"Rate limit exceeded: free-models-per-day","code":429,"metadata":{"headers":{"X-RateLimit-Limit":"50","X-RateLimit-Remaining":"0","X-RateLimit-Reset":"1798329600000"}}}}')).toEqual(['limit', 32_400])
  // Google: 34 seconds for a limit per minute, but midnight in California for one per day, whatever else it says.
  expect(rest(GOOGLE, {}, '[{"error":{"code":429,"details":[{"quotaId":"GenerateRequestsPerMinutePerProjectPerModel-FreeTier"},{"retryDelay":"34.074824224s"}]}}]')).toEqual(['limit', 34.1])
  expect(rest(GOOGLE, {}, '[{"error":{"code":429,"details":[{"quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier"},{"retryDelay":"34s"}]}}]')).toEqual(['limit', 17 * 3_600])
  expect(rest(ANY, {}, 'you have used up your daily free allocation of 10,000 neurons')).toEqual(['limit', 9 * 3_600])
  expect(rest(ANY, {}, 'You are using a Trial key, which is limited to 1000 API calls / month.')).toEqual(['limit', (5 * 24 + 9) * 3_600])
  expect(rest(ANY, {}, 'Too many requests')).toEqual(['limit', null])
  expect(restOf(413, ANY, none, 'Request too large for model on tokens per minute (TPM): Limit 8000, Requested 39,501, please reduce', NOW)).toEqual({ kind: 'large', until: null, most: 8_000 })
  expect([401, 402, 403, 404, 500, 503, 400].map((s) => restOf(s, ANY, none, 'x', NOW)?.kind ?? null)).toEqual(['key', 'credits', 'barred', 'gone', 'down', 'down', null])
})
it('finds midnight at another place, also when the clocks change', () => {
  const at = (zone: string, now: string): string => new Date(nextMidnight(zone, Date.parse(now))).toISOString()
  expect(at('UTC', '2026-12-26T15:00:00Z')).toBe('2026-12-27T00:00:00.000Z')
  expect(at('America/Los_Angeles', '2026-12-26T15:00:00Z')).toBe('2026-12-27T08:00:00.000Z')
  expect(at('America/Los_Angeles', '2026-12-26T07:59:59Z')).toBe('2026-12-26T08:00:00.000Z')
  expect(at('America/Los_Angeles', '2026-03-08T08:30:00Z')).toBe('2026-03-09T07:00:00.000Z')
  expect(at('America/Los_Angeles', '2026-11-01T07:30:00Z')).toBe('2026-11-02T08:00:00.000Z')
})
it('says a time the way people do', () => {
  const now = new Date(2026, 11, 31, 20, 0).getTime()
  expect([now + 40_000, new Date(2026, 11, 31, 21, 5).getTime(), new Date(2027, 0, 1, 9, 0).getTime(), new Date(2027, 0, 3, 9, 0).getTime()].map((t) => when(t, now))).toEqual(['in 40 seconds', 'at 21:05', 'tomorrow at 09:00', 'on 3 January at 09:00'])
})
