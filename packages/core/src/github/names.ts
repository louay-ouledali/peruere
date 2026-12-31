import { plainAddress, type Repo } from '../accounts/steps.ts'
import { Refused } from '../web/net.ts'

/** Something at GitHub, taken from a name or an address. */
export interface Spot { owner: string; name?: string; /** A folder, a file, an issue. */ part?: 'tree' | 'blob' | 'issues' | 'issue' | 'releases'; ref?: string; path?: string; number?: number }
const OWNER = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i, NAME = /^[\w.-]{1,100}$/
/** First words of addresses at github.com that belong to the site and to nobody. */
const SITE = new Set('about account apps blog codespaces collections contact customer-stories enterprise events explore features issues join login logout marketplace new notifications orgs organizations pricing pulls search security sessions settings signup site sponsors topics trending users'.split(' '))
export const isOwner = (s: string): boolean => OWNER.test(s)
export const isName = (s: string): boolean => NAME.test(s) && s !== '.' && s !== '..'

/** null: this address of github.com is a page like any other. */
export function spotOf(address: string): Spot | null {
  let at: URL
  try { at = new URL(/^https?:/i.test(address) ? address : `https://${address}`) } catch { return null }
  if (!/^(www\.)?github\.com$/i.test(at.hostname) || at.search) return null
  let p: string[]
  try { p = at.pathname.split('/').filter(Boolean).map(decodeURIComponent) } catch { return null }
  const [owner, raw, part, a, ...rest] = p, name = raw?.replace(/\.git$/i, '')
  if (!owner || !isOwner(owner) || SITE.has(owner.toLowerCase()) || p.some((x) => x === '..' || /[\\/\0]/.test(x))) return null
  if (!name) return { owner }
  if (!isName(name)) return null
  if (!part) return { owner, name }
  if ((part === 'tree' || part === 'blob') && a) return { owner, name, part, ref: a, ...(rest.length ? { path: rest.join('/') } : {}) }
  if ((part === 'issues' || part === 'pull') && a && /^\d{1,9}$/.test(a) && !rest.length) return { owner, name, part: 'issue', number: Number(a) }
  if ((part === 'issues' || part === 'pulls') && !a) return { owner, name, part: 'issues' }
  return part === 'releases' && !a ? { owner, name, part } : null
}
/** What the model wrote: owner/name, one name, or an address. */
export function meant(text: string): Spot {
  const t = text.trim().replace(/^@/, '').replace(/\/+$/, '')
  if (/github\.com/i.test(t)) { const s = spotOf(t); if (s) return s }
  const [owner, name, ...more] = t.split('/')
  if (owner && isOwner(owner) && !more.length && (name === undefined || isName(name))) return { owner, ...(name ? { name: name.replace(/\.git$/i, '') } : {}) }
  throw new Refused('Write a repository as owner/name, such as nodejs/node, and a person by the name they have at GitHub.')
}
/** The online copy of a project at GitHub: `origin` first. */
export function homeOf(repo: Repo): { remote: string; owner: string; name: string; url: string } | null {
  for (const [remote, url] of [...repo.remotes].sort(([a], [b]) => Number(b === 'origin') - Number(a === 'origin'))) {
    const m = /^(?:www\.)?github\.com\/([^/]+)\/([^/]+?)(?:\.git)?$/i.exec(plainAddress(url))
    if (m && isOwner(m[1]!) && isName(m[2]!)) return { remote, owner: m[1]!, name: m[2]!, url }
  }
  return null
}
