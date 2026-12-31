/** A copy of the project that no chat knows any more, because the app ended while it was being made or taken away. */
export interface LeftCopy {
  folder: string; branch: string
  /** Files in it that are new or different, without those that are missing. */ files: number
  /** Commits on its branch that aren't in the project as it is now. */ commits: number
  /** It was cut off while it was being made. */ cut?: true
  /** Only a part is still there, so Git can't tell what it holds and the app doesn't touch it. */ broken?: true
}
export interface LeftApi {
  /** Only looks. The app never deletes one by itself. */
  'copy.left': { in: { sessionId: string }; out: LeftCopy[] }
  /** Deletes the folder and its branch. `sure`: what the user saw. */
  'copy.clear': { in: { sessionId: string; folder: string; sure: { files: number; commits: number } }; out: void }
}
