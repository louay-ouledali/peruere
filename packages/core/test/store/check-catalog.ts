/**
 * Compares every catalogue entry with its source on Hugging Face. Run by hand, it needs the internet: node packages/core/test/store/check-catalog.ts
 * It reads the API and the headers of the weights files (6 to 16 MB per model), never the weights.
 */
import { catalog } from '../../src/store/catalog.ts'
import { factsFrom, readHeader } from '../../src/store/gguf.ts'

interface Info { sha: string; cardData?: { license?: string; base_model?: string | string[] }; siblings: { rfilename: string; size: number; lfs?: { sha256: string } }[] }
const info = async (repo: string, revision = 'main') => {
  const r = await fetch(`https://huggingface.co/api/models/${repo}/revision/${revision}?blobs=true`)
  if (!r.ok) throw new Error(`${repo}: status ${r.status}`)
  return await r.json() as Info
}

const results = await Promise.all(catalog().map(async (m) => {
  const wrong: string[] = []
  const same = (what: string, here: unknown, there: unknown) => { if (JSON.stringify(here) !== JSON.stringify(there)) wrong.push(`${what}: ${JSON.stringify(here)} here, ${JSON.stringify(there)} at the source`) }
  const repo = await info(m.source.repo, m.source.revision)
  const base = [repo.cardData?.base_model].flat()[0]
  if (base) same('licence', m.license.name.toLowerCase().replace(' ', '-'), (await info(base)).cardData?.license)
  for (const f of m.files) {
    // A draft model may come from somebody else.
    const [, at, revision, file] = /huggingface\.co\/([^/]+\/[^/]+)\/resolve\/([^/]+)\/(.+)$/.exec(f.url)!, there = (at === m.source.repo ? repo : await info(at!, revision!)).siblings.find((s) => s.rfilename === file)
    same(`size of ${f.name}`, f.bytes, there?.size)
    same(`sum of ${f.name}`, f.sha256, there?.lfs?.sha256)
  }
  const headers = await Promise.all(m.files.filter((f) => f.role === 'weights').map((f) => readHeader({
    name: f.name, size: f.bytes,
    read: async (offset, length) => {
      const r = await fetch(f.url, { headers: { range: `bytes=${offset}-${offset + length - 1}` } })
      if (r.status !== 206) throw new Error(`${f.name}: status ${r.status}`)
      return Buffer.from(await r.arrayBuffer())
    },
  })))
  const facts = factsFrom(headers)
  same('layout', m.layout, facts.layout)
  same('context', m.contextMax, facts.contextMax)
  same('context memory', [m.kvBytesPerToken, m.kvFixedBytes], [facts.kvBytesPerToken, facts.kvFixedBytes])
  same('precision', m.quant, facts.quant)
  same('built-in drafts', m.drafts === 'built-in', facts.drafts)
  const now = (await info(m.source.repo)).sha
  return { id: m.id, wrong, newer: now !== m.source.revision }
}))
for (const r of results) console.log(`${r.wrong.length ? 'WRONG' : 'ok   '} ${r.id}${r.newer ? ' (the source has a newer revision)' : ''}${r.wrong.map((w) => `\n      ${w}`).join('')}`)
process.exitCode = results.some((r) => r.wrong.length) ? 1 : 0
