/** Waits, unless somebody stops it. */
export const wait = (ms: number, signal: AbortSignal): Promise<void> => new Promise((ok, no) => {
  const stop = (): void => { clearTimeout(t); no(signal.reason as Error) }, t = setTimeout(() => { signal.removeEventListener('abort', stop); ok() }, ms)
  if (signal.aborted) stop(); else signal.addEventListener('abort', stop, { once: true })
})
