import { expect, it } from 'vitest'
import { catalog } from '../../src/store/catalog.ts'

it.each(catalog().map((m) => [m.id, m] as const))('%s is complete and consistent', (_, m) => {
  const weights = m.files.filter((f) => f.role === 'weights')
  expect(weights.length).toBeGreaterThan(0)
  expect(m.layout.denseBytes + m.layout.expertBytes + m.layout.lookupBytes).toBe(weights.reduce((sum, f) => sum + f.bytes, 0))
  expect(new Set(m.files.map((f) => f.name)).size).toBe(m.files.length)
  for (const f of m.files) {
    expect(f.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(f.name).toMatch(/^[\w.-]+\.gguf$/)
    // Only a draft may come from somebody else than the model.
    expect(f.url).toMatch(new RegExp(`^https://huggingface\\.co/${f.role === 'draft' ? '[\\w.-]+/[\\w.-]+' : m.source.repo}/resolve/[0-9a-f]{40}/`))
  }
  expect(m.efforts).toContain(m.defaultEffort)
  expect(m.activeParamsB).toBeLessThanOrEqual(m.paramsB)
  expect(m.activeParamsB < m.paramsB).toBe(m.layout.expertBytes > 0)
  expect(m.pictures).toBe(m.files.some((f) => f.role === 'vision'))
  expect(m.drafts === 'file').toBe(m.files.some((f) => f.role === 'draft'))
  expect(m.draftBytes ?? 0).toBe(m.files.reduce((n, f) => n + (f.role === 'draft' ? f.bytes : 0), 0))
  expect(m.strengths.includes('pictures')).toBe(m.pictures)
  expect(m.kvBytesPerToken).toBeGreaterThan(0)
})
it('goes from very small to large, without doubles, and hands out copies', () => {
  const all = catalog()
  expect(new Set(all.map((m) => m.id)).size).toBe(all.length)
  expect(Math.min(...all.map((m) => m.layout.denseBytes))).toBeLessThan(1e9)
  for (const task of ['chat', 'code', 'pictures', 'small-jobs'] as const) expect(all.some((m) => m.strengths[0] === task || m.strengths.includes(task))).toBe(true)
  all[0]!.files.length = 0
  expect(catalog()[0]!.files.length).toBeGreaterThan(0)
})
