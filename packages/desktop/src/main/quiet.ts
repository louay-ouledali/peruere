export type Quiet = 'outside' | 'shown'
/**
 * For looking at the real window while somebody works or watches something on this computer: it never takes the keyboard, lies over nothing and has no place in the taskbar.
 * `outside`: beyond the edge of all screens. `shown`: on the screen, but not in front. Only for a copy that was built from the source and has a folder of its own, so the app of a user can't be made invisible.
 */
export function quietly(env: NodeJS.ProcessEnv, packaged: boolean): Quiet | null { return !packaged && env.APP_DATA_DIR && (env.APP_QUIET === 'outside' || env.APP_QUIET === 'shown') ? env.APP_QUIET : null }
/** A place no screen reaches, to the left of all of them. */
export const beyond = (screens: { x: number; y: number }[], width: number): { x: number; y: number } => ({ x: Math.min(0, ...screens.map((s) => s.x)) - width - 400, y: Math.min(0, ...screens.map((s) => s.y)) })
