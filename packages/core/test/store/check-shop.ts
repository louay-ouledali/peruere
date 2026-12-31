/**
 * Tries the search on the real Hugging Face. Run by hand, it needs the internet: node packages/core/test/store/check-shop.ts [repo ...]
 * It reads the API and heads of files, up to about 30 MB per repo, never the weights. For one size per repo it also reads the head completely and compares.
 */
import { catalog } from '../../src/store/catalog.ts'
import { factsFrom, readHeader } from '../../src/store/gguf.ts'
import { openShop, shopId } from '../../src/store/shop.ts'

let bytes = 0, requests = 0
const real = globalThis.fetch
globalThis.fetch = async (...a) => { const r = await real(...a); requests++; if (r.status < 300) bytes += Number(r.headers.get('content-length') ?? 0); return r }

const shop = openShop({ catalog, isInstalled: () => false })
for (const [text, sort] of [['', 'popular'], ['', 'new'], ['qwen3', 'popular']] as const) console.log(`search "${text}" ${sort}: ${(await shop.search(text, sort)).slice(0, 4).map((m) => m.repo).join(', ')}`)

let failed = false
const repos = process.argv.slice(2)
for (const repo of repos.length ? repos : ['unsloth/Qwen3-30B-A3B-GGUF', 'unsloth/gemma-4-E4B-it-qat-GGUF', 'bartowski/Llama-3.2-3B-Instruct-GGUF']) {
  bytes = requests = 0
  const start = Date.now()
  const found = await shop.look(repo)
  console.log(`\n${repo}: ${found.options.length} sizes, ${found.options.filter((o) => o.problem).length} with a problem, ${(bytes / 1e6).toFixed(1)} MB in ${requests} answers, ${((Date.now() - start) / 1000).toFixed(1)} s. ${found.license?.name}, known: ${found.known}, pictures: ${found.pictures}`)
  for (const o of found.options) {
    const l = o.facts?.layout, gb = (n = 0): string => (n / 1e9).toFixed(2)
    console.log(`  ${o.quant.padEnd(12)} ${gb(o.bytes)} GB, ${o.files.length} files, ${o.problem ?? `${o.facts!.arch}, ${o.facts!.paramsB} B, dense ${gb(l?.denseBytes)} experts ${gb(l?.expertBytes)} lookup ${gb(l?.lookupBytes)}, context ${o.facts!.kvBytesPerToken} + ${o.facts!.kvFixedBytes}`}`)
    const spec = catalog().find((s) => s.id === shopId(repo, o, catalog()))
    if (spec) { const same = JSON.stringify([spec.layout, spec.contextMax, spec.kvBytesPerToken, spec.kvFixedBytes]) === JSON.stringify([l, o.facts?.contextMax, o.facts?.kvBytesPerToken, o.facts?.kvFixedBytes]); console.log(`    ${same ? 'equals' : 'DIFFERS FROM'} the catalogue entry ${spec.id}`); failed ||= !same }
  }
  // The largest single file was judged by its list alone. Its whole head must say the same.
  const probe = found.options.findLast((o) => !o.problem && o.files.filter((f) => f.role === 'weights').length === 1)
  if (!probe) continue
  const f = probe.files[0]!
  const { role: _, name: __, ...whole } = factsFrom([await readHeader({ name: f.name, size: f.bytes, read: async (at, n) => Buffer.from(await (await real(f.url, { headers: { range: `bytes=${at}-${at + n - 1}` } })).arrayBuffer()) })])
  const same = JSON.stringify(whole) === JSON.stringify({ ...probe.facts, name: undefined })
  console.log(`  ${probe.quant} read completely: ${same ? 'the same facts' : `DIFFERENT ${JSON.stringify(whole)} instead of ${JSON.stringify(probe.facts)}`}`)
  failed ||= !same
}
process.exitCode = failed ? 1 : 0
