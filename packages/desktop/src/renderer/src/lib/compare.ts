/** Two pictures on each other: where the handle stands (0 left to 1 right) and how large the frame is. */
export interface Size { w: number; h: number }

const within = (n: number): number => Math.min(1, Math.max(0, n))
export const placeAt = (x: number, left: number, width: number): number => (width > 0 ? within((x - left) / width) : 0.5)

/** Where a key takes the handle, or null when the key is none for it. */
export function byKey(at: number, key: string, far: boolean): number | null {
  const step = far ? 0.1 : 0.02
  if (key === 'ArrowLeft' || key === 'ArrowDown') return within(Math.round((at - step) * 100) / 100)
  if (key === 'ArrowRight' || key === 'ArrowUp') return within(Math.round((at + step) * 100) / 100)
  return key === 'Home' ? 0 : key === 'End' ? 1 : null
}

/** The frame has the shape of the picture after, as wide as the wider of the two, and no higher than `high`. Both lie whole in it. */
export function frameOf(before: Size | null, after: Size | null, high: number): { width: number; ratio: number } | null {
  const shape = [after, before].find((s) => s && s.w > 0 && s.h > 0)
  if (!shape) return null
  const ratio = shape.w / shape.h
  return { width: Math.round(Math.min(Math.max(before?.w ?? 0, after?.w ?? 0), high * ratio)), ratio }
}
