import { AsyncLocalStorage } from 'node:async_hooks'

const here = new AsyncLocalStorage<true>()

/** Everything that happens in here is for a chat that isn't kept. It holds for all that is waited for as well, such as the whole answer. */
export const forUnkept = <T>(work: () => T): T => here.run(true, work)
/** Whether this is done for a chat that isn't kept. Whoever writes something to the disk that may hold words of a chat has to ask here first. */
export const isUnkept = (): boolean => here.getStore() === true
