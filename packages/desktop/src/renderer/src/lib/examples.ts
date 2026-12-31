import type { DrawModel } from '@app/shared'

const at = (name: string): string => new URL(`../drawn/${name}.webp`, import.meta.url).href
/** Pictures that Peruere drew itself on an ordinary computer. They come with the app, so the first cards show something without the internet. */
const DRAWN: Record<string, string[]> = {
  'z-image-turbo': [at('z-image-1'), at('z-image-2'), at('z-image-3')],
  'animagine-xl-4-opt': [at('animagine-2'), at('animagine-1'), at('animagine-3')],
}
export const shownFor = (m: DrawModel): string[] => DRAWN[m.id] ?? (m.recipe && m.name === 'Z-Image Turbo' ? DRAWN[m.recipe] : undefined) ?? []

/** Charts and tables stand on one plain ground. A picture that was drawn has none. */
function chart(image: HTMLImageElement): boolean {
  const side = 64, canvas = document.createElement('canvas'), counts = new Map<number, number>()
  canvas.width = side; canvas.height = side
  const on = canvas.getContext('2d', { willReadFrequently: true })!
  on.imageSmoothingEnabled = false; on.drawImage(image, 0, 0, side, side)
  const { data } = on.getImageData(0, 0, side, side)
  for (let i = 0; i < data.length; i += 4) { const c = data[i + 3]! < 40 ? -1 : (data[i]! >> 3) << 10 | (data[i + 1]! >> 3) << 5 | data[i + 2]! >> 3; counts.set(c, (counts.get(c) ?? 0) + 1) }
  // Black is left out: a night scene may be dark for the most part.
  return [...counts].some(([c, n]) => c !== 0 && n > side * side * 0.45)
}
/** Large pictures from the web are only shown small, so only a small one is kept. Null for one that shows a chart. */
export async function smaller(src: string, width = 720): Promise<string | null> {
  const image = new Image()
  image.src = src
  await image.decode()
  if (chart(image)) return null
  if (src.length < 300_000) return src
  const part = Math.min(1, width / image.naturalWidth), canvas = document.createElement('canvas')
  canvas.width = Math.round(image.naturalWidth * part); canvas.height = Math.round(image.naturalHeight * part)
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/webp', 0.85)
}
