import { readdirSync, readFileSync } from 'node:fs'

/**
 * Linux has nothing like the groups of Windows that an app may use without rights. So every command carries a sign in its
 * surroundings. Whatever it starts inherits it, also a program that hides itself from its parent.
 */
export const SIGN = 'PERUERE_RUN'

/** All that carry this sign, and all below them, which may have thrown their surroundings away. Who has ended and only waits to be counted is left out. */
export function family(sign: string, proc = '/proc'): number[] {
  const wanted = `\0${SIGN}=${sign}\0`, below = new Map<number, number[]>(), found = new Set<number>()
  const read = (at: string): string => { try { return readFileSync(`${proc}/${at}`, 'latin1') } catch { return '' } }
  for (const name of readdirSync(proc)) {
    if (!/^\d+$/.test(name)) continue
    // "12 (a name) with) S 1 ...": the name may hold anything, so what counts begins after the last bracket.
    const stat = read(`${name}/stat`), [state, parent] = stat.slice(stat.lastIndexOf(')') + 2).split(' '), pid = Number(name)
    if (!state || /[ZXx]/.test(state) || pid === process.pid) continue
    below.set(Number(parent), [...(below.get(Number(parent)) ?? []), pid])
    if (`\0${read(`${name}/environ`)}\0`.includes(wanted)) found.add(pid)
  }
  for (const pid of found) for (const child of below.get(pid) ?? []) found.add(child)
  return [...found]
}

/** Ending it ends every program of the command. The order goes out at once, and the promise is there when all are gone, or after three seconds. */
export function signedGroup(sign: string): { end(): Promise<void> } {
  let over: Promise<void> | null = null
  const end = async (): Promise<void> => {
    for (let i = 0; i < 150; i++) {
      const left = family(sign)
      if (!left.length) return
      for (const pid of left) try { process.kill(pid, 'SIGKILL') } catch { /* gone, or not ours */ }
      await new Promise((ok) => { setTimeout(ok, 20) })
    }
  }
  return { end: () => (over ??= end()) }
}
