import type { EngineBuild } from '@app/shared'
import { message } from '../util/text.ts'
import { readState, writeState } from './files.ts'
import { baselineFamilies, BASE_VERSION, conversationFamily } from './kinds.ts'
import { architectures, availableReleases, releaseDate, releaseList, type ReleaseOptions } from './releases.ts'

export const DAY = 86_400_000
export const WEEK = 7 * DAY
export const buildBytes = (b: EngineBuild): number => b.files.reduce((sum, f) => sum + f.bytes, 0)
type Listing = Awaited<ReturnType<typeof releaseList>>
type Families = { at: number; names?: string[] }
interface Kept { at: number | null; listing: Listing | null; problem?: string; families: Record<string, Families> }

/** One saved release check for all builds, including an unsuccessful check. */
export class EngineNews {
  #file: string
  #options: Partial<ReleaseOptions>
  #now: () => number
  #kept: Kept
  #checking: Promise<void> | null = null
  #reading = new Map<string, Promise<string[] | undefined>>()
  #closed = new AbortController()

  constructor(file: string, options: Partial<ReleaseOptions> = {}, now = Date.now) {
    this.#file = file
    this.#options = { ...options, signal: this.#closed.signal }
    this.#now = now
    const saved = readState(file) as Partial<Kept> | null
    this.#kept = {
      at: typeof saved?.at === 'number' ? saved.at : null,
      listing: Array.isArray(saved?.listing?.all) ? saved.listing : null,
      problem: typeof saved?.problem === 'string' ? saved.problem : undefined,
      families: saved?.families && typeof saved.families === 'object' ? saved.families : {},
    }
  }

  #save(): void { writeState(this.#file, this.#kept) }
  get problem(): string | undefined { return this.#kept.problem }
  close(): void { this.#closed.abort() }
  date(version: string): string | null { return releaseDate(version, this.#kept.listing?.all ?? []) }

  async check(mayAsk: boolean, after: number): Promise<void> {
    if (!mayAsk || this.#closed.signal.aborted) return
    if (this.#checking) return this.#checking
    const now = this.#now()
    if (this.#kept.at !== null && now - this.#kept.at < DAY) return
    this.#kept.at = now
    this.#save()
    this.#checking = releaseList(after, this.#options).then((listing) => {
      this.#kept.listing = listing
      delete this.#kept.problem
    }, (e: unknown) => { this.#kept.problem = message(e) }).finally(() => {
      this.#checking = null
      this.#save()
    })
    return this.#checking
  }

  releases(base: EngineBuild) {
    return this.#kept.listing ? availableReleases(base, this.#kept.listing) : []
  }

  families(version: string): string[] | undefined {
    if (version === BASE_VERSION) return baselineFamilies()
    const names = this.#kept.families[version]?.names
    return Array.isArray(names) ? names.filter((n) => typeof n === 'string' && conversationFamily(n)) : undefined
  }

  async readFamilies(version: string, mayAsk: boolean): Promise<string[] | undefined> {
    const names = this.families(version)
    if (names || !mayAsk || this.#closed.signal.aborted || !/^b\d{3,6}$/.test(version)) return names
    const reading = this.#reading.get(version)
    if (reading) return reading
    const now = this.#now(), previous = this.#kept.families[version]?.at
    if (typeof previous === 'number' && now - previous < DAY) return
    this.#kept.families[version] = { at: now }
    this.#save()
    const request = architectures(version, this.#options).then((names) => {
      this.#kept.families[version] = { at: now, names }
      return names
    }, () => undefined).finally(() => {
      this.#reading.delete(version)
      this.#save()
    })
    this.#reading.set(version, request)
    return request
  }
}
