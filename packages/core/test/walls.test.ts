import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { WALL_LIMITS } from '@app/shared'
import { Walls } from '../src/walls.ts'

let folder = '', walls: Walls
beforeEach(() => { folder = join(mkdtempSync(join(tmpdir(), 'walls-')), 'walls'); walls = new Walls(folder) })
afterEach(() => rmSync(join(folder, '..'), { recursive: true, force: true }))
const png = (n: number): string => Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, n]).toString('base64')

describe('pictures of the user for the background', () => {
  it('keeps one, gives it back, and takes the same one only once', () => {
    const a = walls.add(png(1), new Set()); walls.add(png(1), new Set())
    expect(walls.list().map((x) => x.id)).toEqual([a.id]); expect(walls.read(a.id)).toEqual({ type: 'image/png', data: png(1) })
  })
  it('refuses what is no picture and what is too large', () => {
    expect(() => walls.add(Buffer.from('<svg onload=x>').toString('base64'), new Set())).toThrow('not a picture'); expect(() => walls.add(Buffer.alloc(WALL_LIMITS.bytes + 1).toString('base64'), new Set())).toThrow('too large')
  })
  it('makes room for new ones, but never takes one that is in use', () => {
    const first = walls.add(png(0), new Set())
    for (let i = 1; i <= WALL_LIMITS.pictures + 2; i++) walls.add(png(i), new Set([first.id]))
    expect(walls.list().length).toBeLessThanOrEqual(WALL_LIMITS.pictures + 1); expect(walls.list().some((x) => x.id === first.id)).toBe(true)
  })
  it('reads and removes only its own files', () => {
    const a = walls.add(png(1), new Set()); writeFileSync(join(folder, 'notes.txt'), 'mine')
    expect(() => walls.read('../notes')).toThrow('gone'); walls.remove('notes'); expect(walls.remove(a.id)).toEqual([]); expect(readdirSync(folder)).toEqual(['notes.txt'])
  })
})
