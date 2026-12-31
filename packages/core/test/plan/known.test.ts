import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { Place } from '../../src/agent/place.ts'
import { readPlan } from '../../src/plan/files.ts'
import * as reader from '../../src/plan/read.ts'

it('parses only when the plan mark is new', () => {
  const folder = mkdtempSync(join(tmpdir(), 'plan-mark-')), place = new Place(folder), file = join(folder, 'plan.md')
  const parse = vi.spyOn(reader, 'readTasks')
  try {
    writeFileSync(file, '- [ ] Before\n')
    const before = readPlan(place, 'plan.md')!
    expect(before.tasks[0]?.title).toBe('Before')
    expect(readPlan(place, 'plan.md', before.mark)).toBeNull()
    expect(parse).toHaveBeenCalledTimes(1)
    writeFileSync(file, '- [x] After\n')
    expect(readPlan(place, 'plan.md', before.mark)?.tasks[0]).toMatchObject({ title: 'After', done: true })
    expect(parse).toHaveBeenCalledTimes(2)
  } finally { parse.mockRestore(); rmSync(folder, { recursive: true, force: true }) }
})
