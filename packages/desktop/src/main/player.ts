import type { Session } from 'electron'
import { BRAND, PLAYER_HOST } from '@app/shared'

/** YouTube wants to know which app shows its player, and says "Error 153" otherwise. The name is one of ours and leads nowhere. */
const WHO = `https://local.${BRAND.id}.desktop/`
/** The header goes to the page of the player and to no other address. */
export const PLAYER = `${PLAYER_HOST}/embed/*`
export function named(url: string, headers: Record<string, string>): Record<string, string> {
  if (!url.startsWith(`${PLAYER_HOST}/embed/`)) return headers
  return { ...Object.fromEntries(Object.entries(headers).filter(([k]) => k.toLowerCase() !== 'referer')), Referer: WHO }
}
export function nameToPlayer(session: Session): void {
  session.webRequest.onBeforeSendHeaders({ urls: [PLAYER] }, (d, go) => { go({ requestHeaders: named(d.url, d.requestHeaders) }) })
}
