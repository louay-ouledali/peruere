import { expect, it, vi } from 'vitest'
import { paintLines } from '../src/renderer/src/lib/paint.ts'

vi.mock('../src/renderer/src/lib/client.ts', () => ({ client: { ask: vi.fn(), on: vi.fn() } })); vi.mock('../src/renderer/src/lib/store.ts', () => ({ useApp: vi.fn() })); vi.mock('../src/renderer/src/lib/side.ts', () => ({ hasSide: () => true }))
const { spokenFile } = await import('../src/renderer/src/lib/where.ts')

it('reads names of files as people and models write them', () => {
  expect(spokenFile('src/prices.js')).toEqual({ name: 'src/prices.js' }); expect(spokenFile('./src/prices.js:12')).toEqual({ name: 'src/prices.js', from: 12 }); expect(spokenFile('prices.js:12-20')).toEqual({ name: 'prices.js', from: 12, to: 20 }); expect(spokenFile('prices.js:12:7')).toEqual({ name: 'prices.js', from: 12 }); expect(spokenFile('a/b.ts#L3-L9')).toEqual({ name: 'a/b.ts', from: 3, to: 9 }); expect(spokenFile('src\\a.py')).toEqual({ name: 'src\\a.py' }); expect(spokenFile('Dockerfile')).toEqual({ name: 'Dockerfile' }); expect(spokenFile('.gitignore')).toEqual({ name: '.gitignore' })
  for (const t of ['list.filter', 'strasbourg.eu', 'https://example.org/a.js', 'npm run build', 'const a = b.js', '*.ts', '', 'x'.repeat(320), 'www.a.js']) expect(spokenFile(t), t).toBeNull()
})
it('keeps the tone of a remark over many lines', () => { expect(paintLines('/* a\nb */ const\n', 'ts')).toEqual([[['remark', '/* a']], [['remark', 'b */'], [null, ' '], ['word', 'const']], []]) })
