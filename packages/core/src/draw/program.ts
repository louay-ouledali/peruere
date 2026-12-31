import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createServer } from 'node:net'
import path from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { promisify } from 'node:util'
import { processTools } from '../engine/windows.ts'
import type { DownloadFile } from '../store/downloads.ts'
import { getJson } from '../store/remote.ts'
import { DRAW_VERSION } from './list.ts'
import { object } from './recipes.ts'

export const PROGRAM = process.platform === 'win32' ? 'sd-cli.exe' : 'sd-cli'
const SERVER = process.platform === 'win32' ? 'sd-server.exe' : 'sd-server'
const REPO = 'leejet/stable-diffusion.cpp'
export const pictureVersion = /^master-(\d{1,8})-([a-f0-9]{7,40})$/
const release = (tag: string): number => Number(pictureVersion.exec(tag)?.[1] ?? 0)
export interface PictureBuild { version: string; file: DownloadFile }

export function pictureUpdate(base: DownloadFile, older: string, value: unknown): PictureBuild | null {
  const pattern = /^sd-master-[a-f0-9]+-bin-(.+\.(?:zip|tar\.gz))$/.exec(new URL(base.url).pathname.split('/').at(-1) ?? '')
  if (!pattern || !Array.isArray(value)) return null
  const candidates: PictureBuild[] = []
  for (const raw of value) {
    const row = object(raw), version = typeof row.tag_name === 'string' ? row.tag_name : '', match = pictureVersion.exec(version)
    if (!match || release(version) <= Math.max(release(older), release(DRAW_VERSION)) || row.draft !== false || !Array.isArray(row.assets)) continue
    const name = `sd-master-${match[2]}-bin-${pattern[1]}`, url = `https://github.com/${REPO}/releases/download/${version}/${name}`
    const asset = object(row.assets.find((a) => object(a).name === name))
    const sum = typeof asset.digest === 'string' ? /^sha256:([a-f0-9]{64})$/.exec(asset.digest)?.[1] : undefined
    if (asset.state === 'uploaded' && asset.browser_download_url === url && sum && Number.isSafeInteger(asset.size) && Number(asset.size) > 0 && Number(asset.size) <= 3e9)
      candidates.push({ version, file: { name, url, bytes: Number(asset.size), sha256: sum } })
  }
  return candidates.sort((a, b) => release(b.version) - release(a.version))[0] ?? null
}

export async function pictureNews(base: DownloadFile, older: string, signal: AbortSignal): Promise<PictureBuild | null> {
  const list = await getJson(`https://api.github.com/repos/${REPO}/releases?per_page=30`, {
    allowed: (u) => u.origin === 'https://api.github.com' && !u.username && !u.password,
    signal, timeoutMs: 20_000, who: 'GitHub',
  }, 8e6)
  return pictureUpdate(base, older, list)
}

export async function bootPicture(folder: string, signal: AbortSignal): Promise<void> {
  await promisify(execFile)(path.join(folder, PROGRAM), ['--version'], { cwd: folder, windowsHide: true, signal, timeout: 15_000, maxBuffer: 128_000 })
}

export async function freePort(): Promise<number> {
  const server = createServer()
  await new Promise<void>((ok, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', ok) })
  const port = (server.address() as { port: number }).port
  await new Promise<void>((ok) => server.close(() => ok()))
  return port
}

export async function pictureServer(folder: string, modelDir: string, args: string[], signal: AbortSignal, onChild: (child: ChildProcess) => void): Promise<{ url: string; close: () => Promise<void> }> {
  const [port, tools] = await Promise.all([freePort(), processTools()])
  signal.throwIfAborted()
  const child = spawn(path.join(folder, SERVER), ['--listen-ip', '127.0.0.1', '--listen-port', String(port), '--model-dir', modelDir, ...args],
    { cwd: folder, windowsHide: true, stdio: 'ignore' })
  const ended = new AbortController()
  child.once('error', () => ended.abort())
  const done = new Promise<void>((ok) => child.once('close', () => { ended.abort(); ok() }))
  const close = async (): Promise<void> => { child.kill(); await done }
  if (child.pid) tools.tie(child.pid)
  onChild(child)
  const url = `http://127.0.0.1:${port}`
  const start = AbortSignal.any([signal, ended.signal, AbortSignal.timeout(20_000)])
  try {
    while (!start.aborted) {
      await wait(120, undefined, { signal: start })
      const response = await fetch(url + '/sdcpp/v1/models/status', { redirect: 'error', signal: start }).catch(() => null)
      await response?.body?.cancel()
      if (response?.ok && !start.aborted && child.exitCode === null) return { url, close }
    }
    throw new Error('The picture server did not start.')
  } catch (error) { await close(); throw error }
}

/** Ask the installed binary for its recipes with no weights configured. */
export async function installedRecipes(folder: string, modelDir: string, closed: AbortSignal): Promise<unknown> {
  const program = path.join(folder, SERVER)
  if (!existsSync(program) || closed.aborted) return null
  const [port, tools] = await Promise.all([freePort(), processTools()])
  const signal = AbortSignal.any([closed, AbortSignal.timeout(5_000)])
  const child = spawn(program, ['--listen-ip', '127.0.0.1', '--listen-port', String(port), '--model-dir', modelDir], { cwd: folder, windowsHide: true, stdio: 'ignore', signal })
  if (child.pid) tools.tie(child.pid)
  let ended = false
  const done = new Promise<void>((ok) => {
    child.once('error', () => { ended = true })
    child.once('close', () => { ended = true; ok() })
  })
  try {
    while (!ended && !signal.aborted) {
      await wait(120, undefined, { signal })
      const r = await fetch(`http://127.0.0.1:${port}/sdcpp/v1/recipes`, { redirect: 'error', signal }).catch(() => null)
      if (!r?.ok) { await r?.body?.cancel(); continue }
      let length = 0
      const data: Uint8Array[] = []
      for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>) {
        length += chunk.length
        if (length > 2e6) return null
        data.push(chunk)
      }
      return child.exitCode === null && !ended ? JSON.parse(Buffer.concat(data).toString('utf8')) : null
    }
    return null
  } catch { return null } finally { child.kill(); await done }
}
