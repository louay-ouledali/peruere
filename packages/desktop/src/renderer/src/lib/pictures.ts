import { useEffect, useState } from 'react'
import { fromPixels, WALL_LIMITS, type Theme, type WallPicture } from '@app/shared'
import { client } from './client.ts'

/** The user's own pictures for the background. Each is asked for once and then kept as long as the window is open. */
const loaded = new Map<string, Promise<string>>()
const load = (id: string): Promise<string> => {
  const there = loaded.get(id) ?? client.ask('wall.read', { id }).then((p) => `data:${p.type};base64,${p.data}`)
  loaded.set(id, there)
  there.catch(() => loaded.delete(id))
  return there
}
/** The address of a picture, as soon as it is here. null: not yet, or it is gone. */
export function usePicture(id: string | undefined): string | null {
  const [at, setAt] = useState<{ id: string; src: string } | null>(null)
  useEffect(() => {
    if (!id) return
    let here = true
    void load(id).then((src) => { if (here) setAt({ id, src }) }, () => {})
    return () => { here = false }
  }, [id])
  return at && at.id === id ? at.src : null
}
/** Makes a picture as large as a window needs and no larger. Drawing it anew also leaves behind where and with what it was taken. */
export async function smaller(file: Blob): Promise<string> {
  let map: ImageBitmap
  try { map = await createImageBitmap(file, { imageOrientation: 'from-image' }) } catch { throw new Error('This file is not a picture that can be shown here.') }
  const k = Math.min(1, WALL_LIMITS.side / Math.max(map.width, map.height)), canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(map.width * k)); canvas.height = Math.max(1, Math.round(map.height * k))
  canvas.getContext('2d')!.drawImage(map, 0, 0, canvas.width, canvas.height); map.close()
  for (const good of [0.86, 0.7, 0.5]) {
    const data = canvas.toDataURL('image/webp', good).split(',')[1] ?? ''
    if (data.length * 0.75 < WALL_LIMITS.bytes) return data
  }
  throw new Error('This picture is too large.')
}
export const addPicture = async (file: Blob): Promise<WallPicture> => client.ask('wall.add', { data: await smaller(file) })
/** A colour and a ground that go with one of the pictures. */
export async function coloursOf(id: string): Promise<Pick<Theme, 'accent' | 'ground'>> {
  const picture = new Image(), canvas = document.createElement('canvas'), side = 64
  picture.src = await load(id); await picture.decode(); canvas.width = canvas.height = side
  const draw = canvas.getContext('2d', { willReadFrequently: true })!
  draw.drawImage(picture, 0, 0, side, side)
  return fromPixels(draw.getImageData(0, 0, side, side).data)
}
