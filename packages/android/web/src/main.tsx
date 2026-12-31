import { bringStorage } from './storage.ts'

// The desktop's screens read what they keep while they load, so it has to be there before them.
await bringStorage()
await import('./screens.tsx')
