import { writeFileSync } from 'node:fs'
import { connect } from 'node:net'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { addressIn } from '@app/shared'
import { world, LIGHT, type World } from '../mix/helpers.ts'

/** A server of a few lines: it says its number and address, and stays. */
const SERVER = `import { createServer } from 'node:http'
const server = createServer((_, r) => r.end('it runs'))
server.listen(0, '127.0.0.1', () => console.log(\`number \${process.pid} at http://127.0.0.1:\${server.address().port}/\`))
`

describe('a folder that starts by itself', () => {
  let w: World, id: string
  beforeEach(async () => {
    w = await world()
    writeFileSync(join(w.project, 'package.json'), JSON.stringify({ name: 'tiny', private: true, scripts: { start: 'node server.mjs' } }))
    writeFileSync(join(w.project, 'server.mjs'), SERVER)
    id = (await w.service.handlers['sessions.create']({ kind: 'work', modelId: LIGHT, folder: w.project })).id
  })
  afterEach(() => w.close())

  const lives = (pid: number): boolean => { try { process.kill(pid, 0); return true } catch { return false } }
  const answers = (port: number): Promise<boolean> => new Promise((ok) => { const s = connect(port, '127.0.0.1'); s.on('connect', () => { s.destroy(); ok(true) }); s.on('error', () => ok(false)) })
  /** Starts it as the window does: the address comes with the answer, or a moment later in what the program says. */
  async function start(): Promise<{ run: string; address: string; pid: number; port: number }> {
    const ways = await w.service.handlers['project.starts']({ sessionId: id })
    expect(ways).toEqual([{ command: 'npm start' }])
    const got = await w.service.handlers['project.start']({ sessionId: id, command: ways[0]!.command })
    const text = (): string => w.service.runs.list(id).find((r) => r.id === got.id)?.text ?? ''
    await expect.poll(() => got.address ?? addressIn(text()), { timeout: 20_000 }).toBeTruthy()
    const address = got.address ?? addressIn(text())!
    await expect.poll(() => /number (\d+)/.exec(text())?.[1], { timeout: 5_000 }).toBeTruthy()
    return { run: got.id, address, pid: Number(/number (\d+)/.exec(text())![1]), port: Number(new URL(address).port) }
  }

  it('is found, started, shows its page, and is gone when stopped', async () => {
    const s = await start()
    expect(s.address).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/)
    expect(await (await fetch(s.address)).text()).toBe('it runs')
    // A second press starts nothing new.
    expect((await w.service.handlers['project.start']({ sessionId: id, command: 'npm start' })).id).toBe(s.run)
    expect(w.service.runs.list(id)).toHaveLength(1)
    await w.service.handlers['runs.stop']({ sessionId: id, id: s.run })
    await expect.poll(() => lives(s.pid), { timeout: 10_000 }).toBe(false)
    // Windows closes the port a moment after the process is gone.
    await expect.poll(() => answers(s.port), { timeout: 5_000 }).toBe(false)
    await expect.poll(() => w.service.runs.list(id).filter((r) => r.state !== 'ended'), { timeout: 10_000 }).toEqual([])
  }, 60_000)
  it('leaves nothing behind when its chat is deleted', async () => {
    const s = await start()
    await w.service.handlers['sessions.delete']({ id })
    await expect.poll(() => lives(s.pid), { timeout: 10_000 }).toBe(false)
    await expect.poll(() => answers(s.port), { timeout: 5_000 }).toBe(false)
    expect(w.service.runs.list(id)).toEqual([])
  }, 60_000)
  it('refuses a command the project doesn’t name', async () => {
    await expect(w.service.handlers['project.start']({ sessionId: id, command: 'node server.mjs' })).rejects.toThrow('no longer says')
  })
})
