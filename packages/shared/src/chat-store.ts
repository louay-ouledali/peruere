import type { Download } from './api.ts'

export const STORE_KINDS = ['models', 'pictures', 'loras', 'voices'] as const
export type StoreKind = typeof STORE_KINDS[number]
export interface StoreQuery { what: string; words?: string | undefined; for?: string | undefined; show?: string[] | undefined; recommend?: boolean | undefined }
export interface StoreCard {
  id: string
  what: StoreKind | 'part'
  name: string
  about: string
  bytes: number
  fits: string
  repo?: string
  model?: { id: string; name: string; repo?: string | undefined }
  picture?: string
  maker?: string
  locked?: boolean
  fileId?: string
  downloadId?: string
  /** A register entry with no download action in this store. */
  part?: { kind: string; id: string }
}
export interface StoreCardState {
  here: boolean
  download?: Pick<Download, 'state' | 'bytes' | 'totalBytes' | 'error'>
  redraw?: boolean
}
