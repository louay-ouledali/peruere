import { expect, it, vi } from 'vitest'

it('opens the maker without loading the Word or PowerPoint library', async () => {
  vi.resetModules()
  const word = vi.fn(() => { throw new Error('Word was loaded') })
  const slides = vi.fn(() => { throw new Error('PowerPoint was loaded') })
  vi.doMock('docx', word)
  vi.doMock('pptxgenjs', slides)
  try {
    expect(typeof (await import('../../src/files/make/make.ts')).make).toBe('function')
    expect(word).not.toHaveBeenCalled()
    expect(slides).not.toHaveBeenCalled()
  } finally { vi.doUnmock('docx'); vi.doUnmock('pptxgenjs'); vi.resetModules() }
})
