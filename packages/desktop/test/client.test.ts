import { describe, expect, it } from 'vitest'
import type { OwnerProof, ServerFrame } from '@app/shared'
import { Client, type Carrier } from '../src/renderer/src/lib/client.ts'

type Asked = { id: number; method: string; params?: unknown; proof?: OwnerProof }
/** A service that answers with what `how` says. */
function stand(how: (f: Asked) => Partial<ServerFrame> | null): { client: Client; asked: Asked[]; cut: () => void; say: (f: unknown) => void } {
  const asked: Asked[] = [], client = new Client()
  let on: Parameters<Carrier>[0]
  client.lasting = false
  client.carrier = async (o) => { on = o; return { send: (t) => { const f = JSON.parse(t) as Asked; asked.push(f); const r = how(f); if (r) queueMicrotask(() => o.text(JSON.stringify({ id: f.id, ...r }))) }, close: () => {} } }
  return { client, asked, cut: () => on.closed(), say: (f) => on.text(JSON.stringify(f)) }
}
const proof: OwnerProof = { number: 'n', text: '', by: 's' }
const guarded = (f: Asked): Partial<ServerFrame> => (f.proof ? { ok: true, result: f.proof.text } : { ok: false, error: 'This needs your fingerprint.', needs: 'owner' }) as Partial<ServerFrame>

describe('the line to the service', () => {
  it('asks the owner when the service wants it, and sends exactly the words that were signed', async () => {
    const s = stand(guarded), seen: string[] = []
    s.client.owner = async (method, text) => { seen.push(`${method} ${text}`); return { ...proof, text } }
    expect(await s.client.ask('settings.set', { overload: true })).toBe('{"overload":true}')
    expect(seen).toEqual(['settings.set {"overload":true}'])
    expect(s.asked[1]).toMatchObject({ method: 'settings.set', proof: { text: '{"overload":true}' } }); expect(s.asked[1]).not.toHaveProperty('params')
  })
  it('asks once: a proof that is refused does not start another question', async () => {
    let n = 0
    const s = stand(() => ({ ok: false, error: 'This needs your fingerprint.', needs: 'owner' }) as Partial<ServerFrame>)
    s.client.owner = async (_, text) => { n++; return { ...proof, text } }
    await expect(s.client.ask('engine.stop')).rejects.toThrow('fingerprint'); expect(n).toBe(1)
  })
  it('sends nothing more after a no, and the next question still comes', async () => {
    const s = stand(guarded); let no = true
    s.client.owner = async (_, text) => { if (no) throw new Error('Not confirmed.'); return { ...proof, text } }
    await expect(s.client.ask('sessions.delete', { id: 'a' })).rejects.toThrow('Not confirmed.'); expect(s.asked).toHaveLength(1)
    no = false; await s.client.ask('sessions.delete', { id: 'a' }); expect(s.asked).toHaveLength(3)
  })
  it('shows one question at a time', async () => {
    const s = stand(guarded); let now = 0, most = 0
    s.client.owner = async (_, text) => { most = Math.max(most, ++now); await new Promise((r) => setTimeout(r, 5)); now--; return { ...proof, text } }
    await Promise.all([1, 2, 3].map((i) => s.client.ask('sessions.delete', { id: String(i) }))); expect(most).toBe(1)
  })
  it('without an owner to ask, says what is missing', async () => {
    await expect(stand(guarded).client.ask('engine.stop')).rejects.toThrow('fingerprint')
  })
  it('gives up open requests when the line is cut, and opens a new one for the next', async () => {
    const s = stand((f) => (f.method === 'app.info' ? null : { ok: true, result: 1 } as Partial<ServerFrame>)), states: boolean[] = []
    s.client.onState = (c) => states.push(c)
    const open = s.client.ask('app.info')
    await new Promise((r) => setTimeout(r)); s.cut(); await expect(open).rejects.toThrow('cut')
    await s.client.ask('engine.stop'); expect(states).toEqual([true, false, true])
  })
  it('passes news on, and does not mind answers nobody waits for', async () => {
    const s = stand(() => ({ ok: true, result: 1 }) as Partial<ServerFrame>), got: unknown[] = []
    await s.client.connect(); s.client.on('sessions', (d) => got.push(d)); s.say({ topic: 'sessions', data: [] }); s.say({ id: 999, ok: true, result: 1 }); expect(got).toEqual([[]])
  })
})
