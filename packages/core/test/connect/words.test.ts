import { describe, expect, it } from 'vitest'
import { SERVICES } from '../../src/connect/services.ts'
import { SERVICE_TOOLS } from '../../src/connect/tools.ts'

describe('what each service is for', () => {
  it('has a kind and says it in one short sentence to the user', () => {
    for (const s of SERVICES) {
      expect(['mail', 'tasks', 'notes', 'files', 'code', 'home', 'reading', 'phone'], s.id).toContain(s.group)
      expect(s.what, s.id).not.toMatch(/\b(the user|user's|they|their)\b/i)
      expect(s.what, s.id).toMatch(/^[^.!?]{3,95}\.$/)
    }
  })
  it('is read by the model as being about the user', () => {
    for (const s of SERVICES) expect(SERVICE_TOOLS[s.tool]!.about, s.id).not.toMatch(/\byour\b/i)
  })
})
