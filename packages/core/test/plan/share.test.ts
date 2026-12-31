import { describe, expect, it } from 'vitest'
import { readTasks } from '../../src/plan/read.ts'
import { shareOut, type ShareInput } from '../../src/plan/share.ts'

const plan = (n: number, more = ''): ShareInput['tasks'] => readTasks(Array.from({ length: n }, (_, i) => `- [ ] task ${i + 1}\n  - Check: \`npm test\`\n${more}`).join('')).tasks
/** Made-up numbers for two models on one card. */
const input = (o: Partial<ShareInput> = {}): ShareInput => ({ tasks: plan(8), closed: new Set(), clear: new Set(), strong: { read: 300, write: 25, load: 12 }, light: { read: 600, write: 40, load: 9 }, window: 32_768, size: () => 1_000, proven: () => true, again: 7_000, haste: 'normal', ...o })

describe('who does which task', () => {
  it('changes the model only when that saves clearly more than it costs', () => {
    expect(shareOut(input()).light).toEqual([1, 2, 3, 4, 5, 6, 7, 8]); expect(shareOut(input()).saves).toBeGreaterThan(0)
    for (const n of [1, 2]) expect(shareOut(input({ tasks: plan(n) })), `${n}`).toEqual({ light: [], saves: 0 })
    expect(shareOut(input({ strong: { read: 300, write: 25, load: 400 } })).light).toEqual([]); expect(shareOut(input({ light: { read: 300, write: 25, load: 9 } })).light).toEqual([])
  })
  it('wants proof for each task: measured, small enough, a check that runs, nothing open before it', () => {
    expect(shareOut(input({ proven: () => false })).light).toEqual([]); expect(shareOut(input({ size: () => null })).light).toEqual([]); expect(shareOut(input({ size: () => 20_000 })).light).toEqual([]); expect(shareOut(input({ window: 0 })).light).toEqual([])
    expect(shareOut(input({ tasks: readTasks('- [ ] a\n  - Check: It looks calm.\n'.repeat(9)).tasks })).light).toEqual([])
    expect(shareOut(input({ proven: (t) => t.n !== 3, closed: new Set([5]) })).light).toEqual([1, 2, 4, 6, 7, 8])
    const waits = plan(8, '  - After: 1\n'); expect(shareOut(input({ tasks: waits })).light).not.toContain(2); expect(shareOut(input({ tasks: waits, closed: new Set([1]), clear: new Set([1]) })).light).toEqual([2, 3, 4, 5, 6, 7, 8])
  })
  it('without numbers the strong one does everything', () => { for (const no of [null, { read: 0, write: 10, load: 1 }, { read: Number.NaN, write: 10, load: 1 }]) { expect(shareOut(input({ light: no })).light).toEqual([]); expect(shareOut(input({ strong: no })).light).toEqual([]) } })
  it('follows the user, but never before what a task needs', () => {
    const tasks = plan(3).map((t) => (t.n === 2 ? { ...t, who: 'light' as const } : t.n === 3 ? { ...t, who: 'strong' as const } : t))
    expect(shareOut(input({ tasks, light: null })).light).toEqual([2]); expect(shareOut(input({ tasks })).light).toEqual([1, 2]); expect(shareOut(input({ tasks: tasks.map((t) => (t.n === 2 ? { ...t, after: [1] } : t)) })).light).toEqual([])
  })
  it('gentle never changes by itself', () => { expect(shareOut(input({ haste: 'gentle' })).light).toEqual([]); expect(shareOut(input({ haste: 'gentle', tasks: plan(3).map((t) => ({ ...t, who: 'light' as const })) })).light).toEqual([1, 2, 3]) })
})
