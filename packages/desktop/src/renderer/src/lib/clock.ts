/** A time of day out of what somebody types: "8", "815", "8:15", "8.15", "20h". null when it is none. */
export function timeOf(typed: string): string | null {
  const m = /^\s*(\d{1,2})(?:\s*[:.,h ]\s*(\d{1,2})?|(\d{2}))?\s*$/i.exec(typed) ?? /^\s*(\d)(\d{2})\s*$/.exec(typed)
  if (!m) return null
  const h = Number(m[1]), min = Number(m[2] ?? m[3] ?? 0)
  return h < 24 && min < 60 ? `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}` : null
}
/** The same time some minutes earlier or later, around midnight too. */
export function moved(time: string, minutes: number): string {
  const [h = 0, m = 0] = time.split(':').map(Number), all = (h * 60 + m + minutes + 1_440) % 1_440
  return `${String(Math.floor(all / 60)).padStart(2, '0')}:${String(all % 60).padStart(2, '0')}`
}
