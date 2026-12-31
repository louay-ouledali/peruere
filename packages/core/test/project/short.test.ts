import { describe, expect, it } from 'vitest'
import { failedName, mendTests, type AppEvent } from '@app/shared'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Place } from '../../src/agent/place.ts'
import { shell } from '../../src/agent/run.ts'
import type { Doing } from '../../src/agent/tool.ts'
import { TOOLS } from '../../src/agent/tools.ts'
import { briefly, failedIn, testsOf } from '../../src/project/failed.ts'
import { counted } from '../../src/work/words.ts'

/** What real tools print, written down as samples. */
const noise = Array.from({ length: 200 }, (_, i) => ` ✓ test/part${i}.test.ts (3 tests) 4ms`).join('\n')
const SAMPLES: [command: string, output: string, first: { name: string; path?: string; line?: number; text: string }][] = [
  ['npx vitest run', `${noise}\n FAIL  test/sum.test.ts > adds two\nAssertionError: expected 3 to be 4\n ❯ test/sum.test.ts:5:19\n\n⎯⎯⎯⎯\n\n Test Files  1 failed | 200 passed (201)\n      Tests  1 failed | 600 passed (601)\n`, { name: 'adds two', path: 'test/sum.test.ts', line: 5, text: 'AssertionError: expected 3 to be 4' }],
  ['npx tsc --noEmit', `src/a.ts(3,7): error TS2322: Type 'string' is not assignable to type 'number'.\n${'src/b.ts(9,1): error TS2304: Cannot find name \'x\'.\n'.repeat(60)}`, { name: 'a.ts:3 TS2322', path: 'src/a.ts', line: 3, text: "TS2322: Type 'string' is not assignable to type 'number'." }],
  ['npx eslint .', `\nC:\\shop\\src\\cart.ts\n  12:5  error  'total' is assigned a value but never used  no-unused-vars\n  14:1  error  Unexpected console statement  no-console\n\n${'  20:2  warning  Missing return type  explicit\n'.repeat(80)}✖ 82 problems (2 errors, 80 warnings)\n`, { name: 'cart.ts:12 no-unused-vars', path: 'C:\\shop\\src\\cart.ts', line: 12, text: "'total' is assigned a value but never used" }],
  ['dotnet build', `${'  Determining projects to restore...\n'.repeat(90)}C:\\shop\\Cart.cs(14,9): error CS0103: The name 'totl' does not exist in the current context [C:\\shop\\Shop.csproj]\nBuild FAILED.\n`, { name: 'Cart.cs:14 CS0103', path: 'C:\\shop\\Cart.cs', line: 14, text: "CS0103: The name 'totl' does not exist in the current context" }],
  ['dotnet test', `${'  Passed Shop.Tests.Fine [1 ms]\n'.repeat(90)}  Failed Shop.Tests.CartTests.Adds [12 ms]\n  Error Message:\n   Assert.Equal() Failure: Expected 4, Actual 3\n  Stack Trace:\n     at Shop.Tests.CartTests.Adds() in C:\\shop\\CartTests.cs:line 21\n\nFailed!  - Failed:     1, Passed:    90, Skipped: 0, Total: 91\n`, { name: 'Shop.Tests.CartTests.Adds', path: 'C:\\shop\\CartTests.cs', line: 21, text: 'Assert.Equal() Failure: Expected 4, Actual 3' }],
  ['./gradlew test', `${'> Task :app:compileJava UP-TO-DATE\n'.repeat(90)}CartTest > addsTwo() FAILED\n    org.opentest4j.AssertionFailedError: expected: <4> but was: <3>\n        at app//org.junit.Assert.fail(Assert.java:89)\n        at CartTest.addsTwo(CartTest.java:12)\n\n3 tests completed, 1 failed\n`, { name: 'CartTest.addsTwo()', text: 'org.opentest4j.AssertionFailedError: expected: <4> but was: <3>' }],
  ['mvn test', `${'[INFO] Downloading nothing, all is there\n'.repeat(80)}[ERROR] Failures: \n[ERROR]   CartTest.addsTwo:12 expected: <4> but was: <3>\n[ERROR] Tests run: 3, Failures: 1, Errors: 0, Skipped: 0\n`, { name: 'CartTest.addsTwo', path: 'CartTest.java', line: 12, text: 'expected: <4> but was: <3>' }],
  ['mvn compile build', `${'[INFO] Compiling\n'.repeat(200)}[ERROR] /home/x/src/main/java/Cart.java:[8,13] cannot find symbol\n`, { name: 'Cart.java:8 cannot find symbol', path: '/home/x/src/main/java/Cart.java', line: 8, text: 'cannot find symbol' }],
  ['pytest -q', `${'.'.repeat(3_000)}\n___________ test_adds ___________\n\n    def test_adds():\n>       assert add(1, 2) == 4\nE       assert 3 == 4\n\ntests/test_sum.py:7: AssertionError\n=========== short test summary info ===========\nFAILED tests/test_sum.py::test_adds - assert 3 == 4\n1 failed, 40 passed in 0.50s\n`, { name: 'test_adds', path: 'tests/test_sum.py', line: 7, text: 'assert 3 == 4' }],
  ['go test ./...', `${'ok   shop/part 0.1s\n'.repeat(200)}--- FAIL: TestAdd (0.00s)\n    cart_test.go:9: got 3, want 4\nFAIL\n`, { name: 'TestAdd', path: 'cart_test.go', line: 9, text: 'got 3, want 4' }],
  ['cargo test', `${'test ok_one ... ok\n'.repeat(150)}test cart::adds ... FAILED\n\nfailures:\n\n---- cart::adds stdout ----\nthread 'cart::adds' panicked at src/cart.rs:14:9:\nassertion failed: total == 4\n\nfailures:\n    cart::adds\n\ntest result: FAILED. 150 passed; 1 failed;\n`, { name: 'cart::adds', path: 'src/cart.rs', line: 14, text: 'assertion failed: total == 4' }],
]

describe('what a test run says, in few words', () => {
  for (const [command, output, first] of SAMPLES) it(command, () => {
    const short = briefly(command, output)!
    expect(short, 'understood').toBeTruthy()
    expect(short.length).toBeLessThan(Math.min(6_000, output.length))
    expect(failedIn(output)[0]).toMatchObject(first)
    // The short form stands in the chat, and the list in the window is read from it.
    expect(failedIn(short)[0]).toMatchObject(first)
    expect(short).toContain('"whole": true')
  })
  it('says how many passed, and keeps the counts readable', () => {
    expect(briefly('npx vitest run', SAMPLES[0]![1])).toMatch(/^Tests: 1 failed, 600 passed \(vitest\)\n1\) adds two\n {3}at test\/sum.test.ts:5\n/)
    expect(counted(briefly('npx vitest run', SAMPLES[0]![1])!)).toEqual({ passed: 600, all: 601 })
    expect(briefly('npm test', `${noise}\n      Tests  600 passed (600)\n`)).toMatch(/^Tests: 600 passed\n/)
  })
  it('tells twelve at most, each in few words', () => {
    const many = Array.from({ length: 40 }, (_, i) => `src/f${i}.ts(1,1): error TS1005: ${'very long '.repeat(100)}`).join('\n'), short = briefly('npx tsc', many)!
    expect(short).toContain('[28 more failures are not listed.]'); expect(short.split('\n').every((l) => l.length <= 410)).toBe(true)
  })
  it('leaves alone what is short or not understood, and other commands', () => {
    expect(briefly('npx tsc', 'src/a.ts(1,1): error TS1005: x')).toBeNull()
    expect(briefly('npm test', 'gibberish\n'.repeat(1_000))).toBeNull()
    expect(briefly('cat log.txt', SAMPLES[0]![1])).toBeNull()
  })
})

it('gives a real run in few words, and all of it when asked, without running it again', async () => {
  const base = mkdtempSync(join(tmpdir(), 'short-'))
  try {
    writeFileSync(join(base, 'sum.test.mjs'), `import { test } from 'node:test'\nimport assert from 'node:assert'\nimport { appendFileSync } from 'node:fs'\nappendFileSync('ran.txt', 'x')\nfor (let i = 0; i < 30; i++) test('case ' + i, () => assert.equal(i % 2, 0))\n`)
    const d = { place: new Place(base, join(base, '.app')), shell: shell(), signal: new AbortController().signal, max: 20_000, seen: new Map<string, string>(), say: () => {} } as unknown as Doing
    const short = await TOOLS.run_command!.run({ command: 'node --test' } as never, d).then(String, (e: Error) => e.message)
    expect(short).toMatch(/^Tests: 15 failed, 15 passed \(node\)\n1\) case 1\n {3}at .*sum\.test\.mjs:\d+\n/)
    expect(short).toContain('[3 more failures are not listed.]'); expect(short).toContain('[It ended with code 1.]')
    const all = await TOOLS.run_command!.run({ command: 'node --test', whole: true } as never, d)
    expect(String(all)).toContain('case 29'); expect(readFileSync(join(base, 'ran.txt'), 'utf8')).toBe('x')
  } finally { rmSync(base, { recursive: true, force: true }) }
}, 60_000)

describe('the list in the window after a check', () => {
  const ran = (command: string, output: string): AppEvent[] => [{ type: 'answer.step', calls: [{ callId: command, tool: 'run_command', input: JSON.stringify({ command }) }] }, { type: 'tool.done', callId: command, ok: false, output: `${output}\n[It ended with code 1.]` }] as unknown as AppEvent[]
  const list = (...events: AppEvent[][]) => testsOf(events.flat(), async (names) => names)
  const tests = ran('npx vitest run', SAMPLES[0]![1]), types = ran('npx tsc', "src/a.ts(3,7): error TS2322: Type 'x' is wrong."), clean = ran('npx tsc', 'Done.')
  it('shows type errors with their place, and names them', async () => {
    const got = await list(types)
    expect(got).toMatchObject({ kind: 'types', failed: [{ path: 'src/a.ts', line: 3 }], more: false }); expect(got.failed[0]!.one).toBeUndefined()
    expect(failedName(got.kind!, 1)).toBe('1 type error'); expect(failedName('tests', 2)).toBe('2 tests fail'); expect(failedName('build', 1)).toBe('The build stopped at 1 place')
    expect(mendTests(got.failed, got.kind)).toMatch(/^This is a type error\./)
  })
  it('keeps what one check said when another one passes, and drops it when its own does', async () => {
    expect((await list(tests, clean)).kind).toBe('tests')
    expect((await list(types, clean)).failed).toEqual([])
    expect((await list(tests, types)).kind).toBe('types')
    expect((await list(tests, types, clean)).kind).toBe('tests')
  })
})
