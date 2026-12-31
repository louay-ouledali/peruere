import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ChatFile, Message } from '@app/shared'
import { findBrowsers } from '../../src/control/browser/find.ts'
import { blocks } from '../../src/files/make/markdown.ts'
import type { Doc } from '../../src/files/office.ts'
import { readIn } from '../../src/files/read.ts'
import { paperOf, plainFormulas, type PaperOf } from '../../src/sessions/paper.ts'
import { png } from '../files/samples.ts'

const at = '2026-03-01T10:00:00.000Z', file = (id: string, name: string): ChatFile => ({ id, name, bytes: 9, sha256: '', kind: 'picture', type: 'image/png', from: 'ai', opens: true })
const user = (id: string, text: string, more: Partial<Message> = {}): Message => ({ id, role: 'user', text, thinking: '', state: 'done', at, ...more }), ai = (id: string, text: string, more: Partial<Message> = {}): Message => ({ id, role: 'assistant', text, thinking: 'SECRET THOUGHT', state: 'done', at, ...more })

describe('formulas on their way into a file', () => {
  it('stay as they were written, and money is none', () => {
    expect(plainFormulas('Take $a_1 * b_2$ and \\(x^2\\).')).toEqual({ text: 'Take `a_1 * b_2` and `x^2`.', found: true }); expect(plainFormulas('$$E = mc^2$$').text).toBe('`E = mc^2`'); expect(plainFormulas('\\[\na\nb\n\\]').text).toContain('~~~~~\na\nb\n~~~~~')
    for (const t of ['It costs $5 and $10 today.', 'from 5 $ to 10 $', '`$x^2$`', '```\n$x^2$\n```', 'no sign']) expect(plainFormulas(t), t).toEqual({ text: t, found: false })
  })
  it('aren’t slow with a text made for it', () => { const from = Date.now(); for (const t of ['\\[', '$', '$$', '\\(', '`', '\\begin{align}']) plainFormulas(t.repeat(20_000)); expect(Date.now() - from).toBeLessThan(5_000) })
})
it('code below an item of a list is code', () => { expect(blocks('- Do:\n\n    ```\n    a\n      b\n    ```\n- Then')).toMatchObject([{ is: 'item' }, { is: 'code', text: 'a\n  b' }, { is: 'item' }]) })

describe('a paper', () => {
  let base: string, n = 0
  beforeAll(() => { base = mkdtempSync(path.join(tmpdir(), 'paper-')) }); afterAll(() => { rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }) })
  const make = (o: Partial<PaperOf> & Pick<PaperOf, 'messages'>, browser: ReturnType<typeof findBrowsers>[number] | null = null): ReturnType<typeof paperOf> => paperOf({ title: 'Bread: how?', as: 'docx', data: (f) => (f.id === 'gone' ? null : { type: 'image/png', data: png(40, 20) }), ...o }, { browser: () => browser, signal: AbortSignal.timeout(60_000) })
  const read = async (kind: string, data: Buffer): Promise<string> => { const f = path.join(base, `p${n++}`); writeFileSync(f, data); return ((await readIn(undefined, { do: 'read', kind, file: f })) as { doc: Doc }).doc.sections.map((p) => p.text).join('\n') }

  it('of one answer holds its words, its sources and nothing of the rest', async () => {
    const web = { cards: [], sources: [{ n: 1, title: 'Oven', address: 'https://example.org/oven', site: 'example.org' }, { n: 2, title: 'Not named', address: 'https://example.org/no', site: 'example.org' }] }
    const m = await make({ messages: [user('u', 'My question'), ai('a', '# Bread\n\nBake it [1].\n\n| a | b |\n|---|---|\n| 1 | 2 |', { web })], only: 'a' }); expect(m.name).toBe('Bread.docx')
    const t = await read('word', m.data); for (const w of ['Bake it [1]', 'Sources', 'https://example.org/oven']) expect(t).toContain(w); for (const w of ['My question', 'SECRET THOUGHT', 'Not named']) expect(t).not.toContain(w)
  })
  it('of a chat says who speaks, keeps the lines of the user, and says what is missing', async () => {
    const m = await make({ messages: [user('u', 'One *line*\nand 2 * 3'), ai('a', 'See $x^2$.\n\n```mermaid\ngraph TD\n```', { files: [file('gone', 'cup.png')], state: 'stopped' })] }); expect(m.name).toBe('Bread how.docx')
    const t = await read('word', m.data); for (const w of ['You', 'AI', 'One *line*', '2 * 3', 'x^2', '[Picture: cup.png]', 'One picture is only named here', 'Formulas stand here', 'Drawings stand here', 'not finished']) expect(t, w).toContain(w)
  })
  it('shows a picture of the chat once, and takes none from elsewhere', async () => {
    const t = await read('word', (await make({ messages: [ai('a', '![The cup](cup.png)\n\n![x](https://evil.example/a.png)', { files: [file('f', 'cup.png')] })], only: 'a' })).data); expect(t).not.toContain('[Picture: The cup]'); expect(t).not.toContain('[Picture: cup.png]'); expect(t).toContain('[Picture: x]')
  })
  it('isn’t made of nothing, of words that still come, or of a message of the user', async () => {
    await expect(make({ messages: [] })).rejects.toThrow('Nothing was said'); await expect(make({ messages: [ai('a', 'x', { state: 'streaming' })] })).rejects.toThrow('still being written'); await expect(make({ messages: [user('u', 'x')], only: 'u' })).rejects.toThrow('no longer there')
  })
  it('comes as PDF where a browser is there', { skip: !findBrowsers()[0], timeout: 60_000 }, async () => { const m = await make({ messages: [ai('a', '# Bread\n\nBake it.')], only: 'a', as: 'pdf' }, findBrowsers()[0]!); expect(m.name).toBe('Bread.pdf'); expect(m.data.subarray(0, 5).toString()).toBe('%PDF-') })
})
