import type { Download, EngineBuild } from '../../shared/src/index.ts'
import type { Shelf } from '../../core/src/shelf.ts'

const BUILD: EngineBuild = { id: 'e', engine: 'llama.cpp', version: 'b13689', os: 'windows', arch: 'x64', backend: 'cuda', vendors: ['nvidia'], files: [] }

/** The shelf of a computer with nothing on it yet. What is fetched arrives after a few seconds and is made up; nothing is asked of anybody. */
export function bare(full: Shelf, seconds = 6): Shelf {
  const all = new Map<string, Download>(), clocks = new Map<string, NodeJS.Timeout>(), has = { model: false, engine: false }
  let tell: (d: Download) => void = () => {}
  const run = (d: Download): void => {
    d.state = 'running'; d.bytesPerSecond = d.totalBytes / seconds
    clocks.set(d.id, setInterval(() => {
      d.bytes = Math.min(d.totalBytes, d.bytes + d.bytesPerSecond / 4)
      if (d.bytes === d.totalBytes) { clearInterval(clocks.get(d.id)); d.state = 'done'; has[d.kind] = true }
      tell({ ...d })
    }, 250))
    tell({ ...d })
  }
  const stop = (id: string, state: Download['state']): void => { clearInterval(clocks.get(id)); const d = all.get(id); if (d) { d.state = state; tell({ ...d }) } if (state === 'cancelled') all.delete(id) }
  return {
    ...full,
    models: () => (has.model ? full.models() : []), engines: () => (has.engine ? full.engines() : []), bestEngine: () => BUILD, engineBuilds: () => [BUILD],
    downloads: () => [...all.values()].map((d) => ({ ...d })),
    download: async (what) => {
      const kind = what.engineId ? 'engine' as const : 'model' as const, spec = full.catalog().find((m) => m.id === what.modelId)
      const d: Download = { id: `d${all.size + 1}`, label: kind === 'engine' ? 'llama.cpp' : spec?.name ?? 'A model', kind, state: 'waiting', bytes: 0, totalBytes: kind === 'engine' ? 2e8 : 2.6e9, bytesPerSecond: 0 }
      all.set(d.id, d); setTimeout(() => run(d), 100)
      return { ...d }
    },
    pause: (id) => stop(id, 'paused'), resume: (id) => { const d = all.get(id); if (d) run(d) }, cancel: (id) => stop(id, 'cancelled'), onDownload: (l) => { tell = l },
    close: async () => { for (const c of clocks.values()) clearInterval(c) },
  }
}
