import type { Download, EngineBuild, FileRole, Hardware, InstalledEngine, InstalledModel, ModelCompatibility, ModelSpec, ShopDetails, ShopModel, ShopOption } from '@app/shared'
import type { Upload } from './store/good.ts'
import type { Newer } from './store/releases.ts'
import type { EngineImport } from './store/engine-import.ts'

/** What the search finds, before it is known how it runs here. */
export type Found = Omit<ShopDetails, 'options' | 'best'> & { options: Omit<ShopOption, 'fit'>[] }
export type CompatibilityFor = (arch: string, option?: { downloadId: string; files: ShopOption['files'] }) => ModelCompatibility
export interface Shop {
  search(text: string, sort: 'popular' | 'new'): Promise<ShopModel[]>
  look(repo: string, compatibility?: CompatibilityFor): Promise<Found>
  /** One page of the list with all that tells models apart. `size`: at most so many billion numbers. `names`: with the names of the files. */
  list(q: { text: string; sort: 'trendingScore' | 'downloads' | 'createdAt' | 'lastModified'; limit?: number; next?: string; work?: 'pictures'; size?: number; names?: boolean }): Promise<{ uploads: (Upload & { files?: string[] })[]; next: string | null; notice?: string }>
  /** One place as it is now, with the sum of each file. */
  about(repo: string): Promise<{ upload: Upload; revision: string; sums: Record<string, string> }>
  /** What the maker writes, as plain text. */
  words(repo: string, revision: string): Promise<string>
}

/** What the service needs from the store. The real one is in `store/`, the tests use a small fake. */
export interface Shelf {
  catalog(): ModelSpec[]
  models(): InstalledModel[]
  addModels(path: string): Promise<InstalledModel[]>
  /** Files of another program that stay there, or that the app copied or gave a second name. Missing in tests that don't need it. */
  addBrought?(name: string, files: { path: string; role: FileRole }[], own: boolean): Promise<InstalledModel>
  removeModel(id: string, deleteFiles: boolean): Promise<void>
  engineBuilds(): EngineBuild[]
  bestEngine(hw: Hardware): EngineBuild | null
  engines(): InstalledEngine[]
  addEngine(folder: string): Promise<InstalledEngine>
  engineImport?: Pick<EngineImport, 'list' | 'question' | 'install' | 'accept'>
  /** Takes an engine off the list. The files go too when the app fetched it. */
  removeEngine?(id: string): Promise<void>
  /** Asks the maker of the engine for a newer version of this build. What it finds can be downloaded by its id. */
  newerEngine?(base: EngineBuild): Promise<Newer | null>
  checkEngineNews?(mayAsk: boolean): Promise<void>
  engineNewsProblem?(): string | undefined
  engineReleaseDate?(version: string): string | null
  engineReleases?(base: EngineBuild): Newer[]
  engineBuild?(id: string): EngineBuild | undefined
  rememberEngine?(build: EngineBuild): void
  engineFamilies?(version: string, mayAsk: boolean): Promise<string[] | undefined>
  stagedEngine?(id: string): boolean
  modelCheck?(id: string, check: InstalledModel['chatCheck'], verifiedBy?: string): void
  /** The search in all of Hugging Face. Missing in tests that don't need it. */
  shop?: Shop
  downloads(): Download[]
  download(what: { modelId?: string; engineId?: string; shop?: { repo: string; option: string; engineId?: string; revision?: string } }, folder: string, compatibility?: CompatibilityFor): Promise<Download>
  pause(id: string): void
  resume(id: string): void
  cancel(id: string): void
  onDownload(listener: (d: Download) => void): void
  /** Pauses the downloads and writes the lists, at the end of the app. */
  close(): Promise<void>
}
