export const W = 168, H = 34
const STEPS = 28
/** One stroke of a brush: thin at both ends, and it swings and swells with the voice. `loud` and what it gives back lie between 0 and 1. */
export function stroke(t: number, loud: number, which: 0 | 1): string {
  const turn = which ? Math.PI * 0.9 : 0, high = (which ? 0.72 : 1) * (1.2 + loud * (H / 2 - 5)), up: string[] = [], down: string[] = []
  for (let i = 0; i <= STEPS; i++) {
    const x = i / STEPS, ends = Math.sin(Math.PI * x), y = H / 2 + high * ends * Math.sin(x * (which ? 7.4 : 6.1) - t * (which ? 2.1 : 2.8) + turn), thick = ends ** 0.8 * ((which ? 0.5 : 0.8) + loud * (which ? 1.3 : 2.2)) * (0.65 + 0.35 * Math.sin(x * 5 + t + turn))
    const px = (x * W).toFixed(1); up.push(`${px} ${(y - thick).toFixed(2)}`); down.unshift(`${px} ${(y + thick).toFixed(2)}`)
  }
  return `M${up.join('L')}L${down.join('L')}Z`
}
