import { publishAddress, runCore } from './run.ts'

/** The service on its own, without a window: `npm run core`. */
const { port, key, close } = await runCore()
console.log(`Service ready on 127.0.0.1:${port}. The key is in ${publishAddress({ port, key })}`)
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => { void close().then(() => process.exit(0)) })
