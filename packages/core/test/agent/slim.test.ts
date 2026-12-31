import { expect, it } from 'vitest'
import { z } from 'zod'
import { cored, lighter, slimmed, wayFor, type Way } from '../../src/agent/slim.ts'
import { described, TOOLS } from '../../src/agent/tools.ts'
import { CODE_TOOLS } from '../../src/agent/code.ts'
import { APP_TOOLS } from '../../src/app/tools.ts'
import { BESIDE_TOOLS } from '../../src/app/beside.ts'
import { SERVICE_TOOLS } from '../../src/connect/tools.ts'
import { CONTROL_TOOLS } from '../../src/control/tools.ts'
import { FILE_TOOLS } from '../../src/files/tools.ts'
import { GITHUB_TOOLS } from '../../src/github/tools.ts'
import { MIX_TOOLS } from '../../src/mix/tools.ts'
import { RESEARCH_TOOLS } from '../../src/research/tools.ts'
import { RUN_TOOLS, SCHEDULE_TOOLS } from '../../src/schedule/tools.ts'
import { TEAM_TOOLS } from '../../src/team/tools.ts'
import { LIVE_TOOLS } from '../../src/app/live.ts'
import { brief } from '../../src/engine/few.ts'
import { WEB_TOOLS } from '../../src/web/tools.ts'
import { WORK_TOOLS } from '../../src/work/tools.ts'

it.each<[number | null, boolean, boolean, Way]>([
  [0.8, true, false, 'smallest'], [1.5, true, false, 'smallest'], [2, true, false, 'today'], [9, true, false, 'today'],
  [11.9, true, false, 'slim'], [12, true, false, 'slim'], [30, true, false, 'slim'], [null, true, false, 'today'],
  [30, false, false, 'today'], [0.8, false, false, 'today'], [30, true, true, 'today'], [0.8, true, true, 'today'],
])('chooses by size %s, own %s, work %s', (size, own, work, way) => {
  expect(wayFor(size, own, work)).toBe(way)
})

const all = described(Object.keys({ ...TOOLS, ...CONTROL_TOOLS, ...FILE_TOOLS, ...TEAM_TOOLS, ...SCHEDULE_TOOLS, ...RUN_TOOLS, ...WEB_TOOLS, ...GITHUB_TOOLS, ...SERVICE_TOOLS, ...RESEARCH_TOOLS, ...MIX_TOOLS, ...APP_TOOLS, ...BESIDE_TOOLS, ...WORK_TOOLS, ...CODE_TOOLS, ...LIVE_TOOLS }))
const form = (value: unknown): unknown => JSON.parse(JSON.stringify(value, (key, field) => key === 'description' && typeof field === 'string' ? undefined : field))

it('changes only descriptions in the full slim form', () => {
  const full = slimmed(all)
  expect(form(full)).toEqual(form(all))
  expect(full).not.toEqual(all)
})

it('never cuts what a tool says of itself in the middle of a sentence', () => {
  const cut = all.filter((t) => { const said = t.function.description.replace(/\s+/g, ' '), short = brief(said); return !/^(?:$|[.:;])/.test(said.slice(short.length)) })
  expect(cut.map((t) => `${t.function.name}: ${brief(t.function.description)}`)).toEqual([])
})

it('leaves out only what a large model seldom needs, and keeps repeating, an end and what wakes a task', () => {
  const find = (name: string) => Object.keys((lighter(all).find((t) => t.function.name === name)!.function.parameters as { properties: object }).properties)
  expect(find('set_schedule')).toEqual(['wish'])
  expect(find('start_work')).toEqual(['folder']); expect(find('github')).not.toContain('topics')
})

it('shows with each way to wake a job the fields that way needs', () => {
  const { properties } = z.toJSONSchema(SCHEDULE_TOOLS.set_schedule!.input) as { properties: Record<string, { enum?: string[] }> }
  const needs: Record<string, string[]> = { page: ['url'], program: ['program', 'does'], event: ['minutes'], back: [], check: ['command', 'minutes'], service: ['service'] }
  expect(Object.keys(needs).sort()).toEqual([...properties['wake_on']!.enum!].sort())
  for (const [way, fields] of Object.entries(needs)) for (const f of fields) expect([way, f, f in properties]).toEqual([way, f, true])
})
it.each([['core', cored], ['lighter', lighter]] as const)('keeps every required field in the %s form', (_, made) => {
  for (const [i, t] of made(all).entries()) {
    const { properties, required } = all[i]!.function.parameters as { properties?: Record<string, unknown>; required?: string[] }
    const core = t.function.parameters as { properties?: Record<string, unknown>; required?: string[] }
    expect(t.function.name).toBe(all[i]!.function.name)
    expect(core.required).toEqual(required)
    for (const key of required ?? []) expect(core.properties).toHaveProperty(key, properties?.[key])
  }
  const find = (name: string) => made(all).find((t) => t.function.name === name)!.function.parameters
  expect(find('set_schedule')).toHaveProperty('properties.wish')
  expect(find('schedules')).toHaveProperty('properties.id')
})
