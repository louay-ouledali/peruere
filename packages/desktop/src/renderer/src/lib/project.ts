import { useEffect, useState } from 'react'
import { client } from './client.ts'

export const folderName = (folder: string): string => folder.split(/[\\/]/).filter(Boolean).at(-1) ?? folder

/** The git branch of a folder. Looked up again when something has happened. */
export function useBranch(folder: string | null, when: unknown): string | null {
  const [branch, setBranch] = useState<string | null>(null)
  useEffect(() => {
    let here = true
    if (folder) client.ask('folders.look', { folder }).then((r) => { if (here) setBranch(r.branch) }, () => {})
    else setBranch(null)
    return () => { here = false }
  }, [folder, when])
  return branch
}
