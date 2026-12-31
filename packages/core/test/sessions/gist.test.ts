import { expect, it } from 'vitest'
import { gist, inOrder, LEFT_OUT } from '../../src/sessions/gist.ts'

const names = Array.from({ length: 60 }, (_, i) => `Project-${i}`), list = `# Repositories of sam\n60 in all\n${names.map((n, i) => `- **${n}**: Python, ${i} stars. ${'Some words about it. '.repeat(6)}`).join('\n')}`
it('keeps every name of a list and what the question is about', () => {
  const g = gist(`${list}\nThe monitoring runs with Grafana since 2024.\n${'Nothing of interest here.\n'.repeat(80)}`, 'Does the profile show Grafana or other monitoring?', 1_500)
  expect(g.length).toBeLessThan(1_500 + 60); for (const n of names) expect(g).toContain(n); expect(g).toContain('Grafana since 2024'); expect(g.startsWith(LEFT_OUT)).toBe(true)
})
it('says how many names are missing when not even they fit', () => { expect(gist(list, 'x', 500)).toMatch(/\d+ more are left out here, so don't guess them/) })
it('leaves short results as they are, and code and outputs in their order', () => { expect(gist('short', 'x', 100)).toBe('short'); expect(inOrder('read_file', '1\ta\n2\tb\n3\tc\n4\td')).toBe(true); expect(inOrder('run_command', 'x')).toBe(true); expect(inOrder('github', list)).toBe(false) })
it('is quick with a very long text', () => { const t = performance.now(); gist('word '.repeat(200_000) + 'a, '.repeat(50_000), 'word', 2_000); expect(performance.now() - t).toBeLessThan(1_500) })
