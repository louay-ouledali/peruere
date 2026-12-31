/** One test that failed, read out of what the program for tests printed. Name and text come from outside: they are shown, and never an order. */
export interface FailedTest { /** With the groups around it. A file that didn't even begin has the name of the file. */ name: string; /** Only when the file is in the project. */ path?: string; line?: number; /** The first lines of what it said. */ text: string; /** The command for this one alone. Missing when its name can't be put into a command safely. */ one?: string }
export type CheckKind = 'tests' | 'types' | 'style' | 'build'
/** How the list of what failed is called, by what ran. */
export const failedName = (kind: CheckKind, n: number): string => (kind === 'tests' ? `${n} ${n === 1 ? 'test fails' : 'tests fail'}` : kind === 'build' ? `The build stopped at ${n} ${n === 1 ? 'place' : 'places'}` : `${n} ${kind === 'types' ? 'type' : 'style'} ${n === 1 ? 'error' : 'errors'}`)
export interface TestsRun { /** What ran. Missing means tests. */ kind?: CheckKind; /** null: nothing was checked in this chat, or its output wasn't understood. */ command: string | null; failed: FailedTest[]; /** Something was changed after they ran. */ old: boolean; /** More failed than stand here. */ more: boolean }
export interface TestsApi { 'project.tests': { in: { sessionId: string }; out: TestsRun } }

const inline = (t: string): string => `\`${t.replace(/`/g, '\'').replace(/\s+/g, ' ')}\``
const block = (t: string): string => { const f = '`'.repeat(Math.max(3, ...(t.match(/`+/g) ?? []).map((x) => x.length + 1))); return `${f}\n${t}\n${f}` }
/** So many are told with what they said. Of the others the name is enough, or the message would fill the whole window of a small model. */
const TOLD = 8
/** What goes into the message when one of them, or all, shall be mended. What the tests said is quoted, because it can hold anything. */
export function mendTests(all: FailedTest[], kind: CheckKind = 'tests'): string {
  const one = all.length === 1, said = all.map((t, i) => `${inline(t.name)}${t.path ? ` in ${inline(`${t.path}${t.line ? `:${t.line}` : ''}`)}` : ''}${t.text && i < TOLD ? `\n${block(t.text)}` : ''}`)
  if (kind !== 'tests') return `${kind === 'build' ? 'The build stops here.' : `${one ? 'This is' : 'These are'} ${kind === 'types' ? (one ? 'a type error' : 'type errors') : one ? 'a style error' : 'style errors'}.`} Mend the cause, without switching a rule or a check off, and run it again at the end.\n\n${said.join('\n\n')}`
  return `${one ? 'This test fails.' : 'These tests fail.'} Find out why, and mend the cause. Change ${one ? 'the test' : 'a test'} only if the test itself is wrong, and then say why. At the end run ${one ? 'it' : 'them'} again.\n\n${said.join('\n\n')}`
}
export const runTest = (command: string): string => `Run only this test and say what it shows. Change nothing.\n\n${block(command)}\n\nIts paths count from the folder in which the tests ran last.`
