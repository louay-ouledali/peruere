/** The models of this computer at an address for other programs, in the language of OpenAI. On this computer only, off at first, and with a key. */
export interface LocalDoor {
  on: boolean
  /** Such as http://127.0.0.1:8817/v1 */
  address: string
  port: number
  /** There is a key. It is shown once, when it is made. */
  key: boolean
  /** Why it isn't open although it is on. */
  problem?: string
  /** When a program asked last. */
  used?: string
}
export const LOCAL_PORT = 8_817
export interface LocalApi {
  'local.get': { in: void; out: LocalDoor }
  /** The first time it makes a key too. */
  'local.set': { in: { on?: boolean; port?: number }; out: LocalDoor & { newKey?: string } }
  /** Another key. The one before opens nothing any more. */
  'local.key': { in: void; out: { newKey: string } }
}
export interface LocalPush { local: LocalDoor }
