import { expect, it } from 'vitest'
import { drewNothing } from '../../src/agent/first.ts'
import { wantsBetter } from '../../src/files/desk.ts'

const o = { tools: ['make_pictures'], used: [] as string[], sent: 0, since: null }
it('sends back an answer that says a picture was changed, or asks leave, while nothing was drawn', () => {
  for (const said of ['Done. I have updated the generation.', 'Shall I draw it again with a clearer face?', "I'll redraw it now."]) expect(drewNothing(said, o)).toContain('call make_pictures now')
  expect(drewNothing('Here it is. Is the light right?', o)).toBeNull()
  expect(drewNothing('Done. I have updated the picture.', { ...o, used: ['make_pictures'] })).toBeNull()
  expect(drewNothing('Done. I have updated the picture.', { ...o, tools: [] })).toBeNull()
})
it('knows a wish for the same picture, better', () => {
  expect(['the face is wrong', 'make it more realistic', 'fix the hands'].map(wantsBetter)).toEqual([true, true, true])
  expect(['draw a fox', 'another one, better', 'a different face'].map(wantsBetter)).toEqual([false, false, false])
})
