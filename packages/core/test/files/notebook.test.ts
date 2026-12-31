import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Place } from '../../src/agent/place.ts'
import { search } from '../../src/agent/files.ts'
import { shell } from '../../src/agent/run.ts'
import { understand, type Doing } from '../../src/agent/tools.ts'
import { cellsText, notebookPage, notebookText, readNotebook, wholeNotebook, writeNotebook } from '../../src/files/notebook.ts'

const PICTURE = 'A'.repeat(4_000)
const NB = `{
 "cells": [
  {
   "cell_type": "markdown",
   "id": "a1",
   "metadata": {},
   "source": [
    "# Prices\\n",
    "Of one week"
   ]
  },
  {
   "cell_type": "code",
   "execution_count": 3,
   "id": "b2",
   "metadata": {"width": 1.0},
   "outputs": [
    {"name": "stdout", "output_type": "stream", "text": ["3\\n"]},
    {"data": {"image/png": "${PICTURE}", "text/plain": ["<Figure size 640x480 with 1 Axes>"]}, "metadata": {}, "output_type": "display_data"}
   ],
   "source": [
    "n = 3\\n",
    "print(n)"
   ]
  },
  {
   "cell_type": "code",
   "execution_count": 4,
   "id": "c3",
   "metadata": {},
   "outputs": [{"ename": "ValueError", "evalue": "no", "output_type": "error", "traceback": ["\\u001b[31mValueError\\u001b[0m: no"]}],
   "source": "raise ValueError('no')"
  }
 ],
 "metadata": {"kernelspec": {"language": "python", "name": "python3"}, "scale": 1.0},
 "nbformat": 4,
 "nbformat_minor": 5
}
`
const nb = (): NonNullable<ReturnType<typeof readNotebook>> => readNotebook(NB)!, cells = (t: string): { source: string | string[]; id: string; outputs?: unknown[]; execution_count?: number | null }[] => (JSON.parse(t) as { cells: never[] }).cells
describe('a notebook', () => {
  it('reads as cells, with what they printed in words', () => {
    const t = notebookText(nb()); expect(t).toContain('=== Cell 1, markdown ===\n# Prices\nOf one week\n=== Cell 2, code ===\nn = 3\nprint(n)\n--- Output of cell 2 ---\n3\n[A picture, PNG, 3 kB]\n=== Cell 3, code ===\n'); expect(t).toContain('ValueError: no'); expect(t).not.toMatch(/AAAA|Figure|\u001b/)
    expect(readNotebook('{"cells": 1}')).toBeNull(); expect(readNotebook('no')).toBeNull(); expect(readNotebook('{"worksheets": []}')).toBeNull(); expect(readNotebook('{"cells":[],"nbformat":4}')!.cells).toEqual([])
  })
  it('stays byte for byte where nothing changed', () => {
    expect(writeNotebook(nb(), cellsText(nb()))).toBe(NB); const next = writeNotebook(nb(), cellsText(nb()).replace('n = 3', 'n = 4')); expect(next).toBe(NB.replace('"n = 3\\n"', '"n = 4\\n"').replace('"execution_count": 3', '"execution_count": null')); expect(notebookText(readNotebook(next)!)).toContain('Output of cell 2, maybe from an earlier version of it')
    const crlf = NB.replace(/\n/g, '\r\n'); expect(writeNotebook(readNotebook(crlf)!, cellsText(readNotebook(crlf)!).replace('n = 3', 'n = 4'))).toBe(next.replace(/\n/g, '\r\n')); expect(writeNotebook(nb(), cellsText(nb()).replace("'no'", "'yes'"))).toContain(`"source": "raise ValueError('yes')"`)
    const small = JSON.stringify(JSON.parse(NB)); expect(writeNotebook(readNotebook(small)!, cellsText(readNotebook(small)!))).toBe(small); expect(cells(writeNotebook(readNotebook(small)!, cellsText(readNotebook(small)!).replace('n = 3', 'n = 4')))[1]!.source).toEqual(['n = 4\n', 'print(n)'])
  })
  it('gets new cells, and loses and moves others', () => {
    const t = cellsText(nb()), more = cells(writeNotebook(nb(), t.replace('=== Cell 3', '=== Cell new, code ===\nx = 1\n=== Cell 3'))); expect(more).toHaveLength(4); expect(more[2]).toMatchObject({ source: ['x = 1'], outputs: [], execution_count: null }); expect(more[2]!.id).toMatch(/^[0-9a-f]{8}$/); expect(more[3]!.id).toBe('c3')
    expect(cells(writeNotebook(nb(), t.replace('=== Cell 2, code ===\nn = 3\nprint(n)\n', ''))).map((c) => c.id)).toEqual(['a1', 'c3']); const [a, b, c] = t.split(/(?==== Cell)/); expect(cells(writeNotebook(nb(), `${c}${a}${b}`)).map((x) => x.id)).toEqual(['c3', 'a1', 'b2'])
    const turned = cells(writeNotebook(nb(), t.replace('Cell 2, code', 'Cell 2, markdown')))[1]!; expect(turned.outputs).toBeUndefined(); expect(turned.id).toBe('b2')
  })
  it('doesn’t pour one cell into another when its line was forgotten', () => {
    const t = cellsText(nb()); expect(() => writeNotebook(nb(), t.replace('=== Cell 2, code ===\n', ''))).toThrow('"=== Cell 2, code ==="'); expect(() => writeNotebook(nb(), `hello\n${t}`)).toThrow('begins with'); expect(() => cellsText(readNotebook('{"cells":[{"cell_type":"raw","source":"=== Cell 1, code ==="}]}')!)).toThrow('looks like')
  })
  it('can be written whole', () => {
    const t = wholeNotebook('=== Cell new, markdown ===\n# One\n=== Cell new, code ===\nprint(1)', null); expect(cells(t).map((c) => c.source)).toEqual([['# One'], ['print(1)']]); expect(t).toMatch(/^\{\n "cells": \[\n {2}\{\n {3}"cell_type"/); expect(wholeNotebook(NB, null)).toBe(NB); expect(() => wholeNotebook('print(1)', null)).toThrow('Begin each')
  })
  it('is a page for people', () => {
    const p = notebookPage(nb()); expect(p).toContain('# Prices\nOf one week\n\n```python\nn = 3\nprint(n)\n```\n\n```output\n3\n[A picture, PNG, 3 kB]\n```'); expect(notebookPage(nb(), 40)).toContain('more cells'); expect(notebookPage(readNotebook('{"cells":[{"cell_type":"markdown","source":"![x](attachment:a.png) y"}]}')!)).toBe('*x, kept in the notebook* y')
  })
  it('isn’t held up or fooled by what a hostile one printed', () => {
    const from = Date.now(), of = (text: string): string => notebookText(readNotebook(JSON.stringify({ cells: [{ cell_type: 'code', source: 'x', execution_count: 1, outputs: [{ output_type: 'stream', text }] }], nbformat: 4 }))!)
    expect(of('a'.repeat(3_000_000))).toContain('more characters'); expect(of('![' .repeat(200_000))).toContain('more characters'); expect(of('1%\r50%\r100%\r\ndone')).toContain('---\n100%\ndone'); expect(of('=== Cell 9, code ===\nx')).toContain('\n === Cell 9'); expect(Date.now() - from).toBeLessThan(3_000)
    expect(readNotebook(JSON.stringify({ cells: Array.from({ length: 5_001 }, () => ({ cell_type: 'raw', source: '' })) }))).toBeNull()
  })
})
describe('the tools', () => {
  let folder: string
  const at = (): string => path.join(folder, 'a.ipynb')
  beforeEach(() => { folder = mkdtempSync(path.join(tmpdir(), 'notebook-')); writeFileSync(at(), NB) }); afterEach(() => { rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }) })
  const doing = (): Doing => ({ place: new Place(folder), shell: shell(), signal: new AbortController().signal, max: 20_000, seen: new Map(), say: () => {}, help: async () => '' }), use = (name: string, input: unknown, d: Doing): Promise<string> => { const { tool, input: i } = understand(name, JSON.stringify(input)); return tool.run(i, d) }
  it('read, find and change cells', async () => {
    const d = doing(); expect(await use('read_file', { path: 'a.ipynb' }, d)).toMatch(/^1\t=== Cell 1, markdown ===[^]*\[This is a notebook/); expect(await search(folder, 'print')).toContain('a.ipynb:6: print(n)')
    const said = await use('edit_file', { path: 'a.ipynb', old_text: 'n = 3', new_text: 'n = 5' }, d); expect(said).toContain('n = 5'); expect(said).toContain('maybe from an earlier'); expect(cells(readFileSync(at(), 'utf8'))[1]!.source).toEqual(['n = 5\n', 'print(n)'])
    await use('write_file', { path: 'a.ipynb', text: '=== Cell 2, code ===\nn = 6' }, d); expect(cells(readFileSync(at(), 'utf8'))).toMatchObject([{ id: 'b2', source: ['n = 6'] }]); await use('write_file', { path: 'b.ipynb', text: '=== Cell new, code ===\n1' }, d); expect(readNotebook(readFileSync(path.join(folder, 'b.ipynb'), 'utf8'))!.cells).toHaveLength(1)
  })
})
