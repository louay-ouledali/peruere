import { describe, expect, it } from 'vitest'
import { readTasks } from '../../src/plan/read.ts'
import { addTask, moveTask, renameTask } from '../../src/plan/write.ts'

const PLAN = '# Tea\r\n\r\n- [x] one\r\n- [ ] two\r\n  - Files: `a.ts`\r\n- [ ] three\r\n\r\nThe end.', titles = (t: string): string[] => readTasks(t).tasks.map((x) => x.title)
describe('changing the tasks of a plan', () => {
  it('adds one behind the last, and leaves the rest alone', () => { const t = addTask(PLAN, 'four\nand more'); expect(titles(t)).toEqual(['one', 'two', 'three', 'four and more']); expect(t).toBe(PLAN.replace('- [ ] three\r\n', '- [ ] three\r\n- [ ] four and more\r\n')); expect(addTask('- [ ] a', 'b')).toBe('- [ ] a\n- [ ] b') })
  it('counts on in a numbered plan', () => { expect(addTask('1. [ ] a\n2. [ ] b\n', 'c')).toBe('1. [ ] a\n2. [ ] b\n3. [ ] c\n') })
  it('gives a task other words and keeps what stands below it', () => { expect(renameTask(PLAN, 2, 'zwei')).toBe(PLAN.replace('two', 'zwei')); expect(() => renameTask('## Step 1: a\n## Step 2: b\n', 1, 'x')).toThrow('plan itself') })
  it('moves a task with all that belongs to it', () => { const t = moveTask(PLAN, 2, 3); expect(titles(t)).toEqual(['one', 'three', 'two']); expect(readTasks(t).tasks[2]!.files).toEqual(['a.ts']); expect(moveTask(t, 3, 2)).toBe(PLAN); expect(moveTask('- [ ] a\n- [ ] b', 1, 2)).toBe('- [ ] b\n- [ ] a') })
  it('leaves plans alone whose tasks name each other', () => { const t = '- [ ] a\n- [ ] b\n  - After: 1\n'; expect(() => moveTask(t, 1, 2)).toThrow('name each other'); expect(() => renameTask('- [ ] make tea\n- [ ] b\n  - After: make tea\n', 1, 'coffee')).toThrow('more than this one') })
})
