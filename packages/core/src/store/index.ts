import { mkdir, rm, rmdir } from 'node:fs/promises'
import path from 'node:path'
import type { EngineBuild, InstalledEngine, InstalledModel } from '@app/shared'
import type { Shelf } from '../shelf.ts'
import { catalog } from './catalog.ts'
import { Downloads, type DownloadItems, type DownloadOptions } from './downloads.ts'
import { engineBuilds, pickEngine } from './engines.ts'
import { EngineNews } from './engine-news.ts'
import { EngineImport } from './engine-import.ts'
import { move, readState, writeState } from './files.ts'
import { findEngine, Library, roleOf } from './library.ts'
import { openShop, shopId, type ShopOptions } from './shop.ts'
import { buildNumber, isOfficial, type ReleaseOptions } from './releases.ts'
import { unpack } from './unpack.ts'
import { bundleKey, bundledProgram, type BundledPart } from './bundled.ts'

/** What a test may replace: the lists, and how downloads reach their source. */
interface ShelfParts {
  bundled?: BundledPart[]
  catalog?: typeof catalog
  engineBuilds?: typeof engineBuilds
  downloads?: Partial<Pick<DownloadOptions, 'allowed' | 'freeSpace' | 'stallMs' | 'retryMs'>>
  shop?: Partial<ShopOptions>
  releases?: Partial<ReleaseOptions>
  now?: () => number
}

/** The place at Hugging Face that all files of a download come from. */
function sourceOf(files: DownloadItems['files']): InstalledModel['source'] {
  const at = files.map((f) => /^https:\/\/huggingface\.co\/([\w.-]+\/[\w.-]+)\/resolve\/([0-9a-f]{40})\//.exec(f.url)), one = at[0]
  if (!one || !at.every((x) => x?.[1] === one[1])) return undefined
  return { repo: one[1]!, revision: one[2]!, sums: Object.fromEntries(files.flatMap((f) => 'sha256' in f ? [[f.name, f.sha256]] : [])) }
}

/**
 * Opens the store. `folder` is the app's own folder: the lists and the engines live there.
 * Each model gets a folder of its own, inside the one given to `download`, because many models come with a file of the same name.
 */
export async function openShelf(folder: string, parts: ShelfParts = {}): Promise<Shelf> {
  const specs = parts.catalog ?? catalog
  const builds = parts.engineBuilds ?? engineBuilds
  /** Newer versions that were found later. Looked at again when they come from the disk, because that file could have been changed. */
  const keptFile = path.join(folder, 'builds.json'), kept = readState(keptFile)
  let later: EngineBuild[] = (Array.isArray(kept) ? kept : []).filter(isOfficial)
  const every = (): EngineBuild[] => [...builds(), ...later]
  await mkdir(folder, { recursive: true })
  const news = new EngineNews(path.join(folder, 'engine-news.json'), parts.releases, parts.now)
  const checkNews = (mayAsk: boolean): Promise<void> => news.check(mayAsk, Math.min(...builds().map((b) => buildNumber(b.version)), 13689))
  const remember = (build: EngineBuild): void => {
    if (!every().some((b) => b.id === build.id)) { later = [...later, build]; writeState(keptFile, later) }
  }
  const library = new Library(path.join(folder, 'library.json'), specs)
  const engines = path.join(folder, 'engines')
  const engineImport = new EngineImport(engines, (engine) => library.putEngine(engine))
  const included: InstalledEngine[] = []
  for (const part of parts.bundled?.filter((p) => p.kind === 'engine') ?? []) {
    try {
      const { folder: at, program } = await bundledProgram(part, path.join(engines, 'bundled'), async (dir) => (await findEngine(dir)).program)
      const { engine, backend } = await findEngine(at)
      const build = every().find((b) => b.version === part.version && b.files.length === part.files.length && b.files.every((f) => part.files.some((p) => p.sha256 === f.sha256)))
      included.push({ id: build?.id ?? `bundled-${bundleKey(part)}`, engine, version: part.version, backend, folder: at, program, bundled: true as const })
    } catch { /* Ordinary installations remain available if this archive cannot be used. */ }
  }
  const installed = () => [...library.engines(), ...included.filter((e) => !library.engines().some((local) => local.id === e.id))]
  const listeners = new Set<Parameters<Shelf['onDownload']>[0]>()

  const finish = async (items: DownloadItems, from: string, written: string[], signal: AbortSignal): Promise<void> => {
    if (items.kind === 'model') {
      const roles = new Map(specs().find((s) => s.id === items.id)?.files.map((f) => [f.name, f.role]))
      const files = items.files.map((f) => ({ path: path.join(from, f.name), role: roles.get(f.name) ?? roleOf(f.name) }))
      return await library.addDownloaded(items.id, items.label, files, written, signal, sourceOf(items.files), items.after)
    }
    const build = every().find((b) => b.id === items.id)
    const target = path.join(engines, items.id)
    const fresh = `${target}.unpacking`
    // Unpacked next to its place and moved there whole, so a half engine is never used.
    await rm(fresh, { recursive: true, force: true })
    try {
      await unpack(items.files.map((f) => path.join(from, f.name)), fresh, signal)
      const found = await findEngine(fresh)
      signal.throwIfAborted()
      await rm(target, { recursive: true, force: true })
      await move(fresh, target)
      for (const name of written) await rm(path.join(from, name), { force: true })
      await rm(from, { recursive: true, force: true })
      signal.throwIfAborted()
      library.putEngine({ id: items.id, engine: build?.engine ?? found.engine, version: build?.version ?? found.version, backend: build?.backend ?? found.backend, folder: target, program: found.program,
        ...(later.some((b) => b.id === items.id) ? { staged: true as const } : {}) })
    } finally { await rm(fresh, { recursive: true, force: true }).catch(() => {}) }
  }

  const downloads = new Downloads({
    ...parts.downloads, stateFile: path.join(folder, 'downloads.json'), finish,
    isDone: (id) => library.models().some((m) => m.id === id) || library.engines().some((e) => e.id === id),
    onChange: (d) => { for (const l of listeners) l(d) },
  })

  const has = (id: string): boolean => library.models().some((m) => m.id === id)
  const shop = openShop({ catalog: specs, isInstalled: has, hubCache: path.join(path.dirname(folder), 'hub-cache'), ...parts.shop })
  const startEngine = (build: EngineBuild) => downloads.start({ id: build.id, label: `Engine ${build.version}`, kind: 'engine', files: build.files }, path.join(engines, `${build.id}.download`))

  return {
    shop,
    catalog: specs,
    models: () => library.models(),
    addModels: (from) => library.addModels(from),
    addBrought: (name, files, own) => library.addBrought(name, files, own),
    removeModel: (id, deleteFiles) => library.removeModel(id, deleteFiles),
    engineBuilds: builds,
    bestEngine: (hw) => pickEngine(hw, builds()),
    engines: () => installed().map((e) => {
      const families = e.engine === 'llama.cpp' && !e.id.startsWith('github-') ? news.families(e.version) : undefined
      return families ? { ...e, families } : e
    }),
    addEngine: (from) => library.addEngine(from),
    engineImport,
    removeEngine: async (id) => {
      if (included.some((e) => e.id === id)) throw new Error('This engine comes with Peruere.')
      const root = path.join(engines, id)
      const imported = /^github-[a-zA-Z0-9]+$/.test(id)
      await library.removeEngine(id, imported ? path.join(root, 'files') : root)
      if (imported) await rmdir(root).catch(() => {})
    },
    async newerEngine(base) {
      await checkNews(true)
      if (news.problem) throw new Error(news.problem)
      const found = news.releases(base)[0] ?? null
      if (found) remember(found.build)
      return found
    },
    checkEngineNews: checkNews,
    engineNewsProblem: () => news.problem,
    engineReleaseDate: (version) => news.date(version),
    engineReleases: (base) => news.releases(base),
    engineBuild: (id) => every().find((b) => b.id === id),
    rememberEngine: remember,
    engineFamilies: (version, mayAsk) => news.readFamilies(version, mayAsk),
    stagedEngine: (id) => later.some((b) => b.id === id),
    modelCheck: (id, check, verifiedBy) => library.modelCheck(id, check, verifiedBy),
    downloads: () => downloads.list(),
    async download({ modelId, engineId, shop: wanted }, to, compatibility) {
      if ([modelId, engineId, wanted].filter((x) => x !== undefined).length !== 1) throw new Error('Choose one model or one engine to download.')
      if (wanted) {
        const found = await shop.look(wanted.repo, compatibility)
        const option = found.options.find((o) => o.id === wanted.option)
        if (!option) throw new Error('This size is no longer there. Search again.')
        // The same files as in the app's own list: that entry was checked and knows more about the model.
        const id = shopId(found.repo, option, specs())
        const spec = specs().find((s) => s.id === id)
        if (has(id)) throw new Error(`${spec?.name ?? found.name} is already on this computer.`)
        if (option.problem && (!spec || option.compatibility?.state === 'no')) throw new Error(option.problem)
        const update = option.compatibility?.state === 'newer' ? option.compatibility : null
        if (update?.engineId !== wanted.engineId || (update && !wanted.revision)) throw new Error('Review the model and engine download sizes, then confirm the download.')
        if (wanted.revision && wanted.revision !== found.revision) throw new Error('The model files have changed. Review the download sizes again.')
        const build = update && every().find((b) => b.id === update.engineId)
        if (update && !build) throw new Error('This engine is no longer offered. Open the model again.')
        if (build && !library.engines().some((e) => e.id === build.id)) await startEngine(build)
        return await downloads.start({ id, label: spec?.name ?? `${found.name} ${option.quant}`.trim(), kind: 'model', files: spec?.files ?? option.files, ...(build ? { after: build.id } : {}) }, path.join(to, id))
      }
      if (modelId !== undefined) {
        const spec = specs().find((s) => s.id === modelId)
        if (!spec) throw new Error('This model is not in the store.')
        if (has(modelId)) throw new Error(`${spec.name} is already on this computer.`)
        return await downloads.start({ id: spec.id, label: spec.name, kind: 'model', files: spec.files }, path.join(to, spec.id))
      }
      const build = every().find((b) => b.id === engineId)
      if (!build) throw new Error('This engine is not in the store.')
      if (installed().some((e) => e.id === engineId)) throw new Error('This engine is already on this computer.')
      return await startEngine(build)
    },
    pause: (id) => downloads.pause(id),
    resume: (id) => downloads.resume(id),
    cancel: (id) => downloads.cancel(id),
    onDownload: (listener) => { listeners.add(listener) },
    close: () => { news.close(); engineImport.close(); return downloads.close() },
  }
}
