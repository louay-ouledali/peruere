import { expect, it } from 'vitest'
import { ARTS, LIVING, THEMES, worldOf } from '@app/shared'
import { claim, useAlive } from '../src/renderer/src/lib/alive.ts'
import { signOf, workingTool } from '../src/renderer/src/lib/signs.ts'
import { hexRgb } from '../src/renderer/src/lib/sparks.ts'
import { wallDrawing } from '../src/renderer/src/lib/walls.ts'

it('lets one figure at a time have the sparks: the highest rank, and of two alike the last', () => {
  const owner = (): string | null => useAlive.getState().owner, first = claim('first', 1), second = claim('second', 1)
  expect(owner()).toBe('second')
  const picture = claim('picture', 2); expect(owner()).toBe('picture')
  claim('third', 1); expect(owner()).toBe('picture')
  picture(); expect(owner()).toBe('third'); second(); first(); expect(owner()).toBe('third')
})
it('knows an icon for each kind of tool, and one for all others', () => {
  expect(['make_pictures', 'web_search', 'run_command', 'read_file', 'write_file', 'look_back', 'something_new'].map(signOf)).toEqual(['picture', 'globe', 'terminal', 'folder', 'write', 'brain', 'wrench'])
  const call = (tool: string, state: string): never => ({ tool, state }) as never
  expect(workingTool([call('read_file', 'done'), call('web_search', 'running')])).toBe('web_search'); expect(workingTool([call('read_file', 'done')])).toBeNull(); expect(workingTool(undefined)).toBeNull()
})
it('has a still drawing for each background that lives, small enough for a page full of them', () => {
  for (const art of Object.keys(LIVING) as (keyof typeof LIVING)[]) {
    expect(art in ARTS && worldOf(art)).toBe(LIVING[art]); expect(THEMES.some((t) => t.art === art)).toBe(true)
    for (const size of ['wide', 'tall', 'small'] as const) { const drawn = wallDrawing(art, size, 'x'); expect(drawn).toContain('<path'); expect(drawn).not.toMatch(/NaN|Infinity|undefined/); expect(drawn.length).toBeLessThan(220_000) }
  }
  expect(worldOf('hills')).toBeNull(); expect(worldOf(undefined)).toBeNull()
})
it('reads the colours of a theme', () => { expect(hexRgb('#ff0080').map((x) => Math.round(x * 255))).toEqual([255, 0, 128]) })
