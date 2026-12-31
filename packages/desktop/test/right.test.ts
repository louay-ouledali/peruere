import { expect, it, vi } from 'vitest'
import { entries } from '../src/main/right.ts'
import { speak, w } from '../src/main/words.ts'

const flags = { canUndo: false, canRedo: false, canCut: true, canCopy: true, canPaste: true, canDelete: true, canSelectAll: true, canEditRichly: false }, at = { isEditable: false, editFlags: flags, selectionText: '', linkURL: '', mediaType: 'none' as const, hasImageContents: false }, act = { copy: vi.fn(), picture: vi.fn() }
const names = (p: object): unknown[] => entries({ ...at, ...p }, act).map((x) => x.label ?? x.type)

it('offers what can be done at this place, and nothing where nothing can', () => {
  expect(names({})).toEqual([])
  expect(names({ isEditable: true })).toEqual(['Undo', 'separator', 'Cut', 'Copy', 'Paste', 'Select all'])
  expect(names({ selectionText: ' words ' })).toEqual(['Copy'])
  expect(names({ selectionText: '  ' })).toEqual([])
  expect(names({ linkURL: 'https://example.org/a', selectionText: 'a' })).toEqual(['Copy', 'Copy the address'])
  expect(names({ linkURL: 'file:///C:/app/index.html#x' })).toEqual([])
  expect(names({ mediaType: 'image', hasImageContents: true })).toEqual(['Copy the picture'])
  entries({ ...at, linkURL: 'mailto:sam@example.org' }, act)[0]!.click!(undefined as never, undefined as never, undefined as never)
  expect(act.copy).toHaveBeenCalledWith('sam@example.org')
})

it('speaks the language of the window', () => {
  expect(speak('de')).toBe(true); expect(speak('de')).toBe(false)
  expect(names({ selectionText: 'words' })).toEqual(['Kopieren']); expect(w('Open {0}', 'It')).toBe('It öffnen'); expect(w('Not listed {0}', 'yet')).toBe('Not listed yet')
  // Anything else is English.
  expect(speak('xx')).toBe(true); expect(names({ selectionText: 'words' })).toEqual(['Copy'])
})
