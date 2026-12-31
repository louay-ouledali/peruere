import { expect, it, vi } from 'vitest'
import type { ConnectedModel } from '@app/shared'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} }); vi.stubGlobal('window', { bridge: {} })
const { leftOf, money, perAnswer, plainName, priceNote } = await import('../src/renderer/src/lib/models.ts')

const m = (more: Partial<ConnectedModel>): ConnectedModel => ({ where: 'cloud', ...more }) as ConnectedModel

it('says what a model costs, or how large it is when it costs nothing', () => {
  expect(priceNote(m({ where: 'here', bytes: 2 * 2 ** 30 }))).toBe('2 GB')
  expect(priceNote(m({ where: 'network' }))).toBe('Free')
  expect(priceNote(m({}))).toBe('Price unknown')
  expect(priceNote(m({ price: { input: 0, cached: 0, output: 0 } }))).toBe('Free')
  expect(priceNote(m({ price: { input: 3, cached: 0, output: 15 } }))).toMatch(/^About .+ per answer$/)
})
it('reckons an answer at 2000 words read and 700 written', () => { expect(perAnswer({ input: 3, cached: 0, output: 15 })).toBeCloseTo(0.0165) })
it('says what is left: money first, else the tightest limit', () => {
  expect(money(12.5, 'USD')).toBe('$12.50'); expect(money(110, 'CNY')).toBe('110.00 CNY')
  expect(leftOf(null)).toBeUndefined()
  expect(leftOf({ left: { amount: 3, currency: 'USD' }, limits: [] } as never)).toBe('$3.00')
  expect(leftOf({ left: null, limits: [{ leftPercent: 75.4 }, { leftPercent: 40.2 }] } as never)).toBe('40% of the limit')
  expect(leftOf({ left: null, limits: [] } as never)).toBeUndefined()
})
it('takes the connection off a model’s name', () => {
  expect(plainName('@openrouter/maker/smart')).toBe('maker/smart'); expect(plainName('qwen3-8b')).toBe('qwen3-8b')
})
