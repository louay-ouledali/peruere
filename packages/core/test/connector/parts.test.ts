import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { dollars } from '@app/shared'
import { openSafe } from '../../src/connector/keys.ts'
import { add, costOf, listPrice } from '../../src/connector/prices.ts'
import { addressOf, whereIs } from '../../src/connector/providers.ts'
import { levelsOf } from '../../src/connector/wire.ts'

it('knows which addresses stay in the house', () => {
  for (const a of ['http://localhost:11434', 'http://127.0.0.1:1', 'http://[::1]:80']) expect(whereIs(a), a).toBe('here')
  for (const a of ['http://192.168.1.20:8000', 'http://10.0.0.5', 'http://172.20.1.1', 'http://100.100.1.1', 'http://nas:11434', 'http://box.local', 'http://[fd00::1]:80']) expect(whereIs(a), a).toBe('network')
  for (const a of ['https://api.example.com', 'http://172.32.0.1', 'http://8.8.8.8', 'https://localhost.example.com', 'https://127.example.com', 'http://[2001:db8::1]', 'https://10.example.com']) expect(whereIs(a), a).toBe('cloud')
})
it('cleans an address and never sends a key in the open', () => {
  expect(addressOf(' localhost:1234/v1/ ')).toBe('http://localhost:1234/v1')
  expect(addressOf('192.168.1.5:8000')).toBe('http://192.168.1.5:8000')
  expect(addressOf('api.example.com/v1')).toBe('https://api.example.com/v1')
  for (const bad of ['', 'http://api.example.com', 'ftp://a.b', 'file:///c:/x', 'https://user:pass@a.b', 'http://']) expect(() => addressOf(bad), bad).toThrow()
})
it('puts the words of a provider into our four efforts', () => {
  expect(levelsOf(['none', 'low', 'medium', 'high', 'xhigh', 'max'])).toEqual({ off: 'none', low: 'low', high: 'high', max: 'max' })
  expect(levelsOf(['minimal', 'medium'])).toEqual({ low: 'minimal', high: 'medium' })
  expect(levelsOf(['low', 'high', 'xhigh'])).toEqual({ low: 'low', high: 'high', max: 'xhigh' })
})
it('works out a cost, and admits when it can\'t', () => {
  const haiku = listPrice('anthropic', 'claude-haiku-5-5')!
  expect(costOf(haiku, { read: 100_000, cached: 0, kept: 0, written: 1_000 })).toBeCloseTo(0.0105)
  expect(costOf(haiku, { read: 100_001, cached: 0, kept: 0, written: 1_000 })).toBeCloseTo(0.0525)
  expect(listPrice('openai', 'gpt-6.2-sol-2026-11-02')).toMatchObject({ input: 2 })
  expect(listPrice('openai', 'gpt-6.2-sol-pro')).toBeNull()
  expect(listPrice('ollama', 'glm-5.3-flash:cloud')).toMatchObject({ input: 0.15 })
  expect(listPrice('ollama-cloud', 'kimi-k3.1-pro')).toMatchObject({ input: 2 })
  expect(add({ usd: 1, from: 'provider' }, { usd: 2, from: 'estimate' })).toEqual({ usd: 3, from: 'estimate' })
  expect(add({ usd: 1, from: 'provider' }, null)).toBeNull()
  expect(add(undefined, undefined)).toBeUndefined()
  expect([0, 0.00001, 0.0023, 0.05, 0.123, 4.5].map(dollars)).toEqual(['$0', 'under $0.0001', '$0.0023', '$0.05', '$0.12', '$4.50'])
})
it('hides a key so that only this user on this computer can read it', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'safe-'))
  try {
    const safe = await openSafe(folder), hidden = safe.hide('key-é-1')
    // Its letters are chance, so any three of them can stand there. The whole key can't, neither as it is nor behind the letters.
    expect(hidden).not.toContain('key-é-1'); expect(Buffer.from(hidden.slice(hidden.indexOf(':') + 1), 'base64').includes('key-é-1')).toBe(false)
    expect((await openSafe(folder)).show(hidden)).toBe('key-é-1')
    expect(() => safe.show(`${hidden.slice(0, -12)}AAAAAAAAAAA=`)).toThrow('Enter it again')
  } finally { rmSync(folder, { recursive: true, force: true }) }
})
