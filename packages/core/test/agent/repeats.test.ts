import { describe, expect, it } from 'vitest'
import { Repeats } from '../../src/agent/repeats.ts'

const RUN = JSON.stringify({ command: 'npm test' })
/** One call the way the agent makes it: what the model hears, and whether it really ran. */
function call(r: Repeats, tool: string, input: string, output: string, { ok = true, changes = true } = {}): { ran: boolean; heard: string } {
  const before = r.before(tool, input)
  return before ? { ran: false, heard: before.output } : { ran: true, heard: output + r.ran(tool, input, ok, output, changes) }
}

describe('the same call again', () => {
  it('runs twice, then brings the earlier result with a sentence, and ends after the fifth', () => {
    const r = new Repeats(), all = Array.from({ length: 5 }, () => call(r, 'run_command', RUN, '1 failed', { ok: false }))
    expect(all.map((x) => x.ran)).toEqual([true, true, false, false, false]); expect(all[1]!.heard).toBe('1 failed'); expect(all[2]!.heard).toMatch(/^1 failed\n\[You made exactly this call 3 times/); expect(r.stuck).toBe(true)
  })
  it('counts only equal results, so whoever waits for something may go on', () => {
    const r = new Repeats()
    for (let i = 0; i < 20; i++) expect(call(r, 'run_command', RUN, `step ${i} of 20`).ran).toBe(true)
    expect(r.stuck).toBe(false)
  })
  it('begins again when something changed in between', () => {
    const r = new Repeats()
    for (let i = 0; i < 6; i++) { expect(call(r, 'run_command', RUN, '1 failed', { ok: false }).ran).toBe(true); call(r, 'edit_file', JSON.stringify({ path: 'a', i }), 'Changed.') }
    expect(r.stuck).toBe(false)
  })
  it('sees through another order, other spaces and other times of day', () => {
    const r = new Repeats()
    call(r, 'web', '{"a":1,"b":{"c":2,"d":3}}', 'took 12 ms at 10:15'); call(r, 'web', '{ "b": {"d":3,"c":2}, "a":1 }', 'took 9 ms at 10:16')
    expect(call(r, 'web', '{"b":{"c":2,"d":3},"a":1}', 'x').ran).toBe(false)
  })
  it('lets two calls that take turns not go on for ever', () => {
    const r = new Repeats()
    for (let i = 0; i < 12 && !r.stuck; i++) call(r, 'run_command', JSON.stringify({ command: i % 2 ? 'a' : 'b' }), 'same')
    expect(r.stuck).toBe(true)
  })
  it('reads a file again, because the user may have changed it, but still counts', () => {
    const r = new Repeats(), all = Array.from({ length: 5 }, () => call(r, 'read_file', '{"path":"a.txt"}', 'one', { changes: false }))
    expect(all.every((x) => x.ran)).toBe(true); expect(all[2]!.heard).toContain('exactly this call'); expect(r.stuck).toBe(true)
  })
  it('stays calm when the input is no JSON', () => { const r = new Repeats(); expect(() => call(r, 'x', '{broken', 'no', { ok: false })).not.toThrow() })
})
