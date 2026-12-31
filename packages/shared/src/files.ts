/** Pictures and documents in a chat. They live on the computer, belong to one session, and go with it. */

export type FileKind = 'picture' | 'pdf' | 'word' | 'excel' | 'powerpoint' | 'table' | 'text' | 'web' | 'sound'
export interface ChatFile {
  id: string
  name: string
  bytes: number
  /** SHA-256 of the content, so the other side can check that all of it arrived. */
  sha256: string
  kind: FileKind
  type: string
  from: 'user' | 'ai'
  /** Its own program may open it, after the user asked for that. Never for something that can run. */
  opens: boolean
  /** What reading it brought. Missing for a picture. */
  letters?: number
  /** Pages, slides or sheets. */
  pages?: number
  /** Only a model that sees can use it: a picture, or a document that is only a scan. */
  eyes?: boolean
  /** What couldn't be read, in one sentence. */
  note?: string
}

/** The same limits for the window, a phone and a relay later. */
export const FILE_LIMITS = { bytes: 100 * 2 ** 20, perMessage: 10, piece: 256 * 1_024, longestSide: 1_280, smallBytes: 3 * 2 ** 20 } as const

export interface FilesApi {
  /** Begins, or goes on after a break: the same content for the same session gives the same id, and how much is there already. */
  'files.begin': { in: { sessionId: string; name: string; bytes: number; sha256: string; /** This is the smaller copy of a picture, the one models see. */ smallOf?: string }; out: { id: string; have: number; file: ChatFile | null } }
  /** One piece as base64. A piece that is already there is passed over. */
  'files.piece': { in: { id: string; at: number; data: string }; out: { have: number } }
  /** Checks the content and reads it. */
  'files.end': { in: { id: string }; out: ChatFile }
  /** Takes back a file that wasn't sent yet. */
  'files.drop': { in: { id: string }; out: void }
  /** The user keeps it in view beside a chat, so it isn't cleared away after two days although no message has it. */
  'files.hold': { in: { id: string; on: boolean }; out: void }
  /** One piece of the content. `small` is the copy for showing: a smaller picture, or the first page of a scan. */
  'files.read': { in: { id: string; at: number; small?: true }; out: { data: string; bytes: number } }
  /** The first words of a document. */
  'files.look': { in: { id: string }; out: { file: ChatFile; text: string } }
  /** Writes a copy to a place the user chose at the computer. */
  'files.save': { in: { id: string; path: string }; out: void }
  /** Makes a copy for the program that opens it, and gives its place. */
  'files.open': { in: { id: string }; out: { path: string } }
  /** Lays it ready for the phones. */
  'files.offer': { in: { id: string }; out: void }
}
/** A file from the computer that waits for a phone. */
export interface Offer { sessionId: string; file: ChatFile }
export interface FilesPush { offers: Offer[] }
