import type { Connected, Where } from './connector.ts'

/**
 * A group: several models behind one name. The rest of the app asks it like one model, and the group chooses who answers
 * each step. When one is at its limit or fails, the next one takes over the same step.
 * What a member can still do is learned from its real answers. The app never sends a request only to ask.
 */
export interface Group {
  id: string
  /** The model id under which the rest of the app knows it, see `ConnectedModel.group`. */
  modelId: string
  name: string
  way: GroupWay
  /** When all are at their limit: true waits however long it takes and goes on, false waits two minutes at most and then says when it goes on. */
  waits: boolean
  /** In the user's order. */
  members: GroupMember[]
  /** All are at their limit and an answer is waiting: the time (ISO) when the next one is asked. */
  waiting: string | null
}
/** turns: each message goes to the next one, and the steps of its answer stay there. order: always the first one that can. */
export type GroupWay = 'turns' | 'order'
export interface GroupMember {
  /** A model of a connection. */
  modelId: string
  label: string
  connectionId: string
  /** Name of the connection, as the user wrote it. */
  connection: string
  where: Where
  contextMax: number | null
  /** ready: can be asked. resting: is asked again at `until`. stuck: needs the user, for example a wrong key. gone: the provider no longer offers it. */
  state: 'ready' | 'resting' | 'stuck' | 'gone'
  /** Why it isn't asked now, one plain sentence. null when ready. */
  why: string | null
  /** ISO. null when ready, stuck or gone. */
  until: string | null
  /** What the provider said about its limits with the last answer. null when it says nothing. */
  requests: Room | null
  tokens: Room | null
  /** Answers since midnight, from this app. */
  today: number
}
/** What is left of a limit, and when it is full again (ISO). */
export interface Room { left: number; of: number; until: string }

export interface GroupsApi {
  /** Makes a group, or changes it when `id` is there. `members` are model ids of connections, in order. */
  'groups.save': { in: { id?: string; name: string; way: GroupWay; waits: boolean; members: string[] }; out: Connected }
  'groups.remove': { in: { id: string }; out: Connected }
  /** Forgets why a member isn't asked, so that the next message may go to it. Sends nothing. */
  'groups.wake': { in: { id: string; modelId: string }; out: Connected }
}
