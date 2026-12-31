import { describe, expect, it } from 'vitest'
import { readTasks } from '../../src/plan/read.ts'
import { setField, tick } from '../../src/plan/write.ts'

const titles = (t: string): string[] => readTasks(t).tasks.map((x) => x.title)
const F = '```'
const OURS = `# A shop for tea

Goal: people can order tea.

## Tasks
- [x] Set up the project
  - Files: \`package.json\`, \`src/main.ts\`
  - Check: \`npm test\`
- [ ] **Show** the list of teas
  - Files: src/list.ts, src/list.test.ts
  - Done means: every tea has a price.
  - Check: \`npx vitest run list\`
  - After: 1
  - Who: light
- [ ] Make it look calm
  - Check: The page has no moving parts.
  - After: 1, 2

## Open
- Which teas?
`
describe('plans the way people and models write them', () => {
  it('our own', () => {
    const { title, intro, tasks } = readTasks(OURS)
    expect(title).toBe('A shop for tea'); expect(intro).toContain('people can order tea'); expect(tasks).toHaveLength(3)
    expect(tasks[0]).toMatchObject({ n: 1, title: 'Set up the project', done: true, box: true, line: 6, end: 8, part: 'Tasks', files: ['package.json', 'src/main.ts'], check: { kind: 'command', text: 'npm test' }, after: [], who: null })
    expect(tasks[1]).toMatchObject({ title: 'Show the list of teas', done: false, files: ['src/list.ts', 'src/list.test.ts'], check: { kind: 'command', text: 'npx vitest run list' }, after: [1], who: 'light', at: { files: 10, check: 12, after: 13, who: 14 } })
    expect(tasks[1]!.text).toContain('every tea has a price'); expect(tasks[2]).toMatchObject({ check: { kind: 'seen', text: 'The page has no moving parts.' }, after: [1, 2] })
  })
  it('from Claude, with headings and code', () => {
    const { tasks } = readTasks(`# Implementation Plan\n\n## Overview\nText.\n\n### Task 1: Add the parser\n\n**Files:**\n- Create: \`src/parse.ts\`\n- Test: \`test/parse.test.ts\`\n\n**Verify:**\n\n${F}bash\nnpm test -- parse\n${F}\n\n### Task 2: Use it\n\nChange \`src/main.ts\`.\n\n**Depends on:** Task 1\n\n## Risks\nNone.\n`)
    expect(tasks.map((t) => t.title)).toEqual(['Add the parser', 'Use it']); expect(tasks[0]).toMatchObject({ box: false, files: ['src/parse.ts', 'test/parse.test.ts'], check: { kind: 'command', text: 'npm test -- parse' } }); expect(tasks[1]).toMatchObject({ files: ['src/main.ts'], after: [1], end: 22 })
  })
  it('a task list of a GitHub issue', () => { const { tasks } = readTasks('### Todo\r\n\r\n* [x] #739\r\n* [ ] https://github.com/octo/repo/issues/740\r\n* [ ] Add delight to the experience :tada:\r\n'); expect(tasks).toHaveLength(3); expect(tasks.map((t) => t.done)).toEqual([true, false, false]); expect(tasks[2]!.title).toContain('delight') })
  it('a plain list', () => expect(titles('- buy milk\n- wash the car\n')).toEqual(['buy milk', 'wash the car']))
  it('German', () => expect(readTasks('# Umbau\n\n- [ ] W\u00e4nde streichen\n  - Dateien: plan/w\u00e4nde.txt\n  - Pr\u00fcfung: Alles ist wei\u00df.\n- [ ] B\u00f6den legen\n  - Nach: 1\n  - Wer: das starke Modell\n').tasks).toMatchObject([{ title: 'W\u00e4nde streichen', files: ['plan/w\u00e4nde.txt'], check: { kind: 'seen', text: 'Alles ist wei\u00df.' } }, { after: [1], who: 'strong' }]))
  it('boxes in code, comments and settings are no tasks', () => expect(titles(`---\ntodo: |\n  - [ ] no\n---\n${F}md\n- [ ] no\n${F}\n<!--\n- [ ] no\n-->\n- [ ] yes\n  ${F}\n  - [ ] no\n  ${F}\n~~~\n- [ ] no\n~~~\n- [ ] also yes\n`)).toEqual(['yes', 'also yes']))
  it('300 tasks', () => { const t = performance.now(), { tasks } = readTasks(Array.from({ length: 300 }, (_, i) => `- [${i % 2 ? 'x' : ' '}] Task number ${i}\n  - Check: \`npm test ${i}\`\n`).join('')); expect(tasks).toHaveLength(300); expect(tasks[299]).toMatchObject({ n: 300, done: true, check: { text: 'npm test 299' } }); expect(performance.now() - t).toBeLessThan(2_000) })
  it('an empty file, and one without tasks', () => { expect(readTasks('')).toEqual({ title: '', intro: '', tasks: [] }); expect(titles('# Notes\n\nToday it rained.\n\n- a thought\n- another\n')).toEqual([]) })
  it('a numbered list with text between', () => expect(readTasks('We do this:\n\n1. First this\n   in two lines\n\n   and a paragraph\n2. Then that\n\nThat is all.\n').tasks).toMatchObject([{ title: 'First this', line: 3, end: 6 }, { title: 'Then that', line: 7, end: 7 }]))
  it('boxes inside a task are its steps', () => { const { tasks } = readTasks('- [ ] Big\n  - [x] small one\n  - [ ] small two\n- [ ] Next\n'); expect(tasks.map((t) => t.title)).toEqual(['Big', 'Next']); expect(tasks[0]!.text).toContain('small two') })
  it('boxes under points without one', () => expect(titles('- Kitchen\n  - [ ] sink\n  - [ ] oven\n- Bath\n  - [ ] tub\n')).toEqual(['sink', 'oven', 'tub']))
  it('numbered headings, and what is struck out is done', () => expect(readTasks('## 1. Read\nx\n## 2. ~~Write~~ (done)\ny\n').tasks).toMatchObject([{ title: 'Read', done: false }, { done: true }]))
  it('a list under a heading for tasks, among other lists', () => expect(titles('# X\n\nSome words.\n\n## Background\n- not me\n\n## Steps\n- one\n- two\n')).toEqual(['one', 'two']))
  it('Windows line ends, tabs and plus signs', () => expect(readTasks('+ [ ] a\r\n\t+ Check: `npm test`\r\n+ [X] b\r\n').tasks).toMatchObject([{ title: 'a', check: { text: 'npm test' } }, { title: 'b', done: true }]))
  it('needs that make no sense are left out', () => expect(readTasks('- [ ] a\n  - After: 1, 9, nobody\n- [ ] b\n  - After: a sentence, 1-1\n').tasks.map((t) => t.after)).toEqual([[], [1]]))
  it('is quick with text made to hurt', () => { const t = performance.now(); for (const bad of ['- '.repeat(20_000), `- [ ] ${'*'.repeat(20_000)}`, `- [ ] ${'`'.repeat(20_001)}`, `${' '.repeat(20_000)}- [ ] x`, '- [ ] a\n'.repeat(5_000), `- [ ] a\n  ${'a '.repeat(20_000)}:`]) readTasks(bad); expect(performance.now() - t).toBeLessThan(1_000) })
  it('is quick with long texts of every kind', () => {
    for (const bad of ['words\n'.repeat(20_000), `# ${' '.repeat(20_000)}x`, `# ${'#'.repeat(20_000)}x`, `- ${' '.repeat(20_000)}\u2028x`, `# ${' '.repeat(20_000)}\u2028x`, `- [ ] a\n${Array.from({ length: 3_000 }, (_, i) => `${' '.repeat(2 + (i % 50))}- Check:\n`).join('')}`, `- [ ] ${'['.repeat(20_000)}`, `- [ ] ${'[a]('.repeat(5_000)}`, `- [ ] ${'**a '.repeat(5_000)}`, `- [ ] a\n  - Files: ${'('.repeat(20_000)}`, `- [ ] a\n${'  - Check: look\n'.repeat(3_000)}`, Array.from({ length: 2_000 }, (_, i) => `- [ ] Task ${i}\n  - After: ${i}, nobody\n`).join('')]) { const t = performance.now(); readTasks(bad); expect(performance.now() - t, bad.slice(0, 30)).toBeLessThan(700) }
  })
  it('a command is the check, and the name of a file never is', () => {
    const of = (lines: string): unknown => readTasks(`- [ ] a\n${lines}`).tasks[0]!.check
    expect(of('  - Test: `test/a.test.ts`\n')).toBeNull(); expect(of('  - Test: `test/a.test.ts`, test/b.test.ts\n  - Verify: `npm test`\n')).toEqual({ kind: 'command', text: 'npm test' }); expect(of('  - Check: It looks calm.\n  - Verify: `npm test`\n  - Test: `npm run other`\n')).toEqual({ kind: 'command', text: 'npm test' })
    expect(of('  - Check: It looks calm.\n  - Tests: The list is short.\n')).toEqual({ kind: 'seen', text: 'It looks calm.' }); expect(of('  - Check: `npm test`\n  - Test: `test/a.test.ts`\n')).toEqual({ kind: 'command', text: 'npm test' }); expect(of('  - Check: `node test/a.test.mjs`\n')).toEqual({ kind: 'command', text: 'node test/a.test.mjs' })
    expect(of('  - Check: `./check.sh`\n')).toEqual({ kind: 'command', text: './check.sh' }); expect(of('  - Test: src/a.ts (the list (new))\n')).toBeNull()
    expect(readTasks('- [ ] a\n  - Test: `test/a.test.ts`\n').tasks[0]).toMatchObject({ files: ['test/a.test.ts'], at: {} })
  })
  it('signs that close a heading are no words', () => { expect(readTasks('# Learn C#\n\n- [ ] a\n').title).toBe('Learn C#'); expect(readTasks('# Tasks ##\n\n- [ ] a\n').title).toBe('Tasks') })
})
describe('changes single lines', () => {
  it('over the line that is there, or as the last one of the task', () => {
    const [one, two, three] = readTasks(OURS).tasks
    expect(setField(OURS, two!, 'who', 'strong')).toBe(OURS.replace('Who: light', 'Who: strong')); expect(setField(OURS, one!, 'who', 'light\nand more')).toBe(OURS.replace('  - Check: `npm test`\n', '  - Check: `npm test`\n  - Who: light and more\n'))
    const now = setField(tick(OURS, three!.line, true), three!, 'files', '`a.css`'); expect(readTasks(now).tasks[2]).toMatchObject({ done: true, files: ['a.css'], after: [1, 2] }); expect(now.split('\n')).toHaveLength(OURS.split('\n').length + 1)
  })
  it('with the line ends of the file, at its end, and below a heading', () => {
    const w = '1. [ ] a\r\n2. [ ] b'; expect(setField(w, readTasks(w).tasks[1]!, 'check', '`npm test`')).toBe('1. [ ] a\r\n2. [ ] b\r\n   - Check: `npm test`'); expect(setField(w, readTasks(w).tasks[0]!, 'who', 'light')).toBe('1. [ ] a\r\n   - Who: light\r\n2. [ ] b')
    const h = '## Step 1: a\nWords.\n\n## Step 2: b\n', next = setField(h, readTasks(h).tasks[0]!, 'check', '`npm test`'); expect(next).toBe('## Step 1: a\nWords.\n\nCheck: `npm test`\n\n## Step 2: b\n'); expect(readTasks(next).tasks[0]!.check).toEqual({ kind: 'command', text: 'npm test' })
  })
  it('refuses where the value is more than a line', () => { const t = '- [ ] a\n  - Files:\n    - a.ts\n    - b.ts\n'; expect(readTasks(t).tasks[0]!.files).toEqual(['a.ts', 'b.ts']); expect(() => setField(t, readTasks(t).tasks[0]!, 'files', 'c.ts')).toThrow('by hand') })
})
