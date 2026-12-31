import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

// The window as a phone sees it: no door to the computer, so only a chat can be opened from there.
vi.hoisted(() => {
  const nothing = (): void => {}
  vi.stubGlobal('window', { bridge: { side: {}, service: async () => ({}) }, addEventListener: nothing, matchMedia: () => ({ matches: false, addEventListener: nothing }) })
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: nothing, removeItem: nothing })
})
const { useApp } = await import('../src/renderer/src/lib/store.ts')
const { ways } = await import('../src/renderer/src/lib/store.ts')
ways.door = false
const { CiteOwn } = await import('../src/renderer/src/work/Finds.tsx')

describe('the numbers in an answer that means two things of one\'s own', () => {
  it('are both the small mark, and only the one that opens is a button', () => {
    const hits = [{ n: 1, kind: 'memory', title: 'The platform', piece: '8 euros', go: { to: 'memory' } }, { n: 2, kind: 'chat', title: 'The weekend', piece: '15 euros', go: { to: 'chat', id: 'c' } }]
    Object.assign(useApp.getInitialState(), { open: 's', messages: { s: [{ id: 'm', role: 'assistant', text: 'x [1] y [2]', steps: [{ calls: [{ id: 'k', hits }] }] }] } })
    const one = renderToStaticMarkup(h(CiteOwn, { n: 1 })), two = renderToStaticMarkup(h(CiteOwn, { n: 2 }))
    expect(one).toMatch(/^<span class="cite"[^>]*>1<\/span>$/); expect(two).toMatch(/^<button type="button" class="cite"[^>]*>2<\/button>$/)
    expect(renderToStaticMarkup(h(CiteOwn, { n: 7 }))).toBe(' [7]')
  })
})
