import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { Readable, Writable } from 'node:stream'
import type { FoundBrowser } from '../../control/browser/find.ts'
import { Link, pipes } from '../../control/browser/link.ts'

const LIMIT_MS = 45_000
export type Shape = { as: 'pdf' } | { as: 'png'; width: number; height: number }

/**
 * Prints a page with the browser of the computer: started for this one page, without a window, with an empty profile that is deleted afterwards.
 * Scripts are off, and every way to a network is shut in three places, so a page can't tell anyone that it was printed.
 */
export async function print(browser: FoundBrowser | null, html: string, shape: Shape, signal?: AbortSignal): Promise<Buffer> {
  if (!browser) throw new Error('PDF files and PNG pictures need Chrome, Edge, Brave or Chromium on this computer. A Word file or an SVG picture works without.')
  signal?.throwIfAborted()
  const profile = await mkdtemp(path.join(tmpdir(), 'print-'))
  const child = spawn(browser.program, ['--headless=new', '--remote-debugging-pipe', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync', '--disable-background-networking', '--disable-component-update', '--disable-gpu', '--mute-audio', '--proxy-server=http://127.0.0.1:9', '--proxy-bypass-list=<-loopback>', '--host-resolver-rules=MAP * ~NOTFOUND', 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], windowsHide: true })
  const link = new Link(pipes(child.stdio[3] as Writable, child.stdio[4] as Readable))
  const gone = new Promise<void>((r) => { child.once('exit', () => r()); child.once('error', () => r()) })
  void gone.then(() => link.close())
  const stop = (): void => { child.kill() }
  signal?.addEventListener('abort', stop, { once: true })
  try {
    const { targetInfos } = await link.send<{ targetInfos: { targetId: string; type: string }[] }>('Target.getTargets', {}, undefined, LIMIT_MS)
    const targetId = targetInfos.find((t) => t.type === 'page')?.targetId ?? (await link.send<{ targetId: string }>('Target.createTarget', { url: 'about:blank' })).targetId
    const { sessionId: s } = await link.send<{ sessionId: string }>('Target.attachToTarget', { targetId, flatten: true })
    await link.send('Emulation.setScriptExecutionDisabled', { value: true }, s)
    link.on('Fetch.requestPaused', (p, from) => { void link.send('Fetch.failRequest', { requestId: p.requestId, errorReason: 'BlockedByClient' }, from).catch(() => {}) })
    await link.send('Fetch.enable', {}, s)
    if (shape.as === 'png') await link.send('Emulation.setDeviceMetricsOverride', { width: shape.width, height: shape.height, deviceScaleFactor: 2, mobile: false }, s)
    const { frameTree } = await link.send<{ frameTree: { frame: { id: string } } }>('Page.getFrameTree', {}, s)
    await link.send('Page.setDocumentContent', { frameId: frameTree.frame.id, html }, s, LIMIT_MS)
    // Large pictures and letters of its own are there a moment after the words.
    if (/<img|@font-face/.test(html)) await new Promise((r) => { setTimeout(r, 300) })
    if (shape.as === 'png') return Buffer.from((await link.send<{ data: string }>('Page.captureScreenshot', { format: 'png' }, s, LIMIT_MS)).data, 'base64')
    const number = '<div style="width:100%;font:9px Segoe UI,Arial,sans-serif;color:#777;text-align:center"><span class="pageNumber"></span></div>'
    return Buffer.from((await link.send<{ data: string }>('Page.printToPDF', { paperWidth: 8.27, paperHeight: 11.69, marginTop: 0.8, marginBottom: 0.85, marginLeft: 0.85, marginRight: 0.85, printBackground: true, displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: number, generateTaggedPDF: true, generateDocumentOutline: true }, s, LIMIT_MS)).data, 'base64')
  } catch (e) {
    if (signal?.aborted) throw new Error('Stopped.')
    throw new Error(`The browser could not print this${e instanceof Error ? ` (${e.message.slice(0, 120)})` : ''}. Try again, or make a Word file.`)
  } finally {
    signal?.removeEventListener('abort', stop)
    void link.send('Browser.close', {}, undefined, 1_000).catch(() => {})
    const timer = setTimeout(() => child.kill(), 2_500)
    void gone.then(() => { clearTimeout(timer); return rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }) }).catch(() => {})
  }
}
