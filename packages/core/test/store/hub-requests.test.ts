import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, it, vi } from 'vitest'
import { getPage } from '../../src/store/remote.ts'

it('coalesces a Hub list, reuses it for a day, revalidates it, and respects a shared break', async () => {
  const folder = await mkdtemp(path.join(tmpdir(), 'hub-cache-'))
  let time = Date.now()
  const clock = vi.spyOn(Date, 'now').mockImplementation(() => time)
  const fetcher = vi.fn<typeof fetch>()
  vi.stubGlobal('fetch', fetcher)
  const url = 'https://huggingface.co/api/models?search=cache-test'
  const other = 'https://huggingface.co/api/models?search=another-shop'
  const options = { allowed: (u: URL) => u.hostname === 'huggingface.co', timeoutMs: 2000, hubCache: folder }
  const answer = [{ id: 'maker/model' }]
  try {
    fetcher.mockImplementationOnce(async () => new Response(JSON.stringify(answer), { headers: { etag: '"one"' } }))
    const [one, two] = await Promise.all([getPage(url, options, 8e6), getPage(url, options, 12e6)])
    expect(one.data).toEqual(answer)
    expect(two.data).toEqual(answer)
    expect(fetcher).toHaveBeenCalledTimes(1)
    await getPage(url, options, 8e6)
    expect(fetcher).toHaveBeenCalledTimes(1)
    time += 86_400_001
    fetcher.mockImplementationOnce(async (_, init) => {
      expect(new Headers(init?.headers).get('if-none-match')).toBe('"one"')
      return new Response(null, { status: 304, headers: { ratelimit: '"api";r=3;t=156' } })
    })
    expect((await getPage(url, options, 8e6)).data).toEqual(answer)
    await expect(getPage(other, options, 8e6)).rejects.toThrow('Hugging Face asks for a break. Again in 3 minutes.')
    expect(fetcher).toHaveBeenCalledTimes(2)
    time += 86_400_001
    fetcher.mockImplementationOnce(async () => new Response(null, { status: 429, headers: { 'retry-after': '180' } }))
    expect(await getPage(url, options, 8e6)).toMatchObject({ data: answer, notice: 'Hugging Face asks for a break. Again in 3 minutes.' })
    await expect(getPage(other, options, 8e6)).rejects.toThrow('Hugging Face asks for a break.')
    expect(fetcher).toHaveBeenCalledTimes(3)
  } finally {
    clock.mockRestore()
    vi.unstubAllGlobals()
    await rm(folder, { recursive: true, force: true })
  }
})
